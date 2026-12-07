#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
command -v uv >/dev/null || { echo 'Install uv, Python 3.12+, Node 22+, and Ollama first.'; exit 1; }
python3 scripts/generate_demo.py
(cd backend && uv sync --frozen --python 3.12 && uv run alembic upgrade head && uv run python -m rag.cli seed-demo)
(cd frontend && npm ci)
printf '\nSetup complete. Pull nomic-embed-text:v1.5 if absent, then run scripts/dev.sh.\n'
