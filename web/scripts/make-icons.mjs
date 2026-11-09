// Génère les icônes PNG de l'app (masque GHOSTNET sur papier carbone), sans dépendance.
// Usage : node scripts/make-icons.mjs   (écrit dans public/icons/)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

// --- même algorithme que src/lib/mask.ts ------------------------------------
function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function maskGrid(seed) {
  const r = rng(hash(seed));
  const g = [];
  for (let y = 0; y < 8; y++) {
    const row = new Array(8).fill(false);
    for (let x = 0; x < 4; x++) {
      let on = r() < 0.6;
      if ((y === 0 || y === 7) && x === 0) on = false;
      if (y === 0 && x === 1) on = r() < 0.35;
      row[x] = on; row[7 - x] = on;
    }
    g.push(row);
  }
  g[3][2] = g[3][5] = false;
  g[2][2] = g[2][5] = g[4][2] = g[4][5] = true;
  g[3][1] = g[3][6] = g[3][3] = g[3][4] = true;
  return g;
}

// --- PNG minimal ---------------------------------------------------------------
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const INK = [0x13, 0x11, 0x0d, 255];
const PAPER = [0xe9, 0xe2, 0xd2, 255];
const RED = [0xe0, 0x40, 0x2f, 255];
const NONE = [0, 0, 0, 0];
const WHITE = [255, 255, 255, 255];
const GRID = maskGrid('GHOSTNET');

/** Polaroïd (papier) avec le masque à l'encre, centré ; [scale] = largeur du polaroïd / icône. */
function icon(size, scale, { transparent = false, mono = false } = {}) {
  const w = Math.round(size * scale);
  const pad = Math.round(w * 0.1);
  const bottom = Math.round(w * 0.2);
  const h = w + bottom - pad;
  const x0 = Math.round((size - w) / 2);
  const y0 = Math.round((size - h) / 2);
  const cell = (w - 2 * pad) / 8;
  return png(size, (x, y) => {
    if (mono) {
      const mx = Math.floor((x - (size - cell * 8) / 2) / cell);
      const my = Math.floor((y - (size - cell * 8) / 2) / cell);
      return mx >= 0 && mx < 8 && my >= 0 && my < 8 && GRID[my][mx] ? WHITE : NONE;
    }
    const inCard = x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
    if (!inCard) {
      // filet rouge façon tampon en bas à droite de la carte
      return transparent ? NONE : INK;
    }
    const mx = Math.floor((x - x0 - pad) / cell);
    const my = Math.floor((y - y0 - pad) / cell);
    if (mx >= 0 && mx < 8 && my >= 0 && my < 8 && GRID[my][mx]) return INK;
    const stripe = y >= y0 + h - Math.round(bottom * 0.45) && y < y0 + h - Math.round(bottom * 0.3) && x >= x0 + pad && x < x0 + w - pad;
    return stripe ? RED : PAPER;
  });
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': icon(192, 0.62),
  'icon-512.png': icon(512, 0.62),
  'maskable-512.png': icon(512, 0.5),
  'apple-touch-icon.png': icon(180, 0.66),
  'badge-96.png': icon(96, 0.8, { mono: true }),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(OUT, name), data);
console.log(`icônes écrites dans ${OUT} : ${Object.keys(files).join(', ')}`);
