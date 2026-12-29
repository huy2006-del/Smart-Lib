import httpx
import pytest

from app.chung.be2.client import Be2Error
from app.chung.be2.http import Be2Http


@pytest.mark.parametrize("status", [200, 502])
def test_be2_html(monkeypatch, status):
    monkeypatch.setattr(httpx, "request", lambda *args, **kwargs: httpx.Response(status, text="<html>Gateway</html>"))
    with pytest.raises(Be2Error) as err:
        Be2Http("http://be2", "service").xuat_du_lieu("test")
    assert err.value.status == 502


@pytest.mark.parametrize("data", [{"userId": "test"}, {"userId": "other", "payments": []}])
def test_export_thieu_du_lieu(monkeypatch, data):
    monkeypatch.setattr(httpx, "request", lambda *args, **kwargs: httpx.Response(200, json=data))
    with pytest.raises(Be2Error):
        Be2Http("http://be2", "service").xuat_du_lieu("test")
