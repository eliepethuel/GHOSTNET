import QRCode from 'qrcode';
import { Bell, BellOff, BookOpen, FileText, QrCode, Trash, Trophy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { durationLabel } from '../lib/format';
import { hasEffect } from '../lib/models';
import { type PushState, disablePush, enablePush, pushState } from '../lib/push';
import { game, useGame } from '../lib/service';
import { sound } from '../lib/sound';
import { INK } from '../lib/theme';
import { MIN_PASSPHRASE, sealSession } from '../lib/transfer';
import { SoundSettings } from '../ui/SoundToggle';
import { Fiche, Polaroid, RuleTitle, Spinner, Stamp } from '../ui/common';
import { type CloseFn, Dialog, Sheet, useOverlay } from '../ui/overlay';
import { useMissionOrder } from '../ui/Briefing';
import { Tip } from '../ui/Tip';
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
          <button className="btn btn-paper" disabled={!value.trim()} onClick={() => close({ key, value: value.trim() })}>
            Poser · 20 ₵
          </button>
        </>
      }
    >
      <p className="memo small" style={{ margin: 0 }}>
        Le prochain SCAN contre toi renverra ce faux fragment et te révélera l'attaquant.
      </p>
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

/** Transfert d'identité : la clé, scellée par une phrase secrète, passe dans un QR code. */
function TransferSheet() {
  const toast = useToast();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [origin, setOrigin] = useState(() => `${location.protocol}//${location.host}`);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; code: string; qr: string } | null>(null);
  const [error, setError] = useState('');
  const local = /localhost|127\.0\.0\.1/.test(origin);

  const generate = async () => {
    setError('');
    if (pass.length < MIN_PASSPHRASE) return setError(`Phrase secrète trop courte (${MIN_PASSPHRASE} caractères minimum).`);
    if (pass !== pass2) return setError('Les deux phrases ne sont pas identiques.');
    const session = game.exportSession();
    if (!session) return setError('Aucune identité à transférer sur cet appareil.');
    setBusy(true);
    try {
      const code = await sealSession(session, pass);
      const url = `${origin.replace(/\/+$/, '')}/#/import?d=${code}`;
      const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 520, color: { dark: '#13110D', light: '#E9E2D2' } });
      setResult({ url, code, qr });
      sound.play('decrypt');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copié');
    } catch {
      toast('Copie impossible : sélectionne le texte à la main.', { error: true });
    }
  };

  return (
    <Sheet>
      <div className="col gap-12" style={{ padding: '0 18px' }}>
        <div className="display" style={{ fontSize: 24 }}>
          Transférer mon identité
        </div>
        {!result ? (
          <>
            <p className="memo small" style={{ margin: 0 }}>
              Ta clé privée vit dans ce navigateur. Scelle-la avec une phrase secrète, puis scanne le QR code avec
              l'appareil photo de ton téléphone. Sans la phrase, le code ne sert à rien.
            </p>
            <label className="field">
              <span className="field-label">Phrase secrète</span>
              <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Encore une fois</span>
              <input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Adresse de l'app sur l'autre appareil</span>
              <input className="input" value={origin} spellCheck={false} onChange={(e) => setOrigin(e.target.value)} />
              {local && (
                <span className="field-helper marker-text">
                  Un téléphone ne peut pas ouvrir « localhost ». Remplace-le par l'adresse IP de ce PC sur le Wi-Fi (par
                  exemple http://192.168.1.20:5173) et lance l'app avec npm run dev:lan.
                </span>
              )}
            </label>
            {error && <div className="red small">{error}</div>}
            <button className="btn btn-paper btn-block" disabled={busy} onClick={() => void generate()}>
              {busy ? <Spinner /> : 'Sceller et afficher le QR code'}
            </button>
          </>
        ) : (
          <>
            <div className="qr-box">
              <img src={result.qr} alt="QR code de transfert d'identité" />
              <span className="caps" style={{ fontSize: 10 }}>
                Scanne avec l'appareil photo du téléphone
              </span>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Pas d'appareil photo ? Ouvre « Importer mon identité » sur l'autre appareil et colle ce code :
            </p>
            <pre className="code-box">{result.code}</pre>
            <div className="row wrap gap-8">
              <button className="btn btn-line" onClick={() => void copy(result.code)}>
                Copier le code
              </button>
              <button className="btn btn-line" onClick={() => void copy(result.url)}>
                Copier le lien
              </button>
            </div>
            <p className="faint tiny" style={{ margin: 0 }}>
              Les deux appareils partageront la même identité. Ne montre ce QR code à personne d'autre.
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}

function NotificationsRow() {
  const s = useGame();
  const guard = useGuard();
  const toast = useToast();
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);

  const toggle = async () => {
    if (!s.api) return;
    const api = s.api;
    setBusy(true);
    if (state === 'on') {
      await guard(() => disablePush(api));
      toast('Notifications coupées sur cet appareil.');
    } else {
      const ok = await guard(async () => {
        await enablePush(api);
        return true;
      });
      if (ok) toast('Notifications activées : tu seras prévenu même app fermée.');
    }
    setState(await pushState().catch(() => 'unsupported' as const));
    setBusy(false);
  };

  const help: Record<string, string> = {
    loading: '',
    on: 'Activées : scans, traces, messages privés, missions et primes sur ta tête.',
    off: "Sois prévenu quand on te scanne, quand on t'écrit en privé ou quand le MJ publie une mission.",
    denied: 'Bloquées dans les réglages du navigateur. Autorise-les pour ce site, puis reviens ici.',
    insecure: "Les navigateurs n'autorisent les notifications que sur https:// ou http://localhost.",
    unsupported: "Ce navigateur ne gère pas les notifications. Sur iPhone, installe d'abord l'app sur l'écran d'accueil.",
  };

  return (
    <div className="col gap-8">
      <button className="btn btn-line btn-block" disabled={busy || state === 'loading' || state === 'insecure' || state === 'unsupported' || state === 'denied'} onClick={() => void toggle()}>
        {busy ? <Spinner /> : state === 'on' ? <BellOff size={17} /> : <Bell size={17} />}
        {state === 'on' ? 'Couper les notifications' : 'Activer les notifications'}
      </button>
      <span className="faint tiny">{help[state]}</span>
    </div>
  );
}

export function ProfileTab() {
  const s = useGame();
  const guard = useGuard();
  const toast = useToast();
  const overlay = useOverlay();
  const navigate = useNavigate();
  const openOrder = useMissionOrder();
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
  const bounty = s.player(me.id)?.bounty ?? 0;

  const firewall = async () => {
    setBusy(true);
    const r = await guard(() => s.useTool('FIREWALL'));
    setBusy(false);
    if (r) {
      sound.play('shield');
      toast('Pare-feu actif pour 12 h.');
    }
  };

  const honeypot = async () => {
    if (Object.keys(s.fragmentLabels).length === 0) return;
    const choice = await overlay.open<{ key: string; value: string }>('dialog', (close) => <HoneypotDialog labels={s.fragmentLabels} close={close} />);
    if (!choice) return;
    setBusy(true);
    const r = await guard(() => s.useTool('HONEYPOT', { fakeKey: choice.key, fakeValue: choice.value }));
    setBusy(false);
    if (r) {
      sound.play('trap');
      toast('Honeypot posé.');
    }
  };

  const leaderboard = async () => {
    const rows = await guard(() => s.leaderboard());
    if (!rows) return;
    void overlay.open<void>('sheet', () => (
      <Sheet>
        <div style={{ padding: '0 18px 8px' }}>
          <div className="display" style={{ fontSize: 24, marginBottom: 8 }}>
            Classement
          </div>
          {rows.map((r, i) => (
            <div key={`${r.alias}-${i}`} className="row gap-12" style={{ padding: '9px 0', borderBottom: '1px dotted var(--rule-2)' }}>
              <span className="marker-text bold tabular" style={{ width: 30 }}>
                {i + 1}.
              </span>
              <span className="col grow">
                <span className="display" style={{ fontSize: 17, color: r.exposed ? INK.red : INK.paper }}>
                  {r.alias}
                </span>
                {r.real_name && <span className="caps faint" style={{ fontSize: 10 }}>{r.real_name}</span>}
              </span>
              <span className="tabular">{r.score} pts</span>
            </div>
          ))}
        </div>
      </Sheet>
    ));
  };

  const logout = async () => {
    const ok = await overlay.confirm({
      title: 'Effacer ton identité ?',
      text: 'Ta clé privée sera effacée de cet appareil : tu ne pourras plus lire tes messages ni revenir dans la partie (sauf depuis un appareil où tu l’as transférée).',
      confirmLabel: 'Effacer',
    });
    if (!ok) return;
    s.logout();
    navigate('/welcome', { replace: true });
  };

  return (
    <div className="scroll">
      <Tip id="moi" title="Ta fiche d'agent" chapter={6}>
        Tes fragments à protéger, ta défense, et les réglages : notifications et transfert vers ton téléphone.
      </Tip>
      <div className="col" style={{ padding: '6px 14px 24px' }}>
        <Fiche tab="Fiche agent" border={me.exposed ? INK.red : undefined}>
          <div className="row gap-14" style={{ alignItems: 'flex-start' }}>
            <Polaroid seed={me.fingerprint} size={66} exposed={me.exposed} taped />
            <div className="col grow" style={{ gap: 3 }}>
              <span className="display ellipsis" style={{ fontSize: 26, color: me.exposed ? INK.red : INK.paper }}>
                {me.alias}
              </span>
              <span className={me.exposed ? 'red' : 'muted'}>{me.exposed ? `Tu es grillé (${me.realName})` : `Identité secrète : ${me.realName}`}</span>
              <span className="caps faint" style={{ fontSize: 10 }}>
                Ma clé : {me.fingerprint}
              </span>
              <span className="caps faint" style={{ fontSize: 10 }}>
                « {g.name} » · code {g.code} · {durationLabel(g)}
              </span>
              <div className="row wrap gap-8" style={{ marginTop: 6 }}>
                {me.exposed && <Stamp rot={-5}>Grillé</Stamp>}
                {bounty > 0 && (
                  <Stamp rot={4} variant="marker">
                    Prime sur toi : {bounty} ₵
                  </Stamp>
                )}
              </div>
            </div>
          </div>
        </Fiche>

        <RuleTitle>Mes fragments</RuleTitle>
        <div className="col gap-6">
          {Object.entries(me.fragments).map(([k, v]) => {
            const leaked = me.leaked.includes(k);
            return (
              <div key={k} className="frag-line">
                <span className="lbl">{s.fragmentLabels[k] ?? k}</span>
                <span className="dots" />
                <span className="val bold">{v}</span>
                {leaked && <Stamp rot={-6}>Fuité</Stamp>}
              </div>
            );
          })}
        </div>

        <RuleTitle>Défense</RuleTitle>
        <div className="row gap-10">
          <button className="btn btn-line grow" style={{ fontSize: 12, letterSpacing: '0.08em' }} disabled={!running || fw || busy || me.credits < 30} onClick={() => void firewall()}>
            {fw ? 'Pare-feu actif' : 'Pare-feu · 30 ₵'}
          </button>
          <button className="btn btn-line grow" style={{ fontSize: 12, letterSpacing: '0.08em' }} disabled={!running || hp || busy || me.credits < 20} onClick={() => void honeypot()}>
            {hp ? 'Honeypot posé' : 'Honeypot · 20 ₵'}
          </button>
        </div>
        <span className="faint tiny" style={{ marginTop: 6 }}>
          Pare-feu : bloque SCAN et TRACE pendant 12 h. Honeypot : piège le prochain SCAN.
        </span>

        <RuleTitle>Alertes</RuleTitle>
        <NotificationsRow />

        <RuleTitle>Son</RuleTitle>
        <SoundSettings />

        <RuleTitle>Identité</RuleTitle>
        <button className="btn btn-line btn-block" onClick={() => void overlay.open<void>('sheet', () => <TransferSheet />)}>
          <QrCode size={17} /> Transférer vers un autre appareil
        </button>

        <RuleTitle>Partie</RuleTitle>
        <div className="col gap-8">
          {g.status === 'ended' && (
            <button className="btn btn-paper btn-block" onClick={() => navigate('/reveal')}>
              Révélation finale
            </button>
          )}
          <button className="btn btn-line btn-block" onClick={() => void leaderboard()}>
            <Trophy size={17} /> Classement
          </button>
          <button className="btn btn-line btn-block" onClick={() => void openOrder()}>
            <FileText size={17} /> Ordre de mission (règles)
          </button>
          <button className="btn btn-line btn-block" onClick={() => navigate('/guide')}>
            <BookOpen size={17} /> Guide de l'agent
          </button>
        </div>
        <Fiche tab="Règles rapides" style={{ marginTop: 14 }}>
          <div className="small tall pre">
            {'+10 ₵ par jour de connexion, +2 ₵ par message (20 ₵/jour max)\n' +
              'Démasquer : +300 pts, +100 ₵ et les primes posées\n' +
              "Survivre une journée : +50 pts · jusqu'à la fin : +200 pts\n" +
              'Fausse accusation : -50 pts, -50 ₵, un fragment fuite\n' +
              'Une accusation toutes les 12 h'}
          </div>
        </Fiche>
        <div style={{ height: 18 }} />
        <button className="btn btn-text red" onClick={() => void logout()}>
          <Trash size={16} /> Effacer mon identité de cet appareil
        </button>
      </div>
    </div>
  );
}
