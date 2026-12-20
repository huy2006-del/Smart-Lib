import json
from pathlib import Path

from app.core.openapi import KET_QUA
from app.main import tao_app


def test_openapi_va_header_bat_buoc():
    app = tao_app(chay_lich=False)
    doc = app.openapi()
    assert app.openapi() is doc
    assert doc == json.loads((Path(__file__).parents[2] / "openapi.json").read_text(encoding="utf-8"))
    assert set(KET_QUA) == {op["operationId"] for item in doc["paths"].values() for op in item.values()}
    required = []
    for path, item in doc["paths"].items():
        for op in item.values():
            responses = op["responses"]
            assert responses.get("422", {}).get("description") != "Validation Error"
            for param in op.get("parameters", []):
                if param["in"] == "header":
                    assert param["required"] and param["schema"]["type"] == "string"
                    required.append((path, param["name"].lower()))
    assert sum(name == "idempotency-key" for _, name in required) == 5
    assert sum(name == "x-service-token" for _, name in required) == 8
    login = doc["paths"]["/auth/google"]["post"]["responses"]
    assert "BAD_REQUEST" in login["400"]["description"]
    assert login["200"]["content"]["application/json"]["schema"]["$ref"].endswith("/Phien")
    assert "token_version" not in doc["components"]["schemas"]["TaiKhoan"]["properties"]
