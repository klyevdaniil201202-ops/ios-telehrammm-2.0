"""Real-time WebSocket connection manager."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    """Tracks active WebSocket connections across user devices."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, user_id: int, websocket: WebSocket) -> bool:
        await websocket.accept()
        async with self._lock:
            was_online = len(self._connections[user_id]) > 0
            self._connections[user_id].add(websocket)
        return not was_online

    async def disconnect(self, user_id: int, websocket: WebSocket) -> bool:
        async with self._lock:
            sockets = self._connections.get(user_id)
            if not sockets:
                return False
            sockets.discard(websocket)
            if not sockets:
                self._connections.pop(user_id, None)
                return True
        return False

    def is_online(self, user_id: int) -> bool:
        return len(self._connections.get(user_id, ())) > 0

    def online_user_ids(self) -> list[int]:
        return list(self._connections.keys())

    async def send_to_user(self, user_id: int, payload: dict[str, Any]) -> None:
        sockets = list(self._connections.get(user_id, ()))
        if not sockets:
            return
        dead: list[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                current = self._connections.get(user_id)
                if current:
                    for ws in dead:
                        current.discard(ws)
                    if not current:
                        self._connections.pop(user_id, None)

    async def broadcast_to_users(
        self,
        user_ids: list[int] | set[int],
        payload: dict[str, Any],
        exclude_user_id: int | None = None,
    ) -> None:
        targets = [uid for uid in set(user_ids) if uid != exclude_user_id]
        if not targets:
            return
        await asyncio.gather(*(self.send_to_user(uid, payload) for uid in targets), return_exceptions=True)


ws_manager = ConnectionManager()
