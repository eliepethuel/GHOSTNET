"""Joueurs IA pour GHOSTNET : une équipe d'agents joue une partie en direct.

Chaque agent rejoint la partie avec son prénom comme vrai nom, génère ses propres clés,
chiffre et déchiffre ses messages comme un vrai joueur, et décide de ses actions avec une IA.
La « personnalité » et les fournisseurs d'IA sont lus dans le dossier d'une équipe au format
MY-TEAM (config/agents.yaml, config/providers.yaml et les clés du fichier .env).

Exemple :
    python ai_players.py --server http://127.0.0.1:8000 --team "C:/.../MY-TEAM" --minutes 30 --wait-for Elie

La fenêtre affiche en direct ce que chaque agent dit, fait et pense.
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import random
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import httpx
import yaml
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from dotenv import dotenv_values
from openai import (APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI, AuthenticationError,
                    NotFoundError, PermissionDeniedError, RateLimitError)

INFO = b"ghostnet-wrap-v1"
FRAGMENT_KEYS = ["couleur", "plat", "mois", "place", "objet"]
ANSWERS = {
    "couleur": ["rouge", "bleu", "vert", "noir", "orange", "violet", "jaune", "blanc"],
    "plat": ["garba", "attiéké poisson", "alloco", "foutou", "placali", "kedjenou", "riz sauce graine"],
    "mois": ["janvier", "mars", "mai", "juillet", "septembre", "novembre", "avril", "décembre"],
    "place": ["près de la fenêtre", "au fond", "devant", "près de la porte", "au milieu"],
    "objet": ["casquette", "montre dorée", "écouteurs blancs", "bracelet", "lunettes", "sac noir", "carnet"],
}
COLORS = [31, 32, 33, 34, 35, 36, 91, 92, 93, 94, 95, 96, 37]


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def unb64(s: str) -> bytes:
    return base64.b64decode(s)


def now_hm() -> str:
    return datetime.now().strftime("%H:%M:%S")


# --------------------------------------------------------------- affichage ---
class Feed:
    """Fenêtre de suivi : ce que les agents disent, font et pensent."""

    def __init__(self, log_path: Optional[Path]):
        self.log = log_path.open("a", encoding="utf-8") if log_path else None

    def line(self, text: str, color: int = 0, dim: bool = False) -> None:
        style = "\033[2m" if dim else (f"\033[{color}m" if color else "")
        print(f"\033[90m{now_hm()}\033[0m {style}{text}\033[0m", flush=True)
        if self.log:
            self.log.write(f"{now_hm()} {text}\n")
            self.log.flush()

    def banner(self, text: str) -> None:
        print(f"\n\033[1;97m{'═' * 70}\n  {text}\n{'═' * 70}\033[0m", flush=True)
        if self.log:
            self.log.write(f"\n=== {text} ===\n")
            self.log.flush()


# ------------------------------------------------------------------- IA ---
@dataclass
class Link:
    label: str
    model: str
    client: AsyncOpenAI
    reasoning: bool
    paused_until: float = 0.0


class Brain:
    """Même chaîne de fournisseurs gratuits que l'équipe (bascule automatique)."""

    def __init__(self, team_dir: Path, feed: Feed, concurrency: int = 3):
        config = yaml.safe_load((team_dir / "config" / "providers.yaml").read_text(encoding="utf-8"))
        env = {**dotenv_values(team_dir / ".env"), **os.environ}
        self.feed = feed
        self.sem = asyncio.Semaphore(concurrency)
        self.links: list[Link] = []
        clients: dict[str, Optional[AsyncOpenAI]] = {}
        for entry in config.get("chain", []):
            name = entry["provider"]
            spec = config["providers"][name]
            key = (env.get(spec["api_key_env"]) or "").strip()
            if not key:
                continue
            if name not in clients:
                clients[name] = AsyncOpenAI(base_url=spec["base_url"], api_key=key, max_retries=0, timeout=45)
            self.links.append(Link(f"{name}:{entry['model']}", entry["model"], clients[name],
                                   bool(spec.get("reasoning_effort", False))))
        if not self.links:
            raise SystemExit("Aucune clé d'IA trouvée dans le .env de l'équipe.")

    def describe(self) -> str:
        return ", ".join(l.label for l in self.links)

    async def ask(self, system: str, user: str) -> Optional[str]:
        async with self.sem:
            for _ in range(2):
                now = time.monotonic()
                ready = [l for l in self.links if l.paused_until <= now]
                for link in ready:
                    try:
                        kwargs: dict[str, Any] = dict(model=link.model, max_tokens=1200,
                                                      messages=[{"role": "system", "content": system},
                                                                {"role": "user", "content": user}])
                        if link.reasoning:
                            kwargs["reasoning_effort"] = "low"
                        r = await link.client.chat.completions.create(**kwargs)
                        text = (r.choices[0].message.content or "").strip() if r.choices else ""
                        if text:
                            return text
                        link.paused_until = time.monotonic() + 30
                    except RateLimitError:
                        link.paused_until = time.monotonic() + 60
                    except (AuthenticationError, PermissionDeniedError, NotFoundError):
                        link.paused_until = time.monotonic() + 6 * 3600
                    except (APIConnectionError, APITimeoutError, APIStatusError):
                        link.paused_until = time.monotonic() + 60
                    except Exception:  # réponse inattendue : on passe au suivant
                        link.paused_until = time.monotonic() + 30
                wait = min(l.paused_until for l in self.links) - time.monotonic()
                if wait > 40:
                    break
                await asyncio.sleep(max(1.0, wait))
            return None


# ---------------------------------------------------------------- joueur ---
@dataclass
class Persona:
    key: str
    name: str
    title: str
    personality: str
    gender: str = ""


def load_personas(team_dir: Path, only: Optional[list[str]]) -> list[Persona]:
    agents = yaml.safe_load((team_dir / "config" / "agents.yaml").read_text(encoding="utf-8"))
    out = []
    for key, spec in agents.items():
        if key == "orchestrator" or not isinstance(spec, dict) or not spec.get("name"):
            continue
        if only and key not in only and spec["name"].lower() not in only:
            continue
        out.append(Persona(key, str(spec["name"]).strip(), str(spec.get("title", key)),
                           " ".join(str(spec.get("personality", "")).split()), spec.get("gender", "")))
    return out


@dataclass
class Agent:
    persona: Persona
    color: int
    server: str
    feed: Feed
    priv: X25519PrivateKey = field(default_factory=X25519PrivateKey.generate)
    http: Optional[httpx.AsyncClient] = None
    id: str = ""
    alias: str = ""
    answers: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    kek_cache: dict = field(default_factory=dict)
    colleagues: str = ""
    guest: str = ""

    @property
    def tag(self) -> str:
        return f"{self.persona.name} ({self.alias})"

    def pub(self) -> str:
        return b64(self.priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))

    def kek(self, other_pub: str) -> bytes:
        if other_pub not in self.kek_cache:
            shared = self.priv.exchange(X25519PublicKey.from_public_bytes(unb64(other_pub)))
            self.kek_cache[other_pub] = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=INFO).derive(shared)
        return self.kek_cache[other_pub]

    def decrypt(self, msg: dict, sender_pub: str) -> Optional[str]:
        try:
            mk = AESGCM(self.kek(sender_pub)).decrypt(unb64(msg["key"]["nonce"]), unb64(msg["key"]["wrapped"]), None)
            data = json.loads(AESGCM(mk).decrypt(unb64(msg["nonce"]), unb64(msg["ciphertext"]), None))
            return data.get("text") if data.get("type", "text") == "text" else f"[{data.get('type')}]"
        except Exception:
            return None

    async def join(self, code: str) -> None:
        self.answers = {k: random.choice(v) for k, v in ANSWERS.items()}
        async with httpx.AsyncClient(base_url=self.server, timeout=20) as c:
            r = await c.post(f"/games/{code}/join",
                             json={"real_name": self.persona.name, "public_key": self.pub(), "answers": self.answers})
            r.raise_for_status()
            d = r.json()
        self.id, self.alias = d["player_id"], d["alias"]
        self.http = httpx.AsyncClient(base_url=self.server, timeout=20, headers={"Authorization": f"Bearer {d['token']}"})

    async def get(self, path: str, **params) -> Any:
        r = await self.http.get(path, params=params or None)
        r.raise_for_status()
        return r.json()

    async def post(self, path: str, body: dict) -> httpx.Response:
        return await self.http.post(path, json=body)

    async def send(self, channel: str, text: str, players: list[dict]) -> bool:
        ids = channel[3:].split(":") if channel.startswith("dm:") else None
        recipients = [p for p in players if ids is None or p["id"] in ids]
        mk = AESGCM.generate_key(bit_length=256)
        nonce = os.urandom(12)
        ct = AESGCM(mk).encrypt(nonce, json.dumps({"type": "text", "text": text}).encode(), None)
        keys = {}
        for p in recipients:
            n2 = os.urandom(12)
            keys[p["id"]] = {"wrapped": b64(AESGCM(self.kek(p["public_key"])).encrypt(n2, mk, None)), "nonce": b64(n2)}
        r = await self.post("/messages", {"channel": channel, "ciphertext": b64(ct), "nonce": b64(nonce), "keys": keys})
        return r.status_code == 200

    # ------------------------------------------------------- un tour de jeu ---
    async def context(self) -> tuple[dict, str]:
        st = await self.get("/state")
        players = st["players"]
        by_id = {p["id"]: p for p in players}
        name_of = lambda pid: "toi" if pid == self.id else by_id.get(pid, {}).get("alias", "???")

        def read(msgs: list[dict], limit: int) -> list[str]:
            lines = []
            for m in msgs[-limit:]:
                sender = by_id.get(m["sender_id"])
                text = self.decrypt(m, sender["public_key"]) if sender else None
                if text:
                    when = datetime.fromtimestamp(m["created_at"]).strftime("%H:%M")
                    lines.append(f"[{when}] {name_of(m['sender_id'])} : {text[:220]}")
            return lines

        public = read((await self.get("/messages", channel="public"))["messages"], 22)
        dms = []
        for conv in (await self.get("/conversations"))["conversations"][:4]:
            lines = read((await self.get("/messages", channel=conv["channel"]))["messages"], 6)
            if lines:
                dms.append(f"Avec {name_of(conv['other_id'])} :\n  " + "\n  ".join(lines))
        intel = (await self.get("/intel"))["intel"]
        clues: dict[str, list[str]] = {}
        for i in intel:
            alias = by_id.get(i["target_id"], {}).get("alias", "???")
            c = i["content"]
            if i["kind"] == "fragment":
                clues.setdefault(alias, []).append(f"{c.get('label')} = {c.get('value')}")
            elif i["kind"] == "trace":
                hours = sorted({datetime.fromtimestamp(s).hour for s in c.get("slots", [])})
                clues.setdefault(alias, []).append(f"actif vers {', '.join(f'{h} h' for h in hours) or '?'}")
            elif i["kind"] == "ping":
                clues.setdefault(alias, []).append("en ligne" if c.get("online") else "hors ligne")
            elif i["kind"] == "honeypot_catch":
                clues.setdefault(alias, []).append("t'a scanné (pris dans ton honeypot)")
            elif i["kind"] == "blocked":
                clues.setdefault(alias, []).append("protégé par un pare-feu")
        events = [e["text"] for e in (await self.get("/events"))["events"][-8:]]

        me, game = st["me"], st["game"]
        left = max(0, int((game["ends_at"] or 0) - st["server_time"]))
        wait = max(0, int(me["next_accuse_at"] - st["server_time"]))
        taken = {p["real_name"] for p in players if p["exposed"]}
        others = [p for p in players if p["id"] != self.id]
        roster = "\n".join(
            f"- {p['alias']}" + (f" (GRILLÉ : {p['real_name']})" if p["exposed"] else "")
            + (f" (prime {p['bounty']} ₵)" if p.get("bounty") else "") for p in others)
        free = [n for n in st["suspects"] if n not in taken and n != self.persona.name]
        user = (
            f"Temps restant : {left // 60} min {left % 60:02d} s. Crédits : {me['credits']}. Score : {me['score']}.\n"
            f"Accusation possible : {'maintenant' if wait == 0 else f'dans {wait // 60} min {wait % 60:02d} s'}.\n"
            f"Tu es {self.alias}{' — tu es GRILLÉ, tu peux encore aider ou te venger' if me['exposed'] else ''}.\n\n"
            f"Alias des autres joueurs :\n{roster}\n\n"
            f"Vrais noms encore à attribuer : {', '.join(free)}\n\n"
            "Tes indices :\n" + ("\n".join(f"- {a} : {' ; '.join(v)}" for a, v in clues.items()) or "- aucun pour l'instant")
            + "\n\nSalon public #réseau (du plus ancien au plus récent) :\n" + ("\n".join(public) or "(silence)")
            + "\n\nMessages privés :\n" + ("\n".join(dms) or "(aucun)")
            + "\n\nÉvénements récents :\n" + ("\n".join(f"- {e}" for e in events) or "- rien")
            + "\n\nTes réflexions précédentes :\n" + ("\n".join(f"- {n}" for n in self.notes[-4:]) or "- aucune")
        )
        return st, user

    def system_prompt(self, st: dict, minutes: int) -> str:
        tools = st["tools"]
        cooldown = max(1, round(min(720, minutes / 6)))
        frags = ", ".join(f"{st['fragment_labels'][k]} : {self.answers[k]}" for k in FRAGMENT_KEYS)
        return (
            f"Tu es {self.persona.name}, {self.persona.title}. Ta personnalité : {self.persona.personality}\n\n"
            "Tu joues à GHOSTNET, un jeu de déduction sociale en direct avec tes collègues de l'équipe"
            + (f" et un invité, {self.guest}" if self.guest else "") + ".\n"
            f"- Chaque joueur parle sous un alias. Ton alias : {self.alias}. Ton vrai nom : {self.persona.name}. "
            "Personne ne doit relier les deux : ne dis jamais ton prénom, n'évoque pas ton métier trop clairement, "
            "n'utilise PAS ton emoji fétiche ni ton jargon de métier (ils te signent à coup sûr), "
            "et brouille les pistes (le bluff est permis, accuser quelqu'un à tort aussi).\n"
            f"- Tes réponses secrètes (fragments), que les autres peuvent voler avec SCAN : {frags}.\n"
            "- But : relier chaque alias à son vrai nom. Bonne accusation : +300 points, +100 crédits et les primes. "
            f"Fausse : -50 points, -50 crédits, et un de tes fragments fuite. Une accusation toutes les {cooldown} min.\n"
            f"- Outils (en crédits) : PING {tools['PING']['cost']} (en ligne ?), SCAN {tools['SCAN']['cost']} (vole un "
            f"fragment), TRACE {tools['TRACE']['cost']} (heures d'activité), PRIME (mettre un alias à prix, min 10), "
            f"PAREFEU {tools['FIREWALL']['cost']} (bloque SCAN et TRACE), HONEYPOT {tools['HONEYPOT']['cost']} (faux "
            "fragment au prochain SCAN). Écrire rapporte 2 crédits par message.\n"
            "- Indices : la façon d'écrire (emojis, tics, longueur, ton), les fragments volés, qui parle de quoi. "
            "Tu connais tes collègues : leurs manies trahissent qui se cache derrière un alias.\n"
            f"- Les joueurs (vrais noms) :\n{self.colleagues}\n"
            "- N'accuse qu'avec au moins deux indices qui concordent (style + fragment, ou aveu en privé) : "
            "une fausse accusation coûte cher. Avant, enquête : SCAN, questions piège, alliances.\n"
            f"- La partie dure {minutes} minutes : joue vite et de façon vivante. Messages courts (1 ou 2 phrases), "
            "en français, avec ton style mais sans te trahir. Parle aux autres, provoque, forme des alliances en privé.\n\n"
            "Réponds UNIQUEMENT avec un objet JSON, sans texte autour :\n"
            '{"pensee": "ta réflexion en une phrase (les autres joueurs ne la voient pas)", '
            '"actions": [ 1 ou 2 actions parmi :\n'
            '  {"type": "parler", "texte": "..."}\n'
            '  {"type": "prive", "alias": "ALIAS", "texte": "..."}\n'
            '  {"type": "scan" | "trace" | "ping", "alias": "ALIAS"}\n'
            '  {"type": "accuser", "alias": "ALIAS", "nom": "VRAI NOM"}\n'
            '  {"type": "prime", "alias": "ALIAS", "montant": 10}\n'
            '  {"type": "parefeu"}\n'
            '  {"type": "honeypot", "fragment": "couleur|plat|mois|place|objet", "valeur": "..."}\n'
            "]}"
        )

    async def turn(self, brain: Brain, minutes: int) -> Optional[str]:
        st, user = await self.context()
        if st["game"]["status"] != "running":
            return st["game"]["status"]
        raw = await brain.ask(self.system_prompt(st, minutes), user)
        if not raw:
            self.feed.line(f"… {self.tag} réfléchit encore (IA occupée)", dim=True)
            return None
        plan = parse_json(raw)
        if not plan:
            self.feed.line(f"… {self.tag} : réponse illisible", dim=True)
            return None
        thought = str(plan.get("pensee", "")).strip()
        if thought:
            self.notes.append(thought[:200])
            self.feed.line(f"💭 {self.tag} pense : {thought[:240]}", dim=True)
        for action in (plan.get("actions") or [])[:2]:
            if isinstance(action, dict):
                await self.act(action, st)
        return None

    async def act(self, a: dict, st: dict) -> None:
        players = st["players"]
        by_alias = {p["alias"].lower(): p for p in players}
        kind = str(a.get("type", "")).lower()
        target = by_alias.get(str(a.get("alias", "")).strip().lower())
        say = lambda t, c=None: self.feed.line(t, c if c is not None else self.color)
        try:
            if kind == "parler":
                text = str(a.get("texte", "")).strip()[:280]
                if text and await self.send("public", text, players):
                    say(f"📢 {self.tag} → #réseau : « {text} »")
            elif kind == "prive" and target and target["id"] != self.id:
                text = str(a.get("texte", "")).strip()[:280]
                ids = sorted([self.id, target["id"]])
                if text and await self.send(f"dm:{ids[0]}:{ids[1]}", text, players):
                    say(f"🔒 {self.tag} → {target['alias']} (privé) : « {text} »")
            elif kind in ("scan", "trace", "ping") and target and target["id"] != self.id:
                r = await self.post(f"/tools/{kind.upper()}", {"target_id": target["id"]})
                msg = r.json().get("message") if r.status_code == 200 else r.json().get("detail")
                say(f"🛰  {self.tag} lance {kind.upper()} sur {target['alias']} → {msg}")
            elif kind == "accuser" and target and target["id"] != self.id:
                name = str(a.get("nom", "")).strip()
                r = await self.post("/accuse", {"target_id": target["id"], "real_name": name})
                if r.status_code == 200:
                    d = r.json()
                    say(f"⚖️  {self.tag} ACCUSE {target['alias']} d'être {name} → "
                        f"{'DÉMASQUÉ ! ' if d['correct'] else 'raté. '}{d['message']}", 97 if d["correct"] else 91)
                else:
                    self.feed.line(f"… {self.tag} voulait accuser {target['alias']} : {r.json().get('detail')}", dim=True)
            elif kind == "prime" and target and target["id"] != self.id:
                amount = max(10, int(a.get("montant") or 10))
                r = await self.post("/bounties", {"target_id": target["id"], "amount": amount})
                if r.status_code == 200:
                    say(f"💰 {self.tag} met {amount} ₵ sur la tête de {target['alias']}")
            elif kind == "parefeu":
                r = await self.post("/tools/FIREWALL", {})
                if r.status_code == 200:
                    say(f"🛡  {self.tag} active son pare-feu")
            elif kind == "honeypot":
                frag = str(a.get("fragment", "")).strip().lower()
                frag = frag if frag in FRAGMENT_KEYS else random.choice(FRAGMENT_KEYS)
                value = str(a.get("valeur", "")).strip()[:60] or "inconnu"
                r = await self.post("/tools/HONEYPOT", {"fake_key": frag, "fake_value": value})
                if r.status_code == 200:
                    say(f"🍯 {self.tag} pose un honeypot ({frag} = « {value} »)")
        except Exception as e:  # une action ratée ne doit pas arrêter l'agent
            self.feed.line(f"… {self.tag} : action {kind} impossible ({e})", dim=True)


def parse_json(text: str) -> Optional[dict]:
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start:end + 1])
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        return None


# --------------------------------------------------------------- partie ---
async def run(args: argparse.Namespace) -> None:
    team = Path(args.team)
    feed = Feed(Path(args.log) if args.log else None)
    brain = Brain(team, feed, concurrency=args.concurrency)
    personas = load_personas(team, [x.strip().lower() for x in args.agents.split(",")] if args.agents else None)
    if not personas:
        raise SystemExit("Aucun agent trouvé dans config/agents.yaml.")
    feed.banner(f"GHOSTNET · {len(personas)} agents de l'équipe · partie express de {args.minutes} min")
    feed.line(f"IA utilisées (dans l'ordre) : {brain.describe()}", dim=True)

    async with httpx.AsyncClient(base_url=args.server, timeout=20) as http:
        g = (await http.post("/games", json={"name": args.name, "days": 1, "minutes": args.minutes})).raise_for_status().json()
        admin = {"Authorization": f"Bearer {g['admin_token']}"}
        if args.admin_file:
            Path(args.admin_file).write_text(json.dumps({"base": args.server, "admin_token": g["admin_token"],
                                                         "code": g["code"], "name": g["name"]}), encoding="utf-8")
        feed.banner(f"Partie « {g['name']} » créée · CODE {g['code']}")

        agents = [Agent(p, COLORS[i % len(COLORS)], args.server, feed) for i, p in enumerate(personas)]
        roster = [f"  · {p.name} — {p.title}" for p in personas]
        if args.wait_for:
            roster.append(f"  · {args.wait_for} — l'invité")
        for a in agents:
            a.colleagues = "\n".join(r for r in roster if not r.startswith(f"  · {a.persona.name} —"))
            a.guest = args.wait_for
        for a in agents:
            await a.join(g["code"])
            feed.line(f"🔑 {a.persona.name} a rejoint le réseau sous l'alias {a.alias}", a.color)
            await asyncio.sleep(0.4)

        if args.wait_for:
            feed.line(f"⏳ En attente de {args.wait_for} (code {g['code']})…", 97)
            deadline = time.time() + args.wait_seconds
            while time.time() < deadline:
                ov = (await http.get("/admin/overview", headers=admin)).json()
                if any(p["real_name"].lower() == args.wait_for.lower() for p in ov["players"]):
                    feed.line(f"✅ {args.wait_for} est là.", 97)
                    break
                await asyncio.sleep(3)
            else:
                feed.line(f"⚠️  {args.wait_for} n'est pas venu : la partie commence sans lui.", 93)

        (await http.post("/admin/start", headers=admin)).raise_for_status()
        feed.banner(f"LE RÉSEAU EST OUVERT · {args.minutes} minutes · bonne chasse")

        async def loop(agent: Agent) -> None:
            await asyncio.sleep(random.uniform(3, args.pace * 0.6))
            while True:
                try:
                    status = await agent.turn(brain, args.minutes)
                    if status and status != "running":
                        return
                except httpx.HTTPError as e:
                    feed.line(f"… {agent.tag} : réseau ({e})", dim=True)
                await asyncio.sleep(random.uniform(args.pace * 0.75, args.pace * 1.25))

        tasks = [asyncio.create_task(loop(a)) for a in agents]

        # Fin de partie : surveillée par le MJ.
        while True:
            await asyncio.sleep(10)
            ov = (await http.get("/admin/overview", headers=admin)).json()
            if ov["game"]["status"] == "ended":
                break
        for t in tasks:
            t.cancel()

        recap = (await http.get("/admin/recap", headers=admin)).json()
        feed.banner("RÉVÉLATION FINALE")
        for i, p in enumerate(recap["players"], 1):
            state = f"grillé par {p['exposed_by']}" if p["exposed"] else "intact"
            feed.line(f"{i:>2}. {p['alias']:<18} = {p['real_name']:<10} {p['score']:>5} pts · {state}", 97 if i == 1 else 0)
        by_id = {p["id"]: p for p in recap["players"]}
        for a in recap["awards"]:
            p = by_id.get(a["player_id"], {})
            feed.line(f"🏅 {a['title']} : {p.get('alias')} ({p.get('real_name')}) · {a['detail']}", 93)
        for a in agents:
            await a.http.aclose()


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if os.name == "nt":
        os.system("")  # active les couleurs ANSI dans la console Windows
    ap = argparse.ArgumentParser(description="Fait jouer une équipe d'agents IA à GHOSTNET.")
    ap.add_argument("--server", default="http://127.0.0.1:8000")
    ap.add_argument("--team", required=True, help="dossier de l'équipe (config/agents.yaml, providers.yaml, .env)")
    ap.add_argument("--agents", default="", help="clés ou prénoms séparés par des virgules (tous par défaut)")
    ap.add_argument("--minutes", type=int, default=30)
    ap.add_argument("--name", default="Salle des agents")
    ap.add_argument("--wait-for", default="", help="vrai nom d'un joueur humain à attendre avant de lancer")
    ap.add_argument("--wait-seconds", type=int, default=900)
    ap.add_argument("--pace", type=float, default=75, help="secondes moyennes entre deux tours d'un agent")
    ap.add_argument("--concurrency", type=int, default=3, help="appels IA simultanés au maximum")
    ap.add_argument("--admin-file", default="", help="écrit la session MJ (JSON) dans ce fichier")
    ap.add_argument("--log", default="", help="copie du fil dans ce fichier")
    asyncio.run(run(ap.parse_args()))


if __name__ == "__main__":
    main()
