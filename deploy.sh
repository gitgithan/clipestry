#!/usr/bin/env bash
# Deploy Clipestry to Cloud Run. Gemini runs through Vertex AI with the service account's credentials
# for Gemini 3.x; Gemini 4 models use the GEMINI_API_KEY secret (Secret Manager); data goes to Firestore + Cloud Storage in the same project.
# One-time prerequisites (IAM, run by a project owner) for the Cloud Run runtime service account:
#   roles/aiplatform.user, roles/datastore.user, and objectAdmin on gs://${PROJECT}-clipestry
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
gcloud run deploy clipestry --source . --region "${REGION:-asia-southeast1}" --allow-unauthenticated \
  --port 8080 --memory 1Gi --timeout 300 --cpu 2 --max-instances 3 \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest" \
  --set-env-vars "GEMINI_BACKEND=vertex,GOOGLE_CLOUD_PROJECT=${PROJECT},GEMINI_LOCATION=global,STORE_BACKEND=gcp,GCS_BUCKET=${GCS_BUCKET:-${PROJECT}-clipestry}" </dev/null
