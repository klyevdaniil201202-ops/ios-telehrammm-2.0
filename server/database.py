"""Async SQLAlchemy engine, session management, and safe column migrations."""

from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from .config import settings


class Base(DeclarativeBase):
    """Base ORM declarative model."""


engine = create_async_engine(
    settings.database_url,
    connect_args=settings.connect_args,
    pool_pre_ping=True,
)

if settings.database_url.startswith("sqlite"):
    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()


AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def _ensure_extra_columns(conn) -> None:
    """Add new columns safely if upgrading an existing SQLite or Postgres DB."""
    migrations = {
        "users": [
            ("phone_number", "VARCHAR(32)"),
            ("stars_balance", "INTEGER NOT NULL DEFAULT 1000"),
            ("is_premium", "BOOLEAN NOT NULL DEFAULT FALSE"),
            ("emoji_status", "VARCHAR(16) NOT NULL DEFAULT ''"),
            ("name_color", "VARCHAR(16) NOT NULL DEFAULT ''"),
        ],
        "messages": [
            ("payload_json", "TEXT"),
            ("stars_count", "INTEGER NOT NULL DEFAULT 0"),
        ],
        "collectible_items": [
            ("is_upgraded", "BOOLEAN NOT NULL DEFAULT TRUE"),
            ("model_name", "VARCHAR(64) NOT NULL DEFAULT 'Classic'"),
            ("model_rarity", "VARCHAR(16) NOT NULL DEFAULT '5.0%'"),
            ("backdrop_name", "VARCHAR(64) NOT NULL DEFAULT 'Azure Blue'"),
            ("backdrop_rarity", "VARCHAR(16) NOT NULL DEFAULT '5.0%'"),
            ("pattern_emoji", "VARCHAR(16) NOT NULL DEFAULT '✦'"),
            ("pattern_name", "VARCHAR(64) NOT NULL DEFAULT 'Starlight'"),
            ("pattern_rarity", "VARCHAR(16) NOT NULL DEFAULT '4.0%'"),
            ("sale_price", "INTEGER"),
            ("transfer_count", "INTEGER NOT NULL DEFAULT 0"),
        ],
    }

    is_sqlite = settings.database_url.startswith("sqlite")
    for table, cols in migrations.items():
        if is_sqlite:
            rows = (await conn.execute(text(f"PRAGMA table_info({table})"))).fetchall()
            existing = {r[1] for r in rows}
            for col_name, col_def in cols:
                if col_name not in existing:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}"))
        else:
            for col_name, col_def in cols:
                await conn.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col_name} {col_def}")
                )


async def init_db() -> None:
    """Create database tables and ensure upgraded columns exist."""
    from . import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_extra_columns(conn)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session per request."""
    async with AsyncSessionLocal() as session:
        yield session
