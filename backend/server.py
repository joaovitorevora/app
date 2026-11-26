import asyncio
import hashlib
import hmac
import logging
import math
import os
import random
import re
import secrets
import smtplib
import ssl
import string
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Annotated, Literal, Optional

import bcrypt
import jwt
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, BeforeValidator, EmailStr, Field
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import bible  # noqa: E402
from questions_data import BADGE_CHARACTERS, CATEGORIES, STAGES, VERSES_OF_DAY  # noqa: E402
from questions_extra import EXTRA, SUMMARIES  # noqa: E402

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
JWT_SECRET = os.environ["JWT_SECRET"]
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "").strip().lower()
PAYMENT_PROVIDER = os.environ.get("PAYMENT_PROVIDER", "mock")
ENVIRONMENT = os.environ.get("ENVIRONMENT", "production").strip().lower()
SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
SMTP_USER = os.environ.get("SMTP_USER", "").strip()
SMTP_PASS = os.environ.get("SMTP_PASS", "")
ALLOWED_ORIGINS = [origin.strip().rstrip("/") for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",") if origin.strip()]
if not ALLOWED_ORIGINS and ENVIRONMENT == "development":
    ALLOWED_ORIGINS = ["http://localhost:8081", "http://localhost:19006", "http://localhost:3000"]
log = logging.getLogger("jornada")

INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("email", ASCENDING)], name="email", unique=True, sparse=True),
              IndexModel([("weekly_xp", DESCENDING)], name="weekly_xp"),
              IndexModel([("xp", DESCENDING)], name="xp"),
              IndexModel([("duel_wins", DESCENDING)], name="duel_wins")],
    "questions_bank": [IndexModel([("qid", ASCENDING)], name="qid", unique=True)],
    "generated_questions": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "reported_questions": [IndexModel([("status", ASCENDING)], name="status")],
    "promo_codes": [IndexModel([("code", ASCENDING)], name="code", unique=True)],
    "reset_codes": [IndexModel([("email", ASCENDING)], name="email")],
    "duel_rooms": [IndexModel([("match_id", ASCENDING)], name="match_id", unique=True)],
    "duel_participants": [IndexModel([("user_id", ASCENDING)], name="user_id")],
    "daily_streaks": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING)], name="user_date", unique=True)],
    "match_sessions": [IndexModel([("session_id", ASCENDING)], name="session_id", unique=True),
                       IndexModel([("expires_at", ASCENDING)], name="expires_at_ttl", expireAfterSeconds=0)],
    "roleta_spins": [IndexModel([("spin_id", ASCENDING)], name="spin_id", unique=True),
                     IndexModel([("expires_at", ASCENDING)], name="expires_at_ttl", expireAfterSeconds=0)],
}

PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    id: Optional[PyObjectId] = Field(default=None, alias="_id")
    model_config = {"populate_by_name": True}

    @classmethod
    def from_mongo(cls, doc):
        return cls(**doc) if doc else None

    def to_mongo(self):
        d = self.model_dump(by_alias=True, exclude_none=True)
        d.pop("_id", None)
        return d


class Report(BaseDocument):
    qid: str
    reason: str
    user_id: str
    question_text: str = ""
    status: str = "open"
    created_at: str


class Promo(BaseDocument):
    code: str
    kind: Literal["vip_days", "coins"]
    value: int
    max_uses: int = 100
    uses: int = 0
    created_at: str


# ---------- Question bank ----------
QUESTIONS: dict[str, dict] = {}
DISABLED: set[str] = set()


def fisher_yates(items: list, rng=random) -> list:
    a = list(items)
    for i in range(len(a) - 1, 0, -1):
        j = rng.randint(0, i)
        a[i], a[j] = a[j], a[i]
    return a


def book_of_ref(ref: str):
    m = re.match(r"^\s*(.+?)\s+(\d+)", ref)
    bi, _ = bible.find_book(m.group(1)) if m else (None, None)
    return bi, int(m.group(2)) if m else 1


def add_curated(qid, text, correct, wrong, ref, expl):
    bi, ch = book_of_ref(ref)
    QUESTIONS[qid] = {"id": qid, "category": bible.category_of(bi) if bi is not None else "cartas", "text": text,
                      "correct": correct, "wrong": wrong, "ref": ref, "explanation": expl, "book": bi, "chapter": ch}


def build_bank():
    for s_idx, (_cat, _title, qs) in enumerate(STAGES):
        for q_idx, (text, correct, w1, w2, w3, ref, expl) in enumerate(qs):
            add_curated(f"s{s_idx + 1}q{q_idx + 1}", text, correct, [w1, w2, w3], ref, expl)
    for book, qs in EXTRA.items():
        bi, _ = bible.find_book(book)
        for i, (text, correct, w1, w2, w3, cv, expl) in enumerate(qs):
            add_curated(f"b{bi}x{i + 1}", text, correct, [w1, w2, w3], f"{bible.BOOKS[bi]['name']} {cv}", expl)


def active(q) -> bool:
    return q["id"] not in DISABLED


def serve_q(q: dict, rng=random) -> dict:
    opts = fisher_yates([q["correct"], *q["wrong"]], rng)
    return {"id": q["id"], "category": q["category"], "text": q["text"], "options": opts,
            "correct_index": opts.index(q["correct"]), "ref": q["ref"], "explanation": q["explanation"]}


def sanitize_question(q: dict) -> dict:
    return {key: q[key] for key in ("id", "category", "text", "options", "ref")}


def pick_unseen(pool: list[dict], seen: set, n: int, rng=random) -> list[dict]:
    fresh = fisher_yates([q for q in pool if q["id"] not in seen], rng)
    if len(fresh) < n:  # pool esgotado: completa com já vistas (embaralhadas)
        fresh += fisher_yates([q for q in pool if q["id"] in seen], rng)
    return fresh[:n]


def random_questions(n: int, category: Optional[str] = None, rng=random, seen: Optional[set] = None) -> list[dict]:
    pool = [q for q in QUESTIONS.values() if active(q) and (not category or q["category"] == category)]
    return pick_unseen(pool, seen or set(), n, rng)


async def cache_generated(qs: list[dict]):
    for q in qs:
        QUESTIONS[q["id"]] = q
        await db.generated_questions.update_one({"id": q["id"]}, {"$set": q}, upsert=True)


async def generate_for(bi: int, ch_from: int, ch_to: int, n: int, exclude: set) -> list[dict]:
    out, tries = [], 0
    while len(out) < n and tries < n * 6:
        tries += 1
        q = bible.gen_book_question(bi, ch_from, ch_to)
        if q and q["id"] not in exclude and q["id"] not in DISABLED and all(o["id"] != q["id"] for o in out):
            out.append(q)
    await cache_generated(out)
    return out


STAGE_SIZE = 6
GAME_TIME_LIMIT = 20
GAME_SESSION_TTL = timedelta(minutes=30)


async def stage_questions(bi: int, si: int, seen: set) -> list[dict]:
    a, b = bible.stage_ranges(bi)[si]
    book_qs = [q for q in QUESTIONS.values() if q.get("book") == bi and active(q)]
    in_range = [q for q in book_qs if a <= q.get("chapter", 0) <= b]
    curated_r = [q for q in in_range if not q.get("generated") and q["id"] not in seen]
    gen_r = [q for q in in_range if q.get("generated") and q["id"] not in seen]
    chosen = fisher_yates(curated_r)[:4] + fisher_yates(gen_r)
    chosen = chosen[:STAGE_SIZE]
    if len(chosen) < STAGE_SIZE:  # banco do livro baixo: gera novas perguntas reais do texto bíblico
        chosen += await generate_for(bi, a, b, STAGE_SIZE - len(chosen), seen | {q["id"] for q in chosen})
    if len(chosen) < STAGE_SIZE:
        chosen += pick_unseen([q for q in book_qs if q not in chosen], seen, STAGE_SIZE - len(chosen))
    return fisher_yates(chosen)


async def create_game_session(u: dict, mode: str, questions: list[dict], **context) -> dict:
    started_at = now()
    session_id = uuid.uuid4().hex
    question_ids = [q["id"] for q in questions]
    served_questions = [serve_q(q) for q in questions]
    question_options = [q["options"] for q in served_questions]
    session = {"session_id": session_id, "user_id": str(u["_id"]), "mode": mode,
               "question_ids": question_ids, "question_options": question_options,
               "answers": [], "answered_count": 0, "started_at": started_at,
               "question_started_at": started_at,
               "expires_at": started_at + GAME_SESSION_TTL, **context}
    await db.match_sessions.insert_one(session)
    public_questions = []
    for q in served_questions:
        public_questions.append(sanitize_question(q))
    return {"session_id": session_id, "questions": public_questions}


# ---------- Users / auth ----------
bearer = HTTPBearer(auto_error=False)
AVATARS = ["dove", "crown", "lamb", "lion", "fish", "star", "book", "flame", "anchor", "heart"]
PREMIUM_AVATARS = {"diamond": 250, "trophy": 250, "sparkles": 250, "rose": 250}
MAX_HEARTS, HEART_SECONDS = 5, 20 * 60
POWERUP_COST = {"fifty": 20, "hint": 15, "time": 10}
BOOK_UNLOCK_COST = 300
ADS_PER_DAY = 5
PRODUCTS = {
    "vip_monthly": {"title": "Passe Discípulo VIP · Mensal", "price": "R$ 14,90", "kind": "vip", "days": 30},
    "vip_yearly": {"title": "Passe Discípulo VIP · Anual", "price": "R$ 119,90", "kind": "vip", "days": 365, "tag": "Economize 33%"},
    "coins_punhado": {"title": "Punhado de Talentos", "price": "R$ 4,90", "kind": "coins", "coins": 500},
    "coins_bau": {"title": "Baú do Rei", "price": "R$ 12,90", "kind": "coins", "coins": 1500, "tag": "Popular"},
    "coins_tesouro": {"title": "Tesouro de Salomão", "price": "R$ 29,90", "kind": "coins", "coins": 5000, "tag": "Melhor valor"},
}
ITEMS = {
    "fifty_x3": {"title": "3x 50/50", "cost": 50, "inv": "fifty", "qty": 3},
    "hint_x3": {"title": "3x Consultar o Pergaminho", "cost": 40, "inv": "hint", "qty": 3},
    "time_x3": {"title": "3x Tempo Extra", "cost": 25, "inv": "time", "qty": 3},
    **{f"avatar_{k}": {"title": f"Avatar {k}", "cost": v, "avatar": k} for k, v in PREMIUM_AVATARS.items()},
}


def now() -> datetime:
    return datetime.now(timezone.utc)


def today() -> str:
    return now().date().isoformat()


def week_id() -> str:
    y, w, _ = now().isocalendar()
    return f"{y}-W{w}"


def is_vip(u) -> bool:
    return bool(u.get("vip_until")) and datetime.fromisoformat(u["vip_until"]) > now()


def unlimited(u) -> bool:
    return bool(u.get("unlimited_resources"))


def make_token(uid: str) -> str:
    return jwt.encode({"sub": uid, "exp": now() + timedelta(days=30), "iat": now()}, JWT_SECRET, algorithm="HS256")


def user_from_token(token: str) -> Optional[str]:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])["sub"]
    except Exception:
        return None


def new_user_doc(guest: bool, username: str, email: Optional[str] = None, pw: Optional[str] = None) -> dict:
    doc = {"username": username, "avatar": random.choice(AVATARS), "guest": guest, "created_at": now().isoformat(),
           "role": "user", "xp": 0, "weekly_xp": 0, "week_id": week_id(), "coins": 100, "hearts": MAX_HEARTS,
           "hearts_updated_at": now().isoformat(), "streak": 0, "last_play_date": None,
           "duel_wins": 0, "duel_losses": 0, "duel_draws": 0, "duel_win_streak": 0, "duel_best_streak": 0,
           "answered": 0, "correct": 0, "category_stats": {}, "verses_unlocked": [], "badges": [],
           "crown_meter": 0, "stage_stars": {}, "daily_done": None, "daily_done_date": None, "verse_refill_date": None,
           "seen_q": [], "missed_q": [], "book_seals": [], "unlocked_books": [], "inventory": {},
           "owned_avatars": [], "vip_until": None, "unlimited_resources": False, "ads": {}, "last_reward_coins": 0}
    if email:
        doc["email"] = email.lower()
        doc["password_hash"] = bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()
    return doc


async def current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    uid = user_from_token(creds.credentials) if creds else None
    user = await db.users.find_one({"_id": ObjectId(uid)}) if uid and ObjectId.is_valid(uid) else None
    if not user:
        raise HTTPException(401, "Sessão expirada. Entre novamente.")
    for k, v in new_user_doc(True, "").items():  # migração suave de campos novos
        user.setdefault(k, v)
    return await refresh_hearts(user)


async def admin_user(u=Depends(current_user)) -> dict:
    if u.get("role") != "admin":
        raise HTTPException(403, "Acesso restrito a administradores.")
    return u


async def refresh_hearts(u: dict) -> dict:
    upd = {}
    last = datetime.fromisoformat(u["hearts_updated_at"])
    if u["hearts"] < MAX_HEARTS:
        gained = int((now() - last).total_seconds() // HEART_SECONDS)
        if gained:
            u["hearts"] = min(MAX_HEARTS, u["hearts"] + gained)
            u["hearts_updated_at"] = (last + timedelta(seconds=gained * HEART_SECONDS)).isoformat()
            upd.update(hearts=u["hearts"], hearts_updated_at=u["hearts_updated_at"])
    if u.get("week_id") != week_id():
        u["weekly_xp"], u["week_id"] = 0, week_id()
        upd.update(weekly_xp=0, week_id=u["week_id"])
    if upd:
        await db.users.update_one({"_id": u["_id"]}, {"$set": upd})
    return u


def rank_of(level: int) -> str:
    return ("Iniciante na Palavra" if level < 5 else "Discípulo" if level < 10
            else "Estudioso" if level < 20 else "Mestre das Escrituras")


ACHIEVEMENTS = [
    ("primeiros_passos", "Primeiros Passos", "Responda sua primeira pergunta", lambda u: u["answered"] >= 1),
    ("leitor_proverbios", "Leitor de Provérbios", "Acerte 10 perguntas de Poéticos & Sabedoria",
     lambda u: u["category_stats"].get("poeticos", {}).get("c", 0) >= 10),
    ("ofensiva_7", "7 Dias de Ofensiva", "Jogue 7 dias seguidos", lambda u: u["streak"] >= 7),
    ("primeira_vitoria", "Primeira Vitória", "Vença um duelo 1v1", lambda u: u["duel_wins"] >= 1),
    ("invicto_5", "Invicto no 1v1", "Vença 5 duelos seguidos", lambda u: u["duel_best_streak"] >= 5),
    ("coroado", "Primeira Coroa", "Conquiste um personagem na Roleta", lambda u: len(u["badges"]) >= 1),
    ("colecionador", "Colecionador", "Conquiste os 6 personagens", lambda u: len(u["badges"]) >= 6),
    ("selo_livro", "Selo do Livro", "Complete todas as fases de um livro", lambda u: len(u.get("book_seals", [])) >= 1),
    ("perfeccionista", "Perfeccionista", "Faça 3 estrelas em 3 fases",
     lambda u: sum(1 for s in u["stage_stars"].values() if s == 3) >= 3),
    ("leitor_dedicado", "Leitor Dedicado", "Desbloqueie 25 versículos", lambda u: len(u["verses_unlocked"]) >= 25),
    ("estudioso", "Estudioso", "Alcance o nível 10", lambda u: 1 + u["xp"] // 200 >= 10),
]


def achievements_of(u: dict) -> list[dict]:
    return [{"id": a, "title": t, "description": d, "unlocked": bool(f(u))} for a, t, d, f in ACHIEVEMENTS]


def ads_left(u) -> int:
    a = u.get("ads") or {}
    return ADS_PER_DAY - (a.get("count", 0) if a.get("date") == today() else 0)


def public_user(u: dict) -> dict:
    for k, v in new_user_doc(True, "").items():
        u.setdefault(k, v)
    level = 1 + u["xp"] // 200
    stats = u["category_stats"]
    strongest = max((k for k in stats if stats[k].get("c")),
                    key=lambda k: (stats[k]["c"], stats[k]["c"] / max(stats[k].get("a", 1), 1)), default=None)
    next_heart = None
    if u["hearts"] < MAX_HEARTS:
        nxt = datetime.fromisoformat(u["hearts_updated_at"]) + timedelta(seconds=HEART_SECONDS)
        next_heart = max(0, int((nxt - now()).total_seconds()))
    return {
        "id": str(u["_id"]), "username": u["username"], "avatar": u["avatar"], "email": u.get("email"),
        "guest": u["guest"], "role": u.get("role", "user"), "xp": u["xp"], "weekly_xp": u["weekly_xp"],
        "coins": u["coins"], "hearts": u["hearts"], "max_hearts": MAX_HEARTS, "next_heart_in": next_heart,
        "level": level, "level_progress": (u["xp"] % 200) / 200, "rank": rank_of(level),
        "streak": u["streak"], "duel_wins": u["duel_wins"], "duel_losses": u["duel_losses"],
        "duel_draws": u.get("duel_draws", 0), "duel_win_streak": u["duel_win_streak"],
        "accuracy": round(100 * u["correct"] / u["answered"]) if u["answered"] else 0,
        "answered": u["answered"], "correct": u["correct"],
        "strongest_category": strongest, "verses_unlocked": len(u["verses_unlocked"]),
        "badges": u["badges"], "crown_meter": u["crown_meter"],
        "daily_done": u.get("daily_done_date") == today() or u.get("daily_done") == today(),
        "verse_refill_available": u.get("verse_refill_date") != today(),
        "achievements": achievements_of(u),
        "vip": is_vip(u), "vip_until": u.get("vip_until"), "unlimited": unlimited(u),
        "inventory": u.get("inventory", {}), "owned_avatars": u.get("owned_avatars", []),
        "book_seals": [bible.BOOKS[i]["name"] for i in u.get("book_seals", [])],
        "missed_count": len(u.get("missed_q", [])), "seen_count": len(u.get("seen_q", [])),
        "ads_left": ads_left(u), "last_reward_coins": u.get("last_reward_coins", 0),
    }


async def apply_results(u: dict, results: list, xp: int, coins: int, extra_set: Optional[dict] = None) -> dict:
    """Atualiza estatísticas, ofensiva, XP, histórico de perguntas e versículos."""
    inc = {"xp": xp, "weekly_xp": xp, "coins": coins, "answered": len(results),
           "correct": sum(1 for r in results if r["correct"])}
    for r in results:
        cat = QUESTIONS.get(r["qid"], {}).get("category") or r.get("category")
        if cat:
            inc[f"category_stats.{cat}.a"] = inc.get(f"category_stats.{cat}.a", 0) + 1
            if r["correct"]:
                inc[f"category_stats.{cat}.c"] = inc.get(f"category_stats.{cat}.c", 0) + 1
    st = {} if extra_set is None else dict(extra_set)
    t = today()
    if u.get("last_play_date") != t:
        yest = (now().date() - timedelta(days=1)).isoformat()
        st["streak"] = u["streak"] + 1 if u.get("last_play_date") == yest else 1
        st["last_play_date"] = t
        with suppress(Exception):
            await db.daily_streaks.insert_one({"user_id": str(u["_id"]), "date": t, "streak": st["streak"]})
    known = [r for r in results if r["qid"] in QUESTIONS]
    refs = [QUESTIONS[r["qid"]]["ref"] for r in known if r["correct"]]
    upd = {"$inc": inc}
    if st:
        upd["$set"] = st
    add = {"seen_q": {"$each": [r["qid"] for r in known]}}
    if refs:
        add["verses_unlocked"] = {"$each": refs}
    missed = [r["qid"] for r in known if not r["correct"]]
    if missed:
        add["missed_q"] = {"$each": missed}
    upd["$addToSet"] = add
    before = {a["id"] for a in achievements_of(u) if a["unlocked"]}
    await db.users.update_one({"_id": u["_id"]}, upd)
    fixed = [r["qid"] for r in known if r["correct"]]
    if fixed:
        await db.users.update_one({"_id": u["_id"]}, {"$pull": {"missed_q": {"$in": fixed}}})
    nu = await db.users.find_one({"_id": u["_id"]})
    new_ach = [a for a in achievements_of(public_user(nu) and nu) if a["unlocked"] and a["id"] not in before]
    return {"user": public_user(nu), "new_achievements": new_ach}


# ---------- App ----------
app = FastAPI()
api = APIRouter(prefix="/api")


@app.get("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    username: str = Field(min_length=2, max_length=24)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    code: str
    password: str = Field(min_length=6, max_length=128)


class LinkIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


def auth_resp(u: dict) -> dict:
    return {"token": make_token(str(u["_id"])), "user": public_user(u)}


def send_reset_email_sync(email: str, code: str) -> None:
    message = EmailMessage()
    message["Subject"] = "Redefinição de senha"
    message["From"] = os.environ.get("SMTP_FROM", SMTP_USER)
    message["To"] = email
    message.set_content(f"Use este código para redefinir sua senha: {code}\nEle expira em 15 minutos.")
    with smtplib.SMTP(SMTP_HOST, 587, timeout=10) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(SMTP_USER, SMTP_PASS)
        smtp.send_message(message)


async def send_reset_code(email: str, code: str) -> None:
    if SMTP_HOST and SMTP_USER and SMTP_PASS:
        try:
            await asyncio.to_thread(send_reset_email_sync, email, code)
        except Exception:
            log.exception("Could not send password reset email")
    elif ENVIRONMENT == "development":
        log.info("Password reset code for %s: %s", email, code)
    else:
        log.error("Password reset SMTP is not configured")


async def role_for(email: str) -> str:
    return "admin" if ADMIN_EMAIL and email.strip().lower() == ADMIN_EMAIL else "user"


@api.post("/auth/register")
async def register(x: RegisterIn):
    if await db.users.find_one({"email": x.email.lower()}):
        raise HTTPException(409, "Este e-mail já está cadastrado.")
    doc = new_user_doc(False, x.username.strip(), x.email, x.password)
    doc["role"] = await role_for(x.email)
    doc["_id"] = (await db.users.insert_one(doc)).inserted_id
    return auth_resp(doc)


@api.post("/auth/login")
async def login(x: LoginIn):
    u = await db.users.find_one({"email": x.email.lower()})
    if not u or not bcrypt.checkpw(x.password.encode(), u["password_hash"].encode()):
        raise HTTPException(401, "E-mail ou senha incorretos.")
    return auth_resp(await refresh_hearts(u))


@api.post("/auth/guest")
async def guest():
    doc = new_user_doc(True, f"Convidado{random.randint(1000, 9999)}")
    doc["_id"] = (await db.users.insert_one(doc)).inserted_id
    return auth_resp(doc)


@api.post("/auth/link")
async def link(x: LinkIn, u=Depends(current_user)):
    if not u["guest"]:
        raise HTTPException(409, "Esta conta já está vinculada.")
    if await db.users.find_one({"email": x.email.lower()}):
        raise HTTPException(409, "Este e-mail já está cadastrado.")
    pw = bcrypt.hashpw(x.password.encode(), bcrypt.gensalt()).decode()
    await db.users.update_one({"_id": u["_id"]}, {"$set": {"email": x.email.lower(), "password_hash": pw, "guest": False,
                                                          "role": await role_for(x.email)}})
    return auth_resp(await db.users.find_one({"_id": u["_id"]}))


@api.post("/auth/forgot-password")
async def forgot(x: ForgotIn):
    email = x.email.lower()
    code = f"{secrets.randbelow(1_000_000):06d}"
    u = await db.users.find_one({"email": email})
    if u:
        salt = secrets.token_hex(16)
        code_hash = hashlib.sha256(f"{salt}:{code}".encode()).hexdigest()
        await db.reset_codes.delete_many({"email": email})
        await db.reset_codes.insert_one({"email": email, "code_hash": code_hash, "salt": salt, "attempts": 0,
                                         "expires_at": (now() + timedelta(minutes=15)).isoformat()})
        await send_reset_code(email, code)
    return {"message": "Se o e-mail estiver cadastrado, enviaremos as instruções."}


@api.post("/auth/reset-password")
async def reset(x: ResetIn):
    email = x.email.lower()
    current = now().isoformat()
    r = await db.reset_codes.find_one({"email": email, "expires_at": {"$gt": current}})
    if not r:
        raise HTTPException(400, "Código inválido ou expirado.")
    attempted = await db.reset_codes.find_one_and_update(
        {"_id": r["_id"], "expires_at": {"$gt": current},
         "$or": [{"attempts": {"$lt": 5}}, {"attempts": {"$exists": False}}]},
        {"$inc": {"attempts": 1}}, return_document=ReturnDocument.AFTER,
    )
    if not attempted:
        await db.reset_codes.delete_one({"_id": r["_id"]})
        raise HTTPException(400, "Código inválido ou expirado.")
    submitted_hash = hashlib.sha256(f"{attempted['salt']}:{x.code}".encode()).hexdigest()
    if not hmac.compare_digest(submitted_hash, attempted["code_hash"]):
        if attempted["attempts"] >= 5:
            await db.reset_codes.delete_one({"_id": attempted["_id"]})
        raise HTTPException(400, "Código inválido ou expirado.")
    consumed = await db.reset_codes.delete_one({"_id": attempted["_id"], "code_hash": attempted["code_hash"]})
    if not consumed.deleted_count:
        raise HTTPException(400, "Código inválido ou expirado.")
    pw = bcrypt.hashpw(x.password.encode(), bcrypt.gensalt()).decode()
    await db.users.update_one({"email": email}, {"$set": {"password_hash": pw}})
    return {"message": "Senha alterada com sucesso."}


@api.get("/me")
async def me(u=Depends(current_user)):
    return public_user(u)


class ProfileIn(BaseModel):
    username: Optional[str] = Field(default=None, min_length=2, max_length=24)
    avatar: Optional[str] = None


@api.put("/me")
async def update_me(x: ProfileIn, u=Depends(current_user)):
    st = {}
    if x.username:
        st["username"] = x.username.strip()
    if x.avatar in AVATARS or (x.avatar in PREMIUM_AVATARS and (x.avatar in u["owned_avatars"] or is_vip(u) or unlimited(u))):
        st["avatar"] = x.avatar
    elif x.avatar:
        raise HTTPException(403, "Compre este avatar na Loja primeiro.")
    if st:
        await db.users.update_one({"_id": u["_id"]}, {"$set": st})
    return public_user(await db.users.find_one({"_id": u["_id"]}))


# ---------- Trilha por livros ----------
def book_status(u: dict, bi: int) -> dict:
    ranges = bible.stage_ranges(bi)
    stars = [u["stage_stars"].get(f"{bi}-{si}", 0) for si in range(len(ranges))]
    done = sum(1 for s in stars if s)
    prev_done = bi == 0 or all(u["stage_stars"].get(f"{bi - 1}-{si}", 0) for si in range(len(bible.stage_ranges(bi - 1))))
    unlocked = prev_done or bi in (0, 39) or bi in u["unlocked_books"] or unlimited(u) or bi in u.get("book_seals", [])
    b = bible.BOOKS[bi]
    return {"idx": bi, "name": b["name"], "testament": "AT" if bi < 39 else "NT", "category": bible.category_of(bi),
            "chapters": len(b["chapters"]), "stages_total": len(ranges), "stages_done": done, "stars": sum(stars),
            "unlocked": unlocked, "completed": done == len(ranges), "sealed": bi in u.get("book_seals", []),
            "_stars": stars, "_ranges": ranges}


@api.get("/books")
async def books(u=Depends(current_user)):
    return [{k: v for k, v in book_status(u, i).items() if not k.startswith("_")} for i in range(len(bible.BOOKS))]


@api.get("/books/{bi}")
async def book_detail(bi: int, u=Depends(current_user)):
    if not 0 <= bi < len(bible.BOOKS):
        raise HTTPException(404, "Livro não encontrado.")
    s = book_status(u, bi)
    stages = []
    for si, ((a, b), st) in enumerate(zip(s["_ranges"], s["_stars"])):
        stages.append({"stage": si, "title": f"Capítulos {a}" + (f"–{b}" if b > a else ""), "stars": st,
                       "unlocked": s["unlocked"] and (si == 0 or s["_stars"][si - 1] > 0)})
    out = {k: v for k, v in s.items() if not k.startswith("_")}
    curated = sum(1 for q in QUESTIONS.values() if q.get("book") == bi and active(q))
    return {**out, "stages": stages, "summary": SUMMARIES.get(s["name"], ""), "questions_available": curated,
            "unlock_cost": BOOK_UNLOCK_COST}


@api.post("/books/{bi}/unlock")
async def book_unlock(bi: int, u=Depends(current_user)):
    if book_status(u, bi)["unlocked"]:
        return public_user(u)
    update: dict = {"$addToSet": {"unlocked_books": bi}}
    query = {"_id": u["_id"], "unlocked_books": {"$ne": bi}}
    if not unlimited(u):
        query["coins"] = {"$gte": BOOK_UNLOCK_COST}
        update["$inc"] = {"coins": -BOOK_UNLOCK_COST}
    unlocked = await db.users.update_one(query, update)
    current = await db.users.find_one({"_id": u["_id"]})
    if not unlocked.modified_count and not book_status(current, bi)["unlocked"]:
        if not unlimited(current) and current["coins"] < BOOK_UNLOCK_COST:
            raise HTTPException(402, "Moedas insuficientes.")
        raise HTTPException(409, "O livro já foi alterado. Atualize e tente novamente.")
    return public_user(current)


@api.post("/roleta/spin")
async def roleta_spin(u=Depends(current_user)):
    segment = random.choice([*CATEGORIES.keys(), "coroa"])
    spin_id = uuid.uuid4().hex
    await db.roleta_spins.insert_one({"spin_id": spin_id, "user_id": str(u["_id"]), "segment": segment,
                                      "expires_at": now() + timedelta(minutes=5)})
    return {"spin_id": spin_id, "segment": segment}


class StartIn(BaseModel):
    mode: Literal["stage", "daily", "roleta", "review"]
    book: Optional[int] = None
    stage: Optional[int] = None
    category: Optional[str] = None
    count: int = 1
    crown: bool = False
    spin_id: Optional[str] = None


@api.post("/game/start")
async def game_start(x: StartIn, u=Depends(current_user)):
    seen = set(u["seen_q"])
    if x.mode == "stage":
        if x.book is None or not 0 <= x.book < len(bible.BOOKS):
            raise HTTPException(404, "Livro não encontrado.")
        s = book_status(u, x.book)
        if x.stage is None or not 0 <= x.stage < s["stages_total"]:
            raise HTTPException(404, "Fase não encontrada.")
        if not s["unlocked"] or (x.stage > 0 and not s["_stars"][x.stage - 1]):
            raise HTTPException(403, "Complete a fase anterior primeiro.")
        free = is_vip(u) or unlimited(u)
        if not free:
            if u["hearts"] <= 0:
                raise HTTPException(402, "Sem vidas! Aguarde, assista um anúncio ou leia o Versículo do Dia.")
            upd = {"$inc": {"hearts": -1}}
            if u["hearts"] == MAX_HEARTS:
                upd["$set"] = {"hearts_updated_at": now().isoformat()}
            spent = await db.users.update_one({"_id": u["_id"], "hearts": {"$gt": 0}}, upd)
            if not spent.modified_count:
                raise HTTPException(402, "Sem vidas! Aguarde, assista um anúncio ou leia o Versículo do Dia.")
        qs = await stage_questions(x.book, x.stage, seen)
        a, b = s["_ranges"][x.stage]
        session = await create_game_session(u, x.mode, qs, book=x.book, stage=x.stage)
        return {"mode": "stage", "title": f"{s['name']} · Fase {x.stage + 1}", "subtitle": f"Capítulos {a}–{b}",
                **session, "time_limit": GAME_TIME_LIMIT}
    if x.mode == "daily":
        rng = random.Random(today())
        pool = sorted([q for q in QUESTIONS.values() if active(q) and not q.get("generated")], key=lambda q: q["id"])
        qs = pick_unseen(pool, seen, 8, rng)
        for _ in range(2):
            for _attempt in range(8):
                bi = rng.randrange(len(bible.BOOKS))
                g = bible.gen_book_question(bi, 1, len(bible.BOOKS[bi]["chapters"]), rng)
                if g and g["id"] not in seen and all(q["id"] != g["id"] for q in qs):
                    await cache_generated([g])
                    qs.append(g)
                    break
        qs = fisher_yates(qs, rng)
        session = await create_game_session(u, x.mode, qs)
        return {"mode": "daily", "title": "Desafio Diário", **session, "time_limit": GAME_TIME_LIMIT,
                "already_done": u.get("daily_done_date") == today() or u.get("daily_done") == today()}
    if x.mode == "review":
        missed = [QUESTIONS[i] for i in u["missed_q"] if i in QUESTIONS and active(QUESTIONS[i])]
        if not missed:
            raise HTTPException(404, "Seu caderno de revisão está vazio. Continue jogando!")
        qs = fisher_yates(missed)[:10]
        session = await create_game_session(u, x.mode, qs)
        return {"mode": "review", "title": "Caderno de Revisão", **session, "time_limit": GAME_TIME_LIMIT}
    if x.category not in CATEGORIES:
        raise HTTPException(422, "Categoria inválida.")
    if x.crown:
        if u["crown_meter"] >= 3:
            ticket = await db.roleta_spins.find_one_and_delete({"spin_id": x.spin_id, "user_id": str(u["_id"]),
                                                                "expires_at": {"$gt": now()}}) if x.spin_id else None
            if not ticket:
                raise HTTPException(403, "Gire a roleta para iniciar o desafio da Coroa.")
            spent = await db.users.update_one({"_id": u["_id"], "crown_meter": {"$gte": 3}},
                                              {"$set": {"crown_meter": 0}})
            if not spent.modified_count:
                raise HTTPException(409, "O Medidor da Coroa já foi usado.")
        elif x.spin_id:
            ticket = await db.roleta_spins.find_one_and_delete({"spin_id": x.spin_id, "user_id": str(u["_id"]),
                                                                "segment": "coroa", "expires_at": {"$gt": now()}})
            if not ticket:
                raise HTTPException(403, "Gire a roleta para liberar o desafio da Coroa.")
        else:
            raise HTTPException(403, "Encha o Medidor da Coroa ou gire a roleta.")
    else:
        ticket = await db.roleta_spins.find_one_and_delete({"spin_id": x.spin_id, "user_id": str(u["_id"]),
                                                            "segment": x.category, "expires_at": {"$gt": now()}})
        if not ticket:
            raise HTTPException(403, "O resultado da roleta é inválido ou expirou.")
    qs = random_questions(max(1, min(x.count, 3)), x.category, seen=seen)
    session = await create_game_session(u, x.mode, qs, category=x.category, crown=x.crown)
    return {"mode": "roleta", **session, "time_limit": GAME_TIME_LIMIT}


class AnswerIn(BaseModel):
    question_id: str
    selected_index: int = Field(ge=-1, le=3)
    time_taken: float = Field(ge=0)


class GameAnswerIn(AnswerIn):
    session_id: str


@api.post("/game/answer")
async def game_answer(x: GameAnswerIn, u=Depends(current_user)):
    if not math.isfinite(x.time_taken):
        raise HTTPException(422, "Tempo de resposta inválido.")
    session = await db.match_sessions.find_one({"session_id": x.session_id, "user_id": str(u["_id"]),
                                                "expires_at": {"$gt": now()}})
    if not session:
        raise HTTPException(404, "Sessão inexistente ou expirada.")
    position = session["answered_count"]
    if position >= len(session["question_ids"]) or session["question_ids"][position] != x.question_id:
        raise HTTPException(409, "Pergunta fora da sessão ou já respondida.")
    q = QUESTIONS.get(x.question_id)
    if not q or not active(q):
        raise HTTPException(409, "Pergunta indisponível.")
    options = session["question_options"][position]
    correct_index = options.index(q["correct"])
    received_at = now()
    question_started_at = session.get("question_started_at", session["started_at"])
    if question_started_at.tzinfo is None:
        question_started_at = question_started_at.replace(tzinfo=timezone.utc)
    time_allowance = session.get("time_allowance", GAME_TIME_LIMIT)
    server_time_taken = min(time_allowance, max(0.0, (received_at - question_started_at).total_seconds()))
    selected_index = -1 if server_time_taken >= time_allowance else x.selected_index
    correct = selected_index == correct_index
    answer = {"question_id": x.question_id, "selected_index": selected_index,
              "time_taken": server_time_taken, "time_left": time_allowance - server_time_taken}
    saved = await db.match_sessions.update_one(
        {"_id": session["_id"], "answered_count": position, "expires_at": {"$gt": now()}},
        {"$push": {"answers": answer}, "$inc": {"answered_count": 1},
         "$set": {"question_started_at": received_at, "time_allowance": GAME_TIME_LIMIT}},
    )
    if not saved.modified_count:
        raise HTTPException(409, "A resposta já foi registrada ou a sessão expirou.")
    return {"question_id": x.question_id, "selected_index": selected_index, "correct": correct,
            "correct_index": correct_index, "explanation": q["explanation"], "ref": q["ref"],
            "time_taken": server_time_taken}


class FinishIn(BaseModel):
    session_id: str
    answers: list[AnswerIn]


def combo_score(res: list[dict]) -> tuple[int, int, int]:
    """Retorna (pontos, moedas, combo máximo) com multiplicador 2x/3x/4x por acertos seguidos."""
    streak, score, coins, best = 0, 0, 0, 0
    for r in res:
        if r["correct"]:
            streak += 1
            mult = min(streak, 4)
            best = max(best, mult)
            score += int((100 + r["time_left"] * 5) * mult)
            coins += 5 * mult
        else:
            streak = 0
    return score, coins, best


@api.post("/game/finish")
async def game_finish(x: FinishIn, u=Depends(current_user)):
    session = await db.match_sessions.find_one({"session_id": x.session_id, "user_id": str(u["_id"]),
                                                "expires_at": {"$gt": now()}})
    if not session:
        raise HTTPException(404, "Sessão inexistente, expirada ou já concluída.")
    expected_ids = session["question_ids"]
    saved_answers = session["answers"]
    if len(x.answers) != len(expected_ids) or len(saved_answers) != len(expected_ids):
        raise HTTPException(409, "A partida precisa ter todas as respostas registradas.")
    for submitted, saved, expected_id in zip(x.answers, saved_answers, expected_ids):
        if (submitted.question_id != expected_id or saved["question_id"] != expected_id
                or submitted.selected_index != saved["selected_index"]):
            raise HTTPException(409, "As respostas não correspondem à sessão.")

    started_at = session["started_at"]
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    if now() - started_at > GAME_SESSION_TTL:
        raise HTTPException(409, "A partida excedeu o tempo máximo.")
    consumed = await db.match_sessions.find_one_and_delete(
        {"_id": session["_id"], "answered_count": len(expected_ids), "expires_at": {"$gt": now()}}
    )
    if not consumed:
        raise HTTPException(409, "A partida já foi concluída ou expirou.")
    n = len(expected_ids)
    res = []
    answer_results = []
    for position, saved in enumerate(saved_answers):
        q = QUESTIONS.get(expected_ids[position])
        if not q or not active(q):
            raise HTTPException(409, "Pergunta indisponível.")
        options = session["question_options"][position]
        correct_index = options.index(q["correct"])
        correct = saved["selected_index"] == correct_index
        res.append({"qid": q["id"], "correct": correct, "time_left": saved["time_left"] if correct else 0,
                    "category": q["category"]})
        answer_results.append({"question_id": q["id"], "correct": correct, "correct_index": correct_index,
                               "explanation": q["explanation"], "ref": q["ref"]})
    c = sum(1 for r in res if r["correct"])
    speed = sum(r["time_left"] for r in res if r["correct"]) / max(c, 1)
    score, coins, best = combo_score(res)
    xp = c * 10 + int(speed)
    extra, stars, book_completed, badge = {}, 0, None, None
    if session["mode"] == "stage":
        book, stage = session["book"], session["stage"]
        ratio = c / n
        stars = (3 if speed >= 8 else 2) if ratio == 1 else 2 if ratio >= 0.7 else 1 if ratio >= 0.4 else 0
        key = f"{book}-{stage}"
        if stars > u["stage_stars"].get(key, 0):
            extra[f"stage_stars.{key}"] = stars
        coins += stars * 5
        s_before = book_status(u, book)
        u2 = {**u, "stage_stars": {**u["stage_stars"], key: max(stars, u["stage_stars"].get(key, 0))}}
        if book_status(u2, book)["completed"] and not s_before["sealed"]:
            book_completed = {"idx": book, "name": s_before["name"], "summary": SUMMARIES.get(s_before["name"], "")}
    elif session["mode"] == "daily":
        day = today()
        claimed = await db.users.update_one(
            {"_id": u["_id"], "daily_done_date": {"$ne": day}, "daily_done": {"$ne": day}},
            {"$set": {"daily_done_date": day, "daily_done": day}},
        )
        if not claimed.modified_count:
            xp, coins = 0, 0
        else:
            xp *= 2
    elif session["mode"] == "roleta":
        crown = session["crown"]
        xp = (20 if crown else 10) if c else 0
        coins = coins if c else 0
        if crown:
            extra["crown_meter"] = 0
            target_badge = BADGE_CHARACTERS[session["category"]]
            if c and target_badge not in u["badges"]:
                badge = target_badge
        else:
            extra["crown_meter"] = min(3, u["crown_meter"] + 1) if c else u["crown_meter"]
    vip = is_vip(u)
    if vip:
        xp, coins = xp * 2, coins * 2
    extra["last_reward_coins"] = 0 if vip else coins
    out = await apply_results(u, res, xp, coins, extra)
    if badge:
        await db.users.update_one({"_id": u["_id"]}, {"$addToSet": {"badges": badge}})
        out["user"] = public_user(await db.users.find_one({"_id": u["_id"]}))
    if book_completed:
        await db.users.update_one({"_id": u["_id"]}, {"$addToSet": {"book_seals": session["book"]}})
        out["user"] = public_user(await db.users.find_one({"_id": u["_id"]}))
    return {**out, "xp_earned": xp, "coins_earned": coins, "stars": stars, "correct": c, "total": len(res),
            "score": score, "max_combo": best, "vip_bonus": vip, "book_completed": book_completed,
            "badge": badge, "answers": answer_results}


class PowerupIn(BaseModel):
    type: Literal["fifty", "hint", "time"]
    session_id: Optional[str] = None
    question_id: Optional[str] = None


@api.post("/powerup")
async def powerup(x: PowerupIn, u=Depends(current_user)):
    hidden_options = None
    time_session = None
    time_position = None
    if x.type == "fifty":
        session = await db.match_sessions.find_one({"session_id": x.session_id, "user_id": str(u["_id"]),
                                                    "expires_at": {"$gt": now()}}) if x.session_id else None
        position = session["answered_count"] if session else -1
        if (not session or position >= len(session["question_ids"])
                or session["question_ids"][position] != x.question_id):
            raise HTTPException(409, "A ajuda 50/50 exige uma pergunta ativa da partida.")
        q = QUESTIONS.get(x.question_id)
        if not q:
            raise HTTPException(409, "Pergunta indisponível.")
        correct_index = session["question_options"][position].index(q["correct"])
        hidden_options = random.sample([i for i in range(4) if i != correct_index], 2)
    elif x.type == "time":
        time_session = await db.match_sessions.find_one({"session_id": x.session_id, "user_id": str(u["_id"]),
                                                         "expires_at": {"$gt": now()}}) if x.session_id else None
        time_position = time_session["answered_count"] if time_session else -1
        if (not time_session or time_position >= len(time_session["question_ids"])
                or time_session["question_ids"][time_position] != x.question_id):
            raise HTTPException(409, "Tempo extra exige uma pergunta ativa da partida.")

    async def extend_time():
        if time_session:
            result = await db.match_sessions.update_one(
                {"_id": time_session["_id"], "answered_count": time_position, "expires_at": {"$gt": now()}},
                {"$inc": {"time_allowance": 15}},
            )
            if not result.modified_count:
                raise HTTPException(409, "A pergunta já foi respondida ou a sessão expirou.")

    if unlimited(u):
        await extend_time()
        return {"coins": u["coins"], "inventory": u["inventory"], "source": "unlimited",
                "hidden_options": hidden_options}
    if u["inventory"].get(x.type, 0) > 0:
        spent = await db.users.update_one(
            {"_id": u["_id"], f"inventory.{x.type}": {"$gt": 0}},
            {"$inc": {f"inventory.{x.type}": -1}},
        )
        if spent.modified_count:
            await extend_time()
            updated = await db.users.find_one({"_id": u["_id"]})
            return {"coins": updated["coins"], "inventory": updated["inventory"], "source": "inventory",
                    "hidden_options": hidden_options}
    cost = POWERUP_COST[x.type]
    r = await db.users.update_one({"_id": u["_id"], "coins": {"$gte": cost}}, {"$inc": {"coins": -cost}})
    if not r.modified_count:
        raise HTTPException(402, "Moedas insuficientes.")
    await extend_time()
    return {"coins": u["coins"] - cost, "inventory": u["inventory"], "source": "coins",
            "hidden_options": hidden_options}


# ---------- Loja / VIP / Anúncios ----------
@api.get("/store")
async def store(u=Depends(current_user)):
    return {"products": [{"id": k, **v} for k, v in PRODUCTS.items()],
            "items": [{"id": k, **v} for k, v in ITEMS.items()],
            "provider": PAYMENT_PROVIDER, "vip": is_vip(u), "vip_until": u.get("vip_until"),
            "powerup_cost": POWERUP_COST, "book_unlock_cost": BOOK_UNLOCK_COST}


class PurchaseIn(BaseModel):
    product_id: str


async def grant_vip(u, days: int):
    base = datetime.fromisoformat(u["vip_until"]) if is_vip(u) else now()
    await db.users.update_one({"_id": u["_id"]}, {"$set": {"vip_until": (base + timedelta(days=days)).isoformat()}})


@api.post("/store/purchase")
async def purchase(x: PurchaseIn, u=Depends(current_user)):
    p = PRODUCTS.get(x.product_id)
    if not p:
        raise HTTPException(404, "Produto não encontrado.")
    if PAYMENT_PROVIDER != "mock":
        # Ponto de integração: Stripe / Mercado Pago / Google Play Billing via PAYMENT_PROVIDER.
        raise HTTPException(501, "Pagamento real ainda não configurado.")
    if p["kind"] == "vip":
        await grant_vip(u, p["days"])
    else:
        await db.users.update_one({"_id": u["_id"]}, {"$inc": {"coins": p["coins"]}})
    await db.purchases.insert_one({"user_id": str(u["_id"]), "product_id": x.product_id, "provider": PAYMENT_PROVIDER,
                                   "price": p["price"], "created_at": now().isoformat()})
    return {"user": public_user(await db.users.find_one({"_id": u["_id"]})), "mock": True}


class ItemIn(BaseModel):
    item_id: str


@api.post("/store/buy-item")
async def buy_item(x: ItemIn, u=Depends(current_user)):
    it = ITEMS.get(x.item_id)
    if not it:
        raise HTTPException(404, "Item não encontrado.")
    query = {"_id": u["_id"]}
    update: dict = {}
    if "avatar" in it:
        query["owned_avatars"] = {"$ne": it["avatar"]}
        update["$addToSet"] = {"owned_avatars": it["avatar"]}
    else:
        update["$inc"] = {f"inventory.{it['inv']}": it["qty"]}
    if not unlimited(u):
        query["coins"] = {"$gte": it["cost"]}
        update.setdefault("$inc", {})["coins"] = -it["cost"]
    bought = await db.users.update_one(query, update)
    if not bought.modified_count:
        if "avatar" in it and it["avatar"] in u["owned_avatars"]:
            raise HTTPException(409, "Você já possui este avatar.")
        raise HTTPException(402, "Moedas insuficientes.")
    return public_user(await db.users.find_one({"_id": u["_id"]}))


class AdIn(BaseModel):
    reward: Literal["hearts", "double_coins", "fifty"]


@api.post("/ads/reward")
async def ad_reward(x: AdIn, u=Depends(current_user)):
    # MOCKED: placeholder de anúncio recompensado (integração real com AdMob exige build nativa).
    day = today()
    timestamp = now()
    cooldown_before = (timestamp - timedelta(seconds=15)).isoformat()
    ad_filter: dict = {"_id": u["_id"], "$and": [
        {"$or": [{"ads.last_reward_at": {"$lte": cooldown_before}},
                 {"ads.last_reward_at": {"$exists": False}}]},
        {"$or": [{"ads.date": {"$ne": day}},
                 {"$and": [{"ads.date": day}, {"ads.count": {"$lt": ADS_PER_DAY}}]}]},
    ]}
    if x.reward == "double_coins":
        ad_filter["last_reward_coins"] = {"$gt": 0}
    set_fields: dict = {
        "ads.date": day,
        "ads.count": {"$cond": [{"$eq": ["$ads.date", day]},
                                  {"$add": [{"$ifNull": ["$ads.count", 0]}, 1]}, 1]},
        "ads.last_reward_at": timestamp.isoformat(),
    }
    granted = ""
    if x.reward == "hearts":
        set_fields["hearts"] = {"$min": [MAX_HEARTS, {"$add": [{"$ifNull": ["$hearts", 0]}, 2]}]}
        granted = "+2 vidas"
    elif x.reward == "double_coins":
        if not u.get("last_reward_coins"):
            raise HTTPException(409, "Nada para dobrar agora.")
        set_fields["coins"] = {"$add": [{"$ifNull": ["$coins", 0]}, "$last_reward_coins"]}
        set_fields["last_reward_coins"] = 0
        granted = f"+{u['last_reward_coins']} moedas"
    else:
        set_fields["inventory.fifty"] = {"$add": [{"$ifNull": ["$inventory.fifty", 0]}, 1]}
        granted = "+1 ajuda 50/50"
    saved = await db.users.update_one(ad_filter, [{"$set": set_fields}])
    if not saved.modified_count:
        raise HTTPException(429, "Aguarde o intervalo obrigatório ou verifique o limite diário.")
    return {"user": public_user(await db.users.find_one({"_id": u["_id"]})), "granted": granted}


class PromoIn(BaseModel):
    code: str


@api.post("/promo/redeem")
async def promo_redeem(x: PromoIn, u=Depends(current_user)):
    code = x.code.strip().upper()
    p = Promo.from_mongo(await db.promo_codes.find_one({"code": code}))
    if not p or p.uses >= p.max_uses:
        raise HTTPException(404, "Código inválido ou esgotado.")
    user_id = str(u["_id"])
    redeemed = await db.promo_codes.update_one(
        {"code": code, "uses": {"$lt": p.max_uses}, "redeemed_by": {"$ne": user_id}},
        {"$inc": {"uses": 1}, "$addToSet": {"redeemed_by": user_id}},
    )
    if not redeemed.modified_count:
        raise HTTPException(409, "Código já utilizado ou esgotado.")
    if p.kind == "vip_days":
        await grant_vip(u, p.value)
    else:
        await db.users.update_one({"_id": u["_id"]}, {"$inc": {"coins": p.value}})
    await db.promo_redemptions.update_one(
        {"code": code, "user_id": user_id}, {"$setOnInsert": {"at": now().isoformat()}}, upsert=True,
    )
    msg = f"{p.value} dias de VIP ativados!" if p.kind == "vip_days" else f"+{p.value} moedas!"
    return {"user": public_user(await db.users.find_one({"_id": u["_id"]})), "message": msg}


@api.get("/announcement")
async def announcement():
    a = await db.settings.find_one({"key": "announcement"})
    return {"text": a["text"] if a and a.get("active") else None}


class ReportIn(BaseModel):
    qid: str
    reason: Literal["Resposta incorreta", "Texto confuso", "Pergunta repetida", "Erro de digitação"]


@api.post("/questions/report")
async def report_question(x: ReportIn, u=Depends(current_user)):
    q = QUESTIONS.get(x.qid)
    rep = Report(qid=x.qid, reason=x.reason, user_id=str(u["_id"]), question_text=q["text"] if q else "",
                 created_at=now().isoformat())
    await db.reported_questions.insert_one(rep.to_mongo())
    return {"message": "Obrigado! Nossa equipe vai revisar esta pergunta."}


# ---------- Diversos ----------
@api.get("/categories")
async def categories():
    return [{"id": k, "name": v, "badge": BADGE_CHARACTERS[k]} for k, v in CATEGORIES.items()]


@api.get("/verse-of-day")
async def verse_of_day():
    ref = VERSES_OF_DAY[now().timetuple().tm_yday % len(VERSES_OF_DAY)]
    return {"ref": ref, "text": bible.verse_text(ref)}


@api.post("/hearts/refill")
async def hearts_refill(u=Depends(current_user)):
    if u.get("verse_refill_date") == today():
        raise HTTPException(409, "Você já usou a recarga de hoje.")
    await db.users.update_one({"_id": u["_id"]}, {"$set": {"hearts": MAX_HEARTS, "verse_refill_date": today(),
                                                          "hearts_updated_at": now().isoformat()}})
    return public_user(await db.users.find_one({"_id": u["_id"]}))


@api.get("/bible/chapter")
async def bible_chapter(ref: str = Query(..., min_length=3)):
    data = bible.chapter(ref)
    if not data:
        raise HTTPException(404, "Referência não encontrada.")
    return data


@api.get("/questions/dynamic")
async def dynamic(n: int = Query(3, ge=1, le=10)):
    return [sanitize_question(serve_q(bible.dynamic_question(CATEGORIES))) for _ in range(n)]


@api.get("/leaderboard")
async def leaderboard(type: Literal["weekly", "global", "duels"] = "weekly", u=Depends(current_user)):
    field = {"weekly": "weekly_xp", "global": "xp", "duels": "duel_wins"}[type]
    q = {"week_id": week_id()} if type == "weekly" else {}
    docs = await db.users.find(q, {"username": 1, "avatar": 1, "xp": 1, "vip_until": 1, field: 1}).sort(field, -1).limit(50).to_list(50)
    rows = [{"id": str(d["_id"]), "username": d["username"], "avatar": d["avatar"], "vip": is_vip(d),
             "level": 1 + d.get("xp", 0) // 200, "value": d.get(field, 0), "position": i + 1}
            for i, d in enumerate(docs)]
    return {"rows": rows, "me": next((r for r in rows if r["id"] == str(u["_id"])), None)}


# ---------- Admin ----------
import duel  # noqa: E402


@api.get("/admin/stats")
async def admin_stats(_=Depends(admin_user)):
    return {"total_users": await db.users.count_documents({"seed": {"$ne": True}}),
            "dau": await db.users.count_documents({"last_play_date": today()}),
            "active_rooms": sum(1 for m in duel.matches.values() if not m.ended) + len(duel.rooms),
            "total_questions": sum(1 for q in QUESTIONS.values() if active(q)),
            "curated_questions": sum(1 for q in QUESTIONS.values() if active(q) and not q.get("generated")),
            "vips": await db.users.count_documents({"vip_until": {"$gt": now().isoformat()}}),
            "open_reports": await db.reported_questions.count_documents({"status": "open"})}


@api.get("/admin/users")
async def admin_users(q: str = "", _=Depends(admin_user)):
    flt = {"seed": {"$ne": True}}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"username": rx}, {"email": rx}]
    docs = await db.users.find(flt).sort("created_at", -1).limit(50).to_list(50)
    return [public_user(d) | {"unlocked_books": d.get("unlocked_books", [])} for d in docs]


class AdminUserIn(BaseModel):
    unlimited_resources: Optional[bool] = None
    vip: Optional[bool] = None
    coins: Optional[int] = Field(default=None, ge=0)
    hearts: Optional[int] = Field(default=None, ge=0, le=99)
    xp: Optional[int] = Field(default=None, ge=0)
    unlocked_books: Optional[list[int]] = None
    role: Optional[Literal["user", "admin"]] = None


@api.patch("/admin/users/{uid}")
async def admin_update_user(uid: str, x: AdminUserIn, _=Depends(admin_user)):
    if not ObjectId.is_valid(uid):
        raise HTTPException(404, "Usuário não encontrado.")
    st = {k: v for k, v in x.model_dump(exclude_none=True).items() if k != "vip"}
    if x.vip is not None:
        st["vip_until"] = (now() + timedelta(days=30)).isoformat() if x.vip else None
    if st:
        await db.users.update_one({"_id": ObjectId(uid)}, {"$set": st})
    d = await db.users.find_one({"_id": ObjectId(uid)})
    if not d:
        raise HTTPException(404, "Usuário não encontrado.")
    return public_user(d) | {"unlocked_books": d.get("unlocked_books", [])}


class PromoCreateIn(BaseModel):
    code: Optional[str] = None
    kind: Literal["vip_days", "coins"] = "vip_days"
    value: int = Field(7, ge=1, le=100000)
    max_uses: int = Field(100, ge=1)


@api.post("/admin/promos")
async def admin_create_promo(x: PromoCreateIn, _=Depends(admin_user)):
    code = (x.code or ("VIP" if x.kind == "vip_days" else "TALENTOS") + str(x.value) +
            "".join(random.choices(string.ascii_uppercase, k=3))).strip().upper()
    if await db.promo_codes.find_one({"code": code}):
        raise HTTPException(409, "Código já existe.")
    p = Promo(code=code, kind=x.kind, value=x.value, max_uses=x.max_uses, created_at=now().isoformat())
    await db.promo_codes.insert_one(p.to_mongo())
    return p.model_dump(exclude={"id"})


@api.get("/admin/promos")
async def admin_promos(_=Depends(admin_user)):
    docs = await db.promo_codes.find().sort("created_at", -1).limit(30).to_list(30)
    return [Promo.from_mongo(d).model_dump(exclude={"id"}) for d in docs]


class AnnIn(BaseModel):
    text: str = Field(max_length=200)
    active: bool = True


@api.post("/admin/announcement")
async def admin_announcement(x: AnnIn, _=Depends(admin_user)):
    await db.settings.update_one({"key": "announcement"}, {"$set": {"text": x.text, "active": x.active and bool(x.text.strip())}}, upsert=True)
    return await announcement()


@api.get("/admin/reports")
async def admin_reports(_=Depends(admin_user)):
    docs = await db.reported_questions.find({"status": "open"}).sort("created_at", -1).limit(100).to_list(100)
    out = []
    for d in docs:
        r = Report.from_mongo(d).model_dump()
        q = QUESTIONS.get(r["qid"])
        r["question"] = {k: q[k] for k in ("id", "text", "correct", "wrong", "ref", "explanation")} if q else None
        out.append(r)
    return out


@api.post("/admin/reports/{rid}/ignore")
async def admin_ignore(rid: str, _=Depends(admin_user)):
    if ObjectId.is_valid(rid):
        await db.reported_questions.update_one({"_id": ObjectId(rid)}, {"$set": {"status": "ignored"}})
    return {"ok": True}


class QEditIn(BaseModel):
    text: str = Field(min_length=5)
    correct: str = Field(min_length=1)
    wrong: list[str] = Field(min_length=3, max_length=3)
    explanation: str = ""


@api.put("/admin/questions/{qid}")
async def admin_edit_q(qid: str, x: QEditIn, _=Depends(admin_user)):
    q = QUESTIONS.get(qid)
    if not q:
        raise HTTPException(404, "Pergunta não encontrada.")
    q.update(text=x.text, correct=x.correct, wrong=x.wrong, explanation=x.explanation or q["explanation"])
    await db.question_overrides.update_one({"qid": qid}, {"$set": {"qid": qid, **x.model_dump()}}, upsert=True)
    await db.reported_questions.update_many({"qid": qid, "status": "open"}, {"$set": {"status": "resolved"}})
    return {k: q[k] for k in ("id", "text", "correct", "wrong", "ref", "explanation")}


@api.delete("/admin/questions/{qid}")
async def admin_delete_q(qid: str, _=Depends(admin_user)):
    DISABLED.add(qid)
    await db.disabled_questions.update_one({"qid": qid}, {"$set": {"qid": qid}}, upsert=True)
    await db.reported_questions.update_many({"qid": qid, "status": "open"}, {"$set": {"status": "deleted"}})
    return {"ok": True}


@api.post("/admin/books/{bi}/generate")
async def admin_generate(bi: int, _=Depends(admin_user)):
    if not 0 <= bi < len(bible.BOOKS):
        raise HTTPException(404, "Livro não encontrado.")
    existing = {k for k, q in QUESTIONS.items() if q.get("book") == bi}
    qs = await generate_for(bi, 1, len(bible.BOOKS[bi]["chapters"]), 20, existing)
    return {"generated": len(qs), "book": bible.BOOKS[bi]["name"],
            "total_book_questions": sum(1 for q in QUESTIONS.values() if q.get("book") == bi and active(q))}


async def pick_duel(user_ids: list[str], n: int) -> list[dict]:
    seen: set = set()
    for uid in user_ids:
        d = await db.users.find_one({"_id": ObjectId(uid)}, {"seen_q": 1})
        seen |= set((d or {}).get("seen_q", []))
    pool = [q for q in QUESTIONS.values() if active(q) and not q.get("generated")]
    return [serve_q(q) for q in pick_unseen(pool, seen, n)]


duel.setup(db, QUESTIONS, pick_duel, apply_results, public_user, user_from_token, is_vip)


@api.websocket("/ws/duel")
async def ws_duel(ws: WebSocket, token: str):
    await duel.handle(ws, token)


app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=ALLOWED_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"])
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")

BOTS = [("Ana Lúcia", "dove", 900), ("Pedro H.", "fish", 1500), ("Marcos", "lion", 600), ("Débora", "crown", 2100),
        ("Samuel", "lamb", 400), ("Rute S.", "heart", 1200), ("Tiago", "anchor", 750), ("Priscila", "star", 1800)]


async def seed():
    for col, models in INDEXES.items():
        for m in models:
            with suppress(Exception):
                await db[col].create_indexes([m])
    for q in QUESTIONS.values():
        if not q.get("generated"):
            await db.questions_bank.update_one({"qid": q["id"]}, {"$set": {**q, "qid": q["id"]}}, upsert=True)
    for name, av, xp in BOTS:
        if not await db.users.find_one({"username": name, "seed": True}):
            d = new_user_doc(True, name)
            d.update(seed=True, avatar=av, xp=xp, weekly_xp=xp // 4, duel_wins=xp // 150, duel_losses=xp // 300)
            await db.users.insert_one(d)
    await db.users.update_many({"seed": True}, {"$set": {"week_id": week_id()}})
    if ADMIN_EMAIL:
        await db.users.update_one({"email": ADMIN_EMAIL}, {"$set": {"role": "admin"}})


@app.on_event("startup")
async def startup():
    await bible.load()
    build_bank()
    async for g in db.generated_questions.find({}, {"_id": 0}):
        QUESTIONS[g["id"]] = g
    async for o in db.question_overrides.find({}, {"_id": 0}):
        if o["qid"] in QUESTIONS:
            QUESTIONS[o["qid"]].update(text=o["text"], correct=o["correct"], wrong=o["wrong"],
                                       explanation=o.get("explanation") or QUESTIONS[o["qid"]]["explanation"])
    async for d in db.disabled_questions.find({}, {"_id": 0}):
        DISABLED.add(d["qid"])
    app.state.seed_task = asyncio.create_task(seed())
    app.state.duel_cleanup_task = asyncio.create_task(duel.cleanup_rooms())


@app.on_event("shutdown")
async def shutdown():
    cleanup_task = getattr(app.state, "duel_cleanup_task", None)
    if cleanup_task:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task
    client.close()
