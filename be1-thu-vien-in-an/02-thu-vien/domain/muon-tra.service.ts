import { Inject, Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { ngayVN, toYmd } from '../../src/chung/thoi-gian';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { NguoiDungRepo } from '../../01-dinh-danh-phan-quyen/data/nguoi-dung.repo';
import { LoanRow, ThuVienRepo } from '../data/thu-vien.repo';
import { DatTruocService } from './dat-truoc.service';
import { hanMoiKhiGiaHan, hanTra, kiemTraGiaHan, kiemTraMuon, THONG_DIEP, tinhPhatTre } from './quy-tac-muon';

const THONG_DIEP_GIA_HAN = {
  OVERDUE: 'Sách đã quá hạn, không gia hạn được',
  MAX_RENEWALS: 'Đã hết số lần gia hạn',
  HAS_RESERVATION: 'Sách đang có người đặt trước, không gia hạn được',
  ALREADY_RETURNED: 'Sách đã trả',
};

export interface YeuCauMuon {
  userId: string;
  barcode: string;
  campusId: string;
  channel: 'APP_SELF' | 'COUNTER' | 'COUNTER_OFFLINE';
  handledBy?: string;
  clientTxnId?: string;
  /** Thời điểm mượn thực tế (đồng bộ offline), mặc định bây giờ */
  at?: Date;
  /** Bỏ qua kiểm tra điều kiện (dùng khi đồng bộ offline: quầy đã cho mượn rồi) */
  boQuaDieuKien?: boolean;
}

/** SQ-02 (tự mượn), UC-05, 06, 07, 31. */
@Injectable()
export class MuonTraService {
  constructor(
    private readonly db: Db,
    private readonly repo: ThuVienRepo,
    private readonly users: NguoiDungRepo,
    private readonly datTruoc: DatTruocService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  muon(y: YeuCauMuon) {
    return this.db.tx((c) => this.muonTrongTx(c, y));
  }

  async muonTrongTx(c: PoolClient, y: YeuCauMuon) {
    const at = y.at ?? new Date();
    const ngay = ngayVN(at);
    // Khóa bạn đọc để hai yêu cầu song song không vượt số cuốn tối đa
    const user = await this.db.one('SELECT id, user_group, status FROM app_user WHERE id = $1 FOR UPDATE', [y.userId], c);
    if (!user) throw khongTimThay('bạn đọc');
    const copy = await this.repo.khoaBanSach(c, y.barcode);
    if (!copy) throw new AppError(404, 'COPY_NOT_FOUND', 'Không tìm thấy sách với mã vạch này');

    const policy = await this.repo.chinhSach(c, user.user_group, copy.material_type, ngay);
    const st = await this.repo.tinhTrangBanDoc(c, y.userId, ngay);
    const giu = copy.status === 'ON_HOLD' ? await this.repo.datTruocDangGiu(c, copy.id) : null;

    if (!y.boQuaDieuKien) {
      const lyDo = kiemTraMuon({
        userStatus: user.status,
        policy,
        openLoans: st.open,
        overdueLoans: st.overdue,
        unpaidFines: st.unpaid,
        blockOnUnpaidFines: this.cfg.rules.blockBorrowOnUnpaidFines,
        copyStatus: copy.status,
        copyCampusId: copy.campus_id,
        campusId: y.campusId,
        heldForUserId: giu?.user_id ?? null,
        userId: y.userId,
      });
      if (lyDo.length) {
        const status = lyDo.includes('WRONG_CAMPUS') || lyDo.includes('COPY_NOT_AVAILABLE') || lyDo.includes('RESERVED_FOR_OTHER') ? 409 : 422;
        throw new AppError(status, lyDo[0], THONG_DIEP[lyDo[0]], { reasons: lyDo });
      }
    }
    if (!policy) throw new AppError(422, 'NO_POLICY', THONG_DIEP.NO_POLICY);
    const open = await this.repo.loanMoTheoBanSach(c, copy.id);
    if (open) throw new AppError(409, 'COPY_ON_LOAN', 'Cuốn sách đang được người khác mượn');

    const loan = await this.repo.taoLoan(c, {
      copyId: copy.id,
      userId: y.userId,
      policyId: policy.id,
      campusId: y.campusId,
      dueDate: hanTra(ngay, policy),
      channel: y.channel,
      clientTxnId: y.clientTxnId,
      handledBy: y.handledBy,
      borrowedAt: at,
    });
    await this.repo.datTrangThaiBanSach(c, copy.id, 'ON_LOAN');
    if (giu && giu.user_id === y.userId) {
      await c.query(`UPDATE reservation SET status = 'FULFILLED' WHERE id = $1`, [giu.id]);
    }
    return { loan, title_name: copy.title_name, barcode: copy.barcode };
  }

  /** Tự mượn bằng app (UC-05) */
  tuMuon(u: AuthUser, barcode: string, campusId: string) {
    return this.muon({ userId: u.id, barcode, campusId, channel: 'APP_SELF' });
  }

  /** Mượn tại quầy (UC-31): thủ thư quét thẻ/mã số SV và mã vạch */
  async muonTaiQuay(staff: AuthUser, maBanDoc: string, barcode: string, campusId: string) {
    if (!coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    const reader = await this.users.theoMaSoHoacThe(maBanDoc);
    if (!reader) throw new AppError(404, 'READER_NOT_FOUND', 'Không tìm thấy bạn đọc');
    return this.muon({ userId: reader.id, barcode, campusId, channel: 'COUNTER', handledBy: staff.id });
  }

  /**
   * Trả sách. Tính phạt trễ hạn, giải phóng bản sách hoặc giữ cho người đặt trước.
   * chiChoNguoiMuon: tự trả qua app thì chỉ trả được sách của chính mình.
   */
  async traTrongTx(c: PoolClient, d: { barcode: string; campusId: string; chiChoNguoiMuon?: string; at?: Date }) {
    const at = d.at ?? new Date();
    const copy = await this.repo.khoaBanSach(c, d.barcode);
    if (!copy) throw new AppError(404, 'COPY_NOT_FOUND', 'Không tìm thấy sách với mã vạch này');
    const loan = await this.repo.loanMoTheoBanSach(c, copy.id);
    if (!loan) throw new AppError(409, 'NO_OPEN_LOAN', 'Cuốn sách này không có lượt mượn đang mở');
    if (d.chiChoNguoiMuon && loan.user_id !== d.chiChoNguoiMuon) throw new AppError(403, 'NOT_YOUR_LOAN', 'Sách này không do bạn mượn');
    // Giai đoạn 1: trả đúng cơ sở mượn (mượn nơi này trả nơi khác thuộc giai đoạn 2)
    if (copy.campus_id !== d.campusId) throw new AppError(409, 'WRONG_CAMPUS', 'Vui lòng trả sách tại cơ sở đã mượn');

    const policy = await this.repo.chinhSachTheoId(c, loan.policy_id);
    const phat = tinhPhatTre(toYmd(loan.due_date), ngayVN(at), policy!.fine_per_day);
    if (phat.soTien > 0) await this.repo.ghiPhatTre(c, loan.id, loan.user_id, phat.soTien);

    await c.query('UPDATE loan SET returned_at = $2, return_campus_id = $3 WHERE id = $1', [loan.id, at, d.campusId]);
    const giu = await this.datTruoc.giuChoNguoiKeTiep(c, copy.id, copy.title_id, copy.campus_id);
    if (!giu) await this.repo.datTrangThaiBanSach(c, copy.id, 'AVAILABLE');
    return { loan_id: loan.id, returned_at: at, days_late: phat.soNgayTre, fine_amount: phat.soTien, held_for_reservation: !!giu };
  }

  tuTra(u: AuthUser, barcode: string, campusId: string) {
    return this.db.tx((c) => this.traTrongTx(c, { barcode, campusId, chiChoNguoiMuon: u.id }));
  }

  async traTaiQuay(staff: AuthUser, barcode: string, campusId: string) {
    if (!coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    return this.db.tx((c) => this.traTrongTx(c, { barcode, campusId }));
  }

  /** UC-07: gia hạn trên app */
  async giaHan(u: AuthUser, loanId: string) {
    return this.db.tx(async (c) => {
      const loan = await this.repo.loanTheoId(c, loanId, true);
      if (!loan || loan.user_id !== u.id) throw khongTimThay('lượt mượn');
      const policy = (await this.repo.chinhSachTheoId(c, loan.policy_id))!;
      const copy = await this.db.one('SELECT title_id FROM copy WHERE id = $1', [loan.copy_id], c);
      const dt = await this.db.one(`SELECT 1 FROM reservation WHERE title_id = $1 AND status = 'WAITING' LIMIT 1`, [copy.title_id], c);
      const lyDo = kiemTraGiaHan({
        homNay: ngayVN(),
        hanTra: toYmd(loan.due_date),
        daTra: !!loan.returned_at,
        soLanGiaHan: loan.renew_count,
        policy,
        coNguoiDatTruoc: !!dt,
      });
      if (lyDo) throw new AppError(422, `RENEW_${lyDo}`, THONG_DIEP_GIA_HAN[lyDo]);
      const due = hanMoiKhiGiaHan(toYmd(loan.due_date), policy);
      return this.db.one<LoanRow>(
        'UPDATE loan SET due_date = $2, renew_count = renew_count + 1 WHERE id = $1 RETURNING *',
        [loanId, due],
        c,
      );
    });
  }

  cuaToi(u: AuthUser, chiDangMuon: boolean, dueWithin?: number) {
    return this.repo.loanCuaToi(u.id, chiDangMuon, dueWithin);
  }

  /** Thủ thư xem lượt mượn tại cơ sở mình */
  async dsTaiCoSo(staff: AuthUser, campusId: string, loc: 'open' | 'overdue' | 'all', userId?: string) {
    if (!coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    return this.db.many(
      `SELECT l.*, c.barcode, t.name AS title_name, u.full_name, u.student_code
       FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id JOIN app_user u ON u.id = l.user_id
       WHERE l.borrow_campus_id = $1
         AND ($2 = 'all' OR l.returned_at IS NULL)
         AND ($2 <> 'overdue' OR l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
         AND ($3::uuid IS NULL OR l.user_id = $3)
       ORDER BY l.due_date LIMIT 500`,
      [campusId, loc, userId ?? null],
    );
  }
}
