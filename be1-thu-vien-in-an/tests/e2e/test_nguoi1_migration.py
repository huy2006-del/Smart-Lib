import pytest
from alembic import command
from alembic.config import Config

from app.core.db import db
from tests.e2e.ho_tro import GOC, lam_sach_db


@pytest.mark.db
def test_nang_cap_khong_mo_khoa_du_lieu_cu():
    lam_sach_db()
    cfg = Config(str(GOC / "alembic.ini"))
    cfg.set_main_option("script_location", str(GOC / "app" / "alembic"))
    command.downgrade(cfg, "0002_hoan_tien_tu_web")
    db.exec("UPDATE app_user SET status='LOCKED' WHERE student_code='22510423'")
    command.upgrade(cfg, "head")
    assert db.one("SELECT manually_locked FROM app_user WHERE student_code='22510423'") == {"manually_locked": True}
    assert not db.one("SELECT id FROM app_user WHERE status='ACTIVE' AND manually_locked")
