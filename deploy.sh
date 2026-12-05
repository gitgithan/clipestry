#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
gcloud run deploy clipestry --source . --region "${REGION:-us-central1}" --allow-unauthenticated \
  --port 8080 --set-env-vars "GEMINI_API_KEY=${GEMINI_API_KEY:-}" </dev/null
