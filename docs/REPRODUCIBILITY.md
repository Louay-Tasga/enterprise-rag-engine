# Reproduce the checks

Tested toolchain: Python 3.12.13, Node 24.12.0, macOS x86_64. Use `uv.lock` and `frontend/package-lock.json`; do not substitute an unlocked installation when comparing results.

```sh
cd backend
uv sync --frozen --python 3.12
uv run pytest -q
cd ../frontend
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
```

Phase 2 additionally created a new Python virtual environment from the frozen lock using only the local uv cache (72 packages), and a new frontend dependency directory with offline `npm ci --ignore-scripts --no-audit --no-fund` (207 packages). The 48 backend tests were also run in the fresh Python environment. This verifies reproducible dependency resolution on this host, not all platforms or a model-enabled installation.

For an isolated offline retrieval measurement, from the repository root:

```sh
backend/.venv/bin/python scripts/benchmark_retrieval.py --output /tmp/rag-retrieval.json
```

It creates its own temporary database, uses the bundled synthetic corpus and never calls Ollama. No existing database is migrated by this command.

For application setup, copy `.env.example` to a private `.env`, review paths/origin and run `scripts/setup.sh` from a separate checkout. It initializes migrations and demo records. Install/review the configured Ollama models separately, then run `scripts/dev.sh`. A reachable model service and completed ingestion are required before claiming an end-to-end RAG run. The local model endpoint was not reachable during this audit; no model download, inference latency or answer-quality result is claimed.

The Next.js build uses Webpack. The earlier default Turbopack attempt failed to bind its internal local port in this environment. Browser E2E, Docker/PostgreSQL, TLS proxy behavior, resource saturation, cross-host installs and backup recovery were not validated.
