"""Application configuration loaded from environment variables."""

from __future__ import annotations

import json
import os
import secrets
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("DATA_DIR", str(BASE_DIR / "data")))
WEB_DIR = BASE_DIR / "web"

DEFAULT_ICE_SERVERS = [
    {"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]},
]


def _ensure_data_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_or_create_jwt_secret() -> str:
    env_secret = os.getenv("JWT_SECRET", "").strip()
    if env_secret:
        return env_secret
    _ensure_data_dir()
    secret_file = DATA_DIR / ".jwt_secret"
    if secret_file.exists():
        stored = secret_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_urlsafe(48)
    secret_file.write_text(generated, encoding="utf-8")
    return generated


def normalize_database_url(raw_url: str) -> tuple[str, dict]:
    """Convert Postgres/SQLite URLs into async SQLAlchemy URL + connect_args."""
    cleaned = raw_url.strip()
    if not cleaned:
        _ensure_data_dir()
        db_path = (DATA_DIR / "telefree.db").resolve()
        return f"sqlite+aiosqlite:///{db_path.as_posix()}", {}

    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+asyncpg://" + cleaned[len("postgres://") :]
    elif cleaned.startswith("postgresql://") and "+asyncpg" not in cleaned:
        cleaned = "postgresql+asyncpg://" + cleaned[len("postgresql://") :]
    elif cleaned.startswith("sqlite:///") and "+aiosqlite" not in cleaned:
        cleaned = "sqlite+aiosqlite:///" + cleaned[len("sqlite:///") :]

    connect_args: dict = {}
    if cleaned.startswith("postgresql+asyncpg://"):
        parsed = urlparse(cleaned)
        query = parse_qs(parsed.query, keep_blank_values=True)
        sslmode_vals = query.pop("sslmode", [])
        query.pop("channel_binding", None)
        sslmode = (sslmode_vals[0].lower() if sslmode_vals else "").strip()
        if sslmode in {"require", "verify-ca", "verify-full", "prefer"} or (
            "neon.tech" in (parsed.hostname or "") or "supabase.co" in (parsed.hostname or "")
        ):
            connect_args["ssl"] = "require"
        new_query = urlencode({k: v[0] for k, v in query.items()})
        cleaned = urlunparse(parsed._replace(query=new_query))

    return cleaned, connect_args


def _parse_ice_servers() -> list[dict]:
    raw = os.getenv("ICE_SERVERS_JSON", "").strip()
    if not raw:
        return DEFAULT_ICE_SERVERS
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list) and parsed:
            return parsed
    except json.JSONDecodeError:
        pass
    return DEFAULT_ICE_SERVERS


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    database_url: str
    connect_args: dict
    jwt_secret: str
    jwt_expires_days: int
    max_upload_mb: int
    media_storage: str
    upload_dir: Path
    cors_origins: list[str]
    ice_servers: list[dict]
    app_name: str


def load_settings() -> Settings:
    _ensure_data_dir()
    db_url, connect_args = normalize_database_url(os.getenv("DATABASE_URL", ""))
    upload_dir = Path(os.getenv("UPLOAD_DIR", str(DATA_DIR / "uploads")))
    media_storage = os.getenv("MEDIA_STORAGE", "db").strip().lower()
    if media_storage not in {"db", "disk"}:
        media_storage = "db"
    if media_storage == "disk":
        upload_dir.mkdir(parents=True, exist_ok=True)

    raw_origins = os.getenv("CORS_ORIGINS", "*").strip()
    cors_origins = ["*"] if raw_origins == "*" else [o.strip() for o in raw_origins.split(",") if o.strip()]

    return Settings(
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        database_url=db_url,
        connect_args=connect_args,
        jwt_secret=_load_or_create_jwt_secret(),
        jwt_expires_days=max(1, int(os.getenv("JWT_EXPIRES_DAYS", "30"))),
        max_upload_mb=max(1, int(os.getenv("MAX_UPLOAD_MB", "50"))),
        media_storage=media_storage,
        upload_dir=upload_dir,
        cors_origins=cors_origins,
        ice_servers=_parse_ice_servers(),
        app_name=os.getenv("APP_NAME", "TeleFree"),
    )


settings = load_settings()
