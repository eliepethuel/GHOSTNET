"""Remplit une partie avec des bots pour tester l'app seul.

Usage :
    python demo_bots.py --server http://localhost:8000 --code ABC123 --bots 5
    python demo_bots.py --server http://localhost:8000 --new --bots 5 --start

Les bots rejoignent la partie, puis envoient de temps en temps des messages
chiffrés de bout en bout dans #réseau, comme de vrais joueurs.
"""
import argparse
import base64
import json
import os
import random
import time

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

NAMES = ["Awa", "Koffi", "Mariam", "Yao", "Aminata", "Serge", "Fatou", "Kouadio", "Aïcha", "Didier"]
COLORS = ["rouge", "bleu", "vert", "noir", "orange", "violet"]
FOODS = ["garba", "attiéké poisson", "alloco", "foutou", "placali", "kedjenou"]
MONTHS = ["janvier", "mars", "mai", "juillet", "septembre", "novembre"]
PLACES = ["près de la fenêtre", "au fond", "devant", "près de la porte", "au milieu"]
OBJECTS = ["casquette", "montre dorée", "écouteurs blancs", "bracelet", "lunettes", "sac noir"]
LINES = [
    "Quelqu'un a vu qui est arrivé en retard ce matin ?",
    "Je sais déjà qui se cache derrière deux alias...",
    "Méfiez-vous des honeypots.",
    "Celui qui parle le plus est souvent celui qui cache le plus.",
    "Alliance ? Écrivez-moi en privé.",
    "Mon pare-feu tient bon.",
    "Le garba de midi était trop bon.",
]


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


class Bot:
    def __init__(self, server: str, code: str, name: str):
        self.http = httpx.Client(base_url=server, timeout=20)
        self.priv = X25519PrivateKey.generate()
        pub = self.priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        answers = {"couleur": random.choice(COLORS), "plat": random.choice(FOODS), "mois": random.choice(MONTHS),
                   "place": random.choice(PLACES), "objet": random.choice(OBJECTS)}
        r = self.http.post(f"/games/{code}/join", json={"real_name": name, "public_key": b64(pub), "answers": answers})
        r.raise_for_status()
        d = r.json()
        self.name, self.alias, self.id = name, d["alias"], d["player_id"]
        self.http.headers["Authorization"] = f"Bearer {d['token']}"
        print(f"  {name:10s} -> {self.alias}  {answers}")

    def say(self, text: str) -> None:
        players = self.http.get("/state").json()["players"]
        mk = AESGCM.generate_key(bit_length=256)
        nonce = os.urandom(12)
        ct = AESGCM(mk).encrypt(nonce, json.dumps({"type": "text", "text": text}).encode(), None)
        keys = {}
        for p in players:
            shared = self.priv.exchange(X25519PublicKey.from_public_bytes(base64.b64decode(p["public_key"])))
            kek = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"ghostnet-wrap-v1").derive(shared)
            n2 = os.urandom(12)
            keys[p["id"]] = {"wrapped": b64(AESGCM(kek).encrypt(n2, mk, None)), "nonce": b64(n2)}
        self.http.post("/messages", json={"channel": "public", "ciphertext": b64(ct), "nonce": b64(nonce),
                                          "keys": keys}).raise_for_status()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default="http://localhost:8000")
    ap.add_argument("--code", help="code d'une partie existante (en salle d'attente)")
    ap.add_argument("--new", action="store_true", help="créer une nouvelle partie")
    ap.add_argument("--bots", type=int, default=4)
    ap.add_argument("--start", action="store_true", help="lancer la partie (avec --new)")
    ap.add_argument("--talk", type=int, default=0, help="nombre de messages à envoyer ensuite")
    args = ap.parse_args()

    admin_token = None
    code = args.code
    if args.new:
        g = httpx.post(f"{args.server}/games", json={"name": "Partie de démo", "days": 3}).json()
        code, admin_token = g["code"], g["admin_token"]
        print(f"Partie créée. CODE = {code}\nJeton MJ = {admin_token}")
    if not code:
        ap.error("--code ou --new requis")

    print(f"Connexion de {args.bots} bots :")
    bots = [Bot(args.server, code, n) for n in random.sample(NAMES, args.bots)]

    if args.new and not args.start:
        input("\nRejoins la partie avec l'app (code ci-dessus), puis appuie sur Entrée pour la lancer... ")
        args.start = True
    if args.start and admin_token:
        httpx.post(f"{args.server}/admin/start", headers={"Authorization": f"Bearer {admin_token}"}).raise_for_status()
        print("Partie lancée.")
    for i in range(args.talk):
        bot = random.choice(bots)
        bot.say(random.choice(LINES))
        print(f"  {bot.alias}: message chiffré envoyé")
        time.sleep(random.uniform(2, 6))


if __name__ == "__main__":
    main()
