import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
except Exception:  # pragma: no cover
    pass

DATA_DIR = ROOT / "data"
FIXTURES_DIR = ROOT / "fixtures"
ASSETS_DIR = ROOT / "public" / "generated_assets"
FRONTEND_DIST = ROOT / "frontend" / "dist"
for _d in (DATA_DIR, ASSETS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


GEMINI_API_KEY = env("GEMINI_API_KEY")
# GEMINI_BACKEND=vertex uses Vertex AI with Application Default Credentials (no API key, bills the project's
# linked billing account). Default: "key" if GEMINI_API_KEY is set, else "vertex" when GEMINI_BACKEND says so.
GEMINI_BACKEND = (env("GEMINI_BACKEND") or ("key" if GEMINI_API_KEY else "")).lower()
VERTEX_PROJECT = env("GOOGLE_CLOUD_PROJECT") or env("GCP_PROJECT")
VERTEX_LOCATION = env("GEMINI_LOCATION", "global")
if GEMINI_BACKEND == "vertex":  # make google-adk follow the same route
    os.environ.setdefault("GOOGLE_GENAI_USE_VERTEXAI", "true")
    os.environ.setdefault("GOOGLE_CLOUD_LOCATION", VERTEX_LOCATION)
    if VERTEX_PROJECT:
        os.environ.setdefault("GOOGLE_CLOUD_PROJECT", VERTEX_PROJECT)
YOUTUBE_API_KEY = env("YOUTUBE_API_KEY")

CF_ACCOUNT = env("CLOUDFLARE_ACCOUNT_ID")
CF_TOKEN = env("CLOUDFLARE_API_TOKEN")
CF_D1 = env("CLOUDFLARE_D1_DATABASE_ID")
CF_KV = env("CLOUDFLARE_KV_NAMESPACE_ID")
R2_BUCKET = env("R2_BUCKET", "clipestry")
CLOUDFLARE_ENABLED = bool(CF_ACCOUNT and CF_TOKEN and CF_D1 and CF_KV)

MODELS = {
    "discovery": env("MODEL_DISCOVERY", "gemini-4-neon"),
    "diff": env("MODEL_DIFF", "gemini-4-neon"),
    "live": env("MODEL_LIVE", "gemini-4-live"),
    "translate": env("MODEL_TRANSLATE", "gemini-4-hydrogen"),
    "embed": env("MODEL_EMBED", "gemini-embedding-2"),
    "image": env("MODEL_IMAGE", "gemini-omni-1.2-flash"),
}

# Ordered fallbacks tried when a model is rate limited / overloaded / unavailable (never block on one model).
MODEL_FALLBACKS = [m.strip() for m in env("MODEL_FALLBACKS", "gemini-4-carbon,gemini-4-hydrogen,gemini-3.8-flash").split(",") if m.strip()]
MODEL_TTS = env("MODEL_TTS", "gemini-3.8-flash-tts")
# Fast Gemini 4 model for latency-sensitive text: personalised analogies and proactive alert wording.
MODEL_FAST = env("MODEL_FAST", "gemini-4-hydrogen")

DEFAULT_VIDEO_ID = "0wajYQ2eZGA"  # "AWS re:Invent 2026 - Technical Innovations Keynote", ~4846s
DEFAULT_CHANNEL_URL = "https://www.youtube.com/@AWSEventsChannel"
DEFAULT_EVENT_URL = "https://reinvent.awsevents.com/"
CATALOG_URL = "https://registration.awsevents.com/flow/awsevents/reinvent2026/eventcatalog/page/eventcatalog"

# Google Cloud persistence (Firestore + Cloud Storage). Used when STORE_BACKEND=gcp or GOOGLE_CLOUD_PROJECT is set.
STORE_BACKEND = env("STORE_BACKEND").lower()
GCP_PROJECT = env("GOOGLE_CLOUD_PROJECT") or env("GCLOUD_PROJECT")
GCS_BUCKET = env("GCS_BUCKET") or (f"{GCP_PROJECT}-clipestry" if GCP_PROJECT else "")
GCP_REQUESTED = STORE_BACKEND == "gcp" or bool(env("GOOGLE_CLOUD_PROJECT"))
