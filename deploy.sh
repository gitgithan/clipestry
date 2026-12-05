#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
# Prereq: secret GEMINI_API_KEY exists in Secret Manager and the Cloud Run runtime service account
# has roles/secretmanager.secretAccessor, roles/datastore.user and objectAdmin on the bucket.
gcloud run deploy clipestry --source . --region "${REGION:-asia-southeast1}" --allow-unauthenticated \
  --port 8080 \
  --set-env-vars "GOOGLE_CLOUD_PROJECT=${PROJECT},STORE_BACKEND=gcp,GCS_BUCKET=${GCS_BUCKET:-${PROJECT}-clipestry}" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest" </dev/null
