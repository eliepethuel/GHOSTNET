import { Gavel, Lock } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { aliasColor, countdown, hhmm } from '../lib/format';
import { type Player, fromEpoch } from '../lib/models';
import { useGame } from '../lib/service';
import { NEON } from '../lib/theme';
import { AliasAvatar, SectionLabel } from '../ui/common';
import { type CloseFn, Dialog, Sheet, useOverlay } from '../ui/overlay';
import { useGuard, useToast } from '../ui/toast';

const ATTACK_TOOLS = ['PING', 'SCAN', 'TRACE'] as const;

/** Ouvre la fiche d'un alias (outils, indices, accusation) dans un volet du bas. */
export function useTargetSheet(): (p: Player) => void {
  const overlay = useOverlay();
  return useCallback(
    (p: Player) => {
      void overlay.open<void>('sheet', (close) => (
        <Sheet>
          <TargetSheet target={p} close={close} />
        </Sheet>
      ));
    },
    [overlay],
  );
}

function AccuseDialog({ alias, names, close }: { alias: string; names: string[]; close: CloseFn<string> }) {
  const [choice, setChoice] = useState('');
  return (
    <Dialog
      title={`Accuser ${alias}`}
      actions={
        <>
          <button className="btn btn-text" onClick={() => close()}>
            Annuler
          </button>
          <button className="btn btn-danger" disabled={!choice} onClick={() => close(choice)}>
            ACCUSER
          </button>
        </>
      }
    >
      <div className="muted">Qui se cache derrière cet alias ?</div>
      <label className="field">
        <span className="field-label">Vrai nom</span>
        <select className="input" value={choice} onChange={(e) => setChoice(e.target.value)} autoFocus>
          <option value="" disabled>
            — choisir —
          </option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <div className="amber small pre" style={{ lineHeight: 1.4 }}>
        {'Juste : +300 points, +100 ₵.\nFaux : -50 points, -50 ₵ et un de tes fragments fuite publiquement.'}
      </div>
    </Dialog>
  );
}

function TargetSheet({ target, close }: { target: Player; close: CloseFn<void> }) {
  const s = useGame();
  const guard = useGuard();
  const toast = useToast();
  const overlay = useOverlay();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const t = s.player(target.id) ?? target;

  const runTool = async (tool: string) => {
    setBusy(true);
    const r = await guard(() => s.useTool(tool, { targetId: t.id }));
    setBusy(false);
    if (!r) return;
    const intel = r.intel as { kind?: string; content?: { slots?: number[] } } | undefined;
    await overlay.alert({
      title: `> ${tool} ${r.result === 'blocked' ? 'BLOQUÉ' : 'TERMINÉ'}`,
      content: (
        <>
          <div>{String(r.message ?? '')}</div>
          {intel?.kind === 'trace' && <TraceChart slots={intel.content?.slots ?? []} />}
        </>
      ),
    });
  };

  const accuse = async () => {
    const me = s.me;
    if (!me) return;
    if (me.nextAccuseAt > s.now) {
      toast(`Prochaine accusation dans ${countdown(me.nextAccuseAt - s.now)}`, { error: true });
      return;
    }
    const taken = new Set(s.players.filter((p) => p.exposed).map((p) => p.realName));
    const names = s.suspects.filter((n) => n !== me.realName && !taken.has(n));
    const choice = await overlay.open<string>('dialog', (done) => (
      <AccuseDialog alias={t.alias} names={names} close={done} />
    ));
    if (!choice) return;
    setBusy(true);
    const r = await guard(() => s.accuse(t.id, choice));
    setBusy(false);
    if (!r) return;
    const correct = r.correct === true;
    await overlay.alert({
      title: correct ? '> CIBLE DÉMASQUÉE' : '> ÉCHEC',
      titleColor: correct ? NEON.green : NEON.red,
      content: String(r.message ?? ''),
    });
  };

  const running = s.game?.status === 'running';
  const credits = s.me?.credits ?? 0;
  const intel = s.intel.filter((i) => i.targetId === t.id);
  const fragments = intel.filter((i) => i.kind === 'fragment');
  const lastTrace = intel.find((i) => i.kind === 'trace');
  const color = t.exposed ? NEON.red : aliasColor(t.alias);

  return (
    <div className="col gap-8" style={{ padding: '0 20px 8px' }}>
      <div className="row gap-14">
        <AliasAvatar alias={t.alias} exposed={t.exposed} size={52} />
        <div className="col grow">
          <span className="bold ellipsis" style={{ fontSize: 20, color }}>
            {t.alias}
          </span>
          <span style={{ color: t.exposed ? NEON.red : NEON.muted }}>
            {t.exposed ? `GRILLÉ : ${t.realName ?? ''}` : 'Identité inconnue'}
          </span>
          <span className="muted tiny">Empreinte de clé {t.fingerprint}</span>
        </div>
      </div>

      <button
        className="btn btn-outlined btn-block"
        style={{ marginTop: 8 }}
        onClick={() => {
          close();
          navigate(`/dm/${t.id}`, { replace: location.pathname.startsWith('/dm/') });
        }}
      >
        <Lock size={16} /> MESSAGE PRIVÉ CHIFFRÉ
      </button>

      <SectionLabel>Outils de hacking</SectionLabel>
      {!running && <div className="muted">Disponibles quand la partie est en cours.</div>}
      {ATTACK_TOOLS.map((tool) => {
        const info = s.tools[tool];
        const cost = Math.trunc(Number(info?.cost ?? 0));
        return (
          <button
            key={tool}
            className="tool-btn"
            disabled={!running || busy || credits < cost}
            onClick={() => void runTool(tool)}
          >
            <span className="green bold" style={{ letterSpacing: 2 }}>
              {tool}
            </span>
            <span className="grow muted small">{info?.label ?? ''}</span>
            <span className="amber bold">{cost} ₵</span>
          </button>
        );
      })}

      <SectionLabel>Indices sur cet alias</SectionLabel>
      {fragments.length === 0 && !lastTrace && <div className="muted">&gt; aucun indice pour l'instant</div>}
      {fragments.map((f) => (
        <div key={f.id} className="green">
          ▸ {String(f.content.label)} : {String(f.content.value)}
        </div>
      ))}
      {lastTrace && (
        <div className="col gap-6" style={{ marginTop: 6 }}>
          <span className="muted small">Dernier TRACE ({hhmm(lastTrace.at)})</span>
          <TraceChart slots={(lastTrace.content.slots ?? []) as number[]} />
        </div>
      )}

      <button
        className="btn btn-danger btn-block"
        style={{ marginTop: 20 }}
        disabled={!running || t.exposed || busy}
        onClick={() => void accuse()}
      >
        <Gavel size={18} /> ACCUSER CET ALIAS
      </button>
    </div>
  );
}

/** Activité par heure de la journée (heure locale), à partir des créneaux de 15 min. */
export function TraceChart({ slots }: { slots: number[] }) {
  const hours = new Array<number>(24).fill(0);
  for (const sl of slots) hours[fromEpoch(Number(sl)).getHours()]++;
  const max = Math.max(1, ...hours);
  return (
    <div className="trace" role="img" aria-label="Activité par heure">
      <div className="trace-bars">
        {hours.map((v, h) => (
          <div
            key={h}
            className="trace-bar"
            title={`${h}h : ${v} créneau(x)`}
            style={{
              height: v === 0 ? 2 : (60 * v) / max,
              background: v === 0 ? 'rgba(14, 122, 85, 0.3)' : NEON.green,
            }}
          />
        ))}
      </div>
      <div className="trace-axis">
        <span>0h</span>
        <span>6h</span>
        <span>12h</span>
        <span>18h</span>
        <span>23h</span>
      </div>
    </div>
  );
}
