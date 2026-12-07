"""Main FastAPI application for TeleFree messenger."""

from __future__ import annotations

import re
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import (
    Depends,
    FastAPI,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from . import collectibles
from .auth import (
    create_access_token,
    decode_access_token,
    get_current_user,
    hash_password,
    normalize_username,
    pick_avatar_color,
    verify_password,
)
from .config import WEB_DIR, settings
from .database import AsyncSessionLocal, engine, get_db, init_db
from .models import (
    Chat,
    ChatMember,
    CollectibleItem,
    MediaBlob,
    Message,
    MessageReaction,
    User,
    iso_utc,
    utcnow,
)
from .serializers import (
    build_user_chats_payload,
    serialize_messages,
    user_to_dict,
)
from .ws_manager import ws_manager

ALLOWED_MESSAGE_TYPES = {
    "text",
    "image",
    "video",
    "video_note",
    "voice",
    "file",
    "sticker",
    "premium_emoji",
}
SAFE_INLINE_MIMES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/gif",
    "image/webp",
    "image/avif",
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp4",
    "audio/x-m4a",
    "audio/aac",
    "audio/wav",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-m4v",
    "video/ogg",
}
EXT_MIME_FALLBACK = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".ogv": "video/ogg",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
}
CALL_SIGNAL_TYPES = {"call:offer", "call:answer", "call:ice", "call:hangup", "call:reject"}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    try:
        yield
    finally:
        await engine.dispose()


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(collectibles.router)


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=35)
    display_name: str = Field(..., min_length=1, max_length=80)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str
    password: str


class ProfileUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    username: str | None = Field(default=None, min_length=3, max_length=35)
    bio: str | None = Field(default=None, max_length=300)
    avatar_media_id: str | None = None
    phone_number: str | None = Field(default=None, max_length=32)
    emoji_status: str | None = Field(default=None, max_length=16)
    name_color: str | None = Field(default=None, max_length=16)


class DirectChatRequest(BaseModel):
    user_id: int


class GroupCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    username: str | None = None
    description: str = Field(default="", max_length=500)
    is_public: bool = False
    member_ids: list[int] = Field(default_factory=list)


class ChannelCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    username: str | None = None
    description: str = Field(default="", max_length=500)
    is_public: bool = True


class ChatUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    username: str | None = None
    is_public: bool | None = None
    avatar_media_id: str | None = None


class ChatSettingsRequest(BaseModel):
    pinned: bool | None = None
    muted: bool | None = None


class AddMemberRequest(BaseModel):
    user_id: int


class ReadReceiptRequest(BaseModel):
    message_id: int


class PinMessageRequest(BaseModel):
    message_id: int | None = None


class SendMessageRequest(BaseModel):
    type: str = "text"
    content: str = ""
    reply_to_id: int | None = None
    forward_from_message_id: int | None = None
    media_id: str | None = None
    media_name: str | None = None
    media_size: int | None = None
    media_mime: str | None = None
    media_duration: float | None = None


class EditMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=8000)


class ReactionRequest(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=16)


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------


async def _get_membership(db: AsyncSession, chat_id: int, user_id: int) -> ChatMember | None:
    return await db.scalar(
        select(ChatMember).where(ChatMember.chat_id == chat_id, ChatMember.user_id == user_id)
    )


async def _get_chat_member_ids(db: AsyncSession, chat_id: int) -> list[int]:
    rows = (await db.scalars(select(ChatMember.user_id).where(ChatMember.chat_id == chat_id))).all()
    return list(rows)


async def _get_user_peer_ids(db: AsyncSession, user_id: int) -> set[int]:
    chat_ids = (await db.scalars(select(ChatMember.chat_id).where(ChatMember.user_id == user_id))).all()
    if not chat_ids:
        return set()
    peer_ids = (
        await db.scalars(
            select(ChatMember.user_id).where(
                ChatMember.chat_id.in_(chat_ids),
                ChatMember.user_id != user_id,
            )
        )
    ).all()
    return set(peer_ids)


async def _ensure_welcome_setup(db: AsyncSession, user: User) -> None:
    """Create personal Saved Messages chat and join community welcome channel."""
    saved = Chat(
        type="saved",
        title="Избранное",
        owner_id=user.id,
        accent_color="#3390ec",
        is_public=False,
    )
    db.add(saved)
    await db.flush()
    db.add(ChatMember(chat_id=saved.id, user_id=user.id, role="owner", last_read_msg_id=0))
    welcome_msg = Message(
        chat_id=saved.id,
        sender_id=user.id,
        type="text",
        content=(
            "Добро пожаловать в TeleFree!\n"
            "Это ваше «Избранное» — облачные заметки, файлы и пересланные сообщения.\n"
            "Найдите других пользователей по @username через поиск сверху."
        ),
    )
    db.add(welcome_msg)

    # Ensure public welcome channel exists so every user sees channels in action.
    official = await db.scalar(select(Chat).where(Chat.username == "telefree_news"))
    if official is None:
        official = Chat(
            type="channel",
            title="TeleFree Новости",
            username="telefree_news",
            description="Официальный канал вашего мессенджера TeleFree",
            owner_id=user.id,
            accent_color="#65aadd",
            is_public=True,
        )
        db.add(official)
        await db.flush()
        db.add(ChatMember(chat_id=official.id, user_id=user.id, role="owner", last_read_msg_id=0))
        db.add(
            Message(
                chat_id=official.id,
                sender_id=user.id,
                type="text",
                content=(
                    "Канал TeleFree запущен!\n"
                    "Здесь поддерживаются личные чаты, группы, каналы, голосовые сообщения, фото, файлы, реакции и звонки."
                ),
            )
        )
    else:
        existing = await _get_membership(db, official.id, user.id)
        if existing is None:
            db.add(ChatMember(chat_id=official.id, user_id=user.id, role="subscriber", last_read_msg_id=0))


async def _notify_chat_refresh(db: AsyncSession, chat_id: int, member_ids: list[int] | None = None) -> None:
    targets = member_ids if member_ids is not None else await _get_chat_member_ids(db, chat_id)
    await ws_manager.broadcast_to_users(targets, {"type": "chat:updated", "chat_id": chat_id})


# ---------------------------------------------------------------------------
# Health & Client Config
# ---------------------------------------------------------------------------


@app.get("/api/health")
async def health():
    db_kind = "postgres" if settings.database_url.startswith("postgresql") else "sqlite"
    return {"ok": True, "app": settings.app_name, "db": db_kind}


@app.get("/api/config")
async def client_config():
    return {
        "app_name": settings.app_name,
        "max_upload_mb": settings.max_upload_mb,
        "ice_servers": settings.ice_servers,
    }


# ---------------------------------------------------------------------------
# Auth & User Profile
# ---------------------------------------------------------------------------


@app.post("/api/auth/register")
async def register(body: RegisterRequest, db: AsyncSession = Depends(get_db)):
    username = normalize_username(body.username)
    display_name = body.display_name.strip()
    if not display_name:
        raise HTTPException(status_code=400, detail="Display name is required.")

    existing = await db.scalar(select(User).where(User.username == username))
    existing_nft = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.kind == "username", CollectibleItem.slug == username)
    )
    if existing or existing_nft:
        raise HTTPException(status_code=409, detail="Username is already taken.")

    user = User(
        username=username,
        display_name=display_name,
        password_hash=hash_password(body.password),
        accent_color=pick_avatar_color(username),
        last_seen_at=utcnow(),
    )
    db.add(user)
    await db.flush()
    await _ensure_welcome_setup(db, user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id)
    return {"token": token, "user": user_to_dict(user, ws_manager.is_online)}


@app.post("/api/auth/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    username = body.username.strip().lstrip("@").lower()
    user = await db.scalar(select(User).where(User.username == username))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password.")

    user.last_seen_at = utcnow()
    await db.commit()
    token = create_access_token(user.id)
    return {"token": token, "user": user_to_dict(user, ws_manager.is_online)}


@app.get("/api/auth/me")
async def auth_me(current_user: User = Depends(get_current_user)):
    return {"user": user_to_dict(current_user, ws_manager.is_online)}


@app.patch("/api/users/me")
async def update_profile(
    body: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.display_name is not None:
        cleaned = body.display_name.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Display name cannot be empty.")
        current_user.display_name = cleaned

    if body.username is not None:
        new_username = normalize_username(body.username)
        if new_username != current_user.username:
            taken = await db.scalar(select(User).where(User.username == new_username))
            taken_nft = await db.scalar(
                select(CollectibleItem).where(
                    CollectibleItem.kind == "username",
                    CollectibleItem.slug == new_username,
                    CollectibleItem.owner_id != current_user.id,
                )
            )
            if taken or taken_nft:
                raise HTTPException(status_code=409, detail="Username is already taken.")
            current_user.username = new_username

    if body.bio is not None:
        current_user.bio = body.bio.strip()

    if "phone_number" in body.model_fields_set:
        cleaned_phone = (body.phone_number or "").strip()
        if cleaned_phone.startswith("+888"):
            digits = re.sub(r"\D+", "", cleaned_phone[4:])
            owned_num = await db.scalar(
                select(CollectibleItem).where(
                    CollectibleItem.owner_id == current_user.id,
                    CollectibleItem.kind == "number",
                    CollectibleItem.slug == digits,
                )
            )
            if owned_num is None:
                raise HTTPException(status_code=403, detail="Номер +888 нужно сначала приобрести в маркете.")
            current_user.phone_number = owned_num.title
        else:
            current_user.phone_number = cleaned_phone[:32] or None

    if body.emoji_status is not None:
        current_user.emoji_status = body.emoji_status.strip()[:16]

    if body.name_color is not None:
        col = body.name_color.strip()
        if col == "" or re.match(r"^#[0-9a-fA-F]{6}$", col):
            current_user.name_color = col

    if "avatar_media_id" in body.model_fields_set:
        if body.avatar_media_id:
            blob = await db.scalar(select(MediaBlob).where(MediaBlob.id == body.avatar_media_id))
            if blob is None:
                raise HTTPException(status_code=404, detail="Avatar media not found.")
        current_user.avatar_media_id = body.avatar_media_id

    await db.commit()
    await db.refresh(current_user)

    peers = await _get_user_peer_ids(db, current_user.id)
    user_payload = user_to_dict(current_user, ws_manager.is_online)
    await ws_manager.broadcast_to_users(peers, {"type": "user:updated", "user": user_payload})
    return {"user": user_payload}


# ---------------------------------------------------------------------------
# Search (Users & Public Groups/Channels)
# ---------------------------------------------------------------------------


@app.get("/api/search")
async def global_search(
    q: str = Query(default="", max_length=64),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip().lstrip("@").lower()
    if not term:
        users = (
            await db.scalars(
                select(User)
                .where(User.id != current_user.id)
                .order_by(User.last_seen_at.desc())
                .limit(20)
            )
        ).all()
        public_chats = (
            await db.scalars(
                select(Chat)
                .where(Chat.is_public.is_(True), Chat.type.in_(["group", "channel"]))
                .order_by(Chat.id.desc())
                .limit(20)
            )
        ).all()
    else:
        pattern = f"%{term}%"
        users = (
            await db.scalars(
                select(User)
                .where(
                    or_(
                        func.lower(User.username).like(pattern),
                        func.lower(User.display_name).like(pattern),
                    )
                )
                .limit(25)
            )
        ).all()
        public_chats = (
            await db.scalars(
                select(Chat)
                .where(
                    Chat.is_public.is_(True),
                    Chat.type.in_(["group", "channel"]),
                    or_(
                        func.lower(func.coalesce(Chat.username, "")).like(pattern),
                        func.lower(Chat.title).like(pattern),
                    ),
                )
                .limit(25)
            )
        ).all()

    my_chat_ids = set(
        (await db.scalars(select(ChatMember.chat_id).where(ChatMember.user_id == current_user.id))).all()
    )
    return {
        "users": [user_to_dict(u, ws_manager.is_online) for u in users],
        "public_chats": [
            {
                "id": c.id,
                "type": c.type,
                "title": c.title,
                "username": c.username,
                "description": c.description,
                "accent_color": c.accent_color,
                "avatar_url": f"/api/media/{c.avatar_media_id}" if c.avatar_media_id else None,
                "joined": c.id in my_chat_ids,
            }
            for c in public_chats
        ],
    }


# ---------------------------------------------------------------------------
# Chats, Groups, Channels
# ---------------------------------------------------------------------------


@app.get("/api/chats")
async def list_chats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chats = await build_user_chats_payload(db, current_user.id, ws_manager.is_online)
    return {"chats": chats}


@app.post("/api/chats/direct")
async def open_or_create_direct_chat(
    body: DirectChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.user_id == current_user.id:
        saved = await db.scalar(
            select(Chat)
            .join(ChatMember, ChatMember.chat_id == Chat.id)
            .where(Chat.type == "saved", ChatMember.user_id == current_user.id)
        )
        if saved is None:
            raise HTTPException(status_code=404, detail="Saved chat not found.")
        chats = await build_user_chats_payload(db, current_user.id, ws_manager.is_online)
        match = next(c for c in chats if c["id"] == saved.id)
        return {"chat": match}

    target = await db.scalar(select(User).where(User.id == body.user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Target user not found.")

    low, high = sorted((current_user.id, target.id))
    direct_key = f"{low}:{high}"
    chat = await db.scalar(select(Chat).where(Chat.direct_key == direct_key))
    created = False
    if chat is None:
        chat = Chat(
            type="direct",
            title="",
            direct_key=direct_key,
            accent_color=target.accent_color,
            is_public=False,
        )
        db.add(chat)
        await db.flush()
        db.add(ChatMember(chat_id=chat.id, user_id=current_user.id, role="member"))
        db.add(ChatMember(chat_id=chat.id, user_id=target.id, role="member"))
        await db.commit()
        created = True
    else:
        # Re-add member if either had previously deleted the DM view.
        for uid in (current_user.id, target.id):
            if await _get_membership(db, chat.id, uid) is None:
                db.add(ChatMember(chat_id=chat.id, user_id=uid, role="member"))
        await db.commit()

    if created:
        await _notify_chat_refresh(db, chat.id, [current_user.id, target.id])

    chats = await build_user_chats_payload(db, current_user.id, ws_manager.is_online)
    match = next(c for c in chats if c["id"] == chat.id)
    return {"chat": match}


async def _create_community_chat(
    db: AsyncSession,
    owner: User,
    chat_type: str,
    title: str,
    username: str | None,
    description: str,
    is_public: bool,
    member_ids: list[int],
) -> dict:
    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(status_code=400, detail="Title cannot be empty.")

    clean_username = None
    if username and username.strip():
        clean_username = normalize_username(username)
        taken_chat = await db.scalar(select(Chat).where(Chat.username == clean_username))
        taken_user = await db.scalar(select(User).where(User.username == clean_username))
        if taken_chat or taken_user:
            raise HTTPException(status_code=409, detail="Handle @username is already taken.")

    chat = Chat(
        type=chat_type,
        title=clean_title,
        username=clean_username,
        description=description.strip(),
        owner_id=owner.id,
        accent_color=pick_avatar_color(clean_title),
        is_public=is_public,
    )
    db.add(chat)
    await db.flush()

    added_ids = {owner.id}
    db.add(ChatMember(chat_id=chat.id, user_id=owner.id, role="owner"))

    valid_invitees: list[int] = []
    unique_candidates = {uid for uid in member_ids if uid != owner.id}
    if unique_candidates:
        existing_users = (await db.scalars(select(User.id).where(User.id.in_(unique_candidates)))).all()
        valid_invitees = list(existing_users)
        role_for_new = "subscriber" if chat_type == "channel" else "member"
        for uid in valid_invitees:
            db.add(ChatMember(chat_id=chat.id, user_id=uid, role=role_for_new))
            added_ids.add(uid)

    label = "канал" if chat_type == "channel" else "группу"
    db.add(
        Message(
            chat_id=chat.id,
            sender_id=owner.id,
            type="system",
            content=f"{owner.display_name} создал(а) {label} «{clean_title}»",
        )
    )
    await db.commit()

    await _notify_chat_refresh(db, chat.id, list(added_ids))
    chats = await build_user_chats_payload(db, owner.id, ws_manager.is_online)
    return next(c for c in chats if c["id"] == chat.id)


@app.post("/api/chats/group")
async def create_group(
    body: GroupCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await _create_community_chat(
        db=db,
        owner=current_user,
        chat_type="group",
        title=body.title,
        username=body.username,
        description=body.description,
        is_public=body.is_public,
        member_ids=body.member_ids,
    )
    return {"chat": chat}


@app.post("/api/chats/channel")
async def create_channel(
    body: ChannelCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await _create_community_chat(
        db=db,
        owner=current_user,
        chat_type="channel",
        title=body.title,
        username=body.username,
        description=body.description,
        is_public=body.is_public,
        member_ids=[],
    )
    return {"chat": chat}


@app.post("/api/chats/{chat_id}/join")
async def join_public_chat(
    chat_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    if chat is None or not chat.is_public or chat.type not in {"group", "channel"}:
        raise HTTPException(status_code=404, detail="Public group or channel not found.")

    existing = await _get_membership(db, chat.id, current_user.id)
    if existing is None:
        role = "subscriber" if chat.type == "channel" else "member"
        db.add(ChatMember(chat_id=chat.id, user_id=current_user.id, role=role))
        if chat.type == "group":
            sys_msg = Message(
                chat_id=chat.id,
                sender_id=current_user.id,
                type="system",
                content=f"{current_user.display_name} вступил(а) в группу",
            )
            db.add(sys_msg)
            await db.flush()
            serialized = (await serialize_messages(db, [sys_msg], current_user.id, ws_manager.is_online))[0]
            await db.commit()
            members = await _get_chat_member_ids(db, chat.id)
            await ws_manager.broadcast_to_users(members, {"type": "message:new", "message": serialized})
        else:
            await db.commit()
        await _notify_chat_refresh(db, chat.id)

    chats = await build_user_chats_payload(db, current_user.id, ws_manager.is_online)
    match = next(c for c in chats if c["id"] == chat.id)
    return {"chat": match}


@app.post("/api/chats/{chat_id}/leave")
async def leave_chat(
    chat_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found.")
    if chat.type == "saved":
        raise HTTPException(status_code=400, detail="Cannot leave Saved Messages.")

    cm = await _get_membership(db, chat_id, current_user.id)
    if cm is None:
        raise HTTPException(status_code=404, detail="Not a member.")

    if chat.type in {"group", "channel"} and cm.role == "owner":
        other = await db.scalar(
            select(ChatMember)
            .where(ChatMember.chat_id == chat_id, ChatMember.user_id != current_user.id)
            .order_by(ChatMember.id.asc())
        )
        if other:
            other.role = "owner"
            chat.owner_id = other.user_id

    await db.delete(cm)
    await db.commit()

    remaining = await _get_chat_member_ids(db, chat_id)
    if not remaining and chat.type in {"group", "channel"}:
        await db.delete(chat)
        await db.commit()
    else:
        await _notify_chat_refresh(db, chat_id, remaining)

    return {"ok": True}


@app.patch("/api/chats/{chat_id}")
async def update_chat(
    chat_id: int,
    body: ChatUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    if chat is None or chat.type not in {"group", "channel"}:
        raise HTTPException(status_code=404, detail="Group or channel not found.")
    cm = await _get_membership(db, chat_id, current_user.id)
    if cm is None or cm.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Insufficient permissions.")

    if body.title is not None:
        cleaned = body.title.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Title cannot be empty.")
        chat.title = cleaned
    if body.description is not None:
        chat.description = body.description.strip()
    if body.is_public is not None:
        chat.is_public = body.is_public
    if "username" in body.model_fields_set:
        if body.username and body.username.strip():
            new_handle = normalize_username(body.username)
            if new_handle != chat.username:
                taken_chat = await db.scalar(select(Chat).where(Chat.username == new_handle))
                taken_user = await db.scalar(select(User).where(User.username == new_handle))
                if taken_chat or taken_user:
                    raise HTTPException(status_code=409, detail="Handle is already taken.")
                chat.username = new_handle
        else:
            chat.username = None
    if "avatar_media_id" in body.model_fields_set:
        chat.avatar_media_id = body.avatar_media_id

    await db.commit()
    await _notify_chat_refresh(db, chat_id)
    chats = await build_user_chats_payload(db, current_user.id, ws_manager.is_online)
    match = next(c for c in chats if c["id"] == chat_id)
    return {"chat": match}


@app.patch("/api/chats/{chat_id}/settings")
async def update_chat_settings(
    chat_id: int,
    body: ChatSettingsRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cm = await _get_membership(db, chat_id, current_user.id)
    if cm is None:
        raise HTTPException(status_code=404, detail="Chat not found.")
    if body.pinned is not None:
        cm.pinned = body.pinned
    if body.muted is not None:
        cm.muted = body.muted
    await db.commit()
    return {"ok": True, "pinned": cm.pinned, "muted": cm.muted}


@app.get("/api/chats/{chat_id}/members")
async def get_chat_members(
    chat_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cm = await _get_membership(db, chat_id, current_user.id)
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    if chat is None or (cm is None and not chat.is_public):
        raise HTTPException(status_code=403, detail="Access denied.")

    rows = (
        await db.execute(
            select(ChatMember, User)
            .join(User, User.id == ChatMember.user_id)
            .where(ChatMember.chat_id == chat_id)
            .order_by(ChatMember.id.asc())
        )
    ).all()
    return {
        "members": [
            {
                **user_to_dict(user, ws_manager.is_online),
                "role": member.role,
                "joined_at": iso_utc(member.joined_at),
            }
            for member, user in rows
        ]
    }


@app.post("/api/chats/{chat_id}/members")
async def add_chat_member(
    chat_id: int,
    body: AddMemberRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    if chat is None or chat.type not in {"group", "channel"}:
        raise HTTPException(status_code=404, detail="Group or channel not found.")

    cm = await _get_membership(db, chat_id, current_user.id)
    if cm is None or cm.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Only admins can add members.")

    target = await db.scalar(select(User).where(User.id == body.user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="User not found.")

    existing = await _get_membership(db, chat_id, target.id)
    if existing:
        return {"ok": True}

    role = "subscriber" if chat.type == "channel" else "member"
    db.add(ChatMember(chat_id=chat_id, user_id=target.id, role=role))
    if chat.type == "group":
        db.add(
            Message(
                chat_id=chat_id,
                sender_id=current_user.id,
                type="system",
                content=f"{current_user.display_name} добавил(а) {target.display_name}",
            )
        )
    await db.commit()
    await _notify_chat_refresh(db, chat_id)
    return {"ok": True}


@app.post("/api/chats/{chat_id}/read")
async def mark_chat_read(
    chat_id: int,
    body: ReadReceiptRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cm = await _get_membership(db, chat_id, current_user.id)
    if cm is None:
        raise HTTPException(status_code=404, detail="Chat not found.")

    if body.message_id > cm.last_read_msg_id:
        cm.last_read_msg_id = body.message_id
        await db.commit()
        members = await _get_chat_member_ids(db, chat_id)
        await ws_manager.broadcast_to_users(
            members,
            {
                "type": "chat:read",
                "chat_id": chat_id,
                "user_id": current_user.id,
                "last_read_msg_id": cm.last_read_msg_id,
            },
            exclude_user_id=current_user.id,
        )
    return {"ok": True, "last_read_msg_id": cm.last_read_msg_id}


@app.post("/api/chats/{chat_id}/pin")
async def pin_message(
    chat_id: int,
    body: PinMessageRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    cm = await _get_membership(db, chat_id, current_user.id)
    if chat is None or cm is None:
        raise HTTPException(status_code=404, detail="Chat not found.")
    if chat.type == "channel" and cm.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Only admins can pin messages in channels.")

    if body.message_id is not None:
        msg = await db.scalar(
            select(Message).where(
                Message.id == body.message_id,
                Message.chat_id == chat_id,
                Message.deleted.is_(False),
            )
        )
        if msg is None:
            raise HTTPException(status_code=404, detail="Message not found in this chat.")
    chat.pinned_message_id = body.message_id
    await db.commit()
    await _notify_chat_refresh(db, chat_id)
    return {"ok": True, "pinned_message_id": chat.pinned_message_id}


# ---------------------------------------------------------------------------
# Messages & Reactions
# ---------------------------------------------------------------------------


@app.get("/api/chats/{chat_id}/messages")
async def get_messages(
    chat_id: int,
    before_id: int | None = Query(default=None),
    limit: int = Query(default=60, ge=1, le=100),
    q: str | None = Query(default=None, max_length=120),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    cm = await _get_membership(db, chat_id, current_user.id)
    if chat is None or (cm is None and not chat.is_public):
        raise HTTPException(status_code=403, detail="Access denied.")

    stmt = select(Message).where(Message.chat_id == chat_id, Message.deleted.is_(False))
    if before_id is not None:
        stmt = stmt.where(Message.id < before_id)
    if q and q.strip():
        stmt = stmt.where(func.lower(Message.content).like(f"%{q.strip().lower()}%"))

    stmt = stmt.order_by(Message.id.desc()).limit(limit + 1)
    rows = list((await db.scalars(stmt)).all())
    has_more = len(rows) > limit
    rows = rows[:limit]
    rows.reverse()

    serialized = await serialize_messages(db, rows, current_user.id, ws_manager.is_online)
    return {"messages": serialized, "has_more": has_more}


@app.post("/api/chats/{chat_id}/messages")
async def send_message(
    chat_id: int,
    body: SendMessageRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    chat = await db.scalar(select(Chat).where(Chat.id == chat_id))
    cm = await _get_membership(db, chat_id, current_user.id)
    if chat is None or cm is None:
        raise HTTPException(status_code=403, detail="You are not a member of this chat.")
    if chat.type == "channel" and cm.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Only channel admins can post messages.")

    msg_type = body.type if body.type in ALLOWED_MESSAGE_TYPES else "text"
    content = body.content.strip()
    media_id = body.media_id
    media_name = body.media_name
    media_size = body.media_size
    media_mime = body.media_mime
    media_duration = body.media_duration
    forwarded_from_name: str | None = None

    if body.forward_from_message_id is not None:
        src = await db.scalar(
            select(Message).where(Message.id == body.forward_from_message_id, Message.deleted.is_(False))
        )
        if src is None:
            raise HTTPException(status_code=404, detail="Source message not found.")
        src_member = await _get_membership(db, src.chat_id, current_user.id)
        src_chat = await db.scalar(select(Chat).where(Chat.id == src.chat_id))
        if src_member is None and not (src_chat and src_chat.is_public):
            raise HTTPException(status_code=403, detail="Cannot forward message without access.")
        msg_type = src.type if src.type in ALLOWED_MESSAGE_TYPES else "text"
        content = src.content
        media_id = src.media_id
        media_name = src.media_name
        media_size = src.media_size
        media_mime = src.media_mime
        media_duration = src.media_duration
        if src.forwarded_from_name:
            forwarded_from_name = src.forwarded_from_name
        elif src.sender_id:
            src_sender = await db.scalar(select(User).where(User.id == src.sender_id))
            forwarded_from_name = src_sender.display_name if src_sender else "User"
        else:
            forwarded_from_name = src_chat.title if src_chat else "Channel"

    if not content and not media_id:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    if body.reply_to_id is not None:
        reply_target = await db.scalar(
            select(Message).where(Message.id == body.reply_to_id, Message.chat_id == chat_id)
        )
        if reply_target is None:
            raise HTTPException(status_code=400, detail="Reply target message not found in this chat.")

    if media_id:
        blob = await db.scalar(select(MediaBlob).where(MediaBlob.id == media_id))
        if blob is None:
            raise HTTPException(status_code=404, detail="Uploaded media not found.")
        media_name = media_name or blob.filename
        media_size = media_size or blob.size_bytes
        media_mime = media_mime or blob.mime_type

    msg = Message(
        chat_id=chat_id,
        sender_id=current_user.id,
        reply_to_id=body.reply_to_id,
        forwarded_from_name=forwarded_from_name,
        type=msg_type,
        content=content,
        media_id=media_id,
        media_name=media_name,
        media_size=media_size,
        media_mime=media_mime,
        media_duration=media_duration,
    )
    db.add(msg)
    await db.flush()
    if msg.id > cm.last_read_msg_id:
        cm.last_read_msg_id = msg.id
    await db.commit()
    await db.refresh(msg)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    members = await _get_chat_member_ids(db, chat_id)
    await ws_manager.broadcast_to_users(members, {"type": "message:new", "message": serialized})
    return {"message": serialized}


@app.patch("/api/messages/{message_id}")
async def edit_message(
    message_id: int,
    body: EditMessageRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = await db.scalar(select(Message).where(Message.id == message_id, Message.deleted.is_(False)))
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages.")

    cleaned = body.content.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Content cannot be empty.")

    msg.content = cleaned
    msg.edited_at = utcnow()
    await db.commit()
    await db.refresh(msg)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    members = await _get_chat_member_ids(db, msg.chat_id)
    await ws_manager.broadcast_to_users(members, {"type": "message:edited", "message": serialized})
    return {"message": serialized}


@app.delete("/api/messages/{message_id}")
async def delete_message(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = await db.scalar(select(Message).where(Message.id == message_id, Message.deleted.is_(False)))
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")

    cm = await _get_membership(db, msg.chat_id, current_user.id)
    can_moderate = cm is not None and cm.role in {"owner", "admin"}
    if msg.sender_id != current_user.id and not can_moderate:
        raise HTTPException(status_code=403, detail="Cannot delete this message.")

    msg.deleted = True
    msg.content = ""

    chat = await db.scalar(select(Chat).where(Chat.id == msg.chat_id))
    if chat and chat.pinned_message_id == msg.id:
        chat.pinned_message_id = None

    await db.commit()
    members = await _get_chat_member_ids(db, msg.chat_id)
    await ws_manager.broadcast_to_users(
        members,
        {"type": "message:deleted", "chat_id": msg.chat_id, "message_id": msg.id},
    )
    return {"ok": True}


@app.post("/api/messages/{message_id}/react")
async def toggle_reaction(
    message_id: int,
    body: ReactionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = await db.scalar(select(Message).where(Message.id == message_id, Message.deleted.is_(False)))
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    cm = await _get_membership(db, msg.chat_id, current_user.id)
    if cm is None:
        raise HTTPException(status_code=403, detail="Access denied.")

    emoji = body.emoji.strip()
    existing = await db.scalar(
        select(MessageReaction).where(
            MessageReaction.message_id == message_id,
            MessageReaction.user_id == current_user.id,
            MessageReaction.emoji == emoji,
        )
    )
    if existing:
        await db.delete(existing)
    else:
        db.add(MessageReaction(message_id=message_id, user_id=current_user.id, emoji=emoji))
    await db.commit()

    # Build fresh aggregated reaction list for broadcast (per-recipient 'me' computed client-side too).
    rows = (
        await db.scalars(select(MessageReaction).where(MessageReaction.message_id == message_id))
    ).all()
    grouped: dict[str, list[int]] = {}
    for r in rows:
        grouped.setdefault(r.emoji, []).append(r.user_id)
    reactions_payload = [
        {"emoji": em, "count": len(uids), "user_ids": uids} for em, uids in grouped.items()
    ]

    members = await _get_chat_member_ids(db, msg.chat_id)
    await ws_manager.broadcast_to_users(
        members,
        {
            "type": "message:reaction",
            "chat_id": msg.chat_id,
            "message_id": msg.id,
            "reactions": reactions_payload,
        },
    )
    return {
        "reactions": [
            {"emoji": em, "count": len(uids), "me": current_user.id in uids}
            for em, uids in grouped.items()
        ]
    }


# ---------------------------------------------------------------------------
# Media Upload & Download
# ---------------------------------------------------------------------------


def _sanitize_filename(name: str | None) -> str:
    raw = Path(name or "file").name
    cleaned = re.sub(r"[^A-Za-z0-9._\-\u0400-\u04FF ]+", "_", raw).strip()
    return cleaned[:180] or "file"


@app.post("/api/media/upload")
async def upload_media(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    max_bytes = settings.max_upload_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 256)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"File exceeds {settings.max_upload_mb} MB limit.",
            )
        chunks.append(chunk)

    if total == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    raw_bytes = b"".join(chunks)
    media_id = uuid.uuid4().hex
    filename = _sanitize_filename(file.filename)
    mime_type = (file.content_type or "application/octet-stream").split(";")[0].strip().lower()
    if mime_type in {"", "application/octet-stream", "binary/octet-stream"}:
        ext = Path(filename).suffix.lower()
        mime_type = EXT_MIME_FALLBACK.get(ext, "application/octet-stream")

    disk_path: str | None = None
    data_bytes: bytes | None = raw_bytes
    if settings.media_storage == "disk":
        target_path = settings.upload_dir / f"{media_id}_{filename}"
        target_path.write_bytes(raw_bytes)
        disk_path = str(target_path)
        data_bytes = None

    blob = MediaBlob(
        id=media_id,
        uploader_id=current_user.id,
        filename=filename,
        mime_type=mime_type,
        size_bytes=total,
        data=data_bytes,
        disk_path=disk_path,
    )
    db.add(blob)
    await db.commit()

    return {
        "media_id": media_id,
        "url": f"/api/media/{media_id}",
        "filename": filename,
        "mime_type": mime_type,
        "size_bytes": total,
    }


@app.get("/api/media/{media_id}")
async def get_media(
    media_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    blob = await db.scalar(select(MediaBlob).where(MediaBlob.id == media_id))
    if blob is None:
        raise HTTPException(status_code=404, detail="Media not found.")

    disposition = "inline" if blob.mime_type in SAFE_INLINE_MIMES else "attachment"
    encoded_name = quote(blob.filename)
    headers = {
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Accept-Ranges": "bytes",
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{encoded_name}",
    }

    if blob.data is not None:
        data = blob.data
        total_len = len(data)
        range_hdr = request.headers.get("range", "").strip()
        if range_hdr.startswith("bytes="):
            m = re.match(r"bytes=(\d*)-(\d*)", range_hdr)
            if m:
                start_s, end_s = m.group(1), m.group(2)
                if start_s == "" and end_s != "":
                    suffix = min(total_len, int(end_s))
                    start = max(0, total_len - suffix)
                    end = total_len - 1
                else:
                    start = int(start_s) if start_s else 0
                    end = int(end_s) if end_s else total_len - 1
                if start >= total_len or start > end:
                    return Response(
                        status_code=416,
                        headers={"Content-Range": f"bytes */{total_len}", "Accept-Ranges": "bytes"},
                    )
                end = min(end, total_len - 1)
                chunk = data[start : end + 1]
                range_headers = {
                    **headers,
                    "Content-Range": f"bytes {start}-{end}/{total_len}",
                    "Content-Length": str(len(chunk)),
                }
                return Response(content=chunk, status_code=206, media_type=blob.mime_type, headers=range_headers)
        headers["Content-Length"] = str(total_len)
        return Response(content=data, media_type=blob.mime_type, headers=headers)
    if blob.disk_path and Path(blob.disk_path).exists():
        return FileResponse(path=blob.disk_path, media_type=blob.mime_type, headers=headers)
    raise HTTPException(status_code=404, detail="Media content unavailable.")


# ---------------------------------------------------------------------------
# WebSocket Real-Time & WebRTC Call Signaling
# ---------------------------------------------------------------------------


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(default="")):
    user_id = decode_access_token(token)
    if user_id is None:
        await websocket.close(code=4001)
        return

    async with AsyncSessionLocal() as db:
        user = await db.scalar(select(User).where(User.id == user_id))
        if user is None:
            await websocket.close(code=4001)
            return
        peers = await _get_user_peer_ids(db, user_id)

    became_online = await ws_manager.connect(user_id, websocket)
    if became_online:
        await ws_manager.broadcast_to_users(
            peers,
            {
                "type": "presence",
                "user_id": user_id,
                "is_online": True,
                "last_seen_at": iso_utc(utcnow()),
            },
        )

    try:
        while True:
            data = await websocket.receive_json()
            ev_type = data.get("type")

            if ev_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if ev_type == "typing":
                chat_id = data.get("chat_id")
                action = data.get("action", "typing")
                if not isinstance(chat_id, int):
                    continue
                async with AsyncSessionLocal() as db:
                    cm = await _get_membership(db, chat_id, user_id)
                    if cm is None:
                        continue
                    members = await _get_chat_member_ids(db, chat_id)
                    sender = await db.scalar(select(User).where(User.id == user_id))
                await ws_manager.broadcast_to_users(
                    members,
                    {
                        "type": "typing",
                        "chat_id": chat_id,
                        "user_id": user_id,
                        "display_name": sender.display_name if sender else "User",
                        "action": action,
                    },
                    exclude_user_id=user_id,
                )
                continue

            if ev_type in CALL_SIGNAL_TYPES:
                target_id = data.get("target_user_id")
                chat_id = data.get("chat_id")
                if not isinstance(target_id, int) or not isinstance(chat_id, int):
                    continue
                async with AsyncSessionLocal() as db:
                    sender_cm = await _get_membership(db, chat_id, user_id)
                    target_cm = await _get_membership(db, chat_id, target_id)
                    if sender_cm is None or target_cm is None:
                        continue
                    sender = await db.scalar(select(User).where(User.id == user_id))
                await ws_manager.send_to_user(
                    target_id,
                    {
                        **data,
                        "from_user_id": user_id,
                        "from_user": user_to_dict(sender, ws_manager.is_online) if sender else None,
                    },
                )

    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        went_offline = await ws_manager.disconnect(user_id, websocket)
        if went_offline:
            now = utcnow()
            async with AsyncSessionLocal() as db:
                user = await db.scalar(select(User).where(User.id == user_id))
                if user:
                    user.last_seen_at = now
                    await db.commit()
                peers = await _get_user_peer_ids(db, user_id)
            await ws_manager.broadcast_to_users(
                peers,
                {
                    "type": "presence",
                    "user_id": user_id,
                    "is_online": False,
                    "last_seen_at": iso_utc(now),
                },
            )


# ---------------------------------------------------------------------------
# Static Frontend & PWA Assets
# ---------------------------------------------------------------------------


@app.get("/")
async def serve_index():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/manifest.webmanifest")
async def serve_manifest():
    return FileResponse(WEB_DIR / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/sw.js")
async def serve_sw():
    return FileResponse(
        WEB_DIR / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache"},
    )


if WEB_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")
