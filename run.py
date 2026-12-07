"""Local and production entrypoint for TeleFree server."""

from __future__ import annotations

import uvicorn

from server.config import settings


def main() -> None:
    uvicorn.run(
        "server.app:app",
        host=settings.host,
        port=settings.port,
        reload=False,
        ws_ping_interval=25,
        ws_ping_timeout=25,
    )


if __name__ == "__main__":
    main()
