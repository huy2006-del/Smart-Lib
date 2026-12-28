# BE 1 – Thư viện lõi và In ấn (FastAPI). Dựa theo mẫu full-stack-fastapi-template, dùng uv để cài đúng phiên bản khóa trong uv.lock.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

# curl cho healthcheck; libreoffice-writer chuyển Word → PDF; font để giữ bố cục giống Word
RUN apt-get update && apt-get install -y --no-install-recommends curl libreoffice-writer \
    fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea && rm -rf /var/lib/apt/lists/*
ENV SOFFICE_BIN=soffice

# uv cài từ PyPI (cùng phiên bản cho mọi máy)
RUN pip install --no-cache-dir uv==0.9.26

WORKDIR /app

# Cài thư viện trước (lớp cache riêng), code sau
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --frozen --no-install-project --no-dev

COPY pyproject.toml uv.lock alembic.ini ./
COPY scripts ./scripts
COPY app ./app

RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --retries=5 CMD curl -fs http://localhost:8000/health || exit 1
CMD ["fastapi", "run", "app/main.py", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers"]
