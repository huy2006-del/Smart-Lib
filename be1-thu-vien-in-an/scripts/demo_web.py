"""Chạy Smart-Lib cục bộ bằng DB demo riêng. Dừng hai web và API bằng Ctrl+C."""

import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[2]
DB = "smartlib-web-demo"
PORT = 55438


def database() -> str:
    # Dùng cùng mật khẩu qua các lần khởi động. File .env đã được Git bỏ qua.
    config = ROOT / "be1-thu-vien-in-an" / ".demo" / ".env"
    config.parent.mkdir(exist_ok=True)
    if not config.exists():
        with config.open("x", encoding="ascii") as out:
            for key in ("POSTGRES_PASSWORD", "JWT_SECRET", "MFA_ENC_KEY", "SERVICE_TOKEN"):
                print(f"{key}={secrets.token_hex(32)}", file=out)
    for line in config.read_text(encoding="ascii").splitlines():
        key, value = line.split("=", 1)
        os.environ[key] = value

    names = subprocess.check_output(["docker", "ps", "-a", "--format", "{{.Names}}"], text=True).splitlines()
    if DB in names:
        subprocess.run(["docker", "start", DB], check=True)
    else:
        subprocess.run(
            [
                "docker",
                "run",
                "-d",
                "--name",
                DB,
                "-p",
                f"127.0.0.1:{PORT}:5432",
                "-e",
                "POSTGRES_PASSWORD",
                "-e",
                "POSTGRES_DB=demo1",
                "-v",
                f"{DB}-data:/var/lib/postgresql/data",
                "postgres:16",
            ],
            check=True,
        )
    url = f"postgresql://postgres:{os.environ['POSTGRES_PASSWORD']}@127.0.0.1:{PORT}/demo"
    for attempt in range(60):
        try:
            with psycopg.connect(url + "1", autocommit=True, connect_timeout=2) as conn:
                if not conn.execute("SELECT 1 FROM pg_database WHERE datname='demo2'").fetchone():
                    conn.execute("CREATE DATABASE demo2")
                return url.replace("postgresql:", "postgresql+psycopg:")
        except psycopg.OperationalError:
            if attempt == 59:
                raise
            time.sleep(1)
    raise RuntimeError("PostgreSQL chưa sẵn sàng")


def main() -> None:
    for web in ("fe3-web-quan-tri", "fe4-web-ban-doc"):
        if not (ROOT / web / "node_modules/vite/bin/vite.js").exists():
            sys.exit(f"Chạy npm ci trong {web} trước.")
    frontend = dict(os.environ, BE1_URL="http://127.0.0.1:18301", VITE_TEST_PAYMENT="false")
    url = database()
    env = dict(
        os.environ,
        ENVIRONMENT="dev",
        AUTH_DEV_LOGIN="true",
        ALLOW_ANY_NETWORK_IN_DEV="true",
        BE2_MODE="http",
        BE2_BASE_URL="http://127.0.0.1:18302",
        BE1_BASE_URL=frontend["BE1_URL"],
        SCHEDULER_ENABLED="true",
        STORAGE_MODE="memory",
        ILS_MODE="NONE",
        PUSH_MODE="fake",
        PUBLIC_BASE_URL="http://localhost:5174/api",
        NO_PROXY="localhost,127.0.0.1",
        PYTHONUTF8="1",
    )
    processes = []
    try:
        for i, folder in [(2, "be2-vi-thanh-toan-ai"), (1, "be1-thu-vien-in-an")]:
            backend = dict(env, DATABASE_URL=url + str(i))
            python = [sys.executable, "-B", "-m"]
            for args in (["alembic", "upgrade", "head"], ["app.seed"]):
                subprocess.run(python + args, cwd=ROOT / folder, env=backend, check=True)
            processes.append(
                subprocess.Popen(
                    python + ["uvicorn", "app.main:app", "--port", str(18300 + i)], cwd=ROOT / folder, env=backend
                )
            )
        for web in ("fe3-web-quan-tri", "fe4-web-ban-doc"):
            processes.append(
                subprocess.Popen(
                    ["node", "node_modules/vite/bin/vite.js", "--strictPort"], cwd=ROOT / web, env=frontend
                )
            )
        while all(p.poll() is None for p in processes):
            time.sleep(1)
        sys.exit("Một dịch vụ đã dừng. Kiểm tra cổng và log phía trên.")
    except KeyboardInterrupt:
        pass
    finally:
        for p in processes:
            if p.poll() is None:
                p.terminate()
        for p in processes:
            p.wait()


if __name__ == "__main__":
    main()
