# GHOSTNET — app React (web)

Client GHOSTNET en React + TypeScript + Vite, chiffré de bout en bout, qui parle au serveur `../backend`.
Tourne dans n'importe quel navigateur récent, sur PC comme sur téléphone, et s'installe comme une app.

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
| `VITE_GHOSTNET_SERVER=https://… npm run build` | fixe l'adresse du serveur dans l'app (sur Vercel : variable d'environnement) |
| `npm test` | tests : chiffrement (vecteurs Python), masques, STYLO, transfert d'identité |
| `npm run typecheck` | vérification TypeScript |
| `npm run build` | version de production dans `dist/` (fichiers statiques, à servir derrière HTTPS) |
| `node scripts/make-icons.mjs` | régénère les icônes de l'app dans `public/icons/` |

## Design « Dossier noir »

Chaque alias est un dossier d'enquête : papier carbone, encre, tampons rouges, surligneur jaune.
Typographies Bodoni Moda (italique, pour les noms et verdicts) et Courier Prime (texte « tapé à la machine »),
embarquées dans l'app pour fonctionner hors ligne. Palette dans `src/lib/theme.ts` et `src/styles.css`.

- **Masques génératifs** : un masque 8×8 unique par alias, calculé depuis l'empreinte de sa clé (`src/lib/mask.ts`).
- **Caviardage** : les fragments inconnus sont des barres noires qui se déchiffrent quand un SCAN réussit.
- **Tampons** : « Sous surveillance », « Grillé », « Prime », qui s'abattent sur les fiches.
- **TRACE en horloge** de 24 h, **tableau d'enquête** à fil rouge dans le Carnet, onglets de classeur en bas.

## Organisation

```
src/
├── lib/
│   ├── crypto.ts       X25519 + HKDF-SHA256 + AES-256-GCM (@noble), compatible avec les clients Python
│   ├── service.ts      session, API, WebSocket, déchiffrement, primes, récap
│   ├── stylo.ts        analyse d'écriture d'un alias (sur l'appareil)
│   ├── transfer.ts     transfert d'identité : scrypt + AES-GCM, code base64url pour QR
│   ├── push.ts         abonnement aux notifications (Web Push)
│   ├── mask.ts         masques génératifs
│   ├── media.ts        photos ré-encodées sans EXIF (canvas), choix et enregistrement de fichiers
│   └── storage.ts      localStorage (session, adresse du serveur, notes et hypothèses du carnet)
├── screens/            accueil, rejoindre, créer, MJ, réseau, cibles, fiche cible, carnet, moi,
│                       messages privés, import d'identité, révélation finale
└── ui/                 fiches, polaroïds, tampons, texte caviardé, horloge TRACE, toasts, dialogues
public/
├── sw.js               service worker : affiche les notifications push
└── manifest.webmanifest, icons/
```

## Choix techniques

- **Crypto en JavaScript pur** (`@noble/curves`, `@noble/hashes`, `@noble/ciphers`) plutôt que WebCrypto :
  WebCrypto n'existe que sur `https://` ou `localhost`, ce qui bloquerait le jeu depuis un téléphone en
  `http://IP_DU_PC`.
- **Stockage** : la clé privée est dans le `localStorage` du navigateur. Elle n'est pas chiffrée au repos.
  « MOI → Transférer vers un autre appareil » la scelle avec une phrase secrète dans un QR code ; l'autre
  appareil le scanne avec son appareil photo (le QR contient un lien `#/import?d=…`).
- **Notifications** : demandent `https://` ou `http://localhost` et un serveur avec `pywebpush`. Sur iPhone,
  il faut d'abord installer l'app sur l'écran d'accueil. Le serveur n'envoie que des textes génériques.
- **STYLO** n'utilise que les messages que le joueur peut déchiffrer (salon et ligne privée avec l'alias).
- **Photos** : ré-encodées en JPEG via un canvas (aucune métadonnée conservée), 1600 px maximum.
- **Temps réel** : la connexion reste ouverte quand l'onglet passe en arrière-plan et, à chaque reconnexion,
  les canaux ouverts sont rechargés pour rattraper les messages manqués.
