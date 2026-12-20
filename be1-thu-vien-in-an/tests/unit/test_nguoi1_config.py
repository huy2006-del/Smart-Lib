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
