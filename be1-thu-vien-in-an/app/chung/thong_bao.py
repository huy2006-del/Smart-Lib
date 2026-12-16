"""Thông báo đẩy (FCM / APNs). Nội dung chung, không chứa dữ liệu nhạy cảm (BRD 10.1), ví dụ không ghi tên sách.
Bản hiện tại chỉ ghi log; team gắn FCM sau."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

log = logging.getLogger("thong_bao")


@dataclass
class ThongBaoDay:
    user_id: str
    kind: str
    title: str
    body: str
    data: dict[str, str] = field(default_factory=dict)


class DichVuThongBao:
    def __init__(self) -> None:
        self.da_gui: list[ThongBaoDay] = []

    def gui(self, tb: ThongBaoDay) -> None:
        self.da_gui.append(tb)
        if len(self.da_gui) > 1000:
            self.da_gui.pop(0)
        log.info("[%s] → %s: %s", tb.kind, tb.user_id, tb.title)
