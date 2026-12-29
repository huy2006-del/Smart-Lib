"""BE 2 giả lập trong bộ nhớ để BE 1 và FE chạy độc lập khi BE 2 chưa xong.

Giá mặc định: A4 đen trắng 500đ/tờ, màu 2.000đ, A3 gấp đôi, 2 mặt +50%, ngoài sinh viên +20%. Ví mới có 50.000đ.
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Any

from app.chung.be2.client import BaoGiaKetQua, Be2Error, MayIn, PhieuThanhToan
from app.core.thoi_gian import bay_gio

log = logging.getLogger("be2.fake")

# Máy in mẫu: QR dán trên máy → máy
MAY_IN_MAU: dict[str, dict[str, Any]] = {
    "SLP1.CS1-T1-01": {
        "printerId": "prn-cs1-t1-01",
        "campusCode": "CS1",
        "name": "Tầng 1 · Máy 01",
        "status": "READY",
        "supportsColor": True,
        "supportsA3": True,
    },
    "SLP1.CS1-T2-02": {
        "printerId": "prn-cs1-t2-02",
        "campusCode": "CS1",
        "name": "Tầng 2 · Máy 02 (đen trắng)",
        "status": "READY",
        "supportsColor": False,
        "supportsA3": False,
    },
}


def _id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4()}"


class Be2Fake:
    def __init__(self, starting_balance: int = 50_000) -> None:
        self.starting_balance = starting_balance
        self.balances: dict[str, int] = {}
        self.holds: dict[str, dict[str, Any]] = {}
        self.payments: dict[str, dict[str, Any]] = {}
        self.refunds: list[dict[str, Any]] = []
        self.dispatched: list[dict[str, Any]] = []
        self.idem: dict[str, Any] = {}
        self.anonymized: dict[str, tuple[str | None, str]] = {}
        self.audits: list[dict[str, Any]] = []
        # mã cơ sở → id, nạp lúc khởi động để máy mẫu trả đúng campus_id
        self.campus_ids: dict[str, str] = {}
        self.down = False  # giả lập BE 2 sập
        self.dispatch_fails = False  # giả lập agent không nhận lệnh

    def _check(self) -> None:
        if self.down:
            raise Be2Error(503, "BE2_UNAVAILABLE", "BE 2 không phản hồi")

    def _balance(self, user_id: str) -> int:
        return self.balances.setdefault(user_id, self.starting_balance)

    def bao_gia(
        self, *, userId: str, userGroup: str, paperSize: str, color: str, duplex: bool, freeSheets: int, paidSheets: int
    ) -> BaoGiaKetQua:
        self._check()
        unit = 2000 if color == "COLOR" else 500
        if paperSize == "A3":
            unit *= 2
        if duplex:
            unit = round(unit * 1.5)
        if userGroup != "STUDENT":
            unit = round(unit * 1.2)
        return {"priceSnapshotId": _id("ps"), "unitPrice": unit, "total": unit * paidSheets}

    def tao_thanh_toan(
        self, *, userId: str, refType: str, refId: str, amount: int, description: str, idempotencyKey: str
    ) -> PhieuThanhToan:
        self._check()
        k = "pay:" + idempotencyKey
        if k in self.idem:
            return self.idem[k]
        ref = _id("pay")
        self.payments[ref] = {"userId": userId, "refType": refType, "refId": refId, "amount": amount, "paymentRef": ref}
        res: PhieuThanhToan = {
            "paymentRef": ref,
            "payUrl": f"https://test-payment.momo.vn/pay/{ref}",
            "qrContent": f"00020101021238570010A000000727SMARTLIB{amount}",
            "expiresAt": (bay_gio() + timedelta(minutes=15)).isoformat(),
        }
        self.idem[k] = res
        return res

    def hoan_tien(self, *, paymentRef: str, amount: int, reason: str, idempotencyKey: str) -> dict[str, str]:
        self._check()
        k = "refund:" + idempotencyKey
        if k in self.idem:
            return self.idem[k]
        if paymentRef not in self.payments:
            raise Be2Error(404, "PAYMENT_NOT_FOUND", "Không có giao dịch")
        res = {"refundRef": _id("rf")}
        self.refunds.append({"paymentRef": paymentRef, "amount": amount, "reason": reason, **res})
        self.idem[k] = res
        return res

    def giu_tien(self, *, userId: str, refType: str, refId: str, amount: int, idempotencyKey: str) -> dict[str, str]:
        self._check()
        k = "hold:" + idempotencyKey
        if k in self.idem:
            return self.idem[k]
        held = sum(h["amount"] for h in self.holds.values() if h["userId"] == userId and h["status"] == "ACTIVE")
        if self._balance(userId) - held < amount:
            raise Be2Error(402, "INSUFFICIENT_FUNDS", "Số dư ví không đủ")
        ref = _id("hold")
        self.holds[ref] = {"userId": userId, "amount": amount, "status": "ACTIVE", "captured": 0}
        self.idem[k] = {"holdRef": ref}
        return self.idem[k]

    def tru_tien(self, hold_ref: str, amount: int, idempotency_key: str) -> None:
        self._check()
        if "cap:" + idempotency_key in self.idem:
            return
        h = self.holds.get(hold_ref)
        if not h or h["status"] != "ACTIVE":
            raise Be2Error(409, "HOLD_NOT_ACTIVE", "Khoản giữ không còn hiệu lực")
        if amount > h["amount"]:
            raise Be2Error(422, "CAPTURE_EXCEEDS_HOLD", "Số tiền trừ vượt số đã giữ")
        self.balances[h["userId"]] = self._balance(h["userId"]) - amount
        h["captured"] = amount
        h["status"] = "CAPTURED"
        self.idem["cap:" + idempotency_key] = True

    def nha_tien(self, hold_ref: str, idempotency_key: str) -> None:
        self._check()
        if "rel:" + idempotency_key in self.idem:
            return
        h = self.holds.get(hold_ref)
        if h and h["status"] == "ACTIVE":
            h["status"] = "RELEASED"
        self.idem["rel:" + idempotency_key] = True

    def thu_phat(self, *, userId: str, fineId: str, amount: int, idempotencyKey: str) -> dict[str, str]:
        self._check()
        k = "fine:" + idempotencyKey
        if k in self.idem:
            return self.idem[k]
        if self._balance(userId) < amount:
            raise Be2Error(402, "INSUFFICIENT_FUNDS", "Số dư ví không đủ")
        self.balances[userId] = self._balance(userId) - amount
        self.idem[k] = {"paymentRef": _id("le")}
        return self.idem[k]

    def tra_cuu_may_in(self, ma_qr: str) -> MayIn | None:
        self._check()
        m = MAY_IN_MAU.get(ma_qr)
        if not m:
            return None
        rest = {k: v for k, v in m.items() if k != "campusCode"}
        code = m["campusCode"]
        if code not in self.campus_ids:
            # Máy in mẫu gắn theo mã cơ sở; tra id thật trong DB (dev / test)
            from app.core.db import db

            r = db.one("SELECT id FROM campus WHERE code = :c", {"c": code})
            if r:
                self.campus_ids[code] = str(r["id"])
        return {**rest, "campusId": self.campus_ids.get(code, code)}  # type: ignore[typeddict-item]

    def gui_lenh_toi_may(
        self,
        *,
        printerId: str,
        jobId: str,
        jobCode: str,
        downloadUrl: str,
        sheets: int,
        options: dict[str, Any],
        idempotencyKey: str,
    ) -> dict[str, str]:
        self._check()
        if self.dispatch_fails:
            raise Be2Error(503, "AGENT_OFFLINE", "Agent của máy đang mất kết nối")
        k = "dispatch:" + idempotencyKey
        if k in self.idem:
            return self.idem[k]
        self.dispatched.append({"printerId": printerId, "jobId": jobId, "downloadUrl": downloadUrl})
        self.idem[k] = {"dispatchRef": _id("dsp")}
        return self.idem[k]

    def xuat_du_lieu(self, user_id: str) -> dict[str, Any]:
        self._check()
        return {
            "userId": user_id,
            "payments": [],
            "refunds": [],
            "priceSnapshots": [],
            "chatSessions": [],
            "supportTickets": [],
        }

    def an_danh(self, user_id: str, actor_id: str | None, reason: str) -> None:
        self._check()
        self.anonymized[user_id] = (actor_id, reason)

    def ghi_audit(
        self,
        *,
        actorId: str | None,
        action: str,
        targetType: str,
        targetId: str,
        before: Any = None,
        after: Any = None,
        ip: str | None = None,
    ) -> None:
        self._check()
        self.audits.append(
            {
                "actorId": actorId,
                "action": action,
                "targetType": targetType,
                "targetId": targetId,
                "before": before,
                "after": after,
                "ip": ip,
            }
        )
        log.debug("audit %s %s:%s", action, targetType, targetId)
