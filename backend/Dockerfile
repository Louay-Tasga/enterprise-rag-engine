FROM python:3.12-slim
WORKDIR /srv/backend
RUN pip install --no-cache-dir uv==0.12.20
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY rag ./rag
COPY migrations ./migrations
COPY alembic.ini ./
RUN useradd --uid 10001 --create-home meridian && mkdir -p /srv/data && chown -R meridian:meridian /srv
USER meridian
ENV PATH="/srv/backend/.venv/bin:$PATH" RAG_DATA_DIR=/srv/data
CMD ["sh", "-c", "alembic upgrade head && uvicorn rag.main:app --host 0.0.0.0 --port 8210 --workers 1 --no-access-log --proxy-headers --forwarded-allow-ips=${TRUSTED_PROXY_IPS:-127.0.0.1}"]
