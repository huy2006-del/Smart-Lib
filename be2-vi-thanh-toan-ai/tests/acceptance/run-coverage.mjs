import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BE2_ROOT = path.resolve(__dirname, '../..');

const THRESHOLDS = Object.freeze({
  lines: Number(process.env.COVERAGE_MIN_LINES ?? 95),
  functions: Number(process.env.COVERAGE_MIN_FUNCTIONS ?? 95),
  branches: Number(process.env.COVERAGE_MIN_BRANCHES ?? 90),
});

const W2_COVERAGE_INCLUDES = Object.freeze([
  'src/app.w2.js',
  'src/01-bang-gia-vi-so-cai/api/priceStubRoutes.js',
  'src/01-bang-gia-vi-so-cai/domain/**/*.js',
  'src/01-bang-gia-vi-so-cai/data/**/*.js',
  'src/02-cong-thanh-toan/api/paymentStubRoutes.js',
  'src/02-cong-thanh-toan/api/refundStubRoutes.js',
  'src/02-cong-thanh-toan/domain/**/*.js',
  'src/02-cong-thanh-toan/data/**/*.js',
  'src/04-ho-tro-van-hanh/api/printerStubRoutes.js',
  'src/04-ho-tro-van-hanh/api/alertW2Routes.js',
  'src/04-ho-tro-van-hanh/domain/printerSchemas.js',
  'src/04-ho-tro-van-hanh/domain/printerService.js',
  'src/04-ho-tro-van-hanh/domain/alertW2Schemas.js',
  'src/04-ho-tro-van-hanh/domain/alertW2Service.js',
  'src/04-ho-tro-van-hanh/domain/sq07CallbackW2.js',
  'src/04-ho-tro-van-hanh/data/printerRepo.js',
  'src/04-ho-tro-van-hanh/data/alertW2Repo.js',
]);

function collectFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRelative(filePath) {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(BE2_ROOT, filePath);
  return path.relative(BE2_ROOT, abs).replaceAll('\\', '/');
}

function resolveExpectedW2Files() {
  const exact = new Set([
    'src/app.w2.js',
    'src/01-bang-gia-vi-so-cai/api/priceStubRoutes.js',
    'src/02-cong-thanh-toan/api/paymentStubRoutes.js',
    'src/02-cong-thanh-toan/api/refundStubRoutes.js',
    'src/04-ho-tro-van-hanh/api/printerStubRoutes.js',
    'src/04-ho-tro-van-hanh/api/alertW2Routes.js',
    'src/04-ho-tro-van-hanh/domain/printerSchemas.js',
    'src/04-ho-tro-van-hanh/domain/printerService.js',
    'src/04-ho-tro-van-hanh/domain/alertW2Schemas.js',
    'src/04-ho-tro-van-hanh/domain/alertW2Service.js',
    'src/04-ho-tro-van-hanh/domain/sq07CallbackW2.js',
    'src/04-ho-tro-van-hanh/data/printerRepo.js',
    'src/04-ho-tro-van-hanh/data/alertW2Repo.js',
  ]);

  const globDirs = [
    'src/01-bang-gia-vi-so-cai/domain',
    'src/01-bang-gia-vi-so-cai/data',
    'src/02-cong-thanh-toan/domain',
    'src/02-cong-thanh-toan/data',
  ];
  for (const relDir of globDirs) {
    const files = collectFiles(path.join(BE2_ROOT, relDir), (f) => f.endsWith('.js'));
    for (const f of files) {
      exact.add(toPosixRelative(f));
    }
  }
  return exact;
}

function parseLcov(lcovText) {
  const records = [];
  let current = null;

  for (const rawLine of lcovText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('SF:')) {
      current = {
        file: toPosixRelative(line.slice(3)),
        lf: 0,
        lh: 0,
        fnf: 0,
        fnh: 0,
        brf: 0,
        brh: 0,
      };
    } else if (line === 'end_of_record') {
      if (current) records.push(current);
      current = null;
    } else if (current) {
      if (line.startsWith('LF:')) current.lf = Number(line.slice(3)) || 0;
      else if (line.startsWith('LH:')) current.lh = Number(line.slice(3)) || 0;
      else if (line.startsWith('FNF:')) current.fnf = Number(line.slice(4)) || 0;
      else if (line.startsWith('FNH:')) current.fnh = Number(line.slice(4)) || 0;
      else if (line.startsWith('BRF:')) current.brf = Number(line.slice(4)) || 0;
      else if (line.startsWith('BRH:')) current.brh = Number(line.slice(4)) || 0;
    }
  }

  return records;
}

function pct(hit, found) {
  if (found === 0) return 100;
  return (hit / found) * 100;
}

function fmtPct(value) {
  return `${value.toFixed(2)}%`;
}

function main() {
  const testFiles = [
    ...collectFiles(path.join(BE2_ROOT, 'src'), (f) => f.endsWith('.test.js')),
    ...collectFiles(path.join(BE2_ROOT, 'tests'), (f) => f.endsWith('.test.js')),
  ]
    .map(toPosixRelative)
    .sort();

  if (testFiles.length === 0) {
    console.error('[coverage] Không tìm thấy file test nào.');
    process.exit(1);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'be2-w2-cov-'));
  const lcovPath = path.join(tmpDir, 'coverage.lcov');

  try {
    const args = [
      '--test',
      '--experimental-test-coverage',
      '--test-concurrency=1',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=lcov',
      `--test-reporter-destination=${lcovPath}`,
      ...W2_COVERAGE_INCLUDES.map((pattern) => `--test-coverage-include=${pattern}`),
      ...testFiles,
    ];

    console.log(`[coverage] Chạy ${testFiles.length} test files (Week 1 + Week 2 + AT-04..AT-09 + E2E)...`);
    const result = spawnSync(process.execPath, args, {
      cwd: BE2_ROOT,
      stdio: ['ignore', 'inherit', 'inherit'],
      env: process.env,
    });

    if (result.error) {
      console.error('[coverage] Lỗi khi khởi chạy node --test:', result.error);
      process.exit(1);
    }

    if (result.status !== 0) {
      console.error(`[coverage] Bộ kiểm thử thất bại với mã thoát ${result.status}`);
      process.exit(result.status || 1);
    }

    if (!fs.existsSync(lcovPath)) {
      console.error('[coverage] Không tạo được báo cáo LCOV từ Node test runner.');
      process.exit(1);
    }

    const expectedW2Files = resolveExpectedW2Files();
    const allRecords = parseLcov(fs.readFileSync(lcovPath, 'utf8'));
    const w2Records = allRecords
      .filter((r) => expectedW2Files.has(r.file))
      .sort((a, b) => a.file.localeCompare(b.file));

    if (w2Records.length === 0) {
      console.error('[coverage] Không có file Tuần 2 nào trong báo cáo độ phủ.');
      process.exit(1);
    }

    const totals = w2Records.reduce(
      (acc, r) => ({
        lf: acc.lf + r.lf,
        lh: acc.lh + r.lh,
        fnf: acc.fnf + r.fnf,
        fnh: acc.fnh + r.fnh,
        brf: acc.brf + r.brf,
        brh: acc.brh + r.brh,
      }),
      { lf: 0, lh: 0, fnf: 0, fnh: 0, brf: 0, brh: 0 }
    );

    const totalLinesPct = pct(totals.lh, totals.lf);
    const totalFuncsPct = pct(totals.fnh, totals.fnf);
    const totalBranchesPct = pct(totals.brh, totals.brf);

    console.log('\n=== BÁO CÁO ĐỘ PHỦ TUẦN 2 (Week 2 Scope Only) ===');
    for (const r of w2Records) {
      const l = fmtPct(pct(r.lh, r.lf)).padStart(7);
      const f = fmtPct(pct(r.fnh, r.fnf)).padStart(7);
      const b = fmtPct(pct(r.brh, r.brf)).padStart(7);
      console.log(`  ${r.file.padEnd(62)} | lines ${l} | funcs ${f} | branches ${b}`);
    }
    console.log('-'.repeat(106));
    console.log(
      `  ${`TOTAL (${w2Records.length} W2 files)`.padEnd(62)} | lines ${fmtPct(totalLinesPct).padStart(7)} | funcs ${fmtPct(totalFuncsPct).padStart(7)} | branches ${fmtPct(totalBranchesPct).padStart(7)}`
    );
    console.log(
      `  Ngưỡng bắt buộc: lines >= ${THRESHOLDS.lines}%, functions >= ${THRESHOLDS.functions}%, branches >= ${THRESHOLDS.branches}%`
    );

    const missingFiles = [...expectedW2Files].filter(
      (f) => !w2Records.some((r) => r.file === f)
    );
    if (missingFiles.length > 0) {
      console.warn(`[coverage] Cảnh báo: các file chưa được nạp trong test: ${missingFiles.join(', ')}`);
    }

    const failures = [];
    if (totalLinesPct < THRESHOLDS.lines) {
      failures.push(`lines ${fmtPct(totalLinesPct)} < ${THRESHOLDS.lines}%`);
    }
    if (totalFuncsPct < THRESHOLDS.functions) {
      failures.push(`functions ${fmtPct(totalFuncsPct)} < ${THRESHOLDS.functions}%`);
    }
    if (totalBranchesPct < THRESHOLDS.branches) {
      failures.push(`branches ${fmtPct(totalBranchesPct)} < ${THRESHOLDS.branches}%`);
    }

    if (failures.length > 0) {
      console.error(`[coverage] KHÔNG ĐẠT NGƯỠNG ĐỘ PHỦ: ${failures.join('; ')}`);
      process.exit(1);
    }

    console.log('[coverage] ĐẠT NGƯỠNG ĐỘ PHỦ TUẦN 2.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
