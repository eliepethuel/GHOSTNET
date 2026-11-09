import { countdown } from '../lib/format';
import { useGame } from '../lib/service';

/** Ligne tapée à la machine sous l'en-tête : connexion, crédits, score, prime, fin de partie. */
export function StatusStrip() {
  const s = useGame();
  const me = s.me;
  const g = s.game;
  if (!me || !g) return null;
  const bounty = s.player(me.id)?.bounty ?? 0;
  const end =
    g.status === 'lobby' ? 'En attente du MJ' : g.status === 'ended' ? 'Partie terminée' : `Fin ${countdown((g.endsAt ?? 0) - s.now)}`;
  return (
    <div className="status-strip">
      <span
        className="dot"
        style={{ background: s.connected ? 'var(--ok)' : 'var(--red)' }}
        title={s.connected ? 'Connecté en temps réel' : 'Hors ligne, reconnexion…'}
      />
      <span className="marker-text bold tabular">{me.credits} ₵</span>
      <span className="tabular">{me.score} pts</span>
      {bounty > 0 && <span className="red bold">Prime sur toi : {bounty} ₵</span>}
      <span className="end tabular">{end}</span>
    </div>
  );
}
