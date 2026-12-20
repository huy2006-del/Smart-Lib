import secrets

import pytest
from pydantic import ValidationError

from app.core.config import Settings


@pytest.mark.parametrize("env", ["production", "prod"])
def test_bi_mat(env):
    values = {name: secrets.token_hex(32) for name in ("JWT_SECRET", "MFA_ENC_KEY", "SERVICE_TOKEN")}
    Settings(ENVIRONMENT=env, **values)
    for name in values:
        for bad in ["", "short", "dev-secret-chi-dung-khi-dev-doi-khi-chay-that"]:
            with pytest.raises(ValidationError) as err:
                Settings(ENVIRONMENT=env, **(values | {name: bad}))
            assert name in str(err.value)
            assert all(v not in str(err.value) for v in values.values())


def test_ttl_cu_va_moi(monkeypatch):
    monkeypatch.delenv("STAFF_REFRESH_TOKEN_TTL", raising=False)
    monkeypatch.setenv("STAFF_REFRESH_TOKEN_TTL_HOURS", "6")
    with pytest.warns(FutureWarning, match="deprecated"):
        assert Settings().STAFF_REFRESH_TOKEN_TTL == 6
    monkeypatch.setenv("STAFF_REFRESH_TOKEN_TTL", "8")
    with pytest.warns(FutureWarning, match="deprecated"):
        assert Settings().STAFF_REFRESH_TOKEN_TTL == 8
    monkeypatch.delenv("STAFF_REFRESH_TOKEN_TTL_HOURS")
    monkeypatch.setenv("STAFF_REFRESH_TOKEN_TTL", "24")
    assert Settings().STAFF_REFRESH_TOKEN_TTL == 12
