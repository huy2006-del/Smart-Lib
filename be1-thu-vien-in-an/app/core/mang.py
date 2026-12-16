"""Mạng thư viện theo từng cơ sở.

Mỗi cơ sở có một dải IP Wi-Fi thư viện riêng (campus.self_service_networks).
- Tự mượn, tự trả, nhả lệnh in chỉ nhận từ mạng thư viện (chặn quét mã vạch trên ảnh chụp, quét QR máy in từ xa).
- App không cần chọn cơ sở: BE 1 nhận ra cơ sở từ IP và tự điền (BRD mục 4.2).
Cơ sở có danh sách rỗng = chưa giới hạn (dùng khi dev).
"""

from __future__ import annotations

import ipaddress
import re
from typing import Any

from app.core.db import Db
from app.core.loi import AppError


def chuan_ip(ip: str | None) -> str:
    return (ip or "").removeprefix("::ffff:")


def ip_trong_cidr(ip: str, cidr: str) -> bool:
    """IPv4 có nằm trong CIDR không. IPv6 / sai định dạng → False."""
    try:
        a = ipaddress.IPv4Address(chuan_ip(ip))
        n = ipaddress.IPv4Network(cidr, strict=False)
    except ValueError:
        return False
    return a in n


def tim_co_so_theo_ip(db: Db, ip: str) -> dict[str, Any] | None:
    rows = db.many(
        "SELECT id, code, name, self_service_networks FROM campus "
        "WHERE jsonb_array_length(self_service_networks) > 0 ORDER BY code"
    )
    a = chuan_ip(ip)
    for c in rows:
        if any(ip_trong_cidr(a, n) for n in c["self_service_networks"]):
            return {"id": c["id"], "code": c["code"], "name": c["name"]}
    return None


def kiem_tra_mang_thu_vien(db: Db, campus_id: Any, ip: str) -> None:
    c = db.one("SELECT self_service_networks FROM campus WHERE id = :id", {"id": campus_id})
    if not c:
        raise AppError(404, "NOT_FOUND", "Không tìm thấy cơ sở")
    nets = c["self_service_networks"] or []
    if nets and not any(ip_trong_cidr(chuan_ip(ip), n) for n in nets):
        raise AppError(403, "OUTSIDE_LIBRARY_NETWORK", "Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này")


def xac_dinh_co_so(db: Db, ip: str, campus_id: Any | None = None) -> Any:
    """Cơ sở cho thao tác tự phục vụ.

    1. IP thuộc dải Wi-Fi của cơ sở nào thì lấy cơ sở đó (bỏ qua campus_id app gửi lên).
    2. Không khớp: nếu app gửi campus_id và cơ sở đó chưa cấu hình dải (dev) thì dùng nó.
    3. Còn lại: 403 OUTSIDE_LIBRARY_NETWORK, hoặc 400 CAMPUS_REQUIRED khi chưa cơ sở nào cấu hình dải.
    """
    hit = tim_co_so_theo_ip(db, ip)
    if hit:
        return hit["id"]
    if campus_id:
        kiem_tra_mang_thu_vien(db, campus_id, ip)
        return campus_id
    n = db.one("SELECT count(*) AS n FROM campus WHERE jsonb_array_length(self_service_networks) > 0")
    if n and n["n"] > 0:
        raise AppError(403, "OUTSIDE_LIBRARY_NETWORK", "Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này")
    raise AppError(400, "CAMPUS_REQUIRED", "Chưa cấu hình Wi-Fi thư viện, hãy chọn cơ sở")


_RE_CIDR = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(/(\d|[12]\d|3[0-2]))?$")


def kiem_tra_danh_sach_cidr(cidrs: list[str], cac_co_so_khac: list[dict[str, Any]]) -> None:
    """CIDR hợp lệ (IPv4) và không trùng dải của cơ sở khác. `cac_co_so_khac`: [{code, nets}]."""
    for c in cidrs:
        m = _RE_CIDR.match(c)
        if not m or any(int(x) > 255 for x in m.groups()[:4]):
            raise AppError(400, "INVALID_CIDR", f"Dải IP không hợp lệ: {c}", {"cidr": c})

    def dau(x: str) -> str:
        return x.split("/")[0]

    for c in cidrs:
        for k in cac_co_so_khac:
            for n in k["nets"]:
                if ip_trong_cidr(dau(c), n) or ip_trong_cidr(dau(n), c):
                    raise AppError(
                        409,
                        "NETWORK_OVERLAP",
                        f"Dải {c} trùng với dải {n} của cơ sở {k['code']}",
                        {"cidr": c, "campus": k["code"]},
                    )
