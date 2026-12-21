import os
from collections.abc import Mapping
from pathlib import Path

from dotenv import dotenv_values


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_AI_DATA_DIR = PROJECT_ROOT / "ai-data"
API_KEY_FILE = PROJECT_ROOT / ".env.ai"
MODEL_NAME = "gemini-embedding-2"
VECTOR_DIMENSION = 768
GEMINI_TIMEOUT_MS = 15000


def get_ai_data_dir(environ: Mapping[str, str] = os.environ) -> Path:
    configured = environ.get("AI_DATA_DIR")
    if configured is None or not configured.strip():
        return DEFAULT_AI_DATA_DIR
    return Path(configured).expanduser().resolve()


AI_DATA_DIR = get_ai_data_dir()


def get_api_key() -> str | None:
    file_values = dotenv_values(API_KEY_FILE)
    return (
        os.environ.get("GOOGLE_API_KEY")
        or os.environ.get("GEMINI_API_KEY")
        or file_values.get("GOOGLE_API_KEY")
        or file_values.get("GEMINI_API_KEY")
    )


def get_internal_token(environ: Mapping[str, str] = os.environ) -> str | None:
    """Shared secret for the index write endpoints; unset means writes stay off."""
    file_values = dotenv_values(API_KEY_FILE)
    token = environ.get("AI_INTERNAL_TOKEN") or file_values.get("AI_INTERNAL_TOKEN")
    return token.strip() if token and token.strip() else None
