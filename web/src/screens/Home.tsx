import { BookOpen, Network, Radar, Terminal } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { hhmm } from '../lib/format';
import type { GameEvent } from '../lib/models';
import { game, useGame } from '../lib/service';
import { store } from '../lib/storage';
import { INK } from '../lib/theme';
import { BriefingBanner } from '../ui/Briefing';
import { SoundToggle } from '../ui/SoundToggle';
import { StatusStrip } from '../ui/StatusStrip';
import { Tip } from '../ui/Tip';
import { AppBar, Badge, Polaroid } from '../ui/common';
import { useGuard, useToast } from '../ui/toast';
import { ChatView } from './Chat';
import { NotebookTab } from './Notebook';
import { ProfileTab } from './Profile';
import { TargetsTab } from './Targets';

const TABS = ['reseau', 'cibles', 'carnet', 'moi'] as const;

const kindColor = (kind: string): string => {
  switch (kind) {
    case 'unmask':
    case 'alert':
    case 'wrong':
      return INK.red;
    case 'mission':
    case 'bounty':
      return INK.marker;
    case 'start':
    case 'end':
      return INK.paper;
    default:
      return INK.rule2;
  }
};

export function HomeScreen() {
  const s = useGame();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = Math.max(0, TABS.indexOf(params.get('tab') as (typeof TABS)[number]));

  // Alertes en direct + rafraîchissement du compte à rebours.
  useEffect(() => {
    const off = game.onAlert((ev: GameEvent) =>
      toast(`${ev.private ? '⚠ ' : '» '}${ev.text}`, { color: kindColor(ev.kind), duration: 5000 }),
    );
    const tick = setInterval(() => game.touch(), 30_000);
    return () => {
      off();
      clearInterval(tick);
    };
  }, [toast]);

  // Le salon public compte comme « ouvert » quand l'onglet Réseau est affiché.
  useEffect(() => {
    if (tab === 0) {
      game.openChannels.add('public');
      game.markRead('public');
    } else {
      game.openChannels.delete('public');
    }
    return () => {
      game.openChannels.delete('public');
    };
  }, [tab]);

  // Fin de partie : la révélation finale s'ouvre d'elle-même, une fois.
  const ended = s.game?.status === 'ended';
  const gameId = s.game?.id;
  useEffect(() => {
    if (!ended || !gameId) return;
    if (store.get(`revealed:${gameId}`)) return;
    store.set(`revealed:${gameId}`, '1');
    navigate('/reveal');
  }, [ended, gameId, navigate]);

  const me = s.me;
  let dmUnread = 0;
  for (const [ch, n] of s.unread) if (ch.startsWith('dm:')) dmUnread += n;

  const nav: { label: string; icon: ReactNode; badge: number }[] = [
    { label: 'RÉSEAU', icon: <Network size={18} />, badge: s.unreadCount('public') },
    { label: 'CIBLES', icon: <Radar size={18} />, badge: dmUnread },
    { label: 'CARNET', icon: <BookOpen size={18} />, badge: 0 },
    { label: 'MOI', icon: <Terminal size={18} />, badge: 0 },
  ];
  const pages = [<NetworkTab key="r" />, <TargetsTab key="c" />, <NotebookTab key="n" />, <ProfileTab key="p" />];

  return (
    <div className="screen">
      <AppBar
        eyebrow={me?.exposed ? 'Agent grillé' : 'Agent infiltré'}
        title={me?.alias ?? 'GHOSTNET'}
        lead={me && <Polaroid seed={me.fingerprint} size={30} exposed={me.exposed} />}
        actions={<SoundToggle />}
      />
      <StatusStrip />
      <BriefingBanner />
      {ended && (
        <button className="banner" onClick={() => navigate('/reveal')}>
          <span className="grow">
            <span className="caps red">Partie terminée</span>
            <br />
            <span className="display" style={{ fontSize: 17 }}>
              Voir la révélation finale
            </span>
          </span>
          <span aria-hidden>→</span>
        </button>
      )}
      {pages.map((page, i) => (
        <div key={i} className="page" hidden={i !== tab}>
          {page}
        </div>
      ))}
      <nav className="folder-tabs" aria-label="Onglets">
        {nav.map((item, i) => (
          <button
            key={item.label}
            className={`folder-tab ${i === tab ? 'active' : ''}`}
            aria-current={i === tab ? 'page' : undefined}
            onClick={() => setParams(i === 0 ? {} : { tab: TABS[i] }, { replace: true })}
          >
            <Badge count={item.badge}>{item.icon}</Badge>
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Onglet Réseau : salon public + journal des événements. */
function NetworkTab() {
  const [sub, setSub] = useState(0);
  return (
    <>
      <Tip id="reseau" title="Le salon #réseau" chapter={3}>
        Ici, tout le monde parle sous son alias. Chaque message te rapporte des crédits, mais ta façon d'écrire peut te
        trahir.
      </Tip>
      <div className="subtabs" role="tablist">
        {['#réseau', 'Journal'].map((label, i) => (
          <button key={label} role="tab" aria-selected={sub === i} className={`subtab ${sub === i ? 'active' : ''}`} onClick={() => setSub(i)}>
            {label}
          </button>
        ))}
      </div>
      <div className="page" hidden={sub !== 0}>
        <ChatView channel="public" />
      </div>
      <div className="page" hidden={sub !== 1}>
        <EventLog />
      </div>
    </>
  );
}

const kindLabel: Record<string, string> = {
  unmask: 'Démasqué',
  wrong: 'Fausse accusation',
  mission: 'Mission',
  bounty: 'Prime',
  start: 'Ouverture',
  end: 'Fin de partie',
  join: 'Connexion',
  kick: 'Exclusion',
  alert: 'Alerte',
};

function EventLog() {
  const s = useGame();
  const guard = useGuard();
  const events = [...s.events].reverse();
  return (
    <div className="scroll">
      <div className="col gap-8" style={{ padding: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="caps muted">{events.length} dépêche(s)</span>
          <button className="btn btn-text" onClick={() => void guard(s.loadEvents)}>
            Actualiser
          </button>
        </div>
        {events.length === 0 && <div className="empty">Aucune dépêche pour l'instant.</div>}
        {events.map((e) => {
          const color = kindColor(e.kind);
          return (
            <div key={e.id} className="telex" style={{ borderLeftColor: color }}>
              <span className="meta" style={{ color: e.private ? INK.red : INK.muted }}>
                {hhmm(e.at)} · {e.private ? 'Pour toi seul' : (kindLabel[e.kind] ?? e.kind)}
              </span>
              <span style={{ lineHeight: 1.4 }}>{e.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
