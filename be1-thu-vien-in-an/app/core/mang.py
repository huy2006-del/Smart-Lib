"""Mạng thư viện theo từng cơ sở.

Mỗi cơ sở có một dải IP Wi-Fi thư viện riêng (campus.self_service_networks).
- Tự mượn, tự trả, nhả lệnh in chỉ nhận từ mạng thư viện (chặn quét mã vạch trên ảnh chụp, quét QR máy in từ xa).
- App không cần chọn cơ sở: BE 1 nhận ra cơ sở từ IP và tự điền (BRD mục 4.2).
Cơ sở có danh sách rỗng mặc định từ chối truy cập.
"""

from __future__ import annotations

import ipaddress
from typing import Any

from app.core.config import settings
from app.core.db import Db
from app.core.loi import AppError


def chuan_ip(ip: str | None) -> str:
    try:
        a = ipaddress.ip_address(ip or "")
    except ValueError:
        return ""
    return str(a.ipv4_mapped if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped else a)


def _mang(cidr: str) -> ipaddress.IPv4Network | ipaddress.IPv6Network:
    net = ipaddress.ip_network(cidr, strict=False)
    if isinstance(net, ipaddress.IPv6Network) and net.prefixlen >= 96 and net.network_address.ipv4_mapped:
        return ipaddress.IPv4Network((net.network_address.ipv4_mapped, net.prefixlen - 96))
    return net


def ip_trong_cidr(ip: str, cidr: str) -> bool:
    try:
        return ipaddress.ip_address(chuan_ip(ip)) in _mang(cidr)
    except ValueError:
        return False


def _cho_mang_rong() -> bool:
    return settings.ENVIRONMENT in {"dev", "test"} and settings.ALLOW_ANY_NETWORK_IN_DEV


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
    if not nets and _cho_mang_rong():
        return
    if not any(ip_trong_cidr(chuan_ip(ip), n) for n in nets):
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
    if not _cho_mang_rong() or (n and n["n"] > 0):
        raise AppError(403, "OUTSIDE_LIBRARY_NETWORK", "Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này")
    raise AppError(400, "CAMPUS_REQUIRED", "Chưa cấu hình Wi-Fi thư viện, hãy chọn cơ sở")


def kiem_tra_danh_sach_cidr(cidrs: list[str], cac_co_so_khac: list[dict[str, Any]]) -> None:
    """CIDR hợp lệ (IPv4, IPv6) và không trùng dải của cơ sở khác. `cac_co_so_khac`: [{code, nets}]."""
    for c in cidrs:
        try:
            _mang(c)
        except ValueError:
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
