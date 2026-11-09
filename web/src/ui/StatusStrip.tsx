import { countdown } from '../lib/format';
import { useGame } from '../lib/service';

/** Ligne de statut en haut : connexion, crédits, score, compte à rebours. */
export function StatusStrip() {
  const s = useGame();
  const me = s.me;
  const g = s.game;
  if (!me || !g) return null;
  const status =
    g.status === 'lobby'
      ? 'EN ATTENTE DU MJ'
      : g.status === 'ended'
        ? 'PARTIE TERMINÉE'
        : `FIN ${countdown((g.endsAt ?? 0) - s.now)}`;
  return (
    <div className="status-strip">
      <span
        className="dot"
        style={{ background: s.connected ? 'var(--green)' : 'var(--red)' }}
        title={s.connected ? 'Connecté en temps réel' : 'Hors ligne, reconnexion...'}
      />
      <span className="amber bold">{me.credits} ₵</span>
      <span className="cyan">{me.score} pts</span>
      <span className="status">{status}</span>
    </div>
  );
}
