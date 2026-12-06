#!/usr/bin/env bash
# Deploy Clipestry to Cloud Run. Gemini runs entirely through Vertex AI with the service account's credentials (no API key);
# data goes to Firestore + Cloud Storage in the same project.
# One-time prerequisites (IAM, run by a project owner) for the Cloud Run runtime service account:
#   roles/aiplatform.user, roles/datastore.user, and objectAdmin on gs://${PROJECT}-clipestry
#
# Fast path: Python deps live in a cached base image (rebuilt only when Dockerfile.base or
# requirements.txt changes); the frontend is built locally; Cloud Build only adds the app files on top.
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${REGION:-asia-southeast1}"
REPO="${REGION}-docker.pkg.dev/${PROJECT}/cloud-run-source-deploy"
BASE="${REPO}/clipestry-base:$(cat Dockerfile.base requirements.txt | sha1sum | cut -c1-12)"
IMAGE="${REPO}/clipestry:$(git rev-parse --short HEAD)-$(date +%s)"

if ! gcloud artifacts docker images describe "$BASE" >/dev/null 2>&1 </dev/null; then
  echo "Building base image (deps changed): $BASE"
  gcloud builds submit --region "$REGION" --config cloudbuild.base.yaml --substitutions "_BASE=$BASE" --suppress-logs . </dev/null
fi
(cd frontend && npm run build --silent) </dev/null
gcloud builds submit --region "$REGION" --config cloudbuild.yaml --substitutions "_BASE=$BASE,_IMAGE=$IMAGE" --suppress-logs . </dev/null
# The abuse limits are not in the repo: they come from .env (git-ignored) and travel to the service as settings. Joined with '@' because LIMIT_RATES has commas.
LIMITS="$(grep -E '^LIMIT_[A-Z_]+=.+' .env 2>/dev/null | tr '\n' '@' | sed 's/@$//')"
[ "$(printf '%s' "$LIMITS" | tr '@' '\n' | wc -l)" -ge 5 ] || { echo "deploy stopped: .env needs the LIMIT_* settings (see .env.example)" >&2; exit 1; }
gcloud run deploy clipestry --image "$IMAGE" --region "$REGION" --allow-unauthenticated \
  --port 8080 --memory 1Gi --timeout 300 --cpu 2 --max-instances 3 \
  --remove-env-vars=GEMINI_BACKEND --remove-secrets=GEMINI_API_KEY \
  --update-secrets YOUTUBE_API_KEY=youtube-api-key:latest,DEV_TOKEN=dev-token:latest \
  --update-env-vars "^@^GOOGLE_CLOUD_PROJECT=${PROJECT}@GEMINI_LOCATION=global@STORE_BACKEND=gcp@GCS_BUCKET=${GCS_BUCKET:-${PROJECT}-clipestry}@${LIMITS}" </dev/null
