import { describe, expect, it } from 'vitest';

import { maskGrid } from './mask';
import { analyzeStyle } from './stylo';
import { openSession, rebaseServer, sealSession } from './transfer';

const at = (h: number) => new Date(2026, 10, 9, h, 15);

describe('masques', () => {
  it('sont stables, symétriques et ont deux yeux', () => {
    const a = maskGrid('384F-8F93');
    expect(maskGrid('384F-8F93')).toEqual(a);
    expect(maskGrid('1D6E-DB33')).not.toEqual(a);
    for (const row of a) expect(row).toEqual([...row].reverse());
    expect(a[3][2]).toBe(false);
    expect(a[3][5]).toBe(false);
  });
});

describe('STYLO', () => {
  it('refuse de conclure avec trop peu de messages', () => {
    expect(analyzeStyle([{ text: 'salut', at: at(9) }])).toBeNull();
  });

  it("repère les tics d'écriture", () => {
    const r = analyzeStyle([
      { text: 'slt tout le monde le garba etait trop bon !!', at: at(13) },
      { text: 'mdr le garba de midi encore la meme chose !', at: at(13) },
      { text: 'qui veut faire une alliance avec moi tkt !', at: at(22) },
      { text: 'garba ce soir aussi ?', at: at(13) },
    ]);
    expect(r).not.toBeNull();
    expect(r!.messages).toBe(4);
    expect(r!.topWords[0]).toEqual({ word: 'garba', count: 3 });
    expect(r!.peakHours[0]).toBe(13);
    expect(r!.abbreviations).toEqual(expect.arrayContaining(['slt', 'mdr', 'tkt']));
    expect(r!.tics).toEqual(
      expect.arrayContaining(['Abuse des « ! »', 'Oublie les majuscules', 'Écrit sans accents', "N'utilise jamais d'émoji"]),
    );
  });
});

describe("transfert d'identité", () => {
  const session = { base: 'http://localhost:8000', token: 'pl_abc', seed: 'AAEC', player_id: 'e2dcaf6cad98' };

  it('aller-retour avec la bonne phrase, refus avec une mauvaise', async () => {
    const code = await sealSession(session, 'garba-de-midi');
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await openSession(code, 'garba-de-midi')).toEqual(session);
    await expect(openSession(code, 'mauvaise phrase')).rejects.toThrow('Phrase secrète incorrecte');
    await expect(openSession('n!importe#quoi', 'garba-de-midi')).rejects.toThrow('illisible');
  });

  it('refuse une phrase trop courte', async () => {
    await expect(sealSession(session, 'abc')).rejects.toThrow('trop courte');
  });

  it("remplace localhost par l'adresse du nouvel appareil", () => {
    expect(rebaseServer('http://localhost:8000', '192.168.1.20')).toBe('http://192.168.1.20:8000');
    expect(rebaseServer('https://jeu.example', '192.168.1.20')).toBe('https://jeu.example');
    expect(rebaseServer('http://localhost:8000', 'localhost')).toBe('http://localhost:8000');
  });
});
