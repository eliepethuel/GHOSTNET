"""Tests de bout en bout du serveur GHOSTNET.

Le client Python ci-dessous reproduit exactement le schéma cryptographique
de l'app Flutter (X25519 + HKDF-SHA256 + AES-256-GCM).
"""
import base64
import json
import os

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import (X25519PrivateKey,
                                                              X25519PublicKey)
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi.testclient import TestClient

from app import main

INFO = b"ghostnet-wrap-v1"
ANSWERS = {"couleur": "rouge", "plat": "garba", "mois": "mars", "place": "fond gauche",
           "objet": "casquette"}


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def unb64(s: str) -> bytes:
    return base64.b64decode(s)


class Client:
    def __init__(self, http: TestClient, code: str, name: str):
        self.http = http
        self.priv = X25519PrivateKey.generate()
        pub = self.priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        answers = {k: f"{v}-{name}" for k, v in ANSWERS.items()}
        r = http.post(f"/games/{code}/join", json={"real_name": name, "public_key": b64(pub), "answers": answers})
        assert r.status_code == 200, r.text
        d = r.json()
        self.id, self.token, self.alias, self.name = d["player_id"], d["token"], d["alias"], name
        self.h = {"Authorization": f"Bearer {self.token}"}

    def get(self, url, **kw):
        return self.http.get(url, headers=self.h, **kw)

    def post(self, url, **kw):
        return self.http.post(url, headers=self.h, **kw)

    def state(self):
        return self.get("/state").json()

    def kek(self, other_pub_b64: str) -> bytes:
        shared = self.priv.exchange(X25519PublicKey.from_public_bytes(unb64(other_pub_b64)))
        return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=INFO).derive(shared)

    def send(self, channel: str, payload: dict, recipients: list[dict]):
        mk = AESGCM.generate_key(bit_length=256)
        nonce = os.urandom(12)
        ct = AESGCM(mk).encrypt(nonce, json.dumps(payload).encode(), None)
        keys = {}
        for p in recipients:
            n2 = os.urandom(12)
            keys[p["id"]] = {"wrapped": b64(AESGCM(self.kek(p["public_key"])).encrypt(n2, mk, None)),
                             "nonce": b64(n2)}
        return self.post("/messages", json={"channel": channel, "ciphertext": b64(ct), "nonce": b64(nonce),
                                            "keys": keys})

    def read(self, msg: dict, players: list[dict]) -> dict:
        sender = next(p for p in players if p["id"] == msg["sender_id"])
        mk = AESGCM(self.kek(sender["public_key"])).decrypt(unb64(msg["key"]["nonce"]),
                                                            unb64(msg["key"]["wrapped"]), None)
        return json.loads(AESGCM(mk).decrypt(unb64(msg["nonce"]), unb64(msg["ciphertext"]), None))


@pytest.fixture
def env(tmp_path, monkeypatch):
    main.reset_db(str(tmp_path / "t.db"), str(tmp_path / "files"))
    now = [1_800_000_000.0]
    monkeypatch.setattr(main, "clock", lambda: now[0])
    http = TestClient(main.app)
    g = http.post("/games", json={"name": "Salle 204", "days": 3}).json()
    admin = {"Authorization": f"Bearer {g['admin_token']}"}
    players = [Client(http, g["code"], n) for n in ("Awa", "Koffi", "Mariam", "Yao")]
    return http, g, admin, players, now


def start(http, admin):
    r = http.post("/admin/start", headers=admin)
    assert r.status_code == 200, r.text


def test_join_and_state_hides_identities(env):
    http, g, admin, (awa, koffi, *_), now = env
    st = awa.state()
    assert st["game"]["status"] == "lobby"
    assert st["suspects"] == ["Awa", "Koffi", "Mariam", "Yao"]
    assert all(p["real_name"] is None for p in st["players"])
    aliases = [p["alias"] for p in st["players"]]
    assert aliases == sorted(aliases)  # ordre neutre, pas l'ordre d'arrivée
    assert st["me"]["fragments"]["plat"] == "garba-Awa"
    # nom en double refusé
    r = http.post(f"/games/{g['code']}/join", json={"real_name": "awa", "public_key": "A" * 44, "answers": ANSWERS})
    assert r.status_code == 409


def test_e2e_public_and_dm(env):
    http, g, admin, (awa, koffi, mariam, yao), now = env
    players = awa.state()["players"]
    r = awa.send("public", {"type": "text", "text": "Salut le réseau"}, players)
    assert r.status_code == 200, r.text
    msgs = koffi.get("/messages", params={"channel": "public"}).json()["messages"]
    assert koffi.read(msgs[0], players)["text"] == "Salut le réseau"
    # le serveur ne stocke pas le texte en clair
    raw = main.q("SELECT ciphertext FROM messages")[0]["ciphertext"]
    assert "Salut" not in raw and "Salut" not in base64.b64decode(raw).decode("latin1")

    # message privé Awa -> Koffi
    dm_recipients = [p for p in players if p["id"] in (awa.id, koffi.id)]
    r = awa.send(f"dm:{koffi.id}", {"type": "text", "text": "secret"}, dm_recipients)
    assert r.status_code == 200
    ch = r.json()["channel"]
    got = koffi.get("/messages", params={"channel": f"dm:{awa.id}"}).json()
    assert got["channel"] == ch and koffi.read(got["messages"][0], players)["text"] == "secret"
    # Mariam ne peut pas lire ce canal
    assert mariam.get("/messages", params={"channel": ch}).status_code == 400
    convs = koffi.get("/conversations").json()["conversations"]
    assert convs[0]["other_id"] == awa.id


def test_encrypted_file_roundtrip(env):
    http, g, admin, (awa, koffi, *_), now = env
    fk = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    blob = nonce + AESGCM(fk).encrypt(nonce, b"\x89PNG fake image", None)
    r = awa.post("/files", files={"file": ("blob", blob, "application/octet-stream")})
    fid = r.json()["file_id"]
    data = koffi.get(f"/files/{fid}").content
    assert AESGCM(fk).decrypt(data[:12], data[12:], None) == b"\x89PNG fake image"


def test_tools_need_running_and_credits(env):
    http, g, admin, (awa, koffi, *_), now = env
    assert awa.post("/tools/SCAN", json={"target_id": koffi.id}).status_code == 409
    start(http, admin)
    st = awa.state()
    assert st["me"]["credits"] == 60  # 50 + bonus quotidien
    r = awa.post("/tools/SCAN", json={"target_id": koffi.id}).json()
    assert r["result"] == "ok" and r["intel"]["content"]["value"].endswith("-Koffi")
    alerts = koffi.get("/events").json()["events"]
    assert any(e["private"] and "scanné" in e["text"] for e in alerts)
    assert awa.state()["me"]["credits"] == 45
    # PING
    r = awa.post("/tools/PING", json={"target_id": koffi.id}).json()
    assert "hors ligne" in r["message"]
    # TRACE
    r = awa.post("/tools/TRACE", json={"target_id": koffi.id}).json()
    assert len(r["intel"]["content"]["slots"]) >= 1
    assert awa.post("/tools/TRACE", json={"target_id": koffi.id}).status_code == 402


def test_scan_exhausts_and_refunds(env):
    http, g, admin, (awa, koffi, *_), now = env
    start(http, admin)
    awa.state()  # encaisse le bonus quotidien
    main.ex("UPDATE players SET credits=500 WHERE id=?", (awa.id,))
    vals = set()
    for _ in range(5):
        vals.add(awa.post("/tools/SCAN", json={"target_id": koffi.id}).json()["intel"]["content"]["key"])
    assert vals == set(main.FRAGMENTS)
    r = awa.post("/tools/SCAN", json={"target_id": koffi.id}).json()
    assert r["result"] == "empty"
    assert awa.state()["me"]["credits"] == 500 - 75


def test_firewall_and_honeypot(env):
    http, g, admin, (awa, koffi, mariam, _), now = env
    start(http, admin)
    assert koffi.post("/tools/FIREWALL", json={}).json()["result"] == "active"
    r = awa.post("/tools/SCAN", json={"target_id": koffi.id}).json()
    assert r["result"] == "blocked"
    now[0] += 13 * 3600  # le pare-feu expire
    r = mariam.post("/tools/HONEYPOT", json={"fake_key": "plat", "fake_value": "pizza"}).json()
    assert r["result"] == "active"
    r = awa.post("/tools/SCAN", json={"target_id": mariam.id}).json()
    assert r["intel"]["content"]["value"] == "pizza"
    ev = mariam.get("/events").json()["events"]
    assert any(awa.alias in e["text"] for e in ev if e["private"])
    # le honeypot est consommé : le scan suivant est vrai
    r = awa.post("/tools/SCAN", json={"target_id": mariam.id}).json()
    assert r["intel"]["content"]["value"].endswith("-Mariam")


def test_accusations_and_end(env):
    http, g, admin, (awa, koffi, mariam, yao), now = env
    start(http, admin)
    # fausse accusation
    r = awa.post("/accuse", json={"target_id": koffi.id, "real_name": "Mariam"}).json()
    assert r["correct"] is False and "Fuite" in r["message"]
    st = awa.state()["me"]
    assert st["score"] == -50 and len(st["leaked"]) == 1
    # délai entre accusations
    assert awa.post("/accuse", json={"target_id": koffi.id, "real_name": "Koffi"}).status_code == 429
    now[0] += 12 * 3600 + 1
    r = awa.post("/accuse", json={"target_id": koffi.id, "real_name": "  koffi "}).json()
    assert r["correct"] is True
    players = mariam.state()["players"]
    k = next(p for p in players if p["id"] == koffi.id)
    assert k["exposed"] and k["real_name"] == "Koffi"
    assert awa.post("/accuse", json={"target_id": koffi.id, "real_name": "Koffi"}).status_code in (409, 429)
    # Mariam grille Yao, Yao grille Awa -> il reste Mariam seule
    assert mariam.post("/accuse", json={"target_id": yao.id, "real_name": "Yao"}).json()["correct"]
    assert awa.state()["game"]["status"] == "running"
    yao_r = yao.post("/accuse", json={"target_id": awa.id, "real_name": "Awa"}).json()
    assert yao_r["correct"]
    st = mariam.state()
    assert st["game"]["status"] == "ended"
    assert all(p["real_name"] for p in st["players"])  # révélation finale
    board = mariam.get("/leaderboard").json()["leaderboard"]
    assert board[0]["id"] == mariam.id  # 300 + 200 de survie


def test_survival_points_and_timeout(env):
    http, g, admin, (awa, koffi, *_), now = env
    start(http, admin)
    now[0] += 2 * 86400 + 10
    assert awa.state()["me"]["score"] == 100
    now[0] += 86400
    st = awa.state()
    assert st["game"]["status"] == "ended"
    assert st["me"]["score"] == 150 + 200


def test_message_credits_capped(env):
    http, g, admin, (awa, *_), now = env
    start(http, admin)
    players = awa.state()["players"]
    for i in range(15):
        awa.send("public", {"type": "text", "text": str(i)}, players)
    assert awa.state()["me"]["credits"] == 60 + 20


def test_admin_panel(env):
    http, g, admin, (awa, koffi, *_), now = env
    ov = http.get("/admin/overview", headers=admin).json()
    assert {p["real_name"] for p in ov["players"]} == {"Awa", "Koffi", "Mariam", "Yao"}
    start(http, admin)
    http.post("/admin/mission", headers=admin, json={"text": "Photo de ton bureau"})
    http.post("/admin/reward", headers=admin, json={"player_id": awa.id, "amount": 30})
    assert awa.state()["me"]["credits"] == 90
    assert any("MISSION" in e["text"] for e in koffi.get("/events").json()["events"])
    http.post("/admin/kick", headers=admin, json={"player_id": koffi.id})
    assert koffi.get("/state").status_code == 401
    assert koffi.id not in [p["id"] for p in awa.state()["players"]]
    assert http.get("/admin/overview", headers={"Authorization": "Bearer nope"}).status_code == 401
    http.post("/admin/end", headers=admin)
    assert awa.state()["game"]["status"] == "ended"
    assert http.delete("/admin/game", headers=admin).json()["deleted"]


def test_websocket_push(env):
    http, g, admin, (awa, koffi, *_), now = env
    players = awa.state()["players"]
    with http.websocket_connect(f"/ws?token={koffi.token}") as ws:
        ws.send_text("hb")
        assert ws.receive_json()["type"] == "hb"
        assert "EN LIGNE" not in ""  # sanity
        awa.send("public", {"type": "text", "text": "live"}, players)
        evt = ws.receive_json()
        assert evt["type"] == "message"
        assert koffi.read(evt["message"], players)["text"] == "live"
        start(http, admin)
        r = awa.post("/tools/PING", json={"target_id": koffi.id}).json()
        assert "EN LIGNE" in r["message"]


def dm(a, b) -> str:
    x, y = sorted([a.id, b.id])
    return f"dm:{x}:{y}"


def test_bounties_claimed_and_refunded(env):
    http, g, admin, (awa, koffi, mariam, yao), now = env
    assert awa.post("/bounties", json={"target_id": koffi.id, "amount": 20}).status_code == 409  # pas en lobby
    start(http, admin)
    assert awa.post("/bounties", json={"target_id": koffi.id, "amount": 5}).status_code == 422  # sous le minimum
    assert awa.post("/bounties", json={"target_id": awa.id, "amount": 20}).status_code == 400
    assert awa.post("/bounties", json={"target_id": koffi.id, "amount": 500}).status_code == 402
    assert awa.post("/bounties", json={"target_id": koffi.id, "amount": 30}).json()["total"] == 30
    assert mariam.post("/bounties", json={"target_id": koffi.id, "amount": 20}).json()["total"] == 50
    st = yao.state()
    assert next(p for p in st["players"] if p["id"] == koffi.id)["bounty"] == 50
    assert st["me"]["credits"] == 60 and awa.state()["me"]["credits"] == 30
    assert any(e["kind"] == "bounty" for e in yao.get("/events").json()["events"])
    r = yao.post("/accuse", json={"target_id": koffi.id, "real_name": "Koffi"}).json()
    assert r["correct"] and r["bounty"] == 50 and "Prime de 50" in r["message"]
    st = yao.state()
    assert st["me"]["credits"] == 60 + 100 + 50
    assert next(p for p in st["players"] if p["id"] == koffi.id)["bounty"] == 0
    assert awa.post("/bounties", json={"target_id": koffi.id, "amount": 10}).status_code == 409  # déjà grillé
    # prime non réclamée : remboursée à la fin
    awa.post("/bounties", json={"target_id": mariam.id, "amount": 10})
    assert awa.state()["me"]["credits"] == 20
    http.post("/admin/end", headers=admin)
    assert awa.state()["me"]["credits"] == 30


def test_recap_after_end(env):
    http, g, admin, (awa, koffi, mariam, yao), now = env
    start(http, admin)
    players = awa.state()["players"]
    awa.send("public", {"type": "text", "text": "salut"}, players)
    awa.send(dm(awa, koffi), {"type": "text", "text": "alliance ?"}, [p for p in players if p["id"] in (awa.id, koffi.id)])
    koffi.send(dm(awa, koffi), {"type": "text", "text": "ok"}, [p for p in players if p["id"] in (awa.id, koffi.id)])
    mariam.post("/tools/SCAN", json={"target_id": yao.id})
    mariam.post("/tools/TRACE", json={"target_id": yao.id})
    assert awa.get("/recap").status_code == 409
    assert mariam.post("/accuse", json={"target_id": yao.id, "real_name": "Yao"}).json()["correct"]
    http.post("/admin/end", headers=admin)
    rc = awa.get("/recap").json()
    assert http.get("/admin/recap", headers=admin).json()["players"] == rc["players"]
    by_id = {p["id"]: p for p in rc["players"]}
    assert all(p["real_name"] for p in rc["players"])
    assert by_id[mariam.id]["unmasked"] == 1 and by_id[mariam.id]["accuse_ok"] == 1
    assert by_id[yao.id]["attacks"] == 2 and by_id[yao.id]["exposed_by"] == mariam.alias
    assert by_id[awa.id]["messages"] == 2
    assert rc["links"] == [{"a": min(awa.id, koffi.id), "b": max(awa.id, koffi.id), "count": 2}]
    assert rc["totals"] == {"public_messages": 1, "dm_messages": 2, "attacks": 2, "unmasked": 1}
    awards = {a["key"]: a["player_id"] for a in rc["awards"]}
    assert awards["winner"] == rc["players"][0]["id"] == mariam.id
    assert awards["unmasked"] == mariam.id and awards["attacks"] == yao.id
    assert awards["messages"] == awa.id
    assert awards["ghost"] == koffi.id  # Mariam a déjà deux titres


class _Resp:
    def __init__(self, status):
        self.status_code = status


def test_push_notifications(env, monkeypatch):
    http, g, admin, (awa, koffi, *_), now = env
    sent = []

    def fake_webpush(subscription_info, data, **kw):
        if subscription_info["endpoint"].endswith("/gone"):
            raise main.WebPushException("gone", response=_Resp(410))
        sent.append((subscription_info["endpoint"], json.loads(data), kw["vapid_claims"]["sub"]))

    monkeypatch.setattr(main, "webpush", fake_webpush)
    monkeypatch.setattr(main, "_dispatch", lambda sub, payload: main._send_push(sub, payload))
    key = http.get("/push/key").json()["public_key"]
    assert len(key) == 87 and "=" not in key  # point P-256 non compressé, base64url
    assert main.vapid_file().exists()
    sub = {"endpoint": "https://push.example/koffi", "keys": {"p256dh": "B" * 87, "auth": "A" * 22}}
    assert koffi.post("/push/subscribe", json=sub).json()["ok"]

    players = awa.state()["players"]
    awa.send(dm(awa, koffi), {"type": "text", "text": "secret"}, [p for p in players if p["id"] in (awa.id, koffi.id)])
    assert sent[-1][1] == {"title": "Nouveau message privé", "body": "Un alias t'a écrit. Ouvre GHOSTNET pour le lire.",
                           "tag": "dm"}
    assert "secret" not in json.dumps(sent)  # jamais de contenu en clair
    start(http, admin)
    assert sent[-1][1]["tag"] == "start"
    awa.post("/tools/SCAN", json={"target_id": koffi.id})
    assert sent[-1][1]["tag"] == "alert" and "scanné" in sent[-1][1]["body"]
    awa.post("/bounties", json={"target_id": koffi.id, "amount": 10})
    assert sent[-1][1]["tag"] == "bounty"
    assert all(s[0] == "https://push.example/koffi" for s in sent)

    # abonnement expiré : supprimé à la première erreur 410
    gone = {"endpoint": "https://push.example/gone", "keys": sub["keys"]}
    koffi.post("/push/subscribe", json=gone)
    http.post("/admin/mission", headers=admin, json={"text": "Photo"})
    assert main.q1("SELECT 1 FROM push_subs WHERE endpoint=?", (gone["endpoint"],)) is None
    assert koffi.post("/push/unsubscribe", json={"endpoint": sub["endpoint"]}).json()["ok"]
    n = len(sent)
    http.post("/admin/mission", headers=admin, json={"text": "Encore"})
    assert len(sent) == n


def test_short_game_in_minutes(env):
    http, g, admin, (awa, koffi, *_), now = env
    r = http.post("/games", json={"name": "Express", "minutes": 30})
    assert r.status_code == 200
    express = r.json()
    assert http.post("/games", json={"name": "Trop court", "minutes": 2}).status_code == 422
    h = {"Authorization": f"Bearer {express['admin_token']}"}
    a = Client(http, express["code"], "Akissi")
    b = Client(http, express["code"], "Calman")
    start_at = now[0]
    assert http.post("/admin/start", headers=h).status_code == 200
    st = a.state()
    assert st["game"]["minutes"] == 30
    assert st["game"]["ends_at"] == start_at + 30 * 60
    assert any("30 minutes" in e["text"] for e in a.get("/events").json()["events"])
    # délai d'accusation : 5 min pour une partie de 30 min
    assert a.post("/accuse", json={"target_id": b.id, "real_name": "Personne"}).json()["correct"] is False
    assert a.state()["me"]["next_accuse_at"] == start_at + 5 * 60
    assert a.post("/accuse", json={"target_id": b.id, "real_name": "Calman"}).status_code == 429
    now[0] += 5 * 60 + 1
    assert a.post("/accuse", json={"target_id": b.id, "real_name": "Calman"}).json()["correct"]
    now[0] += 30 * 60
    assert a.state()["game"]["status"] == "ended"
