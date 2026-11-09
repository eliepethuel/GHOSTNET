import { describe, expect, it } from 'vitest';

import { b64decode, utf8decode } from './bytes';
import { GhostCrypto } from './crypto';

/**
 * Vecteurs générés avec la bibliothèque Python `cryptography` (même schéma que les
 * tests du serveur et demo_bots.py). Si ces tests passent, l'app web et les clients
 * Python parlent le même chiffrement.
 */
const seedA = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
const seedB = 'ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8=';
const pubA = 'j0DFrbaPJWJK5bIU6nZ6bslNgp09e14a0bpvPiE4KF8=';
const pubB = 'NYBy1jZYgNGu6jKa35EhODhR7SGijjt16WXQ0s0WYlQ=';
const pythonMessage = {
  ciphertext: 'DcP9zuDazjTx9qhECENSHYjZYJFg4xkpeBMQAwrBQpum13jF9WCl0CcGIGSvXJPZBrrDuYpJ1iwpOHPWyY/k',
  nonce: 'AQEBAQEBAQEBAQEB',
  key: {
    wrapped: 'kBRbsx3goxuQQwOCwZiwBuRbPEmA21kpSa9xFfxPkQc0lFqm3d4AEbwCCGj6qm90',
    nonce: 'AgICAgICAgICAgIC',
  },
};
const pythonBlob = 'AwMDAwMDAwMDAwMDt/2IGjzZGYyox8wHiUzs+ZaKJptbC+f9rP6jaF2B';
const pythonFileKey = 'CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk=';

describe('GhostCrypto', () => {
  it('dérive les mêmes clés publiques que Python', () => {
    expect(GhostCrypto.fromSeed(seedA).publicKeyB64).toBe(pubA);
    expect(GhostCrypto.fromSeed(seedB).publicKeyB64).toBe(pubB);
  });

  it('déchiffre un message produit en Python', () => {
    const b = GhostCrypto.fromSeed(seedB);
    expect(b.decryptMessage(pythonMessage, pubA).text).toBe('Salut depuis Python');
  });

  it('déchiffre un fichier produit en Python', () => {
    const clear = GhostCrypto.decryptBlob(b64decode(pythonBlob), pythonFileKey);
    expect(utf8decode(clear)).toBe('fichier secret');
  });

  it('aller-retour : seul le destinataire lit', () => {
    const a = GhostCrypto.generate().crypto;
    const b = GhostCrypto.generate().crypto;
    const c = GhostCrypto.generate().crypto;
    const body = a.encryptMessage('public', { type: 'text', text: 'yo' }, { a: a.publicKeyB64, b: b.publicKeyB64 });
    const forB = { ...body, key: body.keys.b };
    expect(b.decryptMessage(forB, a.publicKeyB64).text).toBe('yo');
    expect(() => c.decryptMessage(forB, a.publicKeyB64)).toThrow();
  });

  it('aller-retour fichier, et refuse un fichier altéré', () => {
    const data = new TextEncoder().encode('photo de bureau');
    const { blob, key } = GhostCrypto.encryptBlob(data);
    expect(utf8decode(GhostCrypto.decryptBlob(blob, key))).toBe('photo de bureau');
    const tampered = blob.slice();
    tampered[tampered.length - 1] ^= 1;
    expect(() => GhostCrypto.decryptBlob(tampered, key)).toThrow();
  });
});
