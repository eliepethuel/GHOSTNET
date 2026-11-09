import { Gavel, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { countdown, hhmm, hoursLabel } from '../lib/format';
import type { Player } from '../lib/models';
import { GameService, game, useGame } from '../lib/service';
import { sound } from '../lib/sound';
import { STYLO_MIN_MESSAGES, analyzeStyle } from '../lib/stylo';
import { INK } from '../lib/theme';
import { Redacted } from '../ui/Redacted';
import { TraceClock, traceSummary } from '../ui/TraceClock';
import { Fiche, Polaroid, RuleTitle, Stamp } from '../ui/common';
import { type CloseFn, Dialog, Sheet, useOverlay } from '../ui/overlay';
import { useGuard, useToast } from '../ui/toast';

const ATTACK_TOOLS = ['PING', 'SCAN', 'TRACE'] as const;

/** Ouvre le dossier d'un alias (indices, outils, prime, accusation) dans un volet du bas. */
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
          <button className="btn btn-stamp" disabled={!choice} onClick={() => close(choice)}>
            Accuser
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
      <div className="memo small pre">{'Juste : +300 points, +100 ₵ et toutes les primes.\nFaux : -50 points, -50 ₵, et un de tes fragments fuite.'}</div>
    </Dialog>
  );
}

function BountyDialog({ alias, credits, min, current, close }: { alias: string; credits: number; min: number; current: number; close: CloseFn<number> }) {
  const presets = [min, 25, 50, 100].filter((v, i, a) => v >= min && a.indexOf(v) === i);
  const [amount, setAmount] = useState(Math.min(Math.max(min, 25), Math.max(min, credits)));
  const valid = Number.isInteger(amount) && amount >= min && amount <= credits;
  return (
    <Dialog
      title={`Mettre ${alias} à prix`}
      actions={
        <>
          <button className="btn btn-text" onClick={() => close()}>
            Annuler
          </button>
          <button className="btn btn-paper" disabled={!valid} onClick={() => close(amount)}>
            Poser {valid ? `${amount} ₵` : ''}
          </button>
        </>
      }
    >
      <p className="memo small" style={{ margin: 0 }}>
        Celui qui démasquera {alias} empochera toutes les primes posées sur sa tête. Personne ne saura que c'est toi.
        Si personne ne le démasque, tu es remboursé à la fin.
        {current > 0 && ` Déjà ${current} ₵ en jeu.`}
      </p>
      <div className="presets" role="group" aria-label="Montants rapides">
        {presets.map((v) => (
          <button key={v} type="button" aria-pressed={amount === v} disabled={v > credits} onClick={() => setAmount(v)}>
            {v} ₵
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field-label">Montant (tu as {credits} ₵)</span>
        <input className="input" type="number" inputMode="numeric" min={min} max={credits} value={amount} onChange={(e) => setAmount(Math.trunc(Number(e.target.value)))} />
      </label>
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
  const dm = s.playerId ? GameService.dmChannel(s.playerId, t.id) : null;

  // STYLO lit les messages publics et privés de cet alias : on s'assure qu'ils sont chargés.
  useEffect(() => {
    if (!game.channels.has('public')) game.loadChannel('public', { markRead: false }).catch(() => {});
    if (dm && !game.channels.has(dm)) game.loadChannel(dm, { markRead: false }).catch(() => {});
  }, [dm]);

  const runTool = async (tool: string) => {
    setBusy(true);
    const r = await guard(() => s.useTool(tool, { targetId: t.id }));
    setBusy(false);
    if (!r) return;
    sound.play(r.result === 'blocked' ? 'denied' : tool === 'SCAN' ? 'scan' : tool === 'TRACE' ? 'radar' : 'ping');
    const intel = r.intel as { kind?: string; content?: { slots?: number[] } } | undefined;
    await overlay.alert({
      title: `${tool} ${r.result === 'blocked' ? 'bloqué' : 'terminé'}`,
      titleColor: r.result === 'blocked' ? INK.red : undefined,
      content: (
        <>
          <div>{String(r.message ?? '')}</div>
          {intel?.kind === 'trace' && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <TraceClock slots={intel.content?.slots ?? []} size={200} />
            </div>
          )}
        </>
      ),
    });
  };

  const bounty = async () => {
    const me = s.me;
    if (!me) return;
    const amount = await overlay.open<number>('dialog', (done) => (
      <BountyDialog alias={t.alias} credits={me.credits} min={s.bountyMin} current={t.bounty} close={done} />
    ));
    if (!amount) return;
    setBusy(true);
    const r = await guard(() => s.placeBounty(t.id, amount));
    setBusy(false);
    if (r) {
      sound.play('coin');
      toast(String(r.message ?? 'Prime posée.'));
    }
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
    const choice = await overlay.open<string>('dialog', (done) => <AccuseDialog alias={t.alias} names={names} close={done} />);
    if (!choice) return;
    setBusy(true);
    const r = await guard(() => s.accuse(t.id, choice));
    setBusy(false);
    if (!r) return;
    const correct = r.correct === true;
    sound.play(correct ? 'unmask' : 'fail');
    await overlay.alert({
      title: correct ? 'Cible démasquée' : 'Échec',
      titleColor: correct ? INK.marker : INK.red,
      content: (
        <>
          <div className="row" style={{ justifyContent: 'center', padding: '6px 0' }}>
            <Stamp rot={-8} slam variant={correct ? 'red' : 'paper'} style={{ fontSize: 16, padding: '6px 14px' }}>
              {correct ? 'Grillé' : 'Fausse piste'}
            </Stamp>
          </div>
          <div>{String(r.message ?? '')}</div>
        </>
      ),
    });
  };

  const running = s.game?.status === 'running';
  const credits = s.me?.credits ?? 0;
  const intel = s.intel.filter((i) => i.targetId === t.id);
  const lastTrace = intel.find((i) => i.kind === 'trace');
  const caught = intel.some((i) => i.kind === 'honeypot_catch');
  const known = (key: string) => intel.find((i) => i.kind === 'fragment' && i.content.key === key)?.content.value as string | undefined;
  const knownCount = Object.keys(s.fragmentLabels).filter((k) => known(k)).length;
  const watched = intel.length > 0;

  // STYLO : messages texte de cet alias que je peux lire (salon + ligne privée).
  const texts = [...(s.channels.get('public') ?? []), ...(dm ? (s.channels.get(dm) ?? []) : [])]
    .filter((m) => m.senderId === t.id && m.type === 'text' && m.text)
    .map((m) => ({ text: m.text as string, at: m.at }));
  const style = analyzeStyle(texts);

  return (
    <div className="col gap-8" style={{ padding: '0 18px 8px' }}>
      <Fiche tab={t.exposed ? 'Dossier classé' : 'Cible active'}>
        <div className="row gap-14" style={{ alignItems: 'flex-start' }}>
          <Polaroid seed={t.fingerprint} size={64} exposed={t.exposed} taped />
          <div className="col grow" style={{ gap: 3, paddingTop: 2 }}>
            <span className="display ellipsis" style={{ fontSize: 25, color: t.exposed ? INK.red : INK.paper }}>
              {t.alias}
            </span>
            <span className={t.exposed ? 'red' : 'muted'}>{t.exposed ? `Identité : ${t.realName}` : 'Identité inconnue'}</span>
            <span className="caps faint" style={{ fontSize: 10 }}>
              Empreinte {t.fingerprint}
            </span>
            <div className="row wrap gap-8" style={{ marginTop: 6 }}>
              {t.exposed ? (
                <Stamp rot={-5}>Grillé</Stamp>
              ) : (
                watched && <Stamp rot={4}>Sous surveillance</Stamp>
              )}
              {t.bounty > 0 && (
                <Stamp rot={-3} variant="marker">
                  Prime {t.bounty} ₵
                </Stamp>
              )}
            </div>
          </div>
        </div>
      </Fiche>

      <button
        className="btn btn-line btn-block"
        style={{ marginTop: 6 }}
        onClick={() => {
          close();
          navigate(`/dm/${t.id}`, { replace: location.pathname.startsWith('/dm/') });
        }}
      >
        <Lock size={16} /> Ligne privée chiffrée
      </button>

      <RuleTitle>
        Fragments · {knownCount}/{Object.keys(s.fragmentLabels).length}
      </RuleTitle>
      {caught && <div className="marker-text small">⚠ Pris dans ton honeypot : cet alias t'a scanné.</div>}
      {Object.entries(s.fragmentLabels).map(([key, label]) => (
        <div key={key} className="frag-line">
          <span className="lbl">{label}</span>
          <span className="dots" />
          <span className="val">
            <Redacted value={known(key)} seed={`${t.id}:${key}`} />
          </span>
        </div>
      ))}

      <RuleTitle>Trace · 48 h</RuleTitle>
      {lastTrace ? (
        <div className="row gap-14">
          <TraceClock slots={(lastTrace.content.slots ?? []) as number[]} size={128} />
          <div className="col gap-4 small">
            <span>{traceSummary((lastTrace.content.slots ?? []) as number[])}</span>
            <span className="faint tiny">Relevé à {hhmm(lastTrace.at)}. Compare avec l'emploi du temps de la classe.</span>
          </div>
        </div>
      ) : (
        <div className="muted small">Aucun relevé. Lance un TRACE pour voir à quelles heures cet alias est actif.</div>
      )}

      <RuleTitle>Analyse d'écriture · STYLO</RuleTitle>
      {style ? (
        <div className="col gap-10">
          <div className="stats-grid">
            <span className="stat">
              <b>{style.messages}</b>
              <span>messages lus</span>
            </span>
            <span className="stat">
              <b>{style.avgWords}</b>
              <span>mots par message</span>
            </span>
            <span className="stat">
              <b>{style.emojiPerMessage}</b>
              <span>émojis par message</span>
            </span>
            <span className="stat">
              <b>{style.capitalStart} %</b>
              <span>majuscule au début</span>
            </span>
          </div>
          {style.tics.length > 0 && (
            <div className="row wrap gap-6">
              {style.tics.map((tic) => (
                <span key={tic} className="tic">
                  {tic}
                </span>
              ))}
            </div>
          )}
          {style.topWords.length > 0 && (
            <div className="small">
              <span className="muted">Mots fétiches : </span>
              {style.topWords.map((w, i) => (
                <span key={w.word}>
                  {i > 0 && ', '}
                  <mark className="found" style={{ transform: 'none' }}>
                    {w.word}
                  </mark>{' '}
                  ×{w.count}
                </span>
              ))}
            </div>
          )}
          {style.peakHours.length > 0 && <div className="small muted">Écrit surtout vers {hoursLabel([...style.peakHours].sort((a, b) => a - b))}.</div>}
          <div className="faint tiny">Calculé sur ton appareil à partir des messages que toi seul peux lire. Le serveur n'en sait rien.</div>
        </div>
      ) : (
        <div className="muted small">
          Pas assez de messages lus ({texts.length}/{STYLO_MIN_MESSAGES}). L'analyse apparaît dès que cet alias a écrit {STYLO_MIN_MESSAGES} messages dans
          le salon ou en privé avec toi.
        </div>
      )}

      <RuleTitle>Outils de hacking</RuleTitle>
      {!running && <div className="muted small">Disponibles quand la partie est en cours.</div>}
      {ATTACK_TOOLS.map((tool) => {
        const info = s.tools[tool];
        const cost = Math.trunc(Number(info?.cost ?? 0));
        return (
          <button key={tool} className="tool-btn" disabled={!running || busy || credits < cost} onClick={() => void runTool(tool)}>
            <span className="name">{tool}</span>
            <span className="grow muted small">{info?.label ?? ''}</span>
            <span className="cost">{cost} ₵</span>
          </button>
        );
      })}
      <button className="tool-btn" disabled={!running || busy || t.exposed || credits < s.bountyMin} onClick={() => void bounty()}>
        <span className="name">PRIME</span>
        <span className="grow muted small">Mettre sa tête à prix, anonymement</span>
        <span className="cost">{s.bountyMin}+ ₵</span>
      </button>

      <button className="btn btn-stamp btn-block" style={{ marginTop: 18 }} disabled={!running || t.exposed || busy} onClick={() => void accuse()}>
        <Gavel size={18} /> Accuser cet alias
      </button>
    </div>
  );
}
