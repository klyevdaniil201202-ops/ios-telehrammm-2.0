"""Batch serializers and query helpers for users, chats, messages, and collectibles."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Callable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Chat, ChatMember, CollectibleItem, Message, MessageReaction, User, iso_utc

_GIFT_MARKET_PATH = Path(__file__).with_name("gift_catalog_data.json")
try:
    _GIFT_MARKET_MAP = {
        g["id"]: g for g in json.loads(_GIFT_MARKET_PATH.read_text(encoding="utf-8"))
    }
except Exception:
    _GIFT_MARKET_MAP = {}


def media_url(media_id: str | None) -> str | None:
    return f"/api/media/{media_id}" if media_id else None


def user_to_dict(user: User, is_online_fn: Callable[[int], bool]) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "bio": user.bio,
        "avatar_url": media_url(user.avatar_media_id),
        "accent_color": user.accent_color,
        "phone_number": user.phone_number,
        "stars_balance": user.stars_balance,
        "is_premium": user.is_premium,
        "emoji_status": user.emoji_status,
        "name_color": user.name_color,
        "is_online": is_online_fn(user.id),
        "last_seen_at": iso_utc(user.last_seen_at),
    }


def collectible_to_dict(item: CollectibleItem, owner: User | None = None) -> dict:
    thumb_url = (
        f"https://fragment.com/file/gifts/{item.slug}/thumb.webp"
        if item.kind == "gift_nft"
        else None
    )
    nft_image_url = (
        f"https://nft.fragment.com/gift/{item.slug}-{item.serial_number}.medium.jpg"
        if item.kind == "gift_nft" and item.is_upgraded
        else thumb_url
    )
    market_info = _GIFT_MARKET_MAP.get(item.slug, {}) if item.kind == "gift_nft" else {}
    return {
        "id": item.id,
        "owner_id": item.owner_id,
        "owner_username": owner.username if owner else None,
        "owner_name": owner.display_name if owner else None,
        "kind": item.kind,
        "title": item.title,
        "slug": item.slug,
        "emoji": item.emoji,
        "serial_number": item.serial_number,
        "rarity": item.rarity,
        "backdrop_color": item.backdrop_color,
        "thumb_url": thumb_url,
        "nft_image_url": nft_image_url,
        "supply": market_info.get("supply"),
        "floor_rub": market_info.get("floor_rub"),
        "floor_ton": market_info.get("floor_ton"),
        "floor_stars": market_info.get("floor_stars"),
        "is_upgraded": item.is_upgraded,
        "model_name": item.model_name,
        "model_rarity": item.model_rarity,
        "backdrop_name": item.backdrop_name,
        "backdrop_rarity": item.backdrop_rarity,
        "pattern_emoji": item.pattern_emoji,
        "pattern_name": item.pattern_name,
        "pattern_rarity": item.pattern_rarity,
        "stars_price": item.stars_price,
        "sale_price": item.sale_price,
        "transfer_count": item.transfer_count,
        "sender_name": item.sender_name,
        "gift_message": item.gift_message,
        "pinned_on_profile": item.pinned_on_profile,
        "created_at": iso_utc(item.created_at),
    }


async def serialize_messages(
    db: AsyncSession,
    messages: list[Message],
    current_user_id: int,
    is_online_fn: Callable[[int], bool],
) -> list[dict]:
    if not messages:
        return []

    msg_ids = [m.id for m in messages]
    sender_ids = {m.sender_id for m in messages if m.sender_id is not None}
    reply_ids = {m.reply_to_id for m in messages if m.reply_to_id is not None}

    reply_map: dict[int, Message] = {}
    if reply_ids:
        reply_rows = (await db.scalars(select(Message).where(Message.id.in_(reply_ids)))).all()
        for r in reply_rows:
            reply_map[r.id] = r
            if r.sender_id is not None:
                sender_ids.add(r.sender_id)

    user_map: dict[int, User] = {}
    if sender_ids:
        user_rows = (await db.scalars(select(User).where(User.id.in_(sender_ids)))).all()
        user_map = {u.id: u for u in user_rows}

    reaction_rows = (
        await db.scalars(select(MessageReaction).where(MessageReaction.message_id.in_(msg_ids)))
    ).all()
    reactions_by_msg: dict[int, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    for rx in reaction_rows:
        reactions_by_msg[rx.message_id][rx.emoji].append(rx.user_id)

    result: list[dict] = []
    for msg in messages:
        sender = user_map.get(msg.sender_id) if msg.sender_id is not None else None
        reply_msg = reply_map.get(msg.reply_to_id) if msg.reply_to_id is not None else None
        reply_sender = (
            user_map.get(reply_msg.sender_id)
            if reply_msg and reply_msg.sender_id is not None
            else None
        )

        rx_list = []
        for emoji, uids in reactions_by_msg.get(msg.id, {}).items():
            rx_list.append(
                {
                    "emoji": emoji,
                    "count": len(uids),
                    "me": current_user_id in uids,
                }
            )

        reply_preview = None
        if reply_msg:
            if reply_msg.deleted:
                preview_text = "Удалённое сообщение"
            elif reply_msg.type == "voice":
                preview_text = "Голосовое сообщение"
            elif reply_msg.type == "video_note":
                preview_text = "Видеосообщение"
            elif reply_msg.type == "video":
                preview_text = reply_msg.content or "Видео"
            elif reply_msg.type == "image":
                preview_text = reply_msg.content or "Фотография"
            elif reply_msg.type == "file":
                preview_text = reply_msg.media_name or "Файл"
            elif reply_msg.type in {"sticker", "premium_emoji"}:
                preview_text = f"{reply_msg.content} Стикер"
            elif reply_msg.type == "gift":
                preview_text = "🎁 Подарок NFT"
            elif reply_msg.type == "stars":
                preview_text = "⭐ Звёзды"
            else:
                preview_text = reply_msg.content
            reply_preview = {
                "id": reply_msg.id,
                "sender_name": reply_sender.display_name if reply_sender else "User",
                "text": preview_text[:120],
            }

        payload = None
        if msg.payload_json and not msg.deleted:
            try:
                payload = json.loads(msg.payload_json)
            except Exception:
                payload = None

        result.append(
            {
                "id": msg.id,
                "chat_id": msg.chat_id,
                "sender_id": msg.sender_id,
                "sender": user_to_dict(sender, is_online_fn) if sender else None,
                "reply_to_id": msg.reply_to_id,
                "reply_preview": reply_preview,
                "forwarded_from_name": msg.forwarded_from_name,
                "type": msg.type,
                "content": "" if msg.deleted else msg.content,
                "payload": payload,
                "stars_count": msg.stars_count,
                "media_url": None if msg.deleted else media_url(msg.media_id),
                "media_name": None if msg.deleted else msg.media_name,
                "media_size": None if msg.deleted else msg.media_size,
                "media_mime": None if msg.deleted else msg.media_mime,
                "media_duration": None if msg.deleted else msg.media_duration,
                "reactions": rx_list,
                "edited_at": iso_utc(msg.edited_at),
                "deleted": msg.deleted,
                "created_at": iso_utc(msg.created_at),
            }
        )
    return result


async def build_user_chats_payload(
    db: AsyncSession,
    current_user_id: int,
    is_online_fn: Callable[[int], bool],
) -> list[dict]:
    my_memberships = (
        await db.scalars(select(ChatMember).where(ChatMember.user_id == current_user_id))
    ).all()
    if not my_memberships:
        return []

    chat_ids = [m.chat_id for m in my_memberships]
    membership_by_chat = {m.chat_id: m for m in my_memberships}

    chats = (await db.scalars(select(Chat).where(Chat.id.in_(chat_ids)))).all()
    all_members = (
        await db.scalars(select(ChatMember).where(ChatMember.chat_id.in_(chat_ids)))
    ).all()

    members_by_chat: dict[int, list[ChatMember]] = defaultdict(list)
    other_user_ids: set[int] = set()
    for cm in all_members:
        members_by_chat[cm.chat_id].append(cm)
        if cm.user_id != current_user_id:
            other_user_ids.add(cm.user_id)

    other_users: dict[int, User] = {}
    if other_user_ids:
        rows = (await db.scalars(select(User).where(User.id.in_(other_user_ids)))).all()
        other_users = {u.id: u for u in rows}

    latest_subq = (
        select(Message.chat_id, func.max(Message.id).label("max_id"))
        .where(Message.chat_id.in_(chat_ids), Message.deleted.is_(False))
        .group_by(Message.chat_id)
        .subquery()
    )
    latest_msgs = (
        await db.scalars(
            select(Message).join(
                latest_subq,
                (Message.chat_id == latest_subq.c.chat_id) & (Message.id == latest_subq.c.max_id),
            )
        )
    ).all()

    pinned_ids = [c.pinned_message_id for c in chats if c.pinned_message_id is not None]
    pinned_msgs_list: list[Message] = []
    if pinned_ids:
        pinned_msgs_list = (
            await db.scalars(select(Message).where(Message.id.in_(pinned_ids), Message.deleted.is_(False)))
        ).all()

    serialized_latest = await serialize_messages(db, latest_msgs, current_user_id, is_online_fn)
    latest_by_chat = {m["chat_id"]: m for m in serialized_latest}

    serialized_pinned = await serialize_messages(db, pinned_msgs_list, current_user_id, is_online_fn)
    pinned_by_id = {m["id"]: m for m in serialized_pinned}

    unread_by_chat: dict[int, int] = {}
    for cid in chat_ids:
        last_read = membership_by_chat[cid].last_read_msg_id
        cnt = await db.scalar(
            select(func.count(Message.id)).where(
                Message.chat_id == cid,
                Message.id > last_read,
                Message.deleted.is_(False),
                (Message.sender_id != current_user_id) | (Message.sender_id.is_(None)),
            )
        )
        unread_by_chat[cid] = int(cnt or 0)

    items: list[dict] = []
    for chat in chats:
        my_cm = membership_by_chat[chat.id]
        chat_cms = members_by_chat[chat.id]
        other_user_dict = None
        other_last_read = 0

        if chat.type == "direct":
            peer_cm = next((cm for cm in chat_cms if cm.user_id != current_user_id), None)
            if peer_cm and peer_cm.user_id in other_users:
                peer = other_users[peer_cm.user_id]
                other_user_dict = user_to_dict(peer, is_online_fn)
                other_last_read = peer_cm.last_read_msg_id
                title = peer.display_name
                avatar = other_user_dict["avatar_url"]
                accent = peer.name_color or peer.accent_color
                handle = peer.username
            else:
                title = chat.title or "Deleted User"
                avatar = media_url(chat.avatar_media_id)
                accent = chat.accent_color
                handle = None
        elif chat.type == "saved":
            title = "Избранное"
            avatar = None
            accent = "#3390ec"
            handle = None
            other_last_read = latest_by_chat[chat.id]["id"] if chat.id in latest_by_chat else 0
        else:
            title = chat.title
            avatar = media_url(chat.avatar_media_id)
            accent = chat.accent_color
            handle = chat.username
            other_reads = [cm.last_read_msg_id for cm in chat_cms if cm.user_id != current_user_id]
            other_last_read = max(other_reads) if other_reads else 0

        last_msg = latest_by_chat.get(chat.id)
        sort_ts = last_msg["created_at"] if last_msg else iso_utc(chat.created_at)

        items.append(
            {
                "id": chat.id,
                "type": chat.type,
                "title": title,
                "username": handle,
                "description": chat.description,
                "avatar_url": avatar,
                "accent_color": accent,
                "is_public": chat.is_public,
                "owner_id": chat.owner_id,
                "my_role": my_cm.role,
                "pinned": my_cm.pinned,
                "muted": my_cm.muted,
                "member_count": len(chat_cms),
                "unread_count": unread_by_chat.get(chat.id, 0),
                "last_read_msg_id": my_cm.last_read_msg_id,
                "other_last_read_msg_id": other_last_read,
                "other_user": other_user_dict,
                "last_message": last_msg,
                "pinned_message": pinned_by_id.get(chat.pinned_message_id) if chat.pinned_message_id else None,
                "sort_ts": sort_ts,
                "created_at": iso_utc(chat.created_at),
            }
        )

    items.sort(key=lambda x: (1 if x["pinned"] else 0, x["sort_ts"] or ""), reverse=True)
    return items
