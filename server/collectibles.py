"""Telegram-style Collectible NFTs (28 models), Transfers, P2P Market, +888 Numbers, Usernames, Stars & Stories."""

from __future__ import annotations

import json
import random
import re
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import get_current_user, normalize_username
from .database import get_db
from .models import (
    Chat,
    ChatMember,
    CollectibleItem,
    MediaBlob,
    Message,
    StarTransaction,
    Story,
    User,
    iso_utc,
    utcnow,
)
from .serializers import collectible_to_dict, media_url, serialize_messages, user_to_dict
from .ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["economy"])

PREMIUM_PRICE_STARS = 250
NUMBER_PRICE_STARS = 150
USERNAME_PRICE_STARS = 200
UPGRADE_NFT_STARS = 25
DAILY_BONUS_STARS = 500

STAR_PACKS = [
    {"stars": 50, "ref_rub": 99, "ref_usd": "0.99", "badge": ""},
    {"stars": 100, "ref_rub": 189, "ref_usd": "1.99", "badge": ""},
    {"stars": 250, "ref_rub": 449, "ref_usd": "4.99", "badge": "Популярный"},
    {"stars": 500, "ref_rub": 879, "ref_usd": "9.99", "badge": ""},
    {"stars": 1000, "ref_rub": 1690, "ref_usd": "18.99", "badge": "Хит"},
    {"stars": 2500, "ref_rub": 4190, "ref_usd": "46.99", "badge": ""},
    {"stars": 5000, "ref_rub": 8290, "ref_usd": "92.99", "badge": ""},
    {"stars": 10000, "ref_rub": 16490, "ref_usd": "184.99", "badge": "VIP"},
    {"stars": 50000, "ref_rub": 81900, "ref_usd": "899.00", "badge": "Кит"},
    {"stars": 100000, "ref_rub": 162900, "ref_usd": "1799.00", "badge": "Whale"},
]

PREMIUM_EMOJIS = [
    {"emoji": "💎", "name": "Алмаз", "anim": "sparkle"},
    {"emoji": "👑", "name": "Корона", "anim": "float"},
    {"emoji": "🔥", "name": "Пламя", "anim": "pulse"},
    {"emoji": "⚡", "name": "Молния", "anim": "zap"},
    {"emoji": "🚀", "name": "Ракета", "anim": "float"},
    {"emoji": "💖", "name": "Сердце", "anim": "beat"},
    {"emoji": "🌟", "name": "Звезда", "anim": "spin"},
    {"emoji": "🦊", "name": "Лис", "anim": "bounce"},
    {"emoji": "🛸", "name": "НЛО", "anim": "float"},
    {"emoji": "🦋", "name": "Бабочка", "anim": "bounce"},
    {"emoji": "🌈", "name": "Радуга", "anim": "sparkle"},
    {"emoji": "🎭", "name": "Маски", "anim": "pulse"},
]

PROFILE_COLORS = [
    "#3390ec",
    "#e17076",
    "#7bc862",
    "#ee7aae",
    "#eda86c",
    "#a695e7",
    "#06b6d4",
    "#f59e0b",
]

NFT_MODELS = [
    ("Gold Foil", "0.5%", "Mythic"),
    ("Holo Crystal", "1.5%", "Mythic"),
    ("Cyber Neon", "2.5%", "Epic"),
    ("Onyx Carbon", "4.0%", "Epic"),
    ("Sapphire Ice", "6.0%", "Rare"),
    ("Emerald Silk", "8.0%", "Rare"),
    ("Ruby Velvet", "10.0%", "Rare"),
    ("Classic Plush", "15.0%", "Common"),
]

NFT_BACKDROPS = [
    ("Onyx Black", "linear-gradient(135deg, #1f2937, #090d16)", "1.0%"),
    ("Cyber Violet", "linear-gradient(135deg, #7c3aed, #ec4899)", "2.5%"),
    ("Sunset Gold", "linear-gradient(135deg, #f59e0b, #dc2626)", "3.5%"),
    ("Emerald Glow", "linear-gradient(135deg, #10b981, #047857)", "5.0%"),
    ("Azure Ocean", "linear-gradient(135deg, #06b6d4, #2563eb)", "6.5%"),
    ("Velvet Rose", "linear-gradient(135deg, #f43f5e, #881337)", "8.0%"),
]

NFT_PATTERNS = [
    ("👑", "Royal Crown", "1.5%"),
    ("💎", "Diamond", "2.0%"),
    ("⚡", "Thunder", "3.0%"),
    ("🔥", "Flame", "4.0%"),
    ("✦", "Starlight", "5.0%"),
    ("🌸", "Sakura", "7.0%"),
]

_CATALOG_FILE = Path(__file__).with_name("gift_catalog_data.json")
GIFT_CATALOG = json.loads(_CATALOG_FILE.read_text(encoding="utf-8"))
GIFT_MAP = {g["id"]: g for g in GIFT_CATALOG}

FEATURED_NUMBERS = [
    {"digits": "00000007", "label": "+888 0000 0007", "price": 300},
    {"digits": "07777777", "label": "+888 0777 7777", "price": 350},
    {"digits": "08888888", "label": "+888 0888 8888", "price": 350},
    {"digits": "01010101", "label": "+888 0101 0101", "price": 220},
    {"digits": "00010001", "label": "+888 0001 0001", "price": 200},
    {"digits": "02223333", "label": "+888 0222 3333", "price": 180},
]

FEATURED_USERNAMES = [
    {"handle": "king", "price": 350},
    {"handle": "alpha", "price": 300},
    {"handle": "angel", "price": 280},
    {"handle": "boss", "price": 260},
    {"handle": "crypto", "price": 320},
    {"handle": "diamond", "price": 300},
    {"handle": "vibe", "price": 220},
    {"handle": "tokyo", "price": 240},
]


def _roll_nft_traits() -> dict:
    m_name, m_rar, tier = random.choice(NFT_MODELS)
    b_name, b_grad, b_rar = random.choice(NFT_BACKDROPS)
    p_emoji, p_name, p_rar = random.choice(NFT_PATTERNS)
    return {
        "rarity": tier,
        "model_name": m_name,
        "model_rarity": m_rar,
        "backdrop_name": b_name,
        "backdrop_color": b_grad,
        "backdrop_rarity": b_rar,
        "pattern_emoji": p_emoji,
        "pattern_name": p_name,
        "pattern_rarity": p_rar,
    }


def _nft_message_payload(item: CollectibleItem, transferred: bool = False, from_name: str | None = None) -> dict:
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
    return {
        "collectible_id": item.id,
        "kind": item.kind,
        "slug": item.slug,
        "title": item.title,
        "emoji": item.emoji,
        "thumb_url": thumb_url,
        "nft_image_url": nft_image_url,
        "serial_number": item.serial_number,
        "rarity": item.rarity,
        "is_upgraded": item.is_upgraded,
        "model_name": item.model_name,
        "model_rarity": item.model_rarity,
        "backdrop_name": item.backdrop_name,
        "backdrop_color": item.backdrop_color,
        "backdrop_rarity": item.backdrop_rarity,
        "pattern_emoji": item.pattern_emoji,
        "pattern_name": item.pattern_name,
        "pattern_rarity": item.pattern_rarity,
        "stars_price": item.stars_price,
        "transferred": transferred,
        "from_name": from_name,
    }


async def _get_or_create_dm_or_saved(db: AsyncSession, sender: User, target: User) -> Chat:
    if sender.id == target.id:
        saved = await db.scalar(
            select(Chat)
            .join(ChatMember, ChatMember.chat_id == Chat.id)
            .where(Chat.type == "saved", ChatMember.user_id == sender.id)
        )
        if saved:
            return saved
    low, high = sorted((sender.id, target.id))
    direct_key = f"{low}:{high}"
    chat = await db.scalar(select(Chat).where(Chat.direct_key == direct_key))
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
        db.add(ChatMember(chat_id=chat.id, user_id=sender.id, role="member"))
        db.add(ChatMember(chat_id=chat.id, user_id=target.id, role="member"))
    else:
        for uid in (sender.id, target.id):
            exists = await db.scalar(
                select(ChatMember).where(ChatMember.chat_id == chat.id, ChatMember.user_id == uid)
            )
            if exists is None:
                db.add(ChatMember(chat_id=chat.id, user_id=uid, role="member"))
    return chat


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------


class PremiumActivateRequest(BaseModel):
    emoji_status: str | None = Field(default=None, max_length=16)
    name_color: str | None = Field(default=None, max_length=16)


class BuyNumberRequest(BaseModel):
    digits: str | None = Field(default=None, max_length=16)
    equip: bool = True


class BuyUsernameRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=35)
    equip: bool = True


class EquipItemRequest(BaseModel):
    item_id: int


class SendGiftRequest(BaseModel):
    target_user_id: int
    template_id: str
    message: str = Field(default="", max_length=250)
    upgrade_to_nft: bool = True


class TransferNftRequest(BaseModel):
    target_user_id: int
    message: str = Field(default="", max_length=250)


class SellNftRequest(BaseModel):
    price: int | None = Field(default=None, ge=10, le=100000)


class TransferStarsRequest(BaseModel):
    target_user_id: int
    amount: int = Field(..., ge=1, le=10000)
    message: str = Field(default="", max_length=200)


class BuyStarsPackRequest(BaseModel):
    amount: int = Field(..., ge=1, le=100000)


class CreateStoryRequest(BaseModel):
    caption: str = Field(default="", max_length=300)
    media_id: str | None = None
    bg_color: str = Field(default="linear-gradient(135deg,#3390ec,#7c3aed)", max_length=96)


# ---------------------------------------------------------------------------
# Catalog, Curated Drops & P2P Market
# ---------------------------------------------------------------------------


@router.get("/economy/catalog")
async def get_catalog(
    kind: str | None = Query(default=None),
    rarity: str | None = Query(default=None),
    sort: str = Query(default="newest"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    items = (
        await db.scalars(
            select(CollectibleItem)
            .where(CollectibleItem.owner_id == current_user.id)
            .order_by(CollectibleItem.id.desc())
        )
    ).all()

    market_stmt = (
        select(CollectibleItem, User)
        .join(User, User.id == CollectibleItem.owner_id)
        .where(CollectibleItem.sale_price.is_not(None))
    )
    if kind in {"gift_nft", "number", "username"}:
        market_stmt = market_stmt.where(CollectibleItem.kind == kind)
    if rarity in {"Mythic", "Epic", "Rare", "Common"}:
        market_stmt = market_stmt.where(CollectibleItem.rarity == rarity)

    if sort == "price_asc":
        market_stmt = market_stmt.order_by(CollectibleItem.sale_price.asc())
    elif sort == "price_desc":
        market_stmt = market_stmt.order_by(CollectibleItem.sale_price.desc())
    elif sort == "serial_asc":
        market_stmt = market_stmt.order_by(CollectibleItem.serial_number.asc())
    else:
        market_stmt = market_stmt.order_by(CollectibleItem.id.desc())

    market_rows = (await db.execute(market_stmt.limit(60))).all()

    # Check which featured +888 numbers and @usernames are still available.
    taken_nums = set(
        (await db.scalars(select(CollectibleItem.slug).where(CollectibleItem.kind == "number"))).all()
    )
    taken_nicks = set(
        (await db.scalars(select(CollectibleItem.slug).where(CollectibleItem.kind == "username"))).all()
    ) | set((await db.scalars(select(User.username))).all())

    featured_numbers = [
        {**n, "available": n["digits"] not in taken_nums} for n in FEATURED_NUMBERS
    ]
    featured_usernames = [
        {**u, "available": u["handle"] not in taken_nicks} for u in FEATURED_USERNAMES
    ]

    txs = (
        await db.scalars(
            select(StarTransaction)
            .where(StarTransaction.user_id == current_user.id)
            .order_by(StarTransaction.id.desc())
            .limit(50)
        )
    ).all()
    all_tx_amounts = (
        await db.scalars(select(StarTransaction.amount).where(StarTransaction.user_id == current_user.id))
    ).all()
    stars_earned_total = sum(a for a in all_tx_amounts if a > 0)
    stars_spent_total = sum(-a for a in all_tx_amounts if a < 0)

    return {
        "stars_balance": current_user.stars_balance,
        "stars_earned_total": stars_earned_total,
        "stars_spent_total": stars_spent_total,
        "star_packs": STAR_PACKS,
        "is_premium": current_user.is_premium,
        "premium_price": PREMIUM_PRICE_STARS,
        "number_price": NUMBER_PRICE_STARS,
        "username_price": USERNAME_PRICE_STARS,
        "upgrade_price": UPGRADE_NFT_STARS,
        "daily_bonus": DAILY_BONUS_STARS,
        "gifts": GIFT_CATALOG,
        "featured_numbers": featured_numbers,
        "featured_usernames": featured_usernames,
        "premium_emojis": PREMIUM_EMOJIS,
        "profile_colors": PROFILE_COLORS,
        "owned_items": [collectible_to_dict(i, current_user) for i in items],
        "market_listings": [collectible_to_dict(item, owner) for item, owner in market_rows],
        "transactions": [
            {
                "id": t.id,
                "tx_code": f"STARS-{t.id:06d}",
                "kind": "in" if t.amount >= 0 else "out",
                "amount": t.amount,
                "description": t.description,
                "created_at": iso_utc(t.created_at),
            }
            for t in txs
        ],
    }


@router.get("/economy/nft/{item_id}")
async def get_nft_detail(
    item_id: int,
    _current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            select(CollectibleItem, User)
            .join(User, User.id == CollectibleItem.owner_id)
            .where(CollectibleItem.id == item_id)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="NFT не найден.")
    item, owner = row
    return {
        "item": collectible_to_dict(item, owner),
        "owner": user_to_dict(owner, ws_manager.is_online),
    }


@router.post("/economy/claim-daily")
async def claim_bonus_stars(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    current_user.stars_balance += DAILY_BONUS_STARS
    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=DAILY_BONUS_STARS,
            description="Бесплатное пополнение TeleFree Звёзд",
        )
    )
    await db.commit()
    await db.refresh(current_user)
    return {"user": user_to_dict(current_user, ws_manager.is_online), "added": DAILY_BONUS_STARS}


@router.post("/economy/buy-stars")
async def buy_stars_pack(
    body: BuyStarsPackRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    current_user.stars_balance += body.amount
    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=body.amount,
            description=f"Пополнение пакета +{body.amount} ⭐",
        )
    )
    await db.commit()
    await db.refresh(current_user)
    return {"user": user_to_dict(current_user, ws_manager.is_online), "added": body.amount}


@router.post("/economy/premium")
async def activate_or_update_premium(
    body: PremiumActivateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not current_user.is_premium:
        if current_user.stars_balance < PREMIUM_PRICE_STARS:
            raise HTTPException(
                status_code=400,
                detail=f"Недостаточно Звёзд (нужно {PREMIUM_PRICE_STARS} ⭐).",
            )
        current_user.stars_balance -= PREMIUM_PRICE_STARS
        current_user.is_premium = True
        if not current_user.emoji_status:
            current_user.emoji_status = "💎"
        db.add(
            StarTransaction(
                user_id=current_user.id,
                amount=-PREMIUM_PRICE_STARS,
                description="Активация TeleFree Premium",
            )
        )

    if body.emoji_status is not None:
        current_user.emoji_status = body.emoji_status.strip()[:16]
    if body.name_color is not None and re.match(r"^#[0-9a-fA-F]{6}$", body.name_color.strip()):
        current_user.name_color = body.name_color.strip()

    await db.commit()
    await db.refresh(current_user)
    payload = user_to_dict(current_user, ws_manager.is_online)
    await ws_manager.broadcast_to_users(ws_manager.online_user_ids(), {"type": "user:updated", "user": payload})
    return {"user": payload}


# ---------------------------------------------------------------------------
# +888 Numbers & Collectible Usernames
# ---------------------------------------------------------------------------


@router.post("/economy/buy-number")
async def buy_virtual_number(
    body: BuyNumberRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    price = NUMBER_PRICE_STARS
    if body.digits:
        digits = re.sub(r"\D+", "", body.digits)
        if len(digits) != 8:
            raise HTTPException(status_code=400, detail="Укажите ровно 8 цифр после +888.")
        featured = next((n for n in FEATURED_NUMBERS if n["digits"] == digits), None)
        if featured:
            price = featured["price"]
    else:
        digits = f"0{random.randint(100, 999)}{random.randint(1000, 9999)}"

    if current_user.stars_balance < price:
        raise HTTPException(status_code=400, detail=f"Недостаточно Звёзд (нужно {price} ⭐).")

    formatted = f"+888 {digits[:4]} {digits[4:]}"
    taken = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.kind == "number", CollectibleItem.slug == digits)
    )
    if taken:
        raise HTTPException(status_code=409, detail="Этот номер +888 уже занят.")

    total_nums = await db.scalar(select(func.count(CollectibleItem.id)).where(CollectibleItem.kind == "number"))
    traits = _roll_nft_traits()
    current_user.stars_balance -= price
    item = CollectibleItem(
        owner_id=current_user.id,
        kind="number",
        title=formatted,
        slug=digits,
        emoji="📱",
        serial_number=int(total_nums or 0) + 1,
        rarity=traits["rarity"],
        backdrop_color="linear-gradient(135deg, #0ea5e9, #2563eb)",
        backdrop_name="TON Blue",
        backdrop_rarity="4.0%",
        model_name="Anonymous +888",
        model_rarity="2.0%",
        pattern_emoji="📱",
        pattern_name="SIM Grid",
        pattern_rarity="5.0%",
        is_upgraded=True,
        stars_price=price,
        pinned_on_profile=True,
    )
    db.add(item)
    if body.equip:
        current_user.phone_number = formatted
    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=-price,
            description=f"Коллекционный номер {formatted}",
        )
    )
    await db.commit()
    await db.refresh(current_user)
    await db.refresh(item)
    return {"item": collectible_to_dict(item, current_user), "user": user_to_dict(current_user, ws_manager.is_online)}


@router.post("/economy/buy-username")
async def buy_collectible_username(
    body: BuyUsernameRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    handle = normalize_username(body.username)
    featured = next((u for u in FEATURED_USERNAMES if u["handle"] == handle), None)
    price = featured["price"] if featured else USERNAME_PRICE_STARS

    if current_user.stars_balance < price:
        raise HTTPException(status_code=400, detail=f"Недостаточно Звёзд (нужно {price} ⭐).")

    taken_user = await db.scalar(select(User).where(User.username == handle))
    taken_chat = await db.scalar(select(Chat).where(Chat.username == handle))
    taken_nft = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.kind == "username", CollectibleItem.slug == handle)
    )
    if taken_user or taken_chat or taken_nft:
        raise HTTPException(status_code=409, detail=f"@{handle} уже занят.")

    total_nicks = await db.scalar(select(func.count(CollectibleItem.id)).where(CollectibleItem.kind == "username"))
    traits = _roll_nft_traits()
    current_user.stars_balance -= price
    item = CollectibleItem(
        owner_id=current_user.id,
        kind="username",
        title=f"@{handle}",
        slug=handle,
        emoji="🏷️",
        serial_number=int(total_nicks or 0) + 1,
        rarity=traits["rarity"],
        backdrop_color="linear-gradient(135deg, #8b5cf6, #ec4899)",
        backdrop_name="Fragment Violet",
        backdrop_rarity="3.0%",
        model_name="Collectible @Handle",
        model_rarity="2.5%",
        pattern_emoji="@",
        pattern_name="Mention",
        pattern_rarity="4.0%",
        is_upgraded=True,
        stars_price=price,
        pinned_on_profile=True,
    )
    db.add(item)

    if body.equip:
        prev_handle = current_user.username
        prev_exists = await db.scalar(
            select(CollectibleItem).where(CollectibleItem.kind == "username", CollectibleItem.slug == prev_handle)
        )
        if prev_exists is None:
            db.add(
                CollectibleItem(
                    owner_id=current_user.id,
                    kind="username",
                    title=f"@{prev_handle}",
                    slug=prev_handle,
                    emoji="🏷️",
                    serial_number=int(total_nicks or 0) + 2,
                    rarity="Common",
                    backdrop_color="linear-gradient(135deg, #3390ec, #0284c7)",
                    is_upgraded=True,
                    stars_price=0,
                    pinned_on_profile=True,
                )
            )
        current_user.username = handle

    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=-price,
            description=f"Коллекционный юзернейм @{handle}",
        )
    )
    await db.commit()
    await db.refresh(current_user)
    await db.refresh(item)
    payload = user_to_dict(current_user, ws_manager.is_online)
    await ws_manager.broadcast_to_users(ws_manager.online_user_ids(), {"type": "user:updated", "user": payload})
    return {"item": collectible_to_dict(item, current_user), "user": payload}


@router.post("/economy/equip")
async def equip_collectible(
    body: EquipItemRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == body.item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Коллекционный предмет не найден.")

    if item.kind == "number":
        current_user.phone_number = item.title
    elif item.kind == "username":
        prev_handle = current_user.username
        if prev_handle != item.slug:
            taken = await db.scalar(select(User).where(User.username == item.slug))
            if taken and taken.id != current_user.id:
                raise HTTPException(status_code=409, detail="Этот юзернейм занят.")
            prev_exists = await db.scalar(
                select(CollectibleItem).where(CollectibleItem.kind == "username", CollectibleItem.slug == prev_handle)
            )
            if prev_exists is None:
                db.add(
                    CollectibleItem(
                        owner_id=current_user.id,
                        kind="username",
                        title=f"@{prev_handle}",
                        slug=prev_handle,
                        emoji="🏷️",
                        serial_number=1,
                        rarity="Common",
                        backdrop_color="linear-gradient(135deg, #3390ec, #0284c7)",
                        is_upgraded=True,
                        stars_price=0,
                        pinned_on_profile=True,
                    )
                )
            current_user.username = item.slug
    elif item.kind == "gift_nft":
        item.pinned_on_profile = not item.pinned_on_profile

    await db.commit()
    await db.refresh(current_user)
    await db.refresh(item)
    payload = user_to_dict(current_user, ws_manager.is_online)
    await ws_manager.broadcast_to_users(ws_manager.online_user_ids(), {"type": "user:updated", "user": payload})
    return {"user": payload, "item": collectible_to_dict(item, current_user)}


# ---------------------------------------------------------------------------
# NFT Gifts: Send, Upgrade, Wear, Transfer, Sell, Buy, Convert
# ---------------------------------------------------------------------------


@router.post("/economy/send-gift")
async def send_nft_gift(
    body: SendGiftRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    tpl = GIFT_MAP.get(body.template_id)
    if tpl is None:
        raise HTTPException(status_code=404, detail="Подарок не найден.")

    target = await db.scalar(select(User).where(User.id == body.target_user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Получатель не найден.")

    price = tpl["price"] + (UPGRADE_NFT_STARS if body.upgrade_to_nft else 0)
    if current_user.stars_balance < price:
        raise HTTPException(status_code=400, detail=f"Недостаточно Звёзд (нужно {price} ⭐).")

    existing_count = await db.scalar(
        select(func.count(CollectibleItem.id)).where(
            CollectibleItem.kind == "gift_nft",
            CollectibleItem.slug == tpl["id"],
        )
    )
    serial_no = int(existing_count or 0) + 1

    if body.upgrade_to_nft:
        traits = _roll_nft_traits()
    else:
        traits = {
            "rarity": "Common",
            "model_name": "Standard Gift",
            "model_rarity": "100%",
            "backdrop_name": "Classic",
            "backdrop_color": tpl["backdrop"],
            "backdrop_rarity": "100%",
            "pattern_emoji": "🎁",
            "pattern_name": "Gift Box",
            "pattern_rarity": "100%",
        }

    current_user.stars_balance -= price
    nft = CollectibleItem(
        owner_id=target.id,
        kind="gift_nft",
        title=tpl["title"],
        slug=tpl["id"],
        emoji=tpl["emoji"],
        serial_number=serial_no,
        is_upgraded=body.upgrade_to_nft,
        stars_price=price,
        sender_name=current_user.display_name,
        gift_message=body.message.strip(),
        pinned_on_profile=True,
        **traits,
    )
    db.add(nft)
    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=-price,
            description=f"Подарок {tpl['emoji']} {tpl['title']} #{serial_no} для @{target.username}",
        )
    )

    chat = await _get_or_create_dm_or_saved(db, current_user, target)
    await db.flush()

    msg = Message(
        chat_id=chat.id,
        sender_id=current_user.id,
        type="gift",
        content=body.message.strip() or f"Подарок: {tpl['title']} #{serial_no}",
        payload_json=json.dumps(_nft_message_payload(nft), ensure_ascii=False),
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await db.refresh(nft)
    await db.refresh(current_user)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    recipients = list({current_user.id, target.id})
    await ws_manager.broadcast_to_users(recipients, {"type": "message:new", "message": serialized})
    await ws_manager.broadcast_to_users(recipients, {"type": "chat:updated", "chat_id": chat.id})

    return {
        "message": serialized,
        "chat_id": chat.id,
        "nft": collectible_to_dict(nft, target),
        "user": user_to_dict(current_user, ws_manager.is_online),
    }


@router.post("/economy/nft/{item_id}/upgrade")
async def upgrade_gift_to_nft(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None or item.kind != "gift_nft":
        raise HTTPException(status_code=404, detail="Подарок не найден.")
    if item.is_upgraded:
        return {"item": collectible_to_dict(item, current_user), "user": user_to_dict(current_user, ws_manager.is_online)}

    if current_user.stars_balance < UPGRADE_NFT_STARS:
        raise HTTPException(status_code=400, detail=f"Для улучшения в NFT нужно {UPGRADE_NFT_STARS} ⭐.")

    current_user.stars_balance -= UPGRADE_NFT_STARS
    traits = _roll_nft_traits()
    for k, v in traits.items():
        setattr(item, k, v)
    item.is_upgraded = True
    item.stars_price += UPGRADE_NFT_STARS
    db.add(
        StarTransaction(
            user_id=current_user.id,
            amount=-UPGRADE_NFT_STARS,
            description=f"Улучшение {item.title} #{item.serial_number} в NFT",
        )
    )
    await db.commit()
    await db.refresh(item)
    await db.refresh(current_user)
    return {"item": collectible_to_dict(item, current_user), "user": user_to_dict(current_user, ws_manager.is_online)}


@router.post("/economy/nft/{item_id}/wear")
async def wear_nft_status(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="NFT не найден.")

    current_user.emoji_status = item.emoji
    await db.commit()
    await db.refresh(current_user)
    payload = user_to_dict(current_user, ws_manager.is_online)
    await ws_manager.broadcast_to_users(ws_manager.online_user_ids(), {"type": "user:updated", "user": payload})
    return {"user": payload}


@router.post("/economy/nft/{item_id}/transfer")
async def transfer_nft(
    item_id: int,
    body: TransferNftRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="NFT не найден в вашей коллекции.")
    if body.target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Нельзя передать NFT самому себе.")

    target = await db.scalar(select(User).where(User.id == body.target_user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Получатель не найден.")

    if item.kind == "username" and current_user.username == item.slug:
        raise HTTPException(
            status_code=400,
            detail="Этот @username сейчас активен для входа. Сначала переключитесь на другой юзернейм.",
        )
    if item.kind == "number" and current_user.phone_number == item.title:
        current_user.phone_number = None

    item.owner_id = target.id
    item.sale_price = None
    item.pinned_on_profile = True
    item.transfer_count += 1

    chat = await _get_or_create_dm_or_saved(db, current_user, target)
    await db.flush()

    msg = Message(
        chat_id=chat.id,
        sender_id=current_user.id,
        type="gift",
        content=body.message.strip() or f"Передан коллекционный NFT: {item.title} #{item.serial_number}",
        payload_json=json.dumps(
            _nft_message_payload(item, transferred=True, from_name=current_user.display_name),
            ensure_ascii=False,
        ),
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await db.refresh(item)
    await db.refresh(current_user)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    recipients = [current_user.id, target.id]
    await ws_manager.broadcast_to_users(recipients, {"type": "message:new", "message": serialized})
    await ws_manager.broadcast_to_users(recipients, {"type": "chat:updated", "chat_id": chat.id})
    await ws_manager.broadcast_to_users(
        ws_manager.online_user_ids(),
        {"type": "user:updated", "user": user_to_dict(current_user, ws_manager.is_online)},
    )

    return {
        "item": collectible_to_dict(item, target),
        "message": serialized,
        "chat_id": chat.id,
        "user": user_to_dict(current_user, ws_manager.is_online),
    }


@router.post("/economy/nft/{item_id}/sell")
async def list_nft_for_sale(
    item_id: int,
    body: SellNftRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="NFT не найден.")
    if body.price is not None and item.kind == "username" and current_user.username == item.slug:
        raise HTTPException(
            status_code=400,
            detail="Сначала смените активный @username на другой, чтобы выставить этот на продажу.",
        )

    item.sale_price = body.price
    await db.commit()
    await db.refresh(item)
    return {"item": collectible_to_dict(item, current_user)}


@router.post("/economy/nft/{item_id}/buy")
async def buy_listed_nft(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            select(CollectibleItem, User)
            .join(User, User.id == CollectibleItem.owner_id)
            .where(CollectibleItem.id == item_id)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Лот не найден.")
    item, seller = row

    if item.sale_price is None:
        raise HTTPException(status_code=400, detail="Этот NFT снят с продажи.")
    if item.owner_id == current_user.id:
        raise HTTPException(status_code=400, detail="Это уже ваш NFT.")
    if current_user.stars_balance < item.sale_price:
        raise HTTPException(status_code=400, detail=f"Недостаточно Звёзд (нужно {item.sale_price} ⭐).")

    price = item.sale_price
    current_user.stars_balance -= price
    seller.stars_balance += price

    if item.kind == "number" and seller.phone_number == item.title:
        seller.phone_number = None

    item.owner_id = current_user.id
    item.sale_price = None
    item.transfer_count += 1
    item.pinned_on_profile = True

    db.add(StarTransaction(user_id=current_user.id, amount=-price, description=f"Покупка NFT {item.title} #{item.serial_number}"))
    db.add(StarTransaction(user_id=seller.id, amount=price, description=f"Продажа NFT {item.title} #{item.serial_number}"))

    chat = await _get_or_create_dm_or_saved(db, current_user, seller)
    await db.flush()
    msg = Message(
        chat_id=chat.id,
        sender_id=current_user.id,
        type="gift",
        content=f"Куплен NFT {item.title} #{item.serial_number} за {price} ⭐",
        payload_json=json.dumps(_nft_message_payload(item, transferred=True, from_name=seller.display_name), ensure_ascii=False),
    )
    db.add(msg)
    await db.commit()
    await db.refresh(item)
    await db.refresh(current_user)
    await db.refresh(msg)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    await ws_manager.broadcast_to_users([current_user.id, seller.id], {"type": "message:new", "message": serialized})
    return {
        "item": collectible_to_dict(item, current_user),
        "user": user_to_dict(current_user, ws_manager.is_online),
    }


@router.post("/economy/nft/{item_id}/convert")
async def convert_gift_to_stars(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    item = await db.scalar(
        select(CollectibleItem).where(CollectibleItem.id == item_id, CollectibleItem.owner_id == current_user.id)
    )
    if item is None or item.kind != "gift_nft":
        raise HTTPException(status_code=404, detail="Подарок не найден.")
    refund = max(10, int(item.stars_price * 0.85))
    current_user.stars_balance += refund
    title = item.title
    serial = item.serial_number
    await db.delete(item)
    db.add(StarTransaction(user_id=current_user.id, amount=refund, description=f"Обмен {title} #{serial} на Звёзды"))
    await db.commit()
    await db.refresh(current_user)
    return {"refund": refund, "user": user_to_dict(current_user, ws_manager.is_online)}


# ---------------------------------------------------------------------------
# Stars Transfer, Star Reactions, Profile View & Stories
# ---------------------------------------------------------------------------


@router.post("/economy/transfer-stars")
async def transfer_stars(
    body: TransferStarsRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Нельзя перевести Звёзды самому себе.")

    target = await db.scalar(select(User).where(User.id == body.target_user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Получатель не найден.")

    if current_user.stars_balance < body.amount:
        raise HTTPException(status_code=400, detail="Недостаточно Звёзд.")

    current_user.stars_balance -= body.amount
    target.stars_balance += body.amount
    db.add(StarTransaction(user_id=current_user.id, amount=-body.amount, description=f"Перевод {body.amount} ⭐ для @{target.username}"))
    db.add(StarTransaction(user_id=target.id, amount=body.amount, description=f"Получено {body.amount} ⭐ от @{current_user.username}"))

    chat = await _get_or_create_dm_or_saved(db, current_user, target)
    await db.flush()
    msg = Message(
        chat_id=chat.id,
        sender_id=current_user.id,
        type="stars",
        content=body.message.strip() or f"Отправлено {body.amount} ⭐",
        payload_json=json.dumps({"amount": body.amount, "recipient_name": target.display_name}),
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await db.refresh(current_user)

    serialized = (await serialize_messages(db, [msg], current_user.id, ws_manager.is_online))[0]
    recipients = [current_user.id, target.id]
    await ws_manager.broadcast_to_users(recipients, {"type": "message:new", "message": serialized})
    await ws_manager.broadcast_to_users(recipients, {"type": "chat:updated", "chat_id": chat.id})
    return {"message": serialized, "chat_id": chat.id, "user": user_to_dict(current_user, ws_manager.is_online)}


@router.post("/messages/{message_id}/star-react")
async def send_star_reaction(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    msg = await db.scalar(select(Message).where(Message.id == message_id, Message.deleted.is_(False)))
    if msg is None:
        raise HTTPException(status_code=404, detail="Сообщение не найдено.")

    cm = await db.scalar(
        select(ChatMember).where(ChatMember.chat_id == msg.chat_id, ChatMember.user_id == current_user.id)
    )
    if cm is None:
        raise HTTPException(status_code=403, detail="Нет доступа.")
    if current_user.stars_balance < 1:
        raise HTTPException(status_code=400, detail="Недостаточно Звёзд.")

    current_user.stars_balance -= 1
    msg.stars_count += 1
    db.add(StarTransaction(user_id=current_user.id, amount=-1, description="Звёздная реакция ⭐ на сообщение"))
    if msg.sender_id and msg.sender_id != current_user.id:
        author = await db.scalar(select(User).where(User.id == msg.sender_id))
        if author:
            author.stars_balance += 1
            db.add(StarTransaction(user_id=author.id, amount=1, description=f"Получена ⭐ реакция от @{current_user.username}"))

    await db.commit()
    await db.refresh(current_user)

    members = list((await db.scalars(select(ChatMember.user_id).where(ChatMember.chat_id == msg.chat_id))).all())
    await ws_manager.broadcast_to_users(
        members,
        {"type": "message:stars", "chat_id": msg.chat_id, "message_id": msg.id, "stars_count": msg.stars_count},
    )
    return {"stars_count": msg.stars_count, "stars_balance": current_user.stars_balance}


@router.get("/users/{user_id}/profile")
async def get_user_full_profile(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target = await db.scalar(select(User).where(User.id == user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Пользователь не найден.")

    items = (
        await db.scalars(
            select(CollectibleItem)
            .where(CollectibleItem.owner_id == target.id)
            .order_by(CollectibleItem.id.desc())
        )
    ).all()

    is_self = target.id == current_user.id
    gifts = [
        collectible_to_dict(i, target)
        for i in items
        if i.kind == "gift_nft" and (is_self or i.pinned_on_profile)
    ]
    return {
        "user": user_to_dict(target, ws_manager.is_online),
        "gifts": gifts,
        "numbers": [collectible_to_dict(i, target) for i in items if i.kind == "number"],
        "usernames": [collectible_to_dict(i, target) for i in items if i.kind == "username"],
    }


@router.get("/stories")
async def list_stories(
    _current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cutoff = utcnow() - timedelta(hours=24)
    rows = (
        await db.execute(
            select(Story, User)
            .join(User, User.id == Story.user_id)
            .where(Story.created_at >= cutoff)
            .order_by(Story.id.desc())
            .limit(50)
        )
    ).all()
    return {
        "stories": [
            {
                "id": st.id,
                "user": user_to_dict(u, ws_manager.is_online),
                "caption": st.caption,
                "media_url": media_url(st.media_id),
                "bg_color": st.bg_color,
                "created_at": iso_utc(st.created_at),
            }
            for st, u in rows
        ]
    }


@router.post("/stories")
async def create_story(
    body: CreateStoryRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not body.caption.strip() and not body.media_id:
        raise HTTPException(status_code=400, detail="Добавьте текст или фото для истории.")
    if body.media_id:
        blob = await db.scalar(select(MediaBlob).where(MediaBlob.id == body.media_id))
        if blob is None:
            raise HTTPException(status_code=404, detail="Медиа не найдено.")

    st = Story(
        user_id=current_user.id,
        caption=body.caption.strip(),
        media_id=body.media_id,
        bg_color=body.bg_color.strip() or "linear-gradient(135deg,#3390ec,#7c3aed)",
    )
    db.add(st)
    await db.commit()
    await db.refresh(st)
    await ws_manager.broadcast_to_users(ws_manager.online_user_ids(), {"type": "story:new", "story_id": st.id})
    return {
        "story": {
            "id": st.id,
            "user": user_to_dict(current_user, ws_manager.is_online),
            "caption": st.caption,
            "media_url": media_url(st.media_id),
            "bg_color": st.bg_color,
            "created_at": iso_utc(st.created_at),
        }
    }


@router.delete("/stories/{story_id}")
async def delete_story(
    story_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    st = await db.scalar(select(Story).where(Story.id == story_id))
    if st is None:
        raise HTTPException(status_code=404, detail="История не найдена.")
    if st.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Можно удалять только свои истории.")
    await db.delete(st)
    await db.commit()
    return {"ok": True}
