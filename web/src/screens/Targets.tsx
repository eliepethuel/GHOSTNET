import { MessageCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { stableUnit } from '../lib/format';
import { GameService, useGame } from '../lib/service';
import { INK } from '../lib/theme';
import { Badge, Fiche, Polaroid, RuleTitle, Stamp } from '../ui/common';
import { Tip } from '../ui/Tip';
import { useGuard } from '../ui/toast';
import { useTargetSheet } from './TargetSheet';

/** Onglet Cibles : un dossier par alias, et la liste des vrais noms suspects. */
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
      <Tip id="cibles" title="Les dossiers" chapter={4}>
        Un dossier par alias. Touche-en un pour l'espionner (PING, SCAN, TRACE), lire son analyse STYLO, le mettre à prix
        ou l'accuser.
      </Tip>
      <div className="col" style={{ padding: '6px 14px 20px' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="caps muted">
            {intact} alias intact{intact > 1 ? 's' : ''} sur {others.length}
          </span>
          <button className="btn btn-text" onClick={() => void guard(s.refreshAll)}>
            Actualiser
          </button>
        </div>

        <RuleTitle>Dossiers ouverts</RuleTitle>
        <div className="col gap-10">
          {others.map((p) => {
            const unread = s.playerId ? s.unreadCount(GameService.dmChannel(s.playerId, p.id)) : 0;
            const fragments = s.intel.filter((i) => i.targetId === p.id && i.kind === 'fragment').length;
            return (
              <Fiche key={p.id} style={{ padding: '12px 8px 12px 14px' }} border={p.exposed ? '#5a2a20' : undefined}>
                <div className="row gap-8">
                  <button className="dossier-row grow" onClick={() => openSheet(p)}>
                    <Polaroid seed={p.fingerprint} size={42} exposed={p.exposed} />
                    <span className="col grow" style={{ gap: 3 }}>
                      <span className="alias ellipsis" style={{ color: p.exposed ? INK.red : INK.paper }}>
                        {p.alias}
                      </span>
                      <span className="caps faint" style={{ fontSize: 10.5 }}>
                        {p.exposed ? `Identité : ${p.realName ?? ''}` : `${fragments}/5 fragments · clé ${p.fingerprint}`}
                      </span>
                      <span className="row gap-8" style={{ marginTop: 2 }}>
                        {p.exposed && <Stamp rot={-4}>Grillé</Stamp>}
                        {p.bounty > 0 && (
                          <Stamp rot={3} variant="marker">
                            Prime {p.bounty} ₵
                          </Stamp>
                        )}
                      </span>
                    </span>
                  </button>
                  <Badge count={unread}>
                    <button className="icon-btn" title="Ligne privée" aria-label={`Message privé à ${p.alias}`} onClick={() => navigate(`/dm/${p.id}`)}>
                      <MessageCircle size={21} />
                    </button>
                  </Badge>
                </div>
              </Fiche>
            );
          })}
          {others.length === 0 && <div className="muted">Personne d'autre sur le réseau pour l'instant.</div>}
        </div>

        <RuleTitle>Suspects (vrais noms)</RuleTitle>
        <div className="tags">
          {s.suspects.map((name) => (
            <span
              key={name}
              className={`name-tag ${exposedNames.has(name) ? 'burned' : ''} ${name === s.me?.realName ? 'me' : ''}`}
              style={{ transform: `rotate(${((stableUnit(name) - 0.5) * 5).toFixed(1)}deg)` }}
            >
              {name}
            </span>
          ))}
        </div>
        <p className="faint tiny" style={{ marginTop: 12 }}>
          Surligné : toi. Barré : identité déjà démasquée.
        </p>
      </div>
    </div>
  );
}
