import { Bug, ChevronDown, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { aliasColor, hhmm } from '../lib/format';
import type { Intel, Player } from '../lib/models';
import { useGame } from '../lib/service';
import { store } from '../lib/storage';
import { NEON } from '../lib/theme';
import { AliasAvatar, Panel } from '../ui/common';
import { useGuard } from '../ui/toast';
import { useTargetSheet } from './TargetSheet';

/** Carnet d'enquête : indices par alias, notes et hypothèses (stockées sur l'appareil seulement). */
export function NotebookTab() {
  const s = useGame();
  const guard = useGuard();
  const others = s.players.filter((p) => p.id !== s.playerId);
  return (
    <div className="scroll">
      <div className="col gap-10" style={{ padding: 12 }}>
        <div className="refresh-row">
          <span className="muted small">Tes notes restent sur cet appareil. Le serveur ne les voit pas.</span>
          <button className="icon-btn small" onClick={() => void guard(s.loadIntel)} aria-label="Actualiser">
            <RefreshCw size={18} />
          </button>
        </div>
        {others.map((p) => (
          <CaseFile key={p.id} player={p} intel={s.intel.filter((i) => i.targetId === p.id)} />
        ))}
      </div>
    </div>
  );
}

function CaseFile({ player: p, intel }: { player: Player; intel: Intel[] }) {
  const s = useGame();
  const openSheet = useTargetSheet();
  const key = `${s.game?.id ?? ''}:${p.id}`;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(() => store.get(`note:${key}`) ?? '');
  const [guess, setGuess] = useState<string | null>(() => store.get(`guess:${key}`));

  useEffect(() => {
    setNote(store.get(`note:${key}`) ?? '');
    setGuess(store.get(`guess:${key}`));
  }, [key]);

  const fragments = intel.filter((i) => i.kind === 'fragment');
  const caught = intel.some((i) => i.kind === 'honeypot_catch');
  const candidates = s.suspects.filter((n) => n !== s.me?.realName);
  const color = p.exposed ? NEON.red : aliasColor(p.alias);

  return (
    <Panel padding={0} border={p.exposed ? 'rgba(255, 46, 99, 0.5)' : undefined}>
      <button className="case-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <AliasAvatar alias={p.alias} exposed={p.exposed} size={34} />
        <span className="col grow">
          <span className="ellipsis" style={{ color }}>
            {p.alias}
          </span>
          <span className="tile-sub">
            {p.exposed
              ? `Grillé : ${p.realName ?? ''}`
              : `${fragments.length} indice(s)${guess ? ` · hypothèse : ${guess}` : ''}`}
          </span>
        </span>
        <ChevronDown size={20} className={`chev ${open ? 'open' : ''}`} />
      </button>
      {open && (
        <div className="case-body">
          {caught && <div className="amber">⚠ Pris dans ton honeypot : cet alias t'a scanné.</div>}
          {fragments.map((f) => (
            <div key={f.id} className="green tall">
              ▸ {String(f.content.label)} : {String(f.content.value)} ({hhmm(f.at)})
            </div>
          ))}
          {fragments.length === 0 && <div className="muted">&gt; aucun fragment</div>}
          <label className="field">
            <span className="field-label">Mon hypothèse</span>
            <select
              className="input"
              value={guess && candidates.includes(guess) ? guess : ''}
              onChange={(e) => {
                const v = e.target.value || null;
                setGuess(v);
                if (v) store.set(`guess:${key}`, v);
                else store.remove(`guess:${key}`);
              }}
            >
              <option value="">— aucune —</option>
              {candidates.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Notes</span>
            <textarea
              className="input"
              rows={3}
              placeholder="écrit à 10h15, parle de garba..."
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                store.set(`note:${key}`, e.target.value);
              }}
            />
          </label>
          <div style={{ textAlign: 'right' }}>
            <button className="btn btn-text" onClick={() => openSheet(p)}>
              <Bug size={18} /> Outils / accuser
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}
