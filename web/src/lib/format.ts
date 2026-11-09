const pad = (n: number) => n.toString().padStart(2, '0');

export const hhmm = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function countdown(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `J-${d} ${h}h${pad(m)}`;
  // Moins d'une heure (parties express) : minutes et secondes, sinon « 0h00 » ne veut rien dire.
  return h > 0 ? `${h}h${pad(m)}` : `${m} min ${pad(s % 60)}`;
}

export function humanSize(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/** « 30 min » pour une partie express, « 3 jours » sinon. */
export const durationLabel = (g: { days: number; minutes?: number | null }): string =>
  g.minutes ? `${g.minutes} min` : `${g.days} jour${g.days > 1 ? 's' : ''}`;

/** Délai entre deux accusations, comme le calcule le serveur. */
export const accuseCooldownLabel = (g: { minutes?: number | null }): string =>
  g.minutes ? `${Math.max(1, Math.round(Math.min(720, g.minutes / 6)))} min` : '12 h';

/** Ajoute une opacité à une couleur #RRGGBB. */
export const withAlpha = (hex: string, alpha: number): string =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;

/** Nombre stable 0..1 dérivé d'un texte (largeurs de caviardage, inclinaisons). */
export function stableUnit(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 1000) / 1000;
}

/** « 13 h », ou « 13 h et 22 h » pour une liste d'heures. */
export const hoursLabel = (hours: number[]): string => hours.map((h) => `${h} h`).join(', ').replace(/, ([^,]*)$/, ' et $1');
