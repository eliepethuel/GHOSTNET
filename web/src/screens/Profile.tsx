import { Lock, LockOpen, Trash, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { hasEffect } from '../lib/models';
import { useGame } from '../lib/service';
import { NEON } from '../lib/theme';
import { Panel, SectionLabel, Spinner } from '../ui/common';
import { type CloseFn, Dialog, Sheet, useOverlay } from '../ui/overlay';
import { useGuard, useToast } from '../ui/toast';

function HoneypotDialog({ labels, close }: { labels: Record<string, string>; close: CloseFn<{ key: string; value: string }> }) {
  const keys = Object.keys(labels);
  const [key, setKey] = useState(keys[0] ?? '');
  const [value, setValue] = useState('');
  return (
    <Dialog
      title="Poser un honeypot"
      actions={
        <>
          <button className="btn btn-text" onClick={() => close()}>
            Annuler
          </button>
          <button className="btn btn-filled" onClick={() => close({ key, value: value.trim() })}>
            POSER (20 ₵)
          </button>
        </>
      }
    >
      <div className="muted" style={{ fontSize: 13 }}>
        Le prochain SCAN contre toi renverra ce faux fragment et te révélera l'attaquant.
      </div>
      <label className="field">
        <span className="field-label">Fragment à falsifier</span>
        <select className="input" value={key} onChange={(e) => setKey(e.target.value)}>
          {keys.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Fausse valeur</span>
        <input className="input" value={value} autoFocus onChange={(e) => setValue(e.target.value)} />
      </label>
    </Dialog>
  );
}

export function ProfileTab() {
  const s = useGame();
  const guard = useGuard();
  const toast = useToast();
  const overlay = useOverlay();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const me = s.me;
  const g = s.game;
  if (!me || !g) {
    return (
      <div className="empty">
        <Spinner size={28} />
      </div>
    );
  }

  const running = g.status === 'running';
  const fw = hasEffect(me, 'FIREWALL', s.now);
  const hp = hasEffect(me, 'HONEYPOT', s.now);

  const firewall = async () => {
    setBusy(true);
    const r = await guard(() => s.useTool('FIREWALL'));
    setBusy(false);
    if (r) toast('Pare-feu actif pour 12 h.');
  };

  const honeypot = async () => {
    if (Object.keys(s.fragmentLabels).length === 0) return;
    const choice = await overlay.open<{ key: string; value: string }>('dialog', (close) => (
      <HoneypotDialog labels={s.fragmentLabels} close={close} />
    ));
    if (!choice) return;
    setBusy(true);
    const r = await guard(() => s.useTool('HONEYPOT', { fakeKey: choice.key, fakeValue: choice.value }));
    setBusy(false);
    if (r) toast('Honeypot posé.');
  };

  const leaderboard = async () => {
    const rows = await guard(() => s.leaderboard());
    if (!rows) return;
    void overlay.open<void>('sheet', () => (
      <Sheet>
        <div style={{ padding: '0 16px 8px' }}>
          <div className="green bold" style={{ letterSpacing: 2, marginBottom: 10 }}>
            CLASSEMENT
          </div>
          {rows.map((r, i) => (
            <div key={`${r.alias}-${i}`} className="row gap-12" style={{ padding: '8px 4px' }}>
              <span className="amber bold" style={{ width: 32 }}>
                #{i + 1}
              </span>
              <span className="col grow">
                <span style={{ color: r.exposed ? NEON.red : NEON.text }}>{r.alias}</span>
                {r.real_name && <span className="muted small">{r.real_name}</span>}
              </span>
              <span className="cyan">{r.score} pts</span>
            </div>
          ))}
        </div>
      </Sheet>
    ));
  };

  const logout = async () => {
    const ok = await overlay.confirm({
      title: 'Quitter cet appareil ?',
      text: 'Ta clé privée sera effacée : tu ne pourras plus lire tes messages ni revenir dans la partie.',
      confirmLabel: 'EFFACER',
    });
    if (!ok) return;
    s.logout();
    navigate('/welcome', { replace: true });
  };

  return (
    <div className="scroll">
      <div className="pad col">
        <Panel border={me.exposed ? NEON.red : NEON.green}>
          <div className="col gap-4">
            <span className="bold" style={{ fontSize: 22, color: me.exposed ? NEON.red : NEON.green }}>
              {me.alias}
            </span>
            <span style={{ color: me.exposed ? NEON.red : NEON.muted }}>
              {me.exposed ? `TU ES GRILLÉ (${me.realName})` : `Identité secrète : ${me.realName}`}
            </span>
            <span className="muted small">Ma clé : {me.fingerprint}</span>
            <span className="muted small" style={{ marginTop: 6 }}>
              Partie « {g.name} » · code {g.code} · {g.days} j
            </span>
          </div>
        </Panel>

        <SectionLabel>Mes fragments</SectionLabel>
        <div className="col gap-4">
          {Object.entries(me.fragments).map(([k, v]) => {
            const leaked = me.leaked.includes(k);
            return (
              <div key={k} className="row gap-8">
                {leaked ? <LockOpen size={14} color={NEON.red} /> : <Lock size={14} color={NEON.greenDim} />}
                <span className="grow">
                  {s.fragmentLabels[k] ?? k} : {v}
                </span>
                {leaked && <span className="red tiny">FUITÉ</span>}
              </div>
            );
          })}
        </div>

        <SectionLabel>Défense</SectionLabel>
        <div className="row gap-10">
          <button
            className="btn btn-outlined grow"
            disabled={!running || fw || busy || me.credits < 30}
            onClick={() => void firewall()}
          >
            {fw ? 'FIREWALL ACTIF' : 'FIREWALL 30 ₵'}
          </button>
          <button
            className="btn btn-outlined grow"
            disabled={!running || hp || busy || me.credits < 20}
            onClick={() => void honeypot()}
          >
            {hp ? 'HONEYPOT POSÉ' : 'HONEYPOT 20 ₵'}
          </button>
        </div>
        <div className="muted tiny" style={{ marginTop: 6 }}>
          Firewall : bloque SCAN et TRACE pendant 12 h. Honeypot : piège le prochain SCAN.
        </div>

        <SectionLabel>Partie</SectionLabel>
        <button className="btn btn-outlined btn-block" onClick={() => void leaderboard()}>
          <Trophy size={18} /> CLASSEMENT
        </button>
        <div style={{ height: 10 }} />
        <Panel>
          <div className="small tall pre">
            {'RÈGLES RAPIDES\n' +
              '+10 ₵ par jour de connexion, +2 ₵ par message (20 ₵/jour max)\n' +
              'Démasquer : +300 pts, +100 ₵\n' +
              "Survivre une journée : +50 pts · jusqu'à la fin : +200 pts\n" +
              'Fausse accusation : -50 pts, -50 ₵, un fragment fuite\n' +
              'Une accusation toutes les 12 h'}
          </div>
        </Panel>
        <div style={{ height: 20 }} />
        <button className="btn btn-text red" onClick={() => void logout()}>
          <Trash size={18} /> Effacer ma session de cet appareil
        </button>
      </div>
    </div>
  );
}
