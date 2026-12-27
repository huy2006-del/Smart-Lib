"""Registry móc callback khi đề xuất phê duyệt (UC-43 / SQ-07) được APPROVED.

TV2/TV3/TV4 đăng ký handler tại đây để thực thi nghiệp vụ tự động mà không sửa file của TV1:
    register_approval_handler("REFUND_OVER_LIMIT", my_handler)
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

ApprovalHandler = Callable[[dict[str, Any], str, str | None], Any]
_HANDLERS: dict[str, ApprovalHandler] = {}


def register_approval_handler(action_type: str, handler: ApprovalHandler) -> None:
    _HANDLERS[action_type] = handler


def get_approval_handler(action_type: str) -> ApprovalHandler | None:
    return _HANDLERS.get(action_type)


def clear_approval_handlers() -> None:
    _HANDLERS.clear()
