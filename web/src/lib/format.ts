import { NEON } from './theme';

const pad = (n: number) => n.toString().padStart(2, '0');

export const hhmm = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function countdown(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `J-${d} ${h}h${pad(m)}` : `${h}h${pad(m)}`;
}

export function humanSize(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

const PALETTE = [NEON.green, NEON.cyan, NEON.amber, '#B98CFF', '#FF8A5B', '#7CFFCB'];

/** Couleur stable par alias. */
export function aliasColor(alias: string): string {
  let sum = 0;
  for (let i = 0; i < alias.length; i++) sum += alias.charCodeAt(i);
  return PALETTE[sum % PALETTE.length];
}

/** Ajoute une opacité à une couleur #RRGGBB. */
export const withAlpha = (hex: string, alpha: number): string =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;
