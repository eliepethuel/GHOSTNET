# GHOSTNET

Jeu de hacker et de déduction sociale, sur 5 à 15 joueurs. Chacun parle sous un alias masqué sur un réseau chiffré de bout en bout, et doit démasquer les autres avant d'être démasqué.

```
ghostnet/
├── backend/          serveur FastAPI (arbitre + relais chiffré + notifications push)
│   ├── app/main.py
│   ├── tests/        14 tests, dont le chiffrement de bout en bout, les primes et les notifications
│   ├── demo_bots.py  bots pour tester l'app seul
│   └── Dockerfile
└── web/              application React + TypeScript, design « Dossier noir » — voir web/README.md
    ├── src/lib/crypto.ts       X25519 + HKDF-SHA256 + AES-256-GCM
    ├── src/lib/stylo.ts        analyse d'écriture (calculée sur l'appareil)
    ├── src/lib/transfer.ts     transfert d'identité par QR (scrypt + AES-GCM)
    ├── src/lib/service.ts      API, WebSocket, déchiffrement
    └── src/screens/            accueil, réseau, cibles, carnet, moi, MJ, import, révélation finale
```

## 1. Lancer le serveur

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Tests : `pip install -r requirements-dev.txt && python -m pytest -q`

`pywebpush` (dans `requirements.txt`) sert aux notifications push. Sans lui, le serveur fonctionne normalement mais n'envoie pas de notifications. La clé VAPID est créée au premier démarrage à côté de la base (`vapid_private.pem`) : garde ce fichier, sinon les abonnements existants deviennent invalides.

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

Les notifications et l'installation sur l'écran d'accueil demandent `https://` (ou `http://localhost`). En `http://IP_DU_PC` sur le Wi-Fi, tout le reste du jeu fonctionne.

## 3. Tester seul avec des bots

```bash
cd backend
python demo_bots.py --server http://localhost:8000 --new --bots 5 --talk 10
```

Le script crée une partie et affiche son code. Rejoins-la depuis l'app, appuie sur Entrée : la partie démarre et les bots écrivent dans #réseau.

### Partie express contre une équipe d'agents IA

Pour une partie courte (15, 30 ou 60 min), choisis « Express » à la création. Les accusations sont alors possibles toutes les 5 min (un sixième de la durée) et le pare-feu ne dure qu'un tiers de la partie.

`ai_players.py` fait jouer une équipe d'agents IA. Chacun a ses clés, chiffre ses messages et décide de ses actions avec un modèle d'IA. L'équipe est lue dans un dossier qui contient `config/agents.yaml` (prénom, métier, personnalité), `config/providers.yaml` (fournisseurs compatibles OpenAI) et un `.env` avec les clés.

```bash
cd backend
pip install -r requirements-ai.txt
python ai_players.py --server http://localhost:8000 --team "chemin/vers/l-equipe" --minutes 30 --wait-for Elie --admin-file mj.json
```

Le script crée la partie, fait entrer les agents, attend que « Elie » rejoigne avec le code affiché, puis lance la partie. La fenêtre montre en direct ce que chaque agent dit, fait et pense, puis la révélation finale. `mj.json` contient la session du Maître du Jeu.

## 4. Jouer en salle

1. Le MJ choisit « Créer une partie (MJ) » et partage le lien d'invitation (ou le code à 6 caractères).
2. Chaque joueur rejoint avec le code, son vrai nom et le questionnaire secret.
3. Le MJ lance la partie depuis son panneau. Plus personne ne peut rejoindre.
4. Discussions, outils (PING, SCAN, TRACE, FIREWALL, HONEYPOT), primes, analyse STYLO, accusations.
5. Fin automatique à la date prévue, ou quand il ne reste qu'un alias intact. La révélation finale s'ouvre alors chez chaque joueur.

### Nouveautés de la saison 2

- **Primes** : mettre des crédits sur la tête d'un alias, anonymement. Celui qui le démasque empoche tout ; les primes non réclamées sont remboursées à la fin.
- **STYLO** : analyse l'écriture d'un alias (longueur, émojis, majuscules, accents, langage SMS, mots fétiches, heures). Calculée sur le téléphone, le serveur n'en sait rien.
- **Tableau d'enquête** : dans le Carnet, relier chaque alias au vrai nom soupçonné avec un fil rouge.
- **Vue serveur** : un appui long sur un message montre ce que le serveur reçoit vraiment (du chiffré).
- **Notifications** : scan, trace, message privé, mission, prime sur ta tête, même app fermée.
- **Transfert d'identité** : la clé, scellée par une phrase secrète, passe d'un appareil à l'autre par QR code.
- **Révélation finale** : les alias tombent un par un, titres (meilleur détective, fantôme…), graphe des échanges et carte à partager.

### Accueil des joueurs

- **Introduction animée** au lancement : liaison chiffrée, photos d'identité qui changent de visage puis sont grillées, titre qui se déchiffre. Version longue la première fois, courte ensuite ; un toucher la passe.
- **Ordre de mission** : à l'entrée dans une partie, une notification « Transmission chiffrée » apporte les règles, personnalisées avec l'alias du joueur. Relisible depuis l'onglet MOI.
- **Guide de l'agent** : 9 chapitres illustrés (principe, secrets, communication, outils, carnet, défense, accusation, points, rôle du MJ), accessibles depuis l'accueil, l'ordre de mission et l'onglet MOI.
- **Notes du QG** : une aide courte en haut de chaque onglet, à la première visite.
- **Lien d'invitation** : le MJ le partage, ses amis arrivent sur le formulaire avec le code déjà rempli.
- **Son** : ambiance musicale générée en direct et un effet pour chaque action (frappe, envoi, réception, tampons, outils, primes, alertes, révélation finale). Tout est synthétisé dans le navigateur, sans fichier audio. Choix « avec ou sans le son » au premier lancement, bouton pour couper dans la barre du jeu, réglages (musique, effets, volume) dans MOI.

## 5. Déployer pour jouer entre amis

Le jeu a deux morceaux, hébergés séparément :

| Morceau | Où | Pourquoi |
| --- | --- | --- |
| App web (`web/`) | **Vercel** | Fichiers statiques : Vercel est parfait pour ça. |
| Serveur de jeu (`backend/`) | Un hébergeur Docker avec disque persistant (Railway, Render, Fly.io…) | Vercel ne peut pas le faire tourner : il lui faut des WebSockets permanents et une base SQLite qui survit aux redémarrages. |

**1. Le serveur** (à faire en premier)

- Crée un service à partir du dépôt GitHub, dossier racine `backend`, avec le `Dockerfile` (il écoute sur le port fourni par l'hébergeur).
- Ajoute un volume monté sur `/data` : la base, les fichiers chiffrés et la clé des notifications y vivent. Sans volume, tout est effacé à chaque redémarrage.
- Variable d'environnement conseillée : `GHOSTNET_VAPID_SUB=mailto:ton-adresse@exemple.com`.
- Note l'adresse publique en `https://…` que l'hébergeur te donne. Vérifie qu'elle répond : elle doit afficher `{"name":"GHOSTNET","status":"online",…}`.

**2. L'app sur Vercel**

- *Add New → Project*, importe le dépôt `GHOSTNET`.
- *Root Directory* : `web` (le reste est détecté grâce à `web/vercel.json`).
- *Environment Variables* : `VITE_GHOSTNET_SERVER` = l'adresse `https://…` du serveur (voir `web/.env.example`).
- *Deploy*. Chaque `git push` sur `main` redéploie automatiquement.

Avec `VITE_GHOSTNET_SERVER`, tes amis n'ont aucune adresse à saisir. L'app étant en `https://`, le serveur doit l'être aussi (un navigateur refuse d'appeler un serveur `http://` depuis une page `https://`).

**3. Jouer** : ouvre l'app, « Créer une partie (MJ) », puis « Inviter » et envoie le lien sur ton groupe. Lance la partie quand tout le monde est là.

En local, sans hébergeur : `docker build -t ghostnet backend` puis `docker run -d -p 8000:8000 -v ghostnet-data:/data ghostnet`.

## Réglages (variables d'environnement du serveur)

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `GHOSTNET_DB` | `ghostnet.db` | Fichier SQLite |
| `GHOSTNET_FILES` | `data/files` | Dossier des fichiers chiffrés |
| `GHOSTNET_ACCUSE_COOLDOWN_HOURS` | `12` | Délai entre deux accusations |
| `GHOSTNET_VAPID` | `vapid_private.pem` à côté de la base | Clé privée des notifications push |
| `GHOSTNET_VAPID_SUB` | `mailto:ghostnet@example.com` | Contact transmis aux services de notification (mets ton adresse en production) |

Les coûts des outils, des primes et les points sont en haut de `backend/app/main.py`.

## Sécurité

- Messages et fichiers chiffrés dans le navigateur du joueur. Le serveur ne stocke que du chiffré.
- Les notifications ne contiennent que des textes génériques (« Un alias t'a écrit »), jamais le contenu des messages.
- Clé privée dans le `localStorage` du navigateur. Elle n'y est pas chiffrée au repos : effacer les données du site efface l'identité du joueur. Le transfert par QR est protégé par une phrase secrète (scrypt + AES-256-GCM).
- Photos ré-encodées sans métadonnées EXIF (GPS, modèle, date). Noms de fichiers masqués par défaut.
- Le serveur connaît le lien alias ↔ vrai nom pour arbitrer : le MJ ne joue pas.
- Limite du prototype : les messages envoyés avant l'arrivée d'un joueur ne lui sont pas lisibles (il n'en a pas la clé).
