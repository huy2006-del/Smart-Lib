"""Lỗi nghiệp vụ. Mọi lỗi trả dạng {code, message, details}; `code` cố định để FE hiện đúng thông báo."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("loi")


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def khong_tim_thay(what: str) -> AppError:
    return AppError(404, "NOT_FOUND", f"Không tìm thấy {what}")


def khong_co_quyen(msg: str = "Bạn không có quyền thực hiện thao tác này") -> AppError:
    return AppError(403, "FORBIDDEN", msg)


def xung_dot(code: str, msg: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(409, code, msg, details)


def khong_hop_le(code: str, msg: str, details: dict[str, Any] | None = None) -> AppError:
    return AppError(422, code, msg, details)


_HTTP_CODE = {400: "BAD_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}


def _body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    b: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        b["details"] = jsonable_encoder(details)
    return b


def gan_xu_ly_loi(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, e: AppError) -> JSONResponse:
        return JSONResponse(_body(e.code, e.message, e.details), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
        errs = [{"loc": list(x.get("loc", [])), "msg": x.get("msg")} for x in e.errors()]
        return JSONResponse(_body("BAD_REQUEST", "Dữ liệu gửi lên không hợp lệ", {"errors": errs}), status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(_body(_HTTP_CODE.get(e.status_code, "ERROR"), str(e.detail)), status_code=e.status_code)

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, e: IntegrityError) -> JSONResponse:
        # Vi phạm ràng buộc duy nhất / loại trừ → 409 thay vì 500
        diag = getattr(getattr(e, "orig", None), "diag", None)
        sqlstate = getattr(getattr(e, "orig", None), "sqlstate", None)
        if sqlstate in ("23505", "23P01"):
            return JSONResponse(
                _body(
                    "CONFLICT", "Dữ liệu bị trùng hoặc xung đột", {"constraint": getattr(diag, "constraint_name", None)}
                ),
                status_code=409,
            )
        log.exception("Lỗi ràng buộc DB")
        return JSONResponse(_body("INTERNAL", "Lỗi hệ thống, vui lòng thử lại sau"), status_code=500)

    @app.exception_handler(Exception)
    async def _other(_: Request, e: Exception) -> JSONResponse:
        log.exception("Lỗi không lường trước", exc_info=e)
        return JSONResponse(_body("INTERNAL", "Lỗi hệ thống, vui lòng thử lại sau"), status_code=500)
