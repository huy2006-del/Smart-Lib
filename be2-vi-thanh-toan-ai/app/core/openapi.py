"""Tinh chỉnh OpenAPI 3.0.3 của BE 2 đồng bộ với chuẩn lỗi { code, message, details } của BE 1."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel


class LoiAPI(BaseModel):
    code: str
    message: str
    details: dict[str, Any] | None = None
    requestId: str | None = None


def _loi(description: str) -> dict[str, Any]:
    return {
        "description": description,
        "content": {"application/json": {"schema": {"$ref": "#/components/schemas/LoiAPI"}}},
    }


def gan_openapi(app: FastAPI) -> None:
    original = app.openapi

    def custom() -> dict[str, Any]:
        if app.openapi_schema is not None:
            return app.openapi_schema
        spec = original()
        models = spec.setdefault("components", {}).setdefault("schemas", {})
        models["LoiAPI"] = LoiAPI.model_json_schema()
        for item in spec.get("paths", {}).values():
            for op in item.values():
                responses = op.get("responses", {})
                validation = responses.get("422", {})
                if validation.get("description") == "Validation Error":
                    del responses["422"]
                    responses.setdefault("400", _loi("BAD_REQUEST – Dữ liệu gửi lên không hợp lệ"))
        app.openapi_schema = spec
        return spec

    app.openapi = custom  # type: ignore[method-assign]
