"""Khởi động BE 2 (FastAPI + SQLModel + PostgreSQL 18). Chạy dev: `uv run fastapi dev app/main.py --port 3002`."""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.routing import APIRoute

from app.bang_gia_so_cai.api import bang_gia_routes, vi_so_cai_routes
from app.cong_thanh_toan.api import hoan_tien_routes, thanh_toan_routes
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, gan_xu_ly_loi
from app.core.openapi import gan_openapi
from app.core.thoi_gian import bay_gio
from app.ho_tro_van_hanh.api import (
    audit_routes,
    ho_tro_routes,
    may_in_routes,
    phe_duyet_routes,
    van_hanh_routes,
)
from app.tro_ly_ai.api import routes as tro_ly_ai_routes

logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")


def _ten_operation(route: APIRoute) -> str:
    prefix = route.tags[0].split(" ")[0] if route.tags else "be2"
    return f"{prefix}-{route.name}"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    from app.lich import bat_lich, tat_lich

    bat_lich()
    yield
    tat_lich()


def tao_app(chay_lich: bool = True) -> FastAPI:
    app = FastAPI(
        title="Smart-Lib BE 2 – Ví, Thanh toán, Máy in, Phê duyệt, Audit & Trợ lý AI",
        description=(
            "API BE 2 viết bằng Python 3.13 + FastAPI đồng bộ 100% với BE 1. "
            "Lỗi luôn trả dạng { code, message, details, requestId }."
        ),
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
        expose_headers=["Idempotent-Replayed", "X-Request-Id"],
    )

    @app.middleware("http")
    async def gan_request_id(req: Request, call_next: Callable[..., Any]) -> Response:
        rid = req.headers.get("x-request-id") or str(uuid.uuid4())
        req.state.request_id = rid
        res: Response = await call_next(req)
        res.headers["X-Request-Id"] = rid
        return res

    gan_xu_ly_loi(app)

    for r in (
        audit_routes.router,
        phe_duyet_routes.router,
        van_hanh_routes.router,
        bang_gia_routes.router,
        vi_so_cai_routes.router,
        thanh_toan_routes.router,
        hoan_tien_routes.router,
        may_in_routes.router,
        ho_tro_routes.router,
        tro_ly_ai_routes.router,
    ):
        app.include_router(r)

    @app.get("/health", tags=["Hệ thống"], summary="Kiểm tra tiến trình BE 2 đang sống")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "be2",
            "paymentMode": settings.PAYMENT_MODE,
            "time": bay_gio(),
        }

    @app.get("/health/ready", tags=["Hệ thống"], summary="Kiểm tra kết nối sống tới PostgreSQL 18")
    def health_ready() -> dict[str, Any]:
        t0 = time.perf_counter()
        try:
            db.one("SELECT 1")
        except Exception as exc:
            raise AppError(503, "DB_UNAVAILABLE", "PostgreSQL BE 2 chưa sẵn sàng", {"error": type(exc).__name__})
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "status": "ready",
            "service": "be2",
            "db": {"ok": True, "latencyMs": latency_ms},
            "time": bay_gio(),
        }

    gan_openapi(app)
    return app


app = tao_app()
