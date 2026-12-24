"""Bổ sung hợp đồng thực tế cho tài liệu FastAPI, không thay đổi router hay validation lúc chạy."""

from typing import Any

from fastapi import FastAPI
from pydantic import TypeAdapter

from app.core.phan_hoi import NGHIEP_VU
from app.dinh_danh.api.phan_hoi import PHAN_HOI, LoiAPI

KET_QUA = {**PHAN_HOI, **NGHIEP_VU}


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
        models = spec["components"]["schemas"]
        models["LoiAPI"] = LoiAPI.model_json_schema()
        for item in spec["paths"].values():
            for op in item.values():
                responses = op["responses"]
                validation = responses.get("422", {})
                if validation.get("description") == "Validation Error":
                    del responses["422"]
                    responses.setdefault("400", _loi("BAD_REQUEST – Dữ liệu gửi lên không hợp lệ"))
                op_id = op["operationId"]
                if op_id in {
                    "01-dong_y",
                    "01-dat_nhan_su",
                    "02-gia_han",
                    "02-dat",
                    "02-muon_quay",
                    "Nội-da_tra_phat",
                    "Nội-da_tra",
                    "Nội-hoan",
                    "03-hoan_tu_web",
                    "03-khoi_tao_tep",
                    "03-gop_anh",
                    "03-nhap_google_drive",
                    "03-bao_gia",
                    "04-bat",
                }:
                    responses["422"] = _loi("Lỗi nghiệp vụ")
                success = next(r for code, r in responses.items() if code.startswith("2"))
                for p in op.get("parameters", []):
                    name = p["name"].lower()
                    if p["in"] != "header" or name not in {"idempotency-key", "x-service-token"}:
                        continue
                    p["required"] = True
                    schema = p["schema"]
                    schema.pop("anyOf", None)
                    schema.update(type="string", minLength=1)
                    if name == "idempotency-key":
                        schema["maxLength"] = 100
                        success.setdefault("headers", {})["Idempotent-Replayed"] = {
                            "description": "true nếu trả lại kết quả đã lưu",
                            "schema": {"type": "string"},
                        }
                        responses["422"] = _loi("IDEMPOTENCY_KEY_REUSED hoặc lỗi nghiệp vụ")
                    else:
                        responses.setdefault("401", _loi("UNAUTHORIZED – Sai token dịch vụ"))
                if op_id in KET_QUA:
                    adapter: TypeAdapter[Any] = TypeAdapter(KET_QUA[op_id])
                    schema = adapter.json_schema(mode="serialization", ref_template="#/components/schemas/{model}")
                    models.update(schema.pop("$defs", {}))
                    if "title" in schema:
                        name = schema["title"]
                        models[name] = schema
                        schema = {"$ref": f"#/components/schemas/{name}"}
                    success["content"]["application/json"]["schema"] = schema
        return spec

    app.openapi = custom  # type: ignore[method-assign]
