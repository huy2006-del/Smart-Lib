# BE 2 – Ví, Thanh toán, Máy in, Phê duyệt, Audit & Trợ lý AI (Python 3.13 + FastAPI + uv, đồng bộ 100% với BE 1).
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir uv==0.9.26

WORKDIR /app

COPY pyproject.toml alembic.ini ./
COPY scripts ./scripts
COPY app ./app

RUN sed -i 's/\r$//' scripts/*.sh && chmod +x scripts/*.sh
RUN uv sync --no-dev

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --retries=5 CMD curl -fs http://localhost:8000/health || exit 1
CMD ["fastapi", "run", "app/main.py", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers"]
