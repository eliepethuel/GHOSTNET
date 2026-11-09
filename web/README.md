# GHOSTNET — app React (web)

Client GHOSTNET en React + TypeScript + Vite, chiffré de bout en bout, qui parle au serveur `../backend`.
Tourne dans n'importe quel navigateur récent, sur PC comme sur téléphone.

## Lancer

```bash
# 1. le serveur
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000

# 2. l'app web
cd web
npm install
npm run dev          # http://localhost:5173
```

Pour jouer depuis un téléphone sur le même Wi-Fi : `npm run dev:lan`, puis ouvre `http://IP_DE_TON_PC:5173`
sur le téléphone. L'adresse du serveur proposée par défaut est `http://<même machine>:8000` ; elle se modifie
sur l'écran d'accueil.

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement |
| `npm run dev:lan` | idem, accessible depuis le réseau local |
| `npm test` | tests de chiffrement, avec des vecteurs produits en Python |
| `npm run typecheck` | vérification TypeScript |
| `npm run build` | version de production dans `dist/` (fichiers statiques, à servir derrière HTTPS) |

## Organisation

```
src/
├── lib/
│   ├── crypto.ts       X25519 + HKDF-SHA256 + AES-256-GCM (@noble), compatible avec les clients Python
│   ├── service.ts      session, API, WebSocket, déchiffrement
│   ├── api.ts          appels HTTP, envoi / téléchargement de fichiers chiffrés
│   ├── media.ts        photos ré-encodées sans EXIF (canvas), choix et enregistrement de fichiers
│   ├── models.ts       modèles JSON
│   └── storage.ts      localStorage (session, adresse du serveur, notes du carnet)
├── screens/            accueil, rejoindre, créer, MJ, réseau, cibles, fiche cible, carnet, profil, messages privés
└── ui/                 composants partagés, toasts, boîtes de dialogue et volets
```

## Choix techniques

- **Crypto en JavaScript pur** (`@noble/curves`, `@noble/hashes`, `@noble/ciphers`) plutôt que WebCrypto :
  WebCrypto n'existe que sur `https://` ou `localhost`, ce qui bloquerait le jeu depuis un téléphone en
  `http://IP_DU_PC`.
- **Stockage** : la clé privée est dans le `localStorage` du navigateur. Elle n'est pas chiffrée au repos :
  n'importe qui ayant accès au navigateur peut la lire. Effacer les données du site efface aussi l'identité du joueur.
- **Photos** : ré-encodées en JPEG via un canvas (aucune métadonnée conservée), 1600 px maximum.
  « Prendre une photo » ouvre l'appareil photo sur mobile et le sélecteur de fichiers sur PC.
- **Fichiers reçus** : un clic les déchiffre et les télécharge.
- **Temps réel** : la connexion reste ouverte quand l'onglet passe en arrière-plan et, à chaque reconnexion,
  les canaux ouverts sont rechargés pour rattraper les messages manqués.
