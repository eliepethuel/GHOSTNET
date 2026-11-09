"""GHOSTNET — serveur de jeu.

Le serveur arbitre la partie (alias, outils, accusations, points) et relaie
des messages chiffrés de bout en bout qu'il ne peut pas lire.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import random
import secrets
import sqlite3
import threading
import time
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

try:  # notifications push : optionnelles (pip install pywebpush)
    from cryptography.hazmat.primitives import serialization as _ser
    from cryptography.hazmat.primitives.asymmetric import ec as _ec
    from pywebpush import WebPushException, webpush
except ImportError:  # pragma: no cover - dépend de l'installation
    webpush = None

    class WebPushException(Exception):  # type: ignore[no-redef]
        response = None

from fastapi import (Depends, FastAPI, File, Header, HTTPException, Query,
                     UploadFile, WebSocket, WebSocketDisconnect)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

# ---------------------------------------------------------------- config ---
DB_PATH = os.environ.get("GHOSTNET_DB", "ghostnet.db")
FILES_DIR = Path(os.environ.get("GHOSTNET_FILES", "data/files"))
ACCUSE_COOLDOWN = float(os.environ.get("GHOSTNET_ACCUSE_COOLDOWN_HOURS", "12")) * 3600
MAX_FILE_BYTES = 11 * 1024 * 1024  # 10 Mo + surcoût du chiffrement
START_CREDITS = 50
DAILY_LOGIN_CREDITS = 10
MSG_CREDITS = 2
MSG_CREDITS_DAILY_CAP = 20
SLOT = 15 * 60
TRACE_WINDOW = 48 * 3600

FRAGMENTS = {
    "couleur": "Couleur préférée",
    "plat": "Plat préféré",
    "mois": "Mois de naissance",
    "place": "Place habituelle dans la salle",
    "objet": "Objet toujours sur soi",
}

TOOLS = {
    "PING": {"cost": 5, "label": "Savoir si l'alias est en ligne"},
    "SCAN": {"cost": 15, "label": "Révéler un fragment secret"},
    "TRACE": {"cost": 25, "label": "Heures d'activité sur 48 h"},
    "FIREWALL": {"cost": 30, "label": "Bloquer les outils adverses 12 h"},
    "HONEYPOT": {"cost": 20, "label": "Piéger le prochain SCAN"},
}
FIREWALL_DURATION = 12 * 3600
HONEYPOT_DURATION = 72 * 3600

POINTS = {
    "unmask": 300,
    "survive_day": 50,
    "exposed": -100,
    "wrong_accuse": -50,
    "survive_end": 200,
}
UNMASK_CREDITS = 100
WRONG_ACCUSE_CREDITS = 50
BOUNTY_MIN = 10
VAPID_SUB = os.environ.get("GHOSTNET_VAPID_SUB", "mailto:ghostnet@example.com")
log = logging.getLogger("ghostnet")

ALIAS_A = ["NULL", "GHOST", "ZERO", "VOID", "NEON", "CIPHER", "ROOT", "SHADOW",
           "PHANTOM", "GLITCH", "SPECTRE", "VIPER", "ECHO", "STATIC", "HEX", "RAVEN"]
ALIAS_B = ["SPECTRE", "DAEMON", "PROXY", "KERNEL", "WRAITH", "SIGNAL", "BYTE",
           "MIRAGE", "VECTOR", "NOMAD", "CORE", "PULSE", "SHELL", "ORBIT"]


def clock() -> float:
    """Horloge (remplaçable dans les tests)."""
    return time.time()


def today() -> str:
    return datetime.fromtimestamp(clock(), tz=timezone.utc).strftime("%Y-%m-%d")


# -------------------------------------------------------------- database ---
_lock = threading.RLock()
_conn: Optional[sqlite3.Connection] = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY, name TEXT, code TEXT UNIQUE, admin_token TEXT,
  status TEXT, days INTEGER, created_at REAL, started_at REAL, ends_at REAL
);
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, game_id TEXT, real_name TEXT, alias TEXT,
  public_key TEXT, token TEXT UNIQUE, credits INTEGER, score INTEGER,
  exposed INTEGER DEFAULT 0, exposed_by TEXT, fragments TEXT,
  leaked TEXT DEFAULT '[]', last_accuse_at REAL DEFAULT 0,
  last_daily TEXT DEFAULT '', msg_day TEXT DEFAULT '', msg_credits INTEGER DEFAULT 0,
  survival_days INTEGER DEFAULT 0, kicked INTEGER DEFAULT 0, joined_at REAL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT, channel TEXT,
  sender_id TEXT, ciphertext TEXT, nonce TEXT, keys TEXT, created_at REAL
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, game_id TEXT, owner_id TEXT, size INTEGER, created_at REAL
);
CREATE TABLE IF NOT EXISTS activity (
  player_id TEXT, slot INTEGER, PRIMARY KEY (player_id, slot)
);
CREATE TABLE IF NOT EXISTS effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT, kind TEXT,
  data TEXT, expires_at REAL, used INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS intel (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, target_id TEXT,
  kind TEXT, content TEXT, created_at REAL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT, player_id TEXT,
  kind TEXT, text TEXT, created_at REAL
);
CREATE TABLE IF NOT EXISTS bounties (
  id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT, target_id TEXT, sponsor_id TEXT,
  amount INTEGER, created_at REAL, claimed_by TEXT, settled_at REAL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY, player_id TEXT, p256dh TEXT, auth TEXT, created_at REAL
);
CREATE INDEX IF NOT EXISTS idx_msg ON messages(game_id, channel, id);
CREATE INDEX IF NOT EXISTS idx_ev ON events(game_id, id);
CREATE INDEX IF NOT EXISTS idx_bounty ON bounties(game_id, target_id);
"""

# Colonnes ajoutées après la première version : ajoutées aux bases existantes au démarrage.
MIGRATIONS = {
    "players": {"accuse_ok": "INTEGER DEFAULT 0", "accuse_wrong": "INTEGER DEFAULT 0"},
    "games": {"minutes": "INTEGER"},
}


def _migrate(conn: sqlite3.Connection) -> None:
    for table, columns in MIGRATIONS.items():
        existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
        for name, decl in columns.items():
            if name not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")


def db() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(DB_PATH, check_same_thread=False, isolation_level=None)
        _conn.row_factory = sqlite3.Row
        _conn.executescript(SCHEMA)
        _migrate(_conn)
    return _conn


def q(sql: str, args: tuple = ()) -> list[sqlite3.Row]:
    with _lock:
        return db().execute(sql, args).fetchall()


def q1(sql: str, args: tuple = ()) -> Optional[sqlite3.Row]:
    rows = q(sql, args)
    return rows[0] if rows else None


def ex(sql: str, args: tuple = ()) -> int:
    with _lock:
        cur = db().execute(sql, args)
        return cur.lastrowid


def reset_db(path: str, files_dir: str) -> None:
    """Utilisé par les tests."""
    global _conn, DB_PATH, FILES_DIR, _vapid_public
    with _lock:
        if _conn is not None:
            _conn.close()
        _conn = None
        DB_PATH = path
        FILES_DIR = Path(files_dir)
        _vapid_public = None


# ------------------------------------------------------------ notifications ---
# Web Push : le serveur n'envoie que des textes génériques (le contenu des messages
# reste chiffré et illisible pour lui). Désactivé si pywebpush n'est pas installé.
_vapid_lock = threading.Lock()
_vapid_public: Optional[str] = None
_push_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="push")

PUSH_PUBLIC = {
    "start": ("Le réseau est ouvert", "La partie commence. Bonne chasse."),
    "end": ("Fin de partie", "Tous les alias tombent. Viens voir la révélation finale."),
    "mission": ("Nouvelle mission", "Le Maître du Jeu a publié une mission."),
    "unmask": ("Un alias est tombé", "Quelqu'un vient d'être démasqué."),
}


def vapid_file() -> Path:
    env = os.environ.get("GHOSTNET_VAPID")
    return Path(env) if env else Path(DB_PATH).resolve().with_name("vapid_private.pem")


def vapid_public_key() -> Optional[str]:
    """Clé publique VAPID (base64url), créée au premier appel puis réutilisée."""
    global _vapid_public
    if webpush is None:
        return None
    with _vapid_lock:
        if _vapid_public:
            return _vapid_public
        path = vapid_file()
        if path.exists():
            key = _ser.load_pem_private_key(path.read_bytes(), password=None)
        else:
            key = _ec.generate_private_key(_ec.SECP256R1())
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(key.private_bytes(_ser.Encoding.PEM, _ser.PrivateFormat.PKCS8, _ser.NoEncryption()))
        raw = key.public_key().public_bytes(_ser.Encoding.X962, _ser.PublicFormat.UncompressedPoint)
        _vapid_public = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
        return _vapid_public


def _send_push(sub: dict, payload: dict) -> None:
    try:
        webpush(
            subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
            data=json.dumps(payload, ensure_ascii=False),
            vapid_private_key=str(vapid_file()),
            vapid_claims={"sub": VAPID_SUB},
            ttl=12 * 3600,
        )
    except WebPushException as e:
        status = getattr(getattr(e, "response", None), "status_code", None)
        if status in (404, 410):  # abonnement expiré ou révoqué
            ex("DELETE FROM push_subs WHERE endpoint=?", (sub["endpoint"],))
        else:
            log.warning("push refusé (%s) : %s", status, e)
    except Exception as e:  # le jeu ne doit jamais tomber à cause d'une notification
        log.warning("push impossible : %s", e)


def _dispatch(sub: dict, payload: dict) -> None:
    _push_executor.submit(_send_push, sub, payload)


def push_to_players(player_ids: list[str], title: str, body: str, tag: str) -> None:
    if webpush is None or not player_ids or vapid_public_key() is None:
        return
    marks = ",".join("?" * len(player_ids))
    payload = {"title": title, "body": body, "tag": tag}
    for s in q(f"SELECT * FROM push_subs WHERE player_id IN ({marks})", tuple(player_ids)):
        _dispatch(dict(s), payload)


def game_player_ids(game_id: str) -> list[str]:
    return [r["id"] for r in q("SELECT id FROM players WHERE game_id=? AND kicked=0", (game_id,))]


# ------------------------------------------------------------- websockets ---
class Hub:
    def __init__(self) -> None:
        self.players: dict[str, set[WebSocket]] = {}
        self.admins: dict[str, set[WebSocket]] = {}
        self.player_game: dict[str, str] = {}

    def online(self, player_id: str) -> bool:
        return bool(self.players.get(player_id))

    async def _send(self, sockets: set[WebSocket], payload: dict) -> None:
        for ws in list(sockets):
            try:
                await ws.send_json(payload)
            except Exception:
                sockets.discard(ws)

    async def to_player(self, player_id: str, payload: dict) -> None:
        await self._send(self.players.get(player_id, set()), payload)

    async def to_game(self, game_id: str, payload: dict) -> None:
        for pid, gid in list(self.player_game.items()):
            if gid == game_id:
                await self.to_player(pid, payload)
        await self._send(self.admins.get(game_id, set()), payload)


hub = Hub()

# ------------------------------------------------------------------ helpers ---


def fingerprint(public_key_b64: str) -> str:
    h = hashlib.sha256(public_key_b64.encode()).hexdigest().upper()
    return f"{h[0:4]}-{h[4:8]}"


def new_alias(game_id: str) -> str:
    used = {r["alias"] for r in q("SELECT alias FROM players WHERE game_id=?", (game_id,))}
    for _ in range(200):
        style = random.random()
        if style < 0.5:
            alias = f"{random.choice(ALIAS_A)}_{random.choice(ALIAS_B)}"
        else:
            alias = f"{random.choice(ALIAS_A).lower()}_{secrets.token_hex(2).upper()}"
        if alias not in used:
            return alias
    return f"user_{secrets.token_hex(4).upper()}"


def record_activity(player_id: str) -> None:
    slot = int(clock() // SLOT)
    ex("INSERT OR IGNORE INTO activity(player_id, slot) VALUES (?,?)", (player_id, slot))


def add_event(game_id: str, text: str, kind: str = "info", player_id: Optional[str] = None) -> dict:
    ts = clock()
    eid = ex("INSERT INTO events(game_id, player_id, kind, text, created_at) VALUES (?,?,?,?,?)",
             (game_id, player_id, kind, text, ts))
    return {"id": eid, "kind": kind, "text": text, "created_at": ts, "private": player_id is not None}


async def emit_event(game_id: str, text: str, kind: str = "info", player_id: Optional[str] = None) -> None:
    ev = add_event(game_id, text, kind, player_id)
    if player_id:
        await hub.to_player(player_id, {"type": "alert", "event": ev})
        push_to_players([player_id], "Alerte GHOSTNET", text, "alert")
    else:
        await hub.to_game(game_id, {"type": "event", "event": ev})
        if kind in PUSH_PUBLIC:
            title, body = PUSH_PUBLIC[kind]
            push_to_players(game_player_ids(game_id), title, body, kind)


def bounty_totals(game_id: str) -> dict[str, int]:
    rows = q("SELECT target_id, SUM(amount) AS total FROM bounties WHERE game_id=? AND settled_at IS NULL "
             "GROUP BY target_id", (game_id,))
    return {r["target_id"]: int(r["total"]) for r in rows}


def claim_bounties(target_id: str, hunter_id: str) -> int:
    """Le chasseur empoche toutes les primes ouvertes sur la cible."""
    row = q1("SELECT COALESCE(SUM(amount), 0) AS total FROM bounties WHERE target_id=? AND settled_at IS NULL",
             (target_id,))
    total = int(row["total"])
    if total:
        ex("UPDATE bounties SET claimed_by=?, settled_at=? WHERE target_id=? AND settled_at IS NULL",
           (hunter_id, clock(), target_id))
        ex("UPDATE players SET credits=credits+? WHERE id=?", (total, hunter_id))
    return total


def refund_bounties(where: str, args: tuple) -> None:
    """Rend les primes non réclamées à ceux qui les ont posées."""
    for b in q(f"SELECT * FROM bounties WHERE settled_at IS NULL AND {where}", args):
        ex("UPDATE players SET credits=credits+? WHERE id=?", (b["amount"], b["sponsor_id"]))
        ex("UPDATE bounties SET settled_at=? WHERE id=?", (clock(), b["id"]))


def active_effect(player_id: str, kind: str) -> Optional[sqlite3.Row]:
    return q1("SELECT * FROM effects WHERE player_id=? AND kind=? AND used=0 AND expires_at>? "
              "ORDER BY id DESC LIMIT 1", (player_id, kind, clock()))


async def tick(game: sqlite3.Row) -> sqlite3.Row:
    """Mises à jour paresseuses : points de survie, fin de partie."""
    if game["status"] != "running":
        return game
    now = clock()
    effective = min(now, game["ends_at"])
    days = int((effective - game["started_at"]) // 86400)
    for p in q("SELECT * FROM players WHERE game_id=? AND exposed=0 AND kicked=0", (game["id"],)):
        if p["survival_days"] < days:
            gained = (days - p["survival_days"]) * POINTS["survive_day"]
            ex("UPDATE players SET score=score+?, survival_days=? WHERE id=?", (gained, days, p["id"]))
    if now >= game["ends_at"]:
        await end_game(game["id"], "Le temps est écoulé.")
    return q1("SELECT * FROM games WHERE id=?", (game["id"],))


async def end_game(game_id: str, reason: str) -> None:
    game = q1("SELECT * FROM games WHERE id=?", (game_id,))
    if not game or game["status"] == "ended":
        return
    ex("UPDATE games SET status='ended', ends_at=? WHERE id=?", (min(clock(), game["ends_at"] or clock()), game_id))
    ex("UPDATE players SET score=score+? WHERE game_id=? AND exposed=0 AND kicked=0",
       (POINTS["survive_end"], game_id))
    refund_bounties("game_id=?", (game_id,))
    top = q1("SELECT alias, real_name, score FROM players WHERE game_id=? AND kicked=0 "
             "ORDER BY score DESC LIMIT 1", (game_id,))
    text = f"FIN DE PARTIE. {reason} Révélation finale : tous les alias tombent."
    if top:
        text += f" Vainqueur : {top['alias']} ({top['real_name']}) avec {top['score']} points."
    await emit_event(game_id, text, "end")
    await hub.to_game(game_id, {"type": "game_ended"})


# --------------------------------------------------------------------- auth ---
class Ctx:
    def __init__(self, player: sqlite3.Row, game: sqlite3.Row):
        self.player = player
        self.game = game

    @property
    def pid(self) -> str:
        return self.player["id"]

    @property
    def gid(self) -> str:
        return self.game["id"]


def _bearer(authorization: Optional[str]) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Jeton manquant")
    return authorization[7:].strip()


async def player_ctx(authorization: Optional[str] = Header(None)) -> Ctx:
    token = _bearer(authorization)
    p = q1("SELECT * FROM players WHERE token=?", (token,))
    if not p or p["kicked"]:
        raise HTTPException(401, "Jeton invalide")
    game = await tick(q1("SELECT * FROM games WHERE id=?", (p["game_id"],)))
    record_activity(p["id"])
    # bonus de connexion quotidienne
    if game["status"] == "running" and p["last_daily"] != today():
        ex("UPDATE players SET credits=credits+?, last_daily=? WHERE id=?",
           (DAILY_LOGIN_CREDITS, today(), p["id"]))
    p = q1("SELECT * FROM players WHERE id=?", (p["id"],))
    return Ctx(p, game)


async def admin_ctx(authorization: Optional[str] = Header(None)) -> sqlite3.Row:
    token = _bearer(authorization)
    game = q1("SELECT * FROM games WHERE admin_token=?", (token,))
    if not game:
        raise HTTPException(401, "Jeton MJ invalide")
    return await tick(game)


def game_duration(game: sqlite3.Row) -> float:
    """Durée en secondes : minutes pour une partie express, jours sinon."""
    return game["minutes"] * 60 if game["minutes"] else game["days"] * 86400


def duration_label(game: sqlite3.Row) -> str:
    if game["minutes"]:
        return f"{game['minutes']} minutes"
    return f"{game['days']} jour{'s' if game['days'] > 1 else ''}"


def accuse_cooldown(game: sqlite3.Row) -> float:
    """12 h par défaut ; pour une partie express, un sixième de la durée (5 min pour 30 min)."""
    if game["minutes"]:
        return min(ACCUSE_COOLDOWN, max(60.0, game["minutes"] * 60 / 6))
    return ACCUSE_COOLDOWN


def effect_duration(game: sqlite3.Row, base: float) -> float:
    """Pare-feu et honeypot : un tiers de la partie au plus pour une partie express."""
    return min(base, game["minutes"] * 60 / 3) if game["minutes"] else base


def require_running(ctx: Ctx) -> None:
    if ctx.game["status"] != "running":
        raise HTTPException(409, "La partie n'est pas en cours")


# ---------------------------------------------------------------------- app ---
app = FastAPI(title="GHOSTNET", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class CreateGame(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    days: int = Field(default=3, ge=1, le=14)
    # Partie express : durée en minutes (remplace « days » quand elle est donnée).
    minutes: Optional[int] = Field(default=None, ge=5, le=1440)


class JoinGame(BaseModel):
    real_name: str = Field(min_length=1, max_length=40)
    public_key: str = Field(min_length=40, max_length=100)
    answers: dict[str, str]


class WrappedKey(BaseModel):
    wrapped: str = Field(max_length=200)
    nonce: str = Field(max_length=40)


class SendMessage(BaseModel):
    channel: str
    ciphertext: str = Field(max_length=200_000)
    nonce: str = Field(max_length=40)
    keys: dict[str, WrappedKey]


class ToolUse(BaseModel):
    target_id: Optional[str] = None
    fake_key: Optional[str] = None
    fake_value: Optional[str] = Field(default=None, max_length=60)


class Accuse(BaseModel):
    target_id: str
    real_name: str = Field(min_length=1, max_length=40)


class Mission(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class Reward(BaseModel):
    player_id: str
    amount: int = Field(ge=-500, le=500)


class Kick(BaseModel):
    player_id: str


class PlaceBounty(BaseModel):
    target_id: str
    amount: int = Field(ge=BOUNTY_MIN, le=1000)


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=20, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class PushSubscription(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: PushKeys


class PushEndpoint(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


@app.get("/")
def root() -> dict:
    return {"name": "GHOSTNET", "status": "online", "fragments": FRAGMENTS,
            "tools": TOOLS, "bounty_min": BOUNTY_MIN, "push": webpush is not None}


@app.post("/games")
def create_game(body: CreateGame) -> dict:
    gid = uuid.uuid4().hex
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if not q1("SELECT 1 FROM games WHERE code=?", (code,)):
            break
    admin_token = "mj_" + secrets.token_urlsafe(24)
    ex("INSERT INTO games(id, name, code, admin_token, status, days, minutes, created_at) VALUES (?,?,?,?,?,?,?,?)",
       (gid, body.name.strip(), code, admin_token, "lobby", body.days, body.minutes, clock()))
    return {"game_id": gid, "code": code, "admin_token": admin_token, "name": body.name.strip()}


@app.post("/games/{code}/join")
async def join_game(code: str, body: JoinGame) -> dict:
    game = q1("SELECT * FROM games WHERE code=?", (code.upper().strip(),))
    if not game:
        raise HTTPException(404, "Code de partie inconnu")
    if game["status"] != "lobby":
        raise HTTPException(409, "La partie a déjà commencé")
    name = " ".join(body.real_name.split())
    if q1("SELECT 1 FROM players WHERE game_id=? AND lower(real_name)=lower(?)", (game["id"], name)):
        raise HTTPException(409, "Ce nom est déjà pris dans la partie")
    if q1("SELECT COUNT(*) AS n FROM players WHERE game_id=?", (game["id"],))["n"] >= 15:
        raise HTTPException(409, "La partie est complète (15 joueurs)")
    answers = {}
    for key in FRAGMENTS:
        val = (body.answers.get(key) or "").strip()
        if not val:
            raise HTTPException(422, f"Réponse manquante : {FRAGMENTS[key]}")
        answers[key] = val[:60]
    pid = uuid.uuid4().hex[:12]
    token = "pl_" + secrets.token_urlsafe(24)
    alias = new_alias(game["id"])
    ex("INSERT INTO players(id, game_id, real_name, alias, public_key, token, credits, score, "
       "fragments, joined_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
       (pid, game["id"], name, alias, body.public_key, token, START_CREDITS, 0,
        json.dumps(answers, ensure_ascii=False), clock()))
    await emit_event(game["id"], f"Un nouvel inconnu s'est connecté au réseau : {alias}.", "join")
    await hub.to_game(game["id"], {"type": "roster"})
    return {"player_id": pid, "token": token, "alias": alias, "game_id": game["id"],
            "game_name": game["name"]}


def public_player(p: sqlite3.Row, game: sqlite3.Row, bounties: Optional[dict[str, int]] = None) -> dict:
    reveal = bool(p["exposed"]) or game["status"] == "ended"
    return {
        "id": p["id"], "alias": p["alias"], "public_key": p["public_key"],
        "fingerprint": fingerprint(p["public_key"]), "exposed": bool(p["exposed"]),
        "real_name": p["real_name"] if reveal else None,
        "bounty": (bounties or {}).get(p["id"], 0),
    }


@app.get("/state")
def state(ctx: Ctx = Depends(player_ctx)) -> dict:
    g, p = ctx.game, ctx.player
    players = q("SELECT * FROM players WHERE game_id=? AND kicked=0 ORDER BY alias", (g["id"],))
    suspects = sorted((r["real_name"] for r in players), key=str.lower)
    effects = q("SELECT kind, expires_at, data FROM effects WHERE player_id=? AND used=0 AND expires_at>?",
                (p["id"], clock()))
    totals = bounty_totals(g["id"])
    return {
        "game": {"id": g["id"], "name": g["name"], "code": g["code"], "status": g["status"],
                 "days": g["days"], "minutes": g["minutes"], "started_at": g["started_at"], "ends_at": g["ends_at"]},
        "me": {
            "id": p["id"], "alias": p["alias"], "real_name": p["real_name"],
            "credits": p["credits"], "score": p["score"], "exposed": bool(p["exposed"]),
            "fragments": json.loads(p["fragments"]), "leaked": json.loads(p["leaked"]),
            "next_accuse_at": (p["last_accuse_at"] + accuse_cooldown(g)) if p["last_accuse_at"] else 0,
            "effects": [{"kind": e["kind"], "expires_at": e["expires_at"]} for e in effects],
            "fingerprint": fingerprint(p["public_key"]),
        },
        "players": [public_player(r, g, totals) for r in players],
        "suspects": suspects,
        "fragment_labels": FRAGMENTS,
        "tools": TOOLS,
        "bounty_min": BOUNTY_MIN,
        "server_time": clock(),
    }


def normalize_channel(ctx: Ctx, channel: str) -> tuple[str, list[str]]:
    """Retourne (canal normalisé, membres)."""
    members = [r["id"] for r in q("SELECT id FROM players WHERE game_id=? AND kicked=0", (ctx.gid,))]
    if channel == "public":
        return "public", members
    if channel.startswith("dm:"):
        parts = channel[3:].split(":")
        other = [x for x in parts if x != ctx.pid]
        if len(other) != 1 or other[0] not in members or len(parts) > 2:
            raise HTTPException(400, "Canal privé invalide")
        a, b = sorted([ctx.pid, other[0]])
        return f"dm:{a}:{b}", [a, b]
    raise HTTPException(400, "Canal inconnu")


@app.post("/messages")
async def send_message(body: SendMessage, ctx: Ctx = Depends(player_ctx)) -> dict:
    if ctx.game["status"] == "ended":
        raise HTTPException(409, "La partie est terminée")
    channel, members = normalize_channel(ctx, body.channel)
    keys = {k: v.model_dump() for k, v in body.keys.items() if k in members}
    if ctx.pid not in keys:
        raise HTTPException(400, "La clé de l'expéditeur manque")
    ts = clock()
    mid = ex("INSERT INTO messages(game_id, channel, sender_id, ciphertext, nonce, keys, created_at) "
             "VALUES (?,?,?,?,?,?,?)",
             (ctx.gid, channel, ctx.pid, body.ciphertext, body.nonce, json.dumps(keys), ts))
    # crédits d'activité
    if ctx.game["status"] == "running":
        p = ctx.player
        earned = p["msg_credits"] if p["msg_day"] == today() else 0
        if earned < MSG_CREDITS_DAILY_CAP:
            ex("UPDATE players SET credits=credits+?, msg_day=?, msg_credits=? WHERE id=?",
               (MSG_CREDITS, today(), earned + MSG_CREDITS, ctx.pid))
    base = {"id": mid, "channel": channel, "sender_id": ctx.pid, "ciphertext": body.ciphertext,
            "nonce": body.nonce, "created_at": ts}
    for member in members:
        if member in keys:
            await hub.to_player(member, {"type": "message", "message": {**base, "key": keys[member]}})
    if channel.startswith("dm:"):
        push_to_players([m for m in members if m != ctx.pid], "Nouveau message privé",
                        "Un alias t'a écrit. Ouvre GHOSTNET pour le lire.", "dm")
    return {"id": mid, "channel": channel, "created_at": ts}


@app.get("/messages")
def list_messages(channel: str = Query(...), since: int = 0, limit: int = 200,
                  ctx: Ctx = Depends(player_ctx)) -> dict:
    ch, _ = normalize_channel(ctx, channel)
    rows = q("SELECT * FROM messages WHERE game_id=? AND channel=? AND id>? ORDER BY id DESC LIMIT ?",
             (ctx.gid, ch, since, min(limit, 500)))
    out = []
    for r in reversed(rows):
        keys = json.loads(r["keys"])
        out.append({"id": r["id"], "channel": r["channel"], "sender_id": r["sender_id"],
                    "ciphertext": r["ciphertext"], "nonce": r["nonce"],
                    "created_at": r["created_at"], "key": keys.get(ctx.pid)})
    return {"channel": ch, "messages": out}


@app.get("/conversations")
def conversations(ctx: Ctx = Depends(player_ctx)) -> dict:
    rows = q("SELECT channel, MAX(id) AS last_id, MAX(created_at) AS last_at FROM messages "
             "WHERE game_id=? AND channel LIKE ? GROUP BY channel ORDER BY last_id DESC",
             (ctx.gid, "dm:%"))
    out = []
    for r in rows:
        a, b = r["channel"][3:].split(":")
        if ctx.pid in (a, b):
            out.append({"channel": r["channel"], "other_id": b if a == ctx.pid else a,
                        "last_id": r["last_id"], "last_at": r["last_at"]})
    return {"conversations": out}


@app.post("/files")
async def upload_file(file: UploadFile = File(...), ctx: Ctx = Depends(player_ctx)) -> dict:
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "Fichier trop gros (10 Mo maximum)")
    fid = uuid.uuid4().hex
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    (FILES_DIR / fid).write_bytes(data)
    ex("INSERT INTO files(id, game_id, owner_id, size, created_at) VALUES (?,?,?,?,?)",
       (fid, ctx.gid, ctx.pid, len(data), clock()))
    return {"file_id": fid, "size": len(data)}


@app.get("/files/{file_id}")
def download_file(file_id: str, ctx: Ctx = Depends(player_ctx)) -> Response:
    f = q1("SELECT * FROM files WHERE id=? AND game_id=?", (file_id, ctx.gid))
    path = FILES_DIR / file_id
    if not f or not path.exists():
        raise HTTPException(404, "Fichier introuvable")
    return Response(path.read_bytes(), media_type="application/octet-stream")


# ------------------------------------------------------------------- tools ---
def save_intel(owner: str, target: str, kind: str, content: Any) -> dict:
    ts = clock()
    iid = ex("INSERT INTO intel(owner_id, target_id, kind, content, created_at) VALUES (?,?,?,?,?)",
             (owner, target, kind, json.dumps(content, ensure_ascii=False), ts))
    return {"id": iid, "target_id": target, "kind": kind, "content": content, "created_at": ts}


@app.post("/tools/{tool}")
async def use_tool(tool: str, body: ToolUse, ctx: Ctx = Depends(player_ctx)) -> dict:
    require_running(ctx)
    tool = tool.upper()
    if tool not in TOOLS:
        raise HTTPException(404, "Outil inconnu")
    cost = TOOLS[tool]["cost"]
    if ctx.player["credits"] < cost:
        raise HTTPException(402, f"Crédits insuffisants ({cost} ₵ requis)")

    # outils défensifs
    if tool in ("FIREWALL", "HONEYPOT"):
        if active_effect(ctx.pid, tool):
            raise HTTPException(409, f"{tool} déjà actif")
        data = {}
        duration = effect_duration(ctx.game, FIREWALL_DURATION)
        if tool == "HONEYPOT":
            if body.fake_key not in FRAGMENTS or not (body.fake_value or "").strip():
                raise HTTPException(422, "Choisis le fragment à falsifier et sa fausse valeur")
            data = {"key": body.fake_key, "value": body.fake_value.strip()}
            duration = effect_duration(ctx.game, HONEYPOT_DURATION)
        ex("UPDATE players SET credits=credits-? WHERE id=?", (cost, ctx.pid))
        ex("INSERT INTO effects(player_id, kind, data, expires_at) VALUES (?,?,?,?)",
           (ctx.pid, tool, json.dumps(data, ensure_ascii=False), clock() + duration))
        return {"tool": tool, "result": "active", "expires_at": clock() + duration,
                "message": f"{tool} activé."}

    # outils offensifs
    target = q1("SELECT * FROM players WHERE id=? AND game_id=? AND kicked=0", (body.target_id, ctx.gid))
    if not target:
        raise HTTPException(404, "Cible inconnue")
    if target["id"] == ctx.pid:
        raise HTTPException(400, "Tu ne peux pas te cibler toi-même")
    ex("UPDATE players SET credits=credits-? WHERE id=?", (cost, ctx.pid))

    if tool != "PING" and active_effect(target["id"], "FIREWALL"):
        intel = save_intel(ctx.pid, target["id"], "blocked", {"tool": tool})
        await emit_event(ctx.gid, f"Ton pare-feu a bloqué un {tool}.", "alert", target["id"])
        return {"tool": tool, "result": "blocked", "intel": intel,
                "message": f"{target['alias']} est protégé par un pare-feu. {tool} bloqué."}

    if tool == "PING":
        online = hub.online(target["id"])
        intel = save_intel(ctx.pid, target["id"], "ping", {"online": online})
        return {"tool": tool, "result": "ok", "intel": intel,
                "message": f"{target['alias']} est {'EN LIGNE' if online else 'hors ligne'}."}

    if tool == "SCAN":
        honeypot = active_effect(target["id"], "HONEYPOT")
        if honeypot:
            fake = json.loads(honeypot["data"])
            ex("UPDATE effects SET used=1 WHERE id=?", (honeypot["id"],))
            content = {"key": fake["key"], "label": FRAGMENTS[fake["key"]], "value": fake["value"]}
            intel = save_intel(ctx.pid, target["id"], "fragment", content)
            save_intel(target["id"], ctx.pid, "honeypot_catch", {"tool": "SCAN"})
            await emit_event(ctx.gid, f"Ton honeypot a piégé {ctx.player['alias']} : c'est lui qui t'a scanné.",
                             "alert", target["id"])
            return {"tool": tool, "result": "ok", "intel": intel,
                    "message": f"Fragment extrait : {content['label']} = {content['value']}"}
        known = {json.loads(r["content"]).get("key")
                 for r in q("SELECT content FROM intel WHERE owner_id=? AND target_id=? AND kind='fragment'",
                            (ctx.pid, target["id"]))}
        remaining = [k for k in FRAGMENTS if k not in known]
        if not remaining:
            ex("UPDATE players SET credits=credits+? WHERE id=?", (cost, ctx.pid))
            return {"tool": tool, "result": "empty", "message": "Plus aucun fragment à extraire (remboursé)."}
        key = random.choice(remaining)
        content = {"key": key, "label": FRAGMENTS[key], "value": json.loads(target["fragments"])[key]}
        intel = save_intel(ctx.pid, target["id"], "fragment", content)
        await emit_event(ctx.gid, "Quelqu'un t'a scanné. Un de tes fragments a fuité.", "alert", target["id"])
        return {"tool": tool, "result": "ok", "intel": intel,
                "message": f"Fragment extrait : {content['label']} = {content['value']}"}

    # TRACE
    since = int((clock() - TRACE_WINDOW) // SLOT)
    slots = [r["slot"] * SLOT for r in q("SELECT slot FROM activity WHERE player_id=? AND slot>=? ORDER BY slot",
                                          (target["id"], since))]
    intel = save_intel(ctx.pid, target["id"], "trace", {"slots": slots, "slot_seconds": SLOT})
    await emit_event(ctx.gid, "Quelqu'un a tracé ton activité.", "alert", target["id"])
    n = len(slots)
    return {"tool": tool, "result": "ok", "intel": intel,
            "message": f"{n} créneau{'x' if n > 1 else ''} d'activité relevé{'s' if n > 1 else ''} sur 48 h."}


@app.get("/intel")
def get_intel(ctx: Ctx = Depends(player_ctx)) -> dict:
    rows = q("SELECT * FROM intel WHERE owner_id=? ORDER BY id DESC", (ctx.pid,))
    return {"intel": [{"id": r["id"], "target_id": r["target_id"], "kind": r["kind"],
                       "content": json.loads(r["content"]), "created_at": r["created_at"]} for r in rows]}


# ---------------------------------------------------------------- accuse ---
@app.post("/accuse")
async def accuse(body: Accuse, ctx: Ctx = Depends(player_ctx)) -> dict:
    require_running(ctx)
    me = ctx.player
    cooldown = accuse_cooldown(ctx.game)
    if me["last_accuse_at"] and clock() < me["last_accuse_at"] + cooldown:
        wait = int((me["last_accuse_at"] + cooldown - clock()) // 60)
        raise HTTPException(429, f"Prochaine accusation possible dans {wait // 60} h {wait % 60} min")
    target = q1("SELECT * FROM players WHERE id=? AND game_id=? AND kicked=0", (body.target_id, ctx.gid))
    if not target:
        raise HTTPException(404, "Cible inconnue")
    if target["id"] == ctx.pid:
        raise HTTPException(400, "Tu ne peux pas t'accuser toi-même")
    if target["exposed"]:
        raise HTTPException(409, "Cet alias est déjà grillé")
    guess = " ".join(body.real_name.split()).lower()
    ex("UPDATE players SET last_accuse_at=? WHERE id=?", (clock(), ctx.pid))

    if guess == target["real_name"].lower():
        ex("UPDATE players SET exposed=1, exposed_by=?, score=score+? WHERE id=?",
           (ctx.pid, POINTS["exposed"], target["id"]))
        ex("UPDATE players SET score=score+?, credits=credits+?, accuse_ok=accuse_ok+1 WHERE id=?",
           (POINTS["unmask"], UNMASK_CREDITS, ctx.pid))
        prize = claim_bounties(target["id"], ctx.pid)
        prize_text = f" Prime de {prize} ₵ empochée." if prize else ""
        await emit_event(ctx.gid, f"DÉMASQUÉ ! {target['alias']} était {target['real_name']}. "
                                  f"Grillé par {me['alias']}.{prize_text}", "unmask")
        await hub.to_game(ctx.gid, {"type": "roster"})
        left = q1("SELECT COUNT(*) AS n FROM players WHERE game_id=? AND exposed=0 AND kicked=0",
                  (ctx.gid,))["n"]
        if left <= 1:
            await end_game(ctx.gid, "Il ne reste qu'un seul alias intact.")
        return {"correct": True, "bounty": prize,
                "message": f"Bien joué : {target['alias']} est {target['real_name']}. "
                           f"+{POINTS['unmask']} points, +{UNMASK_CREDITS} ₵.{prize_text}"}

    # fausse accusation : pénalité + fuite d'un fragment
    leaked = json.loads(me["leaked"])
    frags = json.loads(me["fragments"])
    candidates = [k for k in FRAGMENTS if k not in leaked]
    ex("UPDATE players SET score=score+?, credits=MAX(0, credits-?), accuse_wrong=accuse_wrong+1 WHERE id=?",
       (POINTS["wrong_accuse"], WRONG_ACCUSE_CREDITS, ctx.pid))
    leak_text = ""
    if candidates:
        key = random.choice(candidates)
        leaked.append(key)
        ex("UPDATE players SET leaked=? WHERE id=?", (json.dumps(leaked), ctx.pid))
        leak_text = f" Fuite : {FRAGMENTS[key]} = {frags[key]}."
    await emit_event(ctx.gid, f"FAUSSE ACCUSATION de {me['alias']} contre {target['alias']}.{leak_text}",
                     "wrong")
    return {"correct": False,
            "message": f"Raté. -{WRONG_ACCUSE_CREDITS} ₵, {POINTS['wrong_accuse']} points.{leak_text}"}


@app.get("/leaderboard")
def leaderboard(ctx: Ctx = Depends(player_ctx)) -> dict:
    rows = q("SELECT * FROM players WHERE game_id=? AND kicked=0 ORDER BY score DESC, alias", (ctx.gid,))
    totals = bounty_totals(ctx.gid)
    return {"leaderboard": [{**public_player(r, ctx.game, totals), "score": r["score"]} for r in rows]}


# ------------------------------------------------------------------ primes ---
@app.post("/bounties")
async def place_bounty(body: PlaceBounty, ctx: Ctx = Depends(player_ctx)) -> dict:
    require_running(ctx)
    target = q1("SELECT * FROM players WHERE id=? AND game_id=? AND kicked=0", (body.target_id, ctx.gid))
    if not target:
        raise HTTPException(404, "Cible inconnue")
    if target["id"] == ctx.pid:
        raise HTTPException(400, "Impossible de mettre une prime sur ta propre tête")
    if target["exposed"]:
        raise HTTPException(409, "Cet alias est déjà grillé")
    if ctx.player["credits"] < body.amount:
        raise HTTPException(402, f"Crédits insuffisants ({body.amount} ₵ requis)")
    ex("UPDATE players SET credits=credits-? WHERE id=?", (body.amount, ctx.pid))
    ex("INSERT INTO bounties(game_id, target_id, sponsor_id, amount, created_at) VALUES (?,?,?,?,?)",
       (ctx.gid, target["id"], ctx.pid, body.amount, clock()))
    total = bounty_totals(ctx.gid).get(target["id"], 0)
    await emit_event(ctx.gid, f"PRIME : {body.amount} ₵ de plus sur la tête de {target['alias']}. "
                              f"Total : {total} ₵.", "bounty")
    await hub.to_game(ctx.gid, {"type": "roster"})
    push_to_players([target["id"]], "Prime sur ta tête", f"Quelqu'un offre {total} ₵ pour ton identité.", "bounty")
    return {"total": total, "message": f"Prime posée. {total} ₵ pour qui démasquera {target['alias']}."}


# -------------------------------------------------------- notifications push ---
@app.get("/push/key")
def push_key() -> dict:
    key = vapid_public_key()
    if not key:
        raise HTTPException(503, "Notifications indisponibles sur ce serveur (pywebpush absent)")
    return {"public_key": key}


@app.post("/push/subscribe")
def push_subscribe(body: PushSubscription, ctx: Ctx = Depends(player_ctx)) -> dict:
    if webpush is None:
        raise HTTPException(503, "Notifications indisponibles sur ce serveur (pywebpush absent)")
    ex("INSERT OR REPLACE INTO push_subs(endpoint, player_id, p256dh, auth, created_at) VALUES (?,?,?,?,?)",
       (body.endpoint, ctx.pid, body.keys.p256dh, body.keys.auth, clock()))
    return {"ok": True}


@app.post("/push/unsubscribe")
def push_unsubscribe(body: PushEndpoint, ctx: Ctx = Depends(player_ctx)) -> dict:
    ex("DELETE FROM push_subs WHERE endpoint=? AND player_id=?", (body.endpoint, ctx.pid))
    return {"ok": True}


# ---------------------------------------------------------- révélation finale ---
def build_recap(game: sqlite3.Row) -> dict:
    gid = game["id"]
    players = q("SELECT * FROM players WHERE game_id=? AND kicked=0 ORDER BY score DESC, alias", (gid,))
    ids = {p["id"] for p in players}
    alias = {p["id"]: p["alias"] for p in players}

    public_n: Counter = Counter()
    dm_n: Counter = Counter()
    links: Counter = Counter()
    for m in q("SELECT sender_id, channel, COUNT(*) AS n FROM messages WHERE game_id=? "
               "GROUP BY sender_id, channel", (gid,)):
        if m["channel"] == "public":
            public_n[m["sender_id"]] += m["n"]
        else:
            dm_n[m["sender_id"]] += m["n"]
            a, b = m["channel"][3:].split(":")
            if a in ids and b in ids:
                links[(a, b)] += m["n"]
    attacks: Counter = Counter(
        r["target_id"] for r in q(
            "SELECT i.target_id FROM intel i JOIN players p ON p.id=i.owner_id "
            "WHERE p.game_id=? AND i.kind IN ('fragment','trace','ping','blocked')", (gid,)))
    unmasked: Counter = Counter(p["exposed_by"] for p in players if p["exposed_by"])
    earned: Counter = Counter()
    for b in q("SELECT claimed_by, amount FROM bounties WHERE game_id=? AND claimed_by IS NOT NULL", (gid,)):
        earned[b["claimed_by"]] += b["amount"]

    rows = [{
        "id": p["id"], "alias": p["alias"], "real_name": p["real_name"], "fingerprint": fingerprint(p["public_key"]),
        "score": p["score"], "exposed": bool(p["exposed"]),
        "exposed_by": alias.get(p["exposed_by"]) if p["exposed_by"] else None,
        "unmasked": unmasked[p["id"]], "attacks": attacks[p["id"]],
        "messages": public_n[p["id"]] + dm_n[p["id"]],
        "accuse_ok": p["accuse_ok"] or 0, "accuse_wrong": p["accuse_wrong"] or 0,
        "bounty_earned": earned[p["id"]],
    } for p in players]

    def best(key: str, title: str, detail: str) -> Optional[dict]:
        top = max(rows, key=lambda r: (r[key], r["score"]), default=None)
        if not top or not top[key]:
            return None
        return {"key": key, "title": title, "player_id": top["id"], "detail": detail.format(n=top[key])}

    awards = [a for a in (
        {"key": "winner", "title": "Vainqueur", "player_id": rows[0]["id"],
         "detail": f"{rows[0]['score']} points"} if rows else None,
        best("unmasked", "Meilleur détective", "{n} alias démasqué(s)"),
        best("attacks", "Cible préférée", "visé {n} fois"),
        best("messages", "Langue bien pendue", "{n} messages"),
        best("bounty_earned", "Chasseur de primes", "{n} ₵ de primes"),
    ) if a]
    ghosts = [r for r in rows if not r["exposed"] and r["attacks"] == 0]
    if ghosts:  # de préférence quelqu'un qui n'a pas encore de titre
        awarded = {a["player_id"] for a in awards}
        ghost = next((r for r in ghosts if r["id"] not in awarded), ghosts[0])
        awards.append({"key": "ghost", "title": "Fantôme", "player_id": ghost["id"],
                       "detail": "jamais scanné ni tracé"})

    return {
        "game": {"id": gid, "name": game["name"], "code": game["code"], "days": game["days"], "minutes": game["minutes"],
                 "started_at": game["started_at"], "ended_at": game["ends_at"]},
        "players": rows,
        "awards": awards,
        "links": [{"a": a, "b": b, "count": n} for (a, b), n in links.most_common()],
        "totals": {"public_messages": sum(public_n.values()), "dm_messages": sum(dm_n.values()),
                   "attacks": sum(attacks.values()), "unmasked": sum(unmasked.values())},
    }


@app.get("/recap")
def recap(ctx: Ctx = Depends(player_ctx)) -> dict:
    if ctx.game["status"] != "ended":
        raise HTTPException(409, "La révélation finale arrive à la fin de la partie")
    return build_recap(ctx.game)


@app.get("/events")
def events(since: int = 0, ctx: Ctx = Depends(player_ctx)) -> dict:
    rows = q("SELECT * FROM events WHERE game_id=? AND (player_id IS NULL OR player_id=?) AND id>? "
             "ORDER BY id DESC LIMIT 200", (ctx.gid, ctx.pid, since))
    return {"events": [{"id": r["id"], "kind": r["kind"], "text": r["text"], "created_at": r["created_at"],
                        "private": r["player_id"] is not None} for r in reversed(rows)]}


# ------------------------------------------------------------------- admin ---
@app.get("/admin/overview")
def admin_overview(game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    players = q("SELECT * FROM players WHERE game_id=? ORDER BY joined_at", (game["id"],))
    evs = q("SELECT * FROM events WHERE game_id=? AND player_id IS NULL ORDER BY id DESC LIMIT 50", (game["id"],))
    return {
        "game": {"id": game["id"], "name": game["name"], "code": game["code"], "status": game["status"],
                 "days": game["days"], "minutes": game["minutes"], "started_at": game["started_at"], "ends_at": game["ends_at"]},
        "players": [{"id": p["id"], "real_name": p["real_name"], "alias": p["alias"], "credits": p["credits"],
                     "score": p["score"], "exposed": bool(p["exposed"]), "kicked": bool(p["kicked"]),
                     "online": hub.online(p["id"])} for p in players],
        "events": [{"id": e["id"], "kind": e["kind"], "text": e["text"], "created_at": e["created_at"]}
                   for e in reversed(evs)],
    }


@app.get("/admin/recap")
def admin_recap(game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    if game["status"] != "ended":
        raise HTTPException(409, "La révélation finale arrive à la fin de la partie")
    return build_recap(game)


@app.post("/admin/start")
async def admin_start(game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    if game["status"] != "lobby":
        raise HTTPException(409, "La partie a déjà démarré")
    n = q1("SELECT COUNT(*) AS n FROM players WHERE game_id=? AND kicked=0", (game["id"],))["n"]
    if n < 2:
        raise HTTPException(409, "Il faut au moins 2 joueurs")
    now = clock()
    ex("UPDATE games SET status='running', started_at=?, ends_at=? WHERE id=?",
       (now, now + game_duration(game), game["id"]))
    await emit_event(game["id"], f"LE RÉSEAU EST OUVERT. {n} inconnus, {duration_label(game)}. "
                                 "Démasquez-les avant qu'ils ne vous démasquent.", "start")
    await hub.to_game(game["id"], {"type": "roster"})
    return {"status": "running", "ends_at": now + game_duration(game)}


@app.post("/admin/end")
async def admin_end(game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    if game["status"] == "ended":
        raise HTTPException(409, "Déjà terminée")
    if game["status"] == "lobby":
        ex("UPDATE games SET started_at=?, ends_at=? WHERE id=?", (clock(), clock(), game["id"]))
    await end_game(game["id"], "Le Maître du Jeu a coupé le réseau.")
    return {"status": "ended"}


@app.post("/admin/mission")
async def admin_mission(body: Mission, game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    await emit_event(game["id"], f"MISSION DU JOUR : {body.text.strip()}", "mission")
    return {"ok": True}


@app.post("/admin/reward")
async def admin_reward(body: Reward, game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    p = q1("SELECT * FROM players WHERE id=? AND game_id=?", (body.player_id, game["id"]))
    if not p:
        raise HTTPException(404, "Joueur inconnu")
    ex("UPDATE players SET credits=MAX(0, credits+?) WHERE id=?", (body.amount, p["id"]))
    await emit_event(game["id"], f"Le Maître du Jeu t'a versé {body.amount} ₵.", "alert", p["id"])
    return {"ok": True}


@app.post("/admin/kick")
async def admin_kick(body: Kick, game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    p = q1("SELECT * FROM players WHERE id=? AND game_id=?", (body.player_id, game["id"]))
    if not p:
        raise HTTPException(404, "Joueur inconnu")
    ex("UPDATE players SET kicked=1 WHERE id=?", (p["id"],))
    refund_bounties("target_id=?", (p["id"],))
    ex("DELETE FROM push_subs WHERE player_id=?", (p["id"],))
    await emit_event(game["id"], f"{p['alias']} a été déconnecté du réseau par le Maître du Jeu.", "kick")
    await hub.to_game(game["id"], {"type": "roster"})
    return {"ok": True}


@app.delete("/admin/game")
def admin_delete(game: sqlite3.Row = Depends(admin_ctx)) -> dict:
    gid = game["id"]
    pids = [r["id"] for r in q("SELECT id FROM players WHERE game_id=?", (gid,))]
    for fid in [r["id"] for r in q("SELECT id FROM files WHERE game_id=?", (gid,))]:
        (FILES_DIR / fid).unlink(missing_ok=True)
    for pid in pids:
        for table, col in (("activity", "player_id"), ("effects", "player_id"), ("intel", "owner_id"),
                           ("push_subs", "player_id")):
            ex(f"DELETE FROM {table} WHERE {col}=?", (pid,))
    for table in ("messages", "files", "events", "bounties", "players"):
        ex(f"DELETE FROM {table} WHERE game_id=?", (gid,))
    ex("DELETE FROM games WHERE id=?", (gid,))
    return {"deleted": True}


# -------------------------------------------------------------- websocket ---
@app.websocket("/ws")
async def websocket(ws: WebSocket, token: str = Query(...)) -> None:
    player = q1("SELECT * FROM players WHERE token=? AND kicked=0", (token,))
    game = q1("SELECT * FROM games WHERE admin_token=?", (token,)) if not player else None
    if not player and not game:
        await ws.close(code=4401)
        return
    await ws.accept()
    if player:
        pid, gid = player["id"], player["game_id"]
        hub.players.setdefault(pid, set()).add(ws)
        hub.player_game[pid] = gid
        record_activity(pid)
    else:
        gid = game["id"]
        hub.admins.setdefault(gid, set()).add(ws)
    try:
        while True:
            msg = await ws.receive_text()
            if player and msg == "hb":
                record_activity(player["id"])
                await ws.send_json({"type": "hb"})
    except WebSocketDisconnect:
        pass
    finally:
        if player:
            hub.players.get(player["id"], set()).discard(ws)
        else:
            hub.admins.get(gid, set()).discard(ws)
