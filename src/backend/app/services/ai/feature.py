"""Keep the legacy flow available while the project AI schema is deployed."""

import os


def project_byo_enabled() -> bool:
    return os.getenv("PROJECT_BYO_LLM_ENABLED", "").strip().lower() in {"true", "1"}
