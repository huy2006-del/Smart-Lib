"""TOTP theo RFC 6238 (HMAC-SHA1, 30 giây, 6 số), dùng được với Google / Microsoft Authenticator.
Bí mật lưu DB được mã hóa AES-256-GCM."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import os
import re
import struct
import time
from urllib.parse import quote

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def base32_ma(buf: bytes) -> str:
    return base64.b32encode(buf).decode().rstrip("=")


def base32_giai(s: str) -> bytes:
    clean = re.sub(r"\s", "", s).rstrip("=").upper()
    try:
        return base64.b32decode(clean + "=" * (-len(clean) % 8))
    except binascii.Error:
        raise ValueError("Chuỗi base32 không hợp lệ")


def tao_bi_mat() -> str:
    return base32_ma(os.urandom(20))


def ma_tai_buoc(secret_b32: str, step: int, digits: int = 6) -> str:
    h = hmac.new(base32_giai(secret_b32), struct.pack(">Q", step), hashlib.sha1).digest()
    off = h[-1] & 0xF
    bin_ = ((h[off] & 0x7F) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]
    return str(bin_ % 10**digits).zfill(digits)


def buoc_hien_tai(now: float | None = None) -> int:
    return int((time.time() if now is None else now) // 30)


def kiem_tra_ma(secret_b32: str, code: str, last_step: int, now: float | None = None) -> int | None:
    """Cho lệch ±1 bước (đồng hồ điện thoại lệch). Trả bước khớp để chặn dùng lại mã cũ;
    None nếu sai hoặc bước khớp không mới hơn last_step."""
    if not re.fullmatch(r"\d{6}", code or ""):
        return None
    s = buoc_hien_tai(now)
    for st in (s, s - 1, s + 1):
        if st > last_step and hmac.compare_digest(ma_tai_buoc(secret_b32, st), code):
            return st
    return None


def otpauth_url(issuer: str, account: str, secret_b32: str) -> str:
    label = quote(f"{issuer}:{account}", safe="")
    return (
        f"otpauth://totp/{label}?secret={secret_b32}&issuer={quote(issuer, safe='')}&algorithm=SHA1&digits=6&period=30"
    )


def khoa_ma_hoa(raw: str) -> bytes:
    """Khóa AES-256: hex 64 ký tự, base64 32 byte, hoặc SHA-256 của chuỗi bất kỳ (dev)."""
    if re.fullmatch(r"[0-9a-fA-F]{64}", raw):
        return bytes.fromhex(raw)
    try:
        b = base64.b64decode(raw, validate=True)
        if len(b) == 32:
            return b
    except binascii.Error:
        pass
    return hashlib.sha256(raw.encode()).digest()


def ma_hoa(key: bytes, plain: str) -> str:
    iv = os.urandom(12)
    ct = AESGCM(key).encrypt(iv, plain.encode(), None)
    enc, tag = ct[:-16], ct[-16:]
    b = base64.b64encode
    return ".".join(["v1", b(iv).decode(), b(tag).decode(), b(enc).decode()])


def giai_ma(key: bytes, s: str) -> str:
    v, iv, tag, data = s.split(".")
    if v != "v1":
        raise ValueError("Sai định dạng")
    d = base64.b64decode
    return AESGCM(key).decrypt(d(iv), d(data) + d(tag), None).decode()
