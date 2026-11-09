import { hoursLabel } from '../lib/format';

/** Créneaux de 15 min (heure locale) -> nombre de relevés par créneau. */
export function slotCounts(slots: number[]): number[] {
  const counts = new Array<number>(96).fill(0);
  for (const s of slots) {
    const d = new Date(Number(s) * 1000);
    counts[d.getHours() * 4 + Math.floor(d.getMinutes() / 15)]++;
  }
  return counts;
}

/** Heures les plus actives, de la plus forte à la moins forte. */
export function peakHours(slots: number[], max = 3): number[] {
  const byHour = new Array<number>(24).fill(0);
  for (const s of slots) byHour[new Date(Number(s) * 1000).getHours()]++;
  return byHour
    .map((count, hour) => ({ hour, count }))
    .filter((h) => h.count > 0)
    .sort((a, b) => b.count - a.count || a.hour - b.hour)
    .slice(0, max)
    .map((h) => h.hour)
    .sort((a, b) => a - b);
}

export function traceSummary(slots: number[]): string {
  if (!slots.length) return 'Aucune activité relevée sur 48 h.';
  return `Actif surtout vers ${hoursLabel(peakHours(slots))}.`;
}

/** Horloge de 24 h : une barre par quart d'heure, plus longue quand l'alias était actif. */
export function TraceClock({ slots, size = 200 }: { slots: number[]; size?: number }) {
  const counts = slotCounts(slots);
  const max = Math.max(1, ...counts);
  const cx = 110;
  const r0 = 62;
  const maxLen = 40;
  return (
    <svg viewBox="0 0 220 220" width={size} height={size} role="img" aria-label={traceSummary(slots)} style={{ flex: 'none', maxWidth: '100%' }}>
      <circle cx={cx} cy={cx} r={r0 - 3} fill="none" style={{ stroke: 'var(--rule)' }} />
      {counts.map((c, i) => {
        const a = (i / 96) * Math.PI * 2 - Math.PI / 2;
        const len = c ? 8 + (c / max) * (maxLen - 8) : 4;
        const h = Math.floor(i / 4);
        const m = (i % 4) * 15;
        return (
          <line
            key={i}
            x1={(cx + Math.cos(a) * r0).toFixed(2)}
            y1={(cx + Math.sin(a) * r0).toFixed(2)}
            x2={(cx + Math.cos(a) * (r0 + len)).toFixed(2)}
            y2={(cx + Math.sin(a) * (r0 + len)).toFixed(2)}
            strokeWidth={2.8}
            strokeLinecap="round"
            style={{ stroke: c ? 'var(--marker)' : 'var(--rule)' }}
          >
            <title>{`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${c ? ' · actif' : ''}`}</title>
          </line>
        );
      })}
      {[0, 6, 12, 18].map((h) => {
        const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
        return (
          <text
            key={h}
            x={(cx + Math.cos(a) * (r0 - 14)).toFixed(1)}
            y={(cx + Math.sin(a) * (r0 - 14) + 4).toFixed(1)}
            textAnchor="middle"
            style={{ fill: 'var(--muted)', font: '10px var(--type)' }}
          >
            {h} h
          </text>
        );
      })}
      <text x={cx} y={cx + 3} textAnchor="middle" style={{ fill: 'var(--paper)', font: 'italic 600 20px var(--display)' }}>
        48 h
      </text>
      <text x={cx} y={cx + 17} textAnchor="middle" style={{ fill: 'var(--muted)', font: '8.5px var(--type)', letterSpacing: '0.1em' }}>
        {slots.length} RELEVÉ{slots.length > 1 ? 'S' : ''}
      </text>
    </svg>
  );
}
