# GHOSTNET

Jeu de hacker et de déduction sociale, sur 5 à 15 joueurs. Chacun parle sous un alias masqué sur un réseau chiffré de bout en bout, et doit démasquer les autres avant d'être démasqué.

```
ghostnet/
├── backend/          serveur FastAPI (arbitre + relais chiffré)
│   ├── app/main.py
│   ├── tests/        11 tests, dont le chiffrement de bout en bout
│   ├── demo_bots.py  bots pour tester l'app seul
│   └── Dockerfile
└── web/              application React + TypeScript (navigateur, PC et téléphone) — voir web/README.md
    ├── src/lib/crypto.ts       X25519 + HKDF-SHA256 + AES-256-GCM
    ├── src/lib/crypto.test.ts  interopérabilité navigateur ↔ Python
    ├── src/lib/service.ts      API, WebSocket, déchiffrement
    ├── src/lib/media.ts        photos sans EXIF, fichiers
    └── src/screens/            accueil, rejoindre, réseau, cibles, carnet, profil, MJ
```

## 1. Lancer le serveur

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Tests : `pip install -r requirements-dev.txt && python -m pytest -q`

## 2. Lancer l'app (React)

Prérequis : Node.js 20 ou plus récent.

```bash
cd web
npm install
npm run dev          # puis ouvre http://localhost:5173
```

Tests : `npm test`.

**Adresse du serveur à saisir dans l'app :**

| Où tourne l'app | Adresse |
| --- | --- |
| Navigateur sur le PC qui fait tourner le serveur | `http://localhost:8000` (proposée par défaut) |
| Téléphone sur le même Wi-Fi (`npm run dev:lan`, puis `http://IP_DE_TON_PC:5173`) | `http://IP_DE_TON_PC:8000` (proposée par défaut) |
| Serveur en ligne | `https://ton-domaine` |

## 3. Tester seul avec des bots

```bash
cd backend
python demo_bots.py --server http://localhost:8000 --new --bots 5 --talk 10
```

Le script crée une partie et affiche son code. Rejoins-la depuis l'app, appuie sur Entrée : la partie démarre et les bots écrivent dans #réseau.

## 4. Jouer en salle

1. Le MJ choisit « Créer une partie (MJ) » et partage le code à 6 caractères.
2. Chaque joueur rejoint avec le code, son vrai nom et le questionnaire secret.
3. Le MJ lance la partie depuis son panneau. Plus personne ne peut rejoindre.
4. Discussions, outils (PING, SCAN, TRACE, FIREWALL, HONEYPOT), accusations.
5. Fin automatique à la date prévue, ou quand il ne reste qu'un alias intact. Tous les alias sont alors révélés.

## 5. Mettre en ligne

```bash
cd backend
docker build -t ghostnet .
docker run -d -p 8000:8000 -v ghostnet-data:/data ghostnet
```

Place-le derrière un HTTPS (Caddy, Nginx + Let's Encrypt, ou une plateforme comme Railway ou Render). L'app passe alors automatiquement en `wss://` pour le temps réel.

## Réglages (variables d'environnement du serveur)

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `GHOSTNET_DB` | `ghostnet.db` | Fichier SQLite |
| `GHOSTNET_FILES` | `data/files` | Dossier des fichiers chiffrés |
| `GHOSTNET_ACCUSE_COOLDOWN_HOURS` | `12` | Délai entre deux accusations |

Les coûts des outils et les points sont en haut de `backend/app/main.py`.

## Sécurité

- Messages et fichiers chiffrés dans le navigateur du joueur. Le serveur ne stocke que du chiffré.
- Clé privée dans le `localStorage` du navigateur. Elle n'y est pas chiffrée au repos : effacer les données du site efface l'identité du joueur.
- Photos ré-encodées sans métadonnées EXIF (GPS, modèle, date). Noms de fichiers masqués par défaut.
- Le serveur connaît le lien alias ↔ vrai nom pour arbitrer : le MJ ne joue pas.
- Limite du prototype : les messages envoyés avant l'arrivée d'un joueur ne lui sont pas lisibles (il n'en a pas la clé).
