"""Khởi động BE 1. Chạy dev: `fastapi dev app/main.py`; tài liệu API ở /docs."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.routing import APIRoute

from app.chung.phu_thuoc import ctx
from app.core.config import settings
from app.core.db import db
from app.core.loi import gan_xu_ly_loi
from app.core.openapi import gan_openapi
from app.core.thoi_gian import bay_gio
from app.dinh_danh.api.routes import quan_tri as dinh_danh_qt
from app.dinh_danh.api.routes import router as dinh_danh
from app.in_an.api import routes as in_an
from app.may_in_su_co.api import routes as may_in
from app.thu_vien.api import routes as thu_vien

logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")


def _ten_operation(route: APIRoute) -> str:
    # operationId gọn để FE sinh client (vd: dinh_danh-me)
    return f"{route.tags[0].split(' ')[0] if route.tags else 'api'}-{route.name}"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    from app.lich import bat_lich, tat_lich

    bat_lich()
    yield
    tat_lich()


def tao_app(chay_lich: bool = True) -> FastAPI:
    app = FastAPI(
        title="Smart-Lib BE 1 – Thư viện lõi và In ấn",
        description="API cho FE Android, iOS, Web quản trị và BE 2. Lỗi trả dạng { code, message, details }.",
        version="0.2.0",
        root_path=settings.ROOT_PATH,
        generate_unique_id_function=_ten_operation,
        lifespan=lifespan if chay_lich else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Idempotent-Replayed"],
    )
    gan_xu_ly_loi(app)

    for r in (
        dinh_danh,
        dinh_danh_qt,
        thu_vien.router,
        thu_vien.quan_tri,
        thu_vien.noi_bo,
        in_an.router,
        in_an.quan_tri,
        in_an.noi_bo,
        may_in.router,
        may_in.quan_tri,
        may_in.noi_bo,
    ):
        app.include_router(r)

    @app.get("/health", tags=["Hệ thống"])
    def health() -> dict[str, Any]:
        db.one("SELECT 1")
        return {"status": "ok", "service": "be1", "time": bay_gio()}

    if settings.STORAGE_MODE == "memory":
        # Giả lập URL tải lên / tải về của S3 cho dev
        @app.put("/dev-storage/{key:path}", include_in_schema=False)
        async def dev_put(key: str, req: Request) -> dict[str, bool]:
            ctx.kho.ghi(key, await req.body(), req.headers.get("content-type", "application/octet-stream"))
            return {"ok": True}

        @app.get("/dev-storage/{key:path}", include_in_schema=False)
        def dev_get(key: str) -> Response:
            data = ctx.kho.doc(key)
            if data is None:
                return Response(status_code=404)
            return Response(data, media_type="application/octet-stream")

    gan_openapi(app)
    return app


app = tao_app()
