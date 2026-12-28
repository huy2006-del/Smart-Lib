"""Xử lý địa chỉ IP và CIDR (khớp chuẩn BE 1 để kiểm tra mạng nhân sự)."""

from __future__ import annotations

import ipaddress


def chuan_ip(ip: str | None) -> str:
    try:
        addr = ipaddress.ip_address(ip or "")
    except ValueError:
        return ""
    return str(addr.ipv4_mapped if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped else addr)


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
