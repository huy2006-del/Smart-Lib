import crypto from 'node:crypto';
import { withTransaction } from '../../core/db.js';
import { AppError } from '../../core/errors.js';
import { checkIdempotency, saveIdempotency } from '../../core/idempotency.js';
import { assertValidPrinterQr } from './printerSchemas.js';

export function hashAgentToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function generateAgentToken() {
  return `slp_agt_${crypto.randomBytes(24).toString('hex')}`;
}

export function computeEffectivePrinterStatus(printer) {
  if (!printer) return null;
  if (
    printer.status === 'READY' &&
    (printer.agentOnline === false || printer.agentStatus === 'DISABLED')
  ) {
    return 'OFFLINE';
  }
  return printer.status;
}

function formatDispatchForAgent(d) {
  return {
    dispatchRef: d.id,
    printerId: d.printerId,
    jobId: d.jobId,
    jobCode: d.jobCode,
    downloadUrl: d.downloadUrl,
    sheets: d.sheets,
    options: d.options ?? {},
    createdAt: d.createdAt,
  };
}

export class PrinterService {
  constructor({ printerRepo, auditService = null, be1Client = null, runInTx = withTransaction }) {
    this.printerRepo = printerRepo;
    this.auditService = auditService;
    this.be1Client = be1Client;
    this.runInTx = runInTx;
  }

  async _recordAudit(input, meta) {
    if (!this.auditService) return null;
    return this.auditService.record(
      {
        sourceService: 'BE2',
        ...input,
      },
      {
        defaultSource: input.sourceService || 'BE2',
        requestId: meta?.requestId || null,
        client: meta?.client || null,
      }
    );
  }

  async authenticateAgentToken(rawToken) {
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!token) return null;
    const tokenHash = hashAgentToken(token);
    const agent = await this.printerRepo.findAgentByTokenHash(tokenHash);
    if (!agent) {
      throw new AppError(401, 'AGENT_TOKEN_INVALID', 'X-Agent-Token không hợp lệ');
    }
    if (agent.status === 'DISABLED') {
      throw new AppError(403, 'AGENT_DISABLED', 'Site agent đã bị vô hiệu hóa');
    }
    return agent;
  }

  async registerAgent(input, meta = {}) {
    const normalizedPrinters = (input.printers || []).map((p) => ({
      ...p,
      qrCode: assertValidPrinterQr(p.qrCode),
    }));

    const agentToken = generateAgentToken();
    const tokenHash = hashAgentToken(agentToken);

    return this.runInTx(async (client) => {
      const { agent, created } = await this.printerRepo.upsertAgent(
        {
          id: input.agentId || null,
          campusId: input.campusId || null,
          name: input.name ?? null,
          version: input.version || '1.0.0',
          tokenHash,
          metadata: input.metadata ?? null,
        },
        client
      );

      const syncedPrinters = [];
      for (const item of normalizedPrinters) {
        const printer = await this.printerRepo.upsertPrinterForAgent(agent.id, item, client);
        syncedPrinters.push(printer);
      }

      const printers =
        syncedPrinters.length > 0
          ? syncedPrinters
          : await this.printerRepo.listPrintersByAgent(agent.id, client);

      await this._recordAudit(
        {
          staffId: meta.user?.id || null,
          actorId: meta.user?.id || 'service',
          action: 'AGENT_REGISTERED',
          targetType: 'SITE_AGENT',
          targetId: agent.id,
          after: {
            campusId: agent.campusId,
            version: agent.version,
            created,
            printerCount: printers.length,
          },
          ip: meta.ip || null,
          sourceService: 'BE2',
        },
        { client, requestId: meta.requestId }
      );

      return {
        agent,
        agentToken,
        printers,
        created,
      };
    });
  }

  async heartbeat(agentId, input = {}, meta = {}) {
    if (meta.agent && meta.agent.id !== agentId) {
      throw new AppError(403, 'AGENT_TOKEN_MISMATCH', 'X-Agent-Token không khớp agentId được yêu cầu');
    }

    return this.runInTx(async (client) => {
      const existing = await this.printerRepo.findAgentById(agentId, client);
      if (!existing) {
        throw new AppError(404, 'AGENT_NOT_FOUND', 'Không tìm thấy site_agent');
      }
      if (existing.status === 'DISABLED') {
        throw new AppError(403, 'AGENT_DISABLED', 'Site agent đã bị vô hiệu hóa');
      }

      const updatedAgent = await this.printerRepo.updateAgentHeartbeat(
        agentId,
        {
          version: input.version ?? null,
          online: input.online ?? true,
          metadata: input.metadata ?? null,
        },
        client
      );

      if (Array.isArray(input.printers) && input.printers.length > 0) {
        for (const item of input.printers) {
          const targetPrinterId = item.printerId || item.id || null;
          let printer = null;
          if (targetPrinterId) {
            printer = await this.printerRepo.findPrinterById(targetPrinterId, client);
          } else if (item.qrCode) {
            const qr = assertValidPrinterQr(item.qrCode);
            printer = await this.printerRepo.findPrinterByQr(qr, client);
          }

          if (!printer) {
            throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in trong báo cáo heartbeat');
          }
          if (printer.agentId !== agentId) {
            throw new AppError(403, 'PRINTER_AGENT_MISMATCH', 'Máy in không thuộc site_agent này');
          }

          const oldStatus = printer.status;
          const updatedPrinter = await this.printerRepo.updatePrinterFields(
            printer.id,
            {
              status: item.status,
              supportsColor: item.supportsColor,
              supportsA3: item.supportsA3,
            },
            client
          );

          if (oldStatus !== item.status && (item.status === 'ERROR' || item.status === 'OFFLINE')) {
            await this._recordAudit(
              {
                staffId: meta.user?.id || null,
                actorId: meta.user?.id || `agent:${agentId}`,
                action: 'PRINTER_STATUS_CHANGED',
                targetType: 'PRINTER',
                targetId: updatedPrinter.id,
                before: { status: oldStatus },
                after: { status: item.status, detail: item.detail ?? null },
                ip: meta.ip || null,
                sourceService: meta.agent ? 'AGENT' : 'BE2',
              },
              { client, requestId: meta.requestId }
            );
          }
        }
      }

      const claimed = await this.printerRepo.claimQueuedDispatchesForAgent(agentId, client);
      return {
        ok: true,
        agent: updatedAgent,
        pendingJobs: claimed.map(formatDispatchForAgent),
      };
    });
  }

  async listAgents(filters) {
    return this.printerRepo.listAgents(filters);
  }

  async getAgentById(id) {
    const agent = await this.printerRepo.findAgentById(id);
    if (!agent) {
      throw new AppError(404, 'AGENT_NOT_FOUND', 'Không tìm thấy site_agent');
    }
    const printers = await this.printerRepo.listPrintersByAgent(id);
    return { ...agent, printers };
  }

  async createPrinter(input, meta = {}) {
    const qrCode = assertValidPrinterQr(input.qrCode);
    const agent = await this.printerRepo.findAgentById(input.agentId);
    if (!agent) {
      throw new AppError(404, 'AGENT_NOT_FOUND', 'Không tìm thấy site_agent');
    }

    const created = await this.printerRepo.createPrinter({
      ...input,
      qrCode,
    });

    await this._recordAudit(
      {
        staffId: meta.user?.id || null,
        actorId: meta.user?.id || 'service',
        action: 'PRINTER_CREATED',
        targetType: 'PRINTER',
        targetId: created.id,
        after: { qrCode: created.qrCode, agentId: created.agentId, status: created.status },
        ip: meta.ip || null,
        sourceService: 'BE2',
      },
      { requestId: meta.requestId }
    );

    return created;
  }

  async listPrinters(filters) {
    const result = await this.printerRepo.listPrinters(filters);
    return {
      ...result,
      items: result.items.map((p) => ({
        ...p,
        effectiveStatus: computeEffectivePrinterStatus(p),
      })),
    };
  }

  async updatePrinterStatus(printerId, { status, reason = null }, meta = {}) {
    return this.runInTx(async (client) => {
      const existing = await this.printerRepo.findPrinterById(printerId, client);
      if (!existing) {
        throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in');
      }
      if (meta.agent && existing.agentId !== meta.agent.id) {
        throw new AppError(403, 'PRINTER_AGENT_MISMATCH', 'Máy in không thuộc site_agent này');
      }

      const updated = await this.printerRepo.updatePrinterStatus(printerId, status, client);
      if (existing.status !== status) {
        await this._recordAudit(
          {
            staffId: meta.user?.id || null,
            actorId: meta.user?.id || (meta.agent ? `agent:${meta.agent.id}` : 'service'),
            action: 'PRINTER_STATUS_CHANGED',
            targetType: 'PRINTER',
            targetId: updated.id,
            before: { status: existing.status },
            after: { status: updated.status, reason },
            ip: meta.ip || null,
            sourceService: meta.agent ? 'AGENT' : 'BE2',
          },
          { client, requestId: meta.requestId }
        );
      }
      return {
        ...updated,
        effectiveStatus: computeEffectivePrinterStatus(updated),
      };
    });
  }

  async updatePrinterQr(printerId, { qrCode }, meta = {}) {
    const normalizedQr = assertValidPrinterQr(qrCode);
    return this.runInTx(async (client) => {
      const existing = await this.printerRepo.findPrinterById(printerId, client);
      if (!existing) {
        throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in');
      }
      const updated = await this.printerRepo.updatePrinterQr(printerId, normalizedQr, client);
      if (existing.qrCode !== normalizedQr) {
        await this._recordAudit(
          {
            staffId: meta.user?.id || null,
            actorId: meta.user?.id || 'service',
            action: 'PRINTER_QR_SYNCED',
            targetType: 'PRINTER',
            targetId: updated.id,
            before: { qrCode: existing.qrCode },
            after: { qrCode: updated.qrCode },
            ip: meta.ip || null,
            sourceService: 'BE2',
          },
          { client, requestId: meta.requestId }
        );
      }
      return updated;
    });
  }

  async syncPrinterQrs({ agentId = null, items }, meta = {}) {
    const normalizedItems = items.map((item) => ({
      ...item,
      qrCode: assertValidPrinterQr(item.qrCode),
      agentId: item.agentId || agentId || null,
    }));

    return this.runInTx(async (client) => {
      const synced = [];
      for (const item of normalizedItems) {
        const targetId = item.printerId || item.id || null;
        if (targetId) {
          const existing = await this.printerRepo.findPrinterById(targetId, client);
          if (existing) {
            const targetAgentId = item.agentId || existing.agentId;
            if (targetAgentId !== existing.agentId) {
              throw new AppError(409, 'PRINTER_AGENT_MISMATCH', 'Máy in thuộc agent khác');
            }
            const updated = await this.printerRepo.upsertPrinterForAgent(targetAgentId, item, client);
            synced.push(updated);
            continue;
          }
        }

        const existingByQr = await this.printerRepo.findPrinterByQr(item.qrCode, client);
        if (existingByQr) {
          const targetAgentId = item.agentId || existingByQr.agentId;
          if (targetAgentId !== existingByQr.agentId) {
            throw new AppError(409, 'DUPLICATE_PRINTER_QR', 'Mã QR đã gắn cho máy in của agent khác');
          }
          const updated = await this.printerRepo.upsertPrinterForAgent(targetAgentId, item, client);
          synced.push(updated);
          continue;
        }

        if (!item.agentId) {
          throw new AppError(
            404,
            'PRINTER_NOT_FOUND',
            `Không tìm thấy máy in để đồng bộ QR ${item.qrCode} (thiếu agentId để tạo mới)`
          );
        }

        const agent = await this.printerRepo.findAgentById(item.agentId, client);
        if (!agent) {
          throw new AppError(404, 'AGENT_NOT_FOUND', `Không tìm thấy site_agent ${item.agentId}`);
        }
        const created = await this.printerRepo.upsertPrinterForAgent(item.agentId, item, client);
        synced.push(created);
      }

      await this._recordAudit(
        {
          staffId: meta.user?.id || null,
          actorId: meta.user?.id || 'service',
          action: 'PRINTER_QR_SYNCED',
          targetType: 'PRINTER_BATCH',
          targetId: agentId || (synced[0]?.id ?? 'batch'),
          after: { count: synced.length, qrCodes: synced.map((p) => p.qrCode) },
          ip: meta.ip || null,
          sourceService: 'BE2',
        },
        { client, requestId: meta.requestId }
      );

      return { count: synced.length, synced };
    });
  }

  async getPrinterByQr(qr) {
    const normalizedQr = assertValidPrinterQr(qr);
    const printer = await this.printerRepo.findPrinterByQr(normalizedQr);
    if (!printer) {
      throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in với mã QR này');
    }
    return {
      printerId: printer.id,
      campusId: printer.campusId,
      name: printer.name || printer.qrCode,
      status: computeEffectivePrinterStatus(printer),
      supportsColor: Boolean(printer.supportsColor),
      supportsA3: Boolean(printer.supportsA3),
    };
  }

  async dispatchPrintJob(printerId, input, { idempotencyKey }) {
    const idemScope = 'printer_job_dispatch';
    const idemPayload = {
      printerId,
      jobId: input.jobId,
      jobCode: input.jobCode,
      downloadUrl: input.downloadUrl,
      sheets: input.sheets,
      options: input.options ?? {},
    };

    return this.runInTx(async (client) => {
      if (idempotencyKey && typeof client?.query === 'function') {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`printer:dispatch:${idempotencyKey}`]);
      }

      const idem = await checkIdempotency(client, {
        scope: idemScope,
        key: idempotencyKey,
        payload: idemPayload,
      });
      if (idem.hit) {
        return { replayed: true, statusCode: 200, body: idem.body };
      }

      const printer = await this.printerRepo.findPrinterById(printerId, client);
      if (!printer) {
        throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in');
      }
      if (printer.agentOnline === false || printer.agentStatus === 'DISABLED') {
        throw new AppError(503, 'AGENT_OFFLINE', 'Site agent của máy in đang ngoại tuyến');
      }
      if (printer.status !== 'READY') {
        throw new AppError(409, 'PRINTER_UNAVAILABLE', `Máy in đang ở trạng thái ${printer.status}, không thể nhận lệnh`);
      }

      const dispatch = await this.printerRepo.createJobDispatch(
        {
          printerId,
          jobId: input.jobId,
          jobCode: input.jobCode,
          downloadUrl: input.downloadUrl,
          sheets: input.sheets,
          options: input.options ?? {},
          idempotencyKey,
        },
        client
      );

      const responseBody = {
        dispatchRef: dispatch.id,
        status: dispatch.status,
        printerId: dispatch.printerId,
        jobId: dispatch.jobId,
      };

      await saveIdempotency(client, {
        scope: idemScope,
        key: idempotencyKey,
        requestHash: idem.requestHash,
        statusCode: 201,
        body: responseBody,
      });

      return { replayed: false, statusCode: 201, body: responseBody };
    });
  }

  async forwardEvents({ agentId = null, events }, meta = {}) {
    if (agentId) {
      if (meta.agent && meta.agent.id !== agentId) {
        throw new AppError(403, 'AGENT_TOKEN_MISMATCH', 'X-Agent-Token không khớp agentId được yêu cầu');
      }
      const agent = meta.agent || (await this.printerRepo.findAgentById(agentId));
      if (!agent) {
        throw new AppError(404, 'AGENT_NOT_FOUND', 'Không tìm thấy site_agent');
      }
      if (agent.status === 'DISABLED') {
        throw new AppError(403, 'AGENT_DISABLED', 'Site agent đã bị vô hiệu hóa');
      }
    }

    const normalizedEvents = events.map((ev) => ({
      event_id: ev.event_id,
      job_id: ev.job_id,
      printer_id: ev.printer_id ?? null,
      event_type: ev.event_type,
      sheets: ev.sheets,
      detail: ev.detail ?? null,
      occurred_at: ev.occurred_at,
    }));

    if (normalizedEvents.length === 0) {
      return { forwarded: 0, results: [] };
    }

    if (!this.be1Client) {
      throw new AppError(503, 'BE1_UNAVAILABLE', 'Chưa cấu hình kết nối BE 1');
    }

    const be1Response = await this.be1Client.sendPrinterEvents(normalizedEvents, {
      requestId: meta.requestId || null,
    });

    return {
      forwarded: normalizedEvents.length,
      ...(be1Response && typeof be1Response === 'object' ? be1Response : {}),
    };
  }
}

export function createPrinterService(deps) {
  return new PrinterService(deps);
}
