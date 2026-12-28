"""Kịch bản chạy demo tự động toàn bộ API BE 2 Tuần 1 (16 bước, không lỗi, không tạo file rác).

Chạy khi BE 2 đang mở ở http://localhost:3002 (hoặc truyền BE2_DEMO_URL):
    uv run python scripts/demo_api.py
"""

from __future__ import annotations

import json
import os
import sys
import time
import uuid

import httpx
import jwt

BASE_URL = os.environ.get("BE2_DEMO_URL", "http://127.0.0.1:3002").rstrip("/")
JWT_SECRET = os.environ.get("JWT_SECRET", "doi-chuoi-bi-mat-jwt-dai-it-nhat-32-ky-tu")
SERVICE_TOKEN = os.environ.get("SERVICE_TOKEN", "doi-token-noi-bo-be2-goi-be1")


def _sign(sub: str, role: str | None = None, *, mfa: bool = True, grp: str = "STAFF") -> str:
    now = int(time.time())
    payload: dict[str, object] = {"sub": sub, "grp": grp, "typ": "access", "iat": now, "exp": now + 3600}
    if role is not None:
        payload.update({"role": role, "cps": [], "nets": [], "mfa": mfa, "ver": 1, "staff_since": now})
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def _call(client: httpx.Client, title: str, method: str, path: str, expected: int, **kwargs: object) -> httpx.Response:
    r = client.request(method, path, **kwargs)  # type: ignore[arg-type]
    ok = "PASS" if r.status_code == expected else "FAIL"
    print(f"\n[{ok}] {title} -> HTTP {r.status_code} (kỳ vọng {expected})")
    try:
        print(json.dumps(r.json(), ensure_ascii=False, indent=2)[:500])
    except Exception:
        print(r.text[:300])
    if r.status_code != expected:
        sys.exit(1)
    return r


def main() -> None:
    lib_id = "11111111-1111-4111-8111-111111111111"
    adm_id = "22222222-2222-4222-8222-222222222222"
    stu_id = "33333333-3333-4333-8333-333333333333"

    tok_no_mfa = _sign(adm_id, "ADMIN", mfa=False)
    tok_admin = _sign(adm_id, "ADMIN", mfa=True)
    tok_lib = _sign(lib_id, "LIBRARIAN", mfa=True)
    tok_stu = _sign(stu_id, None, grp="STUDENT")

    svc_h = {"X-Service-Token": SERVICE_TOKEN}
    adm_h = {"Authorization": f"Bearer {tok_admin}"}
    lib_h = {"Authorization": f"Bearer {tok_lib}"}
    stu_h = {"Authorization": f"Bearer {tok_stu}"}

    with httpx.Client(base_url=BASE_URL, timeout=10.0) as c:
        _call(c, "1. Health Ready (PostgreSQL 18)", "GET", "/health/ready", 200)

        idem_audit = f"demo-outbox-{uuid.uuid4()}"
        audit_payload = {
            "actorId": lib_id,
            "action": "STAFF_LOGIN",
            "targetType": "USER",
            "targetId": lib_id,
            "ip": "127.0.0.1",
        }
        _call(
            c,
            "2a. BE 1 ghi Audit Log lần 1 (UC-48)",
            "POST",
            "/audit-logs",
            201,
            headers={**svc_h, "Idempotency-Key": idem_audit},
            json=audit_payload,
        )
        r_rep = _call(
            c,
            "2b. BE 1 gửi lặp cùng Idempotency-Key (chống trùng)",
            "POST",
            "/audit-logs",
            200,
            headers={**svc_h, "Idempotency-Key": idem_audit},
            json=audit_payload,
        )
        assert r_rep.headers.get("Idempotent-Replayed") == "true"

        _call(
            c,
            "3a. Chặn nhân sự chưa 2FA (401 MFA_REQUIRED)",
            "GET",
            "/audit-logs",
            401,
            headers={"Authorization": f"Bearer {tok_no_mfa}"},
        )
        _call(c, "3b. Admin đã 2FA xem nhật ký kiểm toán", "GET", "/audit-logs?pageSize=3", 200, headers=adm_h)

        r_lib = _call(
            c,
            "4a. Thủ thư tạo đề xuất hoàn tiền (UC-34)",
            "POST",
            "/approvals",
            201,
            headers=lib_h,
            json={
                "actionType": "REFUND_NO_ERROR_LOG",
                "targetRef": f"print_job:{uuid.uuid4()}",
                "reason": "Kẹt giấy 5 tờ không có log máy in",
                "amount": 25000,
            },
        )
        r_adm = _call(
            c,
            "4b. Admin tạo đề xuất để kiểm tra chặn tự duyệt",
            "POST",
            "/approvals",
            201,
            headers=adm_h,
            json={
                "actionType": "REFUND_OVER_LIMIT",
                "targetRef": f"print_job:{uuid.uuid4()}",
                "reason": "Kiểm tra chặn tự duyệt",
                "amount": 50000,
            },
        )
        _call(
            c,
            "4c. UC-43 Chặn tự duyệt (403 SELF_APPROVAL_FORBIDDEN)",
            "POST",
            f"/approvals/{r_adm.json()['id']}/decision",
            403,
            headers=adm_h,
            json={"decision": "APPROVED", "note": "Thử tự duyệt"},
        )
        _call(
            c,
            "4d. UC-43 Admin duyệt đề xuất của Thủ thư (200 APPROVED)",
            "POST",
            f"/approvals/{r_lib.json()['id']}/decision",
            200,
            headers=adm_h,
            json={"decision": "APPROVED", "note": "Đã xác minh, đồng ý hoàn"},
        )
        _call(
            c,
            "5. Cảnh báo bất thường UC-48 (bắt SELF_APPROVAL_ATTEMPT)",
            "GET",
            "/audit-logs/alerts",
            200,
            headers=adm_h,
        )

        _call(
            c,
            "6a. TV2 Báo giá lệnh in (POST /prices/quote)",
            "POST",
            "/prices/quote",
            200,
            headers=svc_h,
            json={
                "userId": stu_id,
                "userGroup": "STUDENT",
                "paperSize": "A4",
                "color": "BW",
                "duplex": False,
                "freeSheets": 3,
                "paidSheets": 7,
            },
        )
        r_pay = _call(
            c,
            "6b. TV2 Tạo phiếu thanh toán (POST /payments)",
            "POST",
            "/payments",
            201,
            headers={**svc_h, "Idempotency-Key": f"demo-pay-{uuid.uuid4()}"},
            json={
                "userId": stu_id,
                "refType": "PRINT_JOB",
                "refId": str(uuid.uuid4()),
                "amount": 3500,
                "description": "In 7 tờ A4 đen trắng",
            },
        )
        _call(
            c,
            "6c. TV3 Hoàn tiền nội bộ & ghi sổ cái (POST /payments/{ref}/refunds)",
            "POST",
            f"/payments/{r_pay.json()['paymentRef']}/refunds",
            201,
            headers={**svc_h, "Idempotency-Key": f"demo-ref-{uuid.uuid4()}"},
            json={"amount": 3500, "reason": "Kẹt giấy toàn bộ lệnh in"},
        )
        _call(
            c,
            "6d. CON-03 Khóa ví nội bộ ở chế độ pilot PER_JOB (403 WALLET_DISABLED)",
            "POST",
            "/wallet/holds",
            403,
            headers=svc_h,
        )
        r_prn = _call(
            c,
            "6e. TV4 Tra cứu máy in theo mã QR SLP1.CS1-T1-01",
            "GET",
            "/printers/by-qr/SLP1.CS1-T1-01",
            200,
            headers=svc_h,
        )
        _call(
            c,
            "6f. TV4 Đẩy lệnh in tới máy (POST /printers/{id}/jobs)",
            "POST",
            f"/printers/{r_prn.json()['printerId']}/jobs",
            201,
            headers={**svc_h, "Idempotency-Key": f"demo-dsp-{uuid.uuid4()}"},
            json={
                "jobId": str(uuid.uuid4()),
                "jobCode": "P-DEMO01",
                "downloadUrl": "http://be1:8000/dev-storage/demo.pdf",
                "sheets": 7,
                "options": {"paperSize": "A4", "color": "BW", "duplex": False},
            },
        )
        _call(
            c,
            "6g. TV5 Gửi câu hỏi tới Trợ lý AI",
            "POST",
            "/assistant/messages",
            201,
            headers=stu_h,
            json={"question": "Thư viện mở cửa mấy giờ và miễn phí bao nhiêu tờ in mỗi tháng?"},
        )
        _call(
            c,
            "7. Chạy tay JOB-06 ẩn danh & dọn dữ liệu quá hạn",
            "POST",
            "/internal/jobs/retention/run",
            200,
            headers=adm_h,
        )

    print("\n=== TẤT CẢ 16 BƯỚC DEMO API BE 2 (PYTHON) ĐỀU PASS 100%! ===")


if __name__ == "__main__":
    main()
