import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { b64decode, b64encode, concat, utf8decode, utf8encode } from './bytes';

/**
 * Chiffrement de bout en bout GHOSTNET (compatible avec les clients Python : tests, demo_bots.py).
 *
 * - Chaque joueur possède une paire X25519 (la clé privée ne quitte jamais l'appareil).
 * - Chaque message est chiffré en AES-256-GCM avec une clé aléatoire.
 * - Cette clé est « emballée » pour chaque destinataire avec une clé dérivée
 *   par HKDF-SHA256 du secret partagé X25519.
 * Format AES-GCM : chiffré || tag (16 octets).
 *
 * Implémenté avec @noble (JS pur) plutôt que WebCrypto : WebCrypto n'existe que sur
 * https:// ou localhost, alors qu'on veut pouvoir jouer depuis un téléphone en http://IP_DU_PC.
 */

const INFO = utf8encode('ghostnet-wrap-v1');
const SALT = new Uint8Array(32); // 32 zéros = HKDF(salt=None) côté Python
const TAG_BYTES = 16;
const NONCE_BYTES = 12;

export interface WrappedKey {
  wrapped: string;
  nonce: string;
}

export interface EncryptedMessage {
  channel: string;
  ciphertext: string;
  nonce: string;
  keys: Record<string, WrappedKey>;
}

/** Message tel que renvoyé par le serveur : uniquement la clé emballée pour moi. */
export interface ReceivedCipher {
  ciphertext: string;
  nonce: string;
  key?: WrappedKey | null;
}

const seal = (key: Uint8Array, nonce: Uint8Array, clear: Uint8Array): Uint8Array =>
  gcm(key, nonce).encrypt(clear);

function open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array): Uint8Array {
  if (sealed.length < TAG_BYTES) throw new Error('Bloc chiffré trop court');
  return gcm(key, nonce).decrypt(sealed);
}

export class GhostCrypto {
  readonly publicKeyB64: string;
  private readonly secret: Uint8Array;
  private readonly kekCache = new Map<string, Uint8Array>();

  private constructor(secret: Uint8Array) {
    this.secret = secret;
    this.publicKeyB64 = b64encode(x25519.getPublicKey(secret));
  }

  /** Crée une nouvelle identité. Renvoie l'objet et la graine (base64) à stocker. */
  static generate(): { crypto: GhostCrypto; seed: string } {
    const seed = randomBytes(32);
    return { crypto: new GhostCrypto(seed), seed: b64encode(seed) };
  }

  static fromSeed(seedB64: string): GhostCrypto {
    const seed = b64decode(seedB64);
    if (seed.length !== 32) throw new Error('Clé privée invalide');
    return new GhostCrypto(seed);
  }

  private kek(otherPubB64: string): Uint8Array {
    let kek = this.kekCache.get(otherPubB64);
    if (!kek) {
      const shared = x25519.getSharedSecret(this.secret, b64decode(otherPubB64));
      kek = hkdf(sha256, shared, SALT, INFO, 32);
      this.kekCache.set(otherPubB64, kek);
    }
    return kek;
  }

  /** Chiffre [payload] pour les destinataires (id -> clé publique base64). */
  encryptMessage(channel: string, payload: unknown, recipients: Record<string, string>): EncryptedMessage {
    const messageKey = randomBytes(32);
    const nonce = randomBytes(NONCE_BYTES);
    const ciphertext = seal(messageKey, nonce, utf8encode(JSON.stringify(payload)));
    const keys: Record<string, WrappedKey> = {};
    for (const [id, pub] of Object.entries(recipients)) {
      const n2 = randomBytes(NONCE_BYTES);
      keys[id] = { wrapped: b64encode(seal(this.kek(pub), n2, messageKey)), nonce: b64encode(n2) };
    }
    return { channel, ciphertext: b64encode(ciphertext), nonce: b64encode(nonce), keys };
  }

  /** Déchiffre un message reçu du serveur. [senderPubB64] = clé publique de l'expéditeur. */
  decryptMessage(msg: ReceivedCipher, senderPubB64: string): Record<string, unknown> {
    const key = msg.key;
    if (!key) throw new Error('Aucune clé pour moi');
    const messageKey = open(this.kek(senderPubB64), b64decode(key.nonce), b64decode(key.wrapped));
    const clear = open(messageKey, b64decode(msg.nonce), b64decode(msg.ciphertext));
    const parsed: unknown = JSON.parse(utf8decode(clear));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Contenu invalide');
    return parsed as Record<string, unknown>;
  }

  /** Chiffre un fichier. Renvoie blob = nonce || chiffré || tag, et la clé en base64. */
  static encryptBlob(data: Uint8Array): { blob: Uint8Array; key: string } {
    const key = randomBytes(32);
    const nonce = randomBytes(NONCE_BYTES);
    return { blob: concat(nonce, seal(key, nonce, data)), key: b64encode(key) };
  }

  static decryptBlob(blob: Uint8Array, keyB64: string): Uint8Array {
    if (blob.length < NONCE_BYTES + TAG_BYTES) throw new Error('Fichier chiffré trop court');
    return open(b64decode(keyB64), blob.subarray(0, NONCE_BYTES), blob.subarray(NONCE_BYTES));
  }
}
