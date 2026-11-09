import { Bug, ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { hhmm, stableUnit } from '../lib/format';
import type { Intel, Player } from '../lib/models';
import { useGame } from '../lib/service';
import { store } from '../lib/storage';
import { INK } from '../lib/theme';
import { Fiche, Polaroid, RuleTitle } from '../ui/common';
import { Tip } from '../ui/Tip';
import { useGuard } from '../ui/toast';
import { useTargetSheet } from './TargetSheet';

type Guesses = Record<string, string | null>;

/** Carnet d'enquête : tableau à fil rouge + dossiers avec notes (stockés sur l'appareil seulement). */
export function NotebookTab() {
  const s = useGame();
  const guard = useGuard();
  const others = s.players.filter((p) => p.id !== s.playerId);
  const gameId = s.game?.id ?? '';
  const keyOf = useCallback((pid: string) => `${gameId}:${pid}`, [gameId]);
  const ids = others.map((p) => p.id).join(',');

  const [guesses, setGuesses] = useState<Guesses>({});
  useEffect(() => {
    setGuesses(Object.fromEntries(ids.split(',').filter(Boolean).map((id) => [id, store.get(`guess:${keyOf(id)}`)])));
  }, [ids, keyOf]);

  const setGuess = (pid: string, name: string | null) => {
    setGuesses((g) => ({ ...g, [pid]: name }));
    if (name) store.set(`guess:${keyOf(pid)}`, name);
    else store.remove(`guess:${keyOf(pid)}`);
  };

  const candidates = s.suspects.filter((n) => n !== s.me?.realName);

  return (
    <div className="scroll">
      <Tip id="carnet" title="Ton carnet d'enquête" chapter={5}>
        Relie chaque alias au nom que tu soupçonnes avec un fil rouge et garde tes notes. Rien ne quitte ton téléphone.
      </Tip>
      <div className="col gap-10" style={{ padding: '6px 14px 20px' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="caps muted">Tes notes restent sur cet appareil</span>
          <button className="btn btn-text" onClick={() => void guard(s.loadIntel)}>
            Actualiser
          </button>
        </div>
        <RuleTitle>Tableau d'enquête</RuleTitle>
        {others.length === 0 ? (
          <div className="muted small">Le tableau se remplit quand d'autres alias rejoignent le réseau.</div>
        ) : (
          <Board players={others} names={candidates} guesses={guesses} onGuess={setGuess} />
        )}
        <RuleTitle>Dossiers</RuleTitle>
        {others.map((p) => (
          <CaseFile
            key={p.id}
            player={p}
            intel={s.intel.filter((i) => i.targetId === p.id)}
            noteKey={`note:${keyOf(p.id)}`}
            guess={guesses[p.id] ?? null}
            candidates={candidates}
            onGuess={(n) => setGuess(p.id, n)}
          />
        ))}
      </div>
    </div>
  );
}

interface Line {
  id: string;
  d: string;
  confirmed: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Alias épinglés à gauche, vrais noms à droite, reliés par un fil rouge (hypothèse) ou blanc (démasqué). */
function Board(props: { players: Player[]; names: string[]; guesses: Guesses; onGuess: (pid: string, name: string | null) => void }) {
  const { players, names, guesses, onGuess } = props;
  const boardRef = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, HTMLElement>());
  const tags = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  const recompute = useCallback(() => {
    const box = boardRef.current?.getBoundingClientRect();
    if (!box) return;
    const out: Line[] = [];
    for (const p of players) {
      const target = p.exposed ? p.realName : guesses[p.id];
      if (!target) continue;
      const a = pins.current.get(p.id)?.getBoundingClientRect();
      const b = tags.current.get(target)?.getBoundingClientRect();
      if (!a || !b) continue;
      const x1 = a.left + a.width * 0.32 - box.left;
      const y1 = a.top + 6 - box.top;
      const x2 = b.left + 8 - box.left;
      const y2 = b.top + 4 - box.top;
      const sag = 22 + Math.abs(y2 - y1) * 0.12;
      out.push({ id: p.id, confirmed: p.exposed, x1, y1, x2, y2, d: `M${x1},${y1} Q${(x1 + x2) / 2},${Math.max(y1, y2) + sag} ${x2},${y2}` });
    }
    setLines(out);
  }, [players, guesses]);

  useLayoutEffect(() => {
    recompute();
  }, [recompute]);

  useEffect(() => {
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => recompute());
    ro.observe(el);
    return () => ro.disconnect();
  }, [recompute]);

  const pickName = (name: string) => {
    if (!selected) return;
    onGuess(selected, guesses[selected] === name ? null : name);
    setSelected(null);
  };

  return (
    <div className="col gap-6">
      <p className="faint tiny" style={{ margin: 0 }}>
        {selected
          ? `Touche le nom que tu soupçonnes derrière ${players.find((p) => p.id === selected)?.alias ?? ''}. Touche le même nom pour retirer le fil.`
          : 'Touche un alias, puis le nom que tu soupçonnes. Fil rouge : ton hypothèse. Fil clair : identité confirmée.'}
      </p>
      <div className="board" ref={boardRef}>
        <svg className="strings" aria-hidden>
          {lines.map((l) => (
            <g key={l.id}>
              <path d={l.d} fill="none" stroke={l.confirmed ? INK.paperDim : '#c4271c'} strokeWidth={l.confirmed ? 1.6 : 2.2} strokeDasharray={l.confirmed ? '5 4' : undefined} strokeLinecap="round" />
              <circle cx={l.x1} cy={l.y1} r={4} fill={l.confirmed ? INK.paperDim : '#e0402f'} stroke="#000" strokeOpacity={0.4} />
              <circle cx={l.x2} cy={l.y2} r={4} fill={l.confirmed ? INK.paperDim : '#e0402f'} stroke="#000" strokeOpacity={0.4} />
            </g>
          ))}
        </svg>
        <div className="board-cols">
          <div className="board-col">
            {players.map((p) => (
              <button
                key={p.id}
                ref={(el) => {
                  if (el) pins.current.set(p.id, el);
                  else pins.current.delete(p.id);
                }}
                className={`pin ${selected === p.id ? 'selected' : ''}`}
                disabled={p.exposed}
                aria-pressed={selected === p.id}
                onClick={() => setSelected((cur) => (cur === p.id ? null : p.id))}
              >
                <Polaroid seed={p.fingerprint} size={34} exposed={p.exposed} />
                <span className="lbl" style={{ color: p.exposed ? INK.red : INK.paper }}>
                  {/* coupure de ligne permise après le tiret bas plutôt qu'au milieu d'un mot */}
                  {p.alias.replace(/_/g, '_​')}
                </span>
              </button>
            ))}
          </div>
          <div className="board-col names">
            {names.map((n) => {
              const burned = players.some((p) => p.exposed && p.realName === n);
              return (
                <button
                  key={n}
                  ref={(el) => {
                    if (el) tags.current.set(n, el);
                    else tags.current.delete(n);
                  }}
                  className={`name-tag ${burned ? 'burned' : ''} ${selected ? 'selected-target' : ''}`}
                  style={{ transform: `rotate(${((stableUnit(n) - 0.5) * 6).toFixed(1)}deg)` }}
                  disabled={!selected || burned}
                  onClick={() => pickName(n)}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function CaseFile(props: {
  player: Player;
  intel: Intel[];
  noteKey: string;
  guess: string | null;
  candidates: string[];
  onGuess: (name: string | null) => void;
}) {
  const { player: p, intel, noteKey, guess, candidates, onGuess } = props;
  const openSheet = useTargetSheet();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(() => store.get(noteKey) ?? '');

  useEffect(() => {
    setNote(store.get(noteKey) ?? '');
  }, [noteKey]);

  const fragments = intel.filter((i) => i.kind === 'fragment');
  const caught = intel.some((i) => i.kind === 'honeypot_catch');

  return (
    <Fiche style={{ padding: 0 }} border={p.exposed ? '#5a2a20' : undefined}>
      <button className="dossier-row" style={{ padding: '12px 14px' }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Polaroid seed={p.fingerprint} size={30} exposed={p.exposed} />
        <span className="col grow" style={{ gap: 2 }}>
          <span className="alias ellipsis" style={{ fontSize: 17, color: p.exposed ? INK.red : INK.paper }}>
            {p.alias}
          </span>
          <span className="caps faint" style={{ fontSize: 10 }}>
            {p.exposed ? `Grillé : ${p.realName ?? ''}` : `${fragments.length} indice(s)${guess ? ` · hypothèse : ${guess}` : ''}`}
          </span>
        </span>
        <ChevronDown size={20} style={{ color: INK.muted, transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />
      </button>
      {open && (
        <div className="col gap-10" style={{ padding: '0 14px 14px' }}>
          {caught && <div className="marker-text small">⚠ Pris dans ton honeypot : cet alias t'a scanné.</div>}
          {fragments.map((f) => (
            <div key={f.id} className="frag-line">
              <span className="lbl">{String(f.content.label)}</span>
              <span className="dots" />
              <mark className="found">{String(f.content.value)}</mark>
              <span className="faint tiny">{hhmm(f.at)}</span>
            </div>
          ))}
          {fragments.length === 0 && <div className="muted small">Aucun fragment pour l'instant.</div>}
          <label className="field">
            <span className="field-label">Mon hypothèse</span>
            <select className="input" value={guess && candidates.includes(guess) ? guess : ''} onChange={(e) => onGuess(e.target.value || null)}>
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
              placeholder="écrit à 10 h 15, parle de garba…"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                store.set(noteKey, e.target.value);
              }}
            />
          </label>
          <div style={{ textAlign: 'right' }}>
            <button className="btn btn-text" onClick={() => openSheet(p)}>
              <Bug size={16} /> Ouvrir le dossier
            </button>
          </div>
        </div>
      )}
    </Fiche>
  );
}
