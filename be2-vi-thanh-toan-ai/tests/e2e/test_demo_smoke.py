import os
import pytest
from fastapi.testclient import TestClient

from app.main import app


def _auth_headers(role: str = "READER") -> dict[str, str]:
    token = os.getenv("DEMO_BEARER_TOKEN", "").strip()
    if token:
        return {"Authorization": f"Bearer {token}"}
    return {"X-Demo-Role": role}


@pytest.mark.db
def test_be2_demo_smoke():
    reader_headers = _auth_headers("READER")
    staff_headers = _auth_headers("ADMIN")

    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/assistant/documents", headers=reader_headers).status_code in (200, 401, 403)
        assert client.get("/support-tickets", headers=reader_headers).status_code in (200, 401, 403)
