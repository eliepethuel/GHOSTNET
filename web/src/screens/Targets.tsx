import { MessageCircle, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { aliasColor } from '../lib/format';
import { GameService, useGame } from '../lib/service';
import { NEON } from '../lib/theme';
import { AliasAvatar, Badge, Panel, SectionLabel } from '../ui/common';
import { useGuard } from '../ui/toast';
import { useTargetSheet } from './TargetSheet';

/** Onglet Cibles : tous les alias du réseau et la liste des suspects. */
export function TargetsTab() {
  const s = useGame();
  const navigate = useNavigate();
  const guard = useGuard();
  const openSheet = useTargetSheet();
  const others = s.players.filter((p) => p.id !== s.playerId);
  const intact = others.filter((p) => !p.exposed).length;
  const exposedNames = new Set(s.players.filter((p) => p.exposed).map((p) => p.realName));

  return (
    <div className="scroll">
      <div className="pad col" style={{ padding: 12 }}>
        <div className="refresh-row">
          <span className="muted">
            {intact} alias intacts sur {others.length}
          </span>
          <button className="icon-btn small" onClick={() => void guard(s.refreshAll)} aria-label="Actualiser">
            <RefreshCw size={18} />
          </button>
        </div>

        <SectionLabel>Alias du réseau</SectionLabel>
        <div className="col gap-8">
          {others.map((p) => {
            const unread = s.playerId ? s.unreadCount(GameService.dmChannel(s.playerId, p.id)) : 0;
            const fragments = s.intel.filter((i) => i.targetId === p.id && i.kind === 'fragment').length;
            return (
              <Panel key={p.id} padding="8px 6px 8px 12px" border={p.exposed ? 'rgba(255, 46, 99, 0.5)' : undefined}>
                <div className="row gap-8">
                  <button className="tile grow" onClick={() => openSheet(p)}>
                    <AliasAvatar alias={p.alias} exposed={p.exposed} />
                    <span className="col grow">
                      <span className="tile-title" style={{ color: p.exposed ? NEON.red : aliasColor(p.alias) }}>
                        {p.alias}
                      </span>
                      <span className="tile-sub">
                        {p.exposed ? `GRILLÉ · ${p.realName ?? ''}` : `${fragments} fragment(s) · clé ${p.fingerprint}`}
                      </span>
                    </span>
                  </button>
                  <Badge count={unread}>
                    <button
                      className="icon-btn"
                      title="Message privé"
                      aria-label={`Message privé à ${p.alias}`}
                      onClick={() => navigate(`/dm/${p.id}`)}
                    >
                      <MessageCircle size={22} />
                    </button>
                  </Badge>
                </div>
              </Panel>
            );
          })}
          {others.length === 0 && <div className="muted">&gt; personne d'autre sur le réseau pour l'instant</div>}
        </div>

        <SectionLabel>Suspects (vrais noms)</SectionLabel>
        <div className="chips">
          {s.suspects.map((name) => {
            const burned = exposedNames.has(name);
            return (
              <span
                key={name}
                className="chip"
                style={{
                  background: burned ? 'rgba(255, 46, 99, 0.15)' : undefined,
                  borderColor: name === s.me?.realName ? NEON.cyan : burned ? NEON.red : undefined,
                }}
              >
                {name}
              </span>
            );
          })}
        </div>
        <div className="muted tiny" style={{ marginTop: 8 }}>
          Bordure bleue : toi. Rouge : identité déjà démasquée.
        </div>
      </div>
    </div>
  );
}
