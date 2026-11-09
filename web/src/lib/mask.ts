/**
 * Masques génératifs : chaque alias reçoit un masque 8×8 symétrique calculé à partir
 * de l'empreinte de sa clé publique. Identique sur tous les appareils, impossible à choisir.
 * (Même algorithme que scripts/make-icons.mjs, qui dessine l'icône de l'app.)
 */

function hash(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Grille 8×8 (true = case pleine), symétrique, avec deux trous pour les yeux. */
export function maskGrid(seed: string): boolean[][] {
  const r = rng(hash(seed));
  const g: boolean[][] = [];
  for (let y = 0; y < 8; y++) {
    const row = new Array<boolean>(8).fill(false);
    for (let x = 0; x < 4; x++) {
      let on = r() < 0.6;
      if ((y === 0 || y === 7) && x === 0) on = false;
      if (y === 0 && x === 1) on = r() < 0.35;
      row[x] = on;
      row[7 - x] = on;
    }
    g.push(row);
  }
  g[3][2] = g[3][5] = false;
  g[2][2] = g[2][5] = g[4][2] = g[4][5] = true;
  g[3][1] = g[3][6] = g[3][3] = g[3][4] = true;
  return g;
}

/** Variation d'encre stable par case (effet tampon). */
export function inkJitter(seed: string): number[] {
  const r = rng(hash(`${seed}#ink`));
  return Array.from({ length: 64 }, () => 0.72 + r() * 0.28);
}

export function drawMask(canvas: HTMLCanvasElement, seed: string, ink: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const grid = maskGrid(seed);
  const jitter = inkJitter(seed);
  const W = canvas.width;
  const c = W / 8;
  ctx.clearRect(0, 0, W, W);
  ctx.fillStyle = ink;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (!grid[y][x]) continue;
      ctx.globalAlpha = jitter[y * 8 + x];
      ctx.fillRect(Math.floor(x * c), Math.floor(y * c), Math.ceil(c), Math.ceil(c));
    }
  }
  ctx.globalAlpha = 1;
}
