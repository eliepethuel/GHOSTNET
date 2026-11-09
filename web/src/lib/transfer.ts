import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

import { concat, utf8decode, utf8encode } from './bytes';

/**
 * Transfert d'identité : la session (adresse du serveur, jeton, clé privée) est scellée
 * avec une phrase secrète (scrypt + AES-256-GCM) pour passer d'un appareil à l'autre
 * par QR code ou par copier-coller. Sans la phrase, le code est inutilisable.
 */

export interface PortableSession {
  base: string;
  token: string;
  seed: string;
  player_id: string;
}

const VERSION = 1;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
export const MIN_PASSPHRASE = 6;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, dkLen: 32 } as const;

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromB64url = (text: string): Uint8Array => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

const deriveKey = (passphrase: string, salt: Uint8Array) =>
  scryptAsync(utf8encode(passphrase.normalize('NFC')), salt, SCRYPT);

export async function sealSession(session: PortableSession, passphrase: string): Promise<string> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Phrase secrète trop courte (${MIN_PASSPHRASE} caractères minimum)`);
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const key = await deriveKey(passphrase, salt);
  const compact = JSON.stringify({ b: session.base, t: session.token, s: session.seed, p: session.player_id });
  const sealed = gcm(key, nonce).encrypt(utf8encode(compact));
  return b64url(concat(concat(Uint8Array.of(VERSION), salt), concat(nonce, sealed)));
}

export async function openSession(code: string, passphrase: string): Promise<PortableSession> {
  let raw: Uint8Array;
  try {
    raw = fromB64url(code.trim());
  } catch {
    throw new Error('Code de transfert illisible');
  }
  if (raw.length < 1 + SALT_BYTES + NONCE_BYTES + 16 || raw[0] !== VERSION) throw new Error('Code de transfert illisible');
  const salt = raw.subarray(1, 1 + SALT_BYTES);
  const nonce = raw.subarray(1 + SALT_BYTES, 1 + SALT_BYTES + NONCE_BYTES);
  const key = await deriveKey(passphrase, salt);
  let clear: Uint8Array;
  try {
    clear = gcm(key, nonce).decrypt(raw.subarray(1 + SALT_BYTES + NONCE_BYTES));
  } catch {
    throw new Error('Phrase secrète incorrecte');
  }
  const j = JSON.parse(utf8decode(clear)) as { b: string; t: string; s: string; p: string };
  return { base: j.b, token: j.t, seed: j.s, player_id: j.p };
}

/**
 * Adresse du serveur vue depuis le nouvel appareil : « localhost » sur le PC devient
 * l'adresse par laquelle ce nouvel appareil a ouvert l'app.
 */
export function rebaseServer(base: string, currentHost: string): string {
  try {
    const u = new URL(base);
    if ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && currentHost && currentHost !== 'localhost') {
      u.hostname = currentHost;
    }
    return u.toString().replace(/\/$/, '');
  } catch {
    return base;
  }
}
