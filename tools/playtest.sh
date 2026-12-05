#!/usr/bin/env bash
# Start Clipestry (backend + built frontend) on 0.0.0.0:8080.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PORT="${PORT:-8080}"

if [ -f frontend/package.json ]; then
  if [ ! -d frontend/node_modules ]; then (cd frontend && npm install </dev/null); fi
  if [ ! -d frontend/dist ] || [ -n "$(find frontend/src frontend/index.html -newer frontend/dist -type f 2>/dev/null | head -1)" ]; then
    (cd frontend && npm run build </dev/null)
  fi
else
  echo "WARN: frontend/package.json missing; serving API only" >&2
fi

if [ ! -d .venv ]; then python3 -m venv .venv; fi
# shellcheck disable=SC1091
. .venv/bin/activate
if [ -f backend/requirements.txt ]; then
  if [ ! -f .venv/.deps-ok ] || [ backend/requirements.txt -nt .venv/.deps-ok ]; then
    pip install -q -r backend/requirements.txt </dev/null && touch .venv/.deps-ok
  fi
elif [ ! -f .venv/.deps-ok ]; then
  pip install -q fastapi "uvicorn[standard]" httpx pydantic python-dotenv </dev/null && touch .venv/.deps-ok
fi
mkdir -p data public/generated_assets

if [ -n "${CODESPACE_NAME:-}" ]; then
  URL="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  URL="http://localhost:${PORT}"
fi
echo "Clipestry playtest URL: $URL"
exec uvicorn backend.main:app --host 0.0.0.0 --port "$PORT"
