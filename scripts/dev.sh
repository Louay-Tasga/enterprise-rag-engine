#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for port in 3210 8210; do
 if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then echo "Port $port is already in use. No existing process was changed."; exit 1; fi
done
(cd backend && exec .venv/bin/uvicorn rag.main:app --host 127.0.0.1 --port 8210 --workers 1 --no-access-log) &
api_pid=$!
(cd frontend && exec npm run dev) &
web_pid=$!
trap 'kill "$api_pid" "$web_pid" 2>/dev/null || true' EXIT INT TERM
wait
