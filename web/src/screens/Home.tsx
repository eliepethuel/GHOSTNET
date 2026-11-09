import { BookOpen, Network, Radar, RefreshCw, Terminal } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { hhmm, withAlpha } from '../lib/format';
import type { GameEvent } from '../lib/models';
import { game, useGame } from '../lib/service';
import { NEON } from '../lib/theme';
import { StatusStrip } from '../ui/StatusStrip';
import { AliasAvatar, AppBar, Badge, Panel } from '../ui/common';
import { useGuard, useToast } from '../ui/toast';
import { ChatView } from './Chat';
import { NotebookTab } from './Notebook';
import { ProfileTab } from './Profile';
import { TargetsTab } from './Targets';

const TABS = ['reseau', 'cibles', 'carnet', 'profil'] as const;

const alertColor = (kind: string): string =>
  kind === 'unmask' || kind === 'wrong' || kind === 'alert' ? NEON.red : kind === 'mission' ? NEON.amber : NEON.green;

export function HomeScreen() {
  const s = useGame();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = Math.max(0, TABS.indexOf(params.get('tab') as (typeof TABS)[number]));

  // Alertes en direct + rafraîchissement du compte à rebours.
  useEffect(() => {
    const off = game.onAlert((ev: GameEvent) =>
      toast(`${ev.private ? '⚠ ' : '» '}${ev.text}`, { color: alertColor(ev.kind), duration: 5000 }),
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

  const me = s.me;
  let dmUnread = 0;
  for (const [ch, n] of s.unread) if (ch.startsWith('dm:')) dmUnread += n;

  const nav: { label: string; icon: ReactNode; badge: number }[] = [
    { label: 'RÉSEAU', icon: <Network size={22} />, badge: s.unreadCount('public') },
    { label: 'CIBLES', icon: <Radar size={22} />, badge: dmUnread },
    { label: 'CARNET', icon: <BookOpen size={22} />, badge: 0 },
    { label: 'PROFIL', icon: <Terminal size={22} />, badge: 0 },
  ];
  const pages = [<NetworkTab key="r" />, <TargetsTab key="c" />, <NotebookTab key="n" />, <ProfileTab key="p" />];

  return (
    <div className="screen">
      <AppBar
        title={
          <>
            {me && <AliasAvatar alias={me.alias} exposed={me.exposed} size={28} />}
            <span>{me?.alias ?? 'GHOSTNET'}</span>
          </>
        }
      />
      <StatusStrip />
      {pages.map((page, i) => (
        <div key={i} className="page" hidden={i !== tab}>
          {page}
        </div>
      ))}
      <nav className="bottom-nav">
        {nav.map((item, i) => (
          <button
            key={item.label}
            className={`nav-item ${i === tab ? 'active' : ''}`}
            aria-current={i === tab ? 'page' : undefined}
            onClick={() => setParams(i === 0 ? {} : { tab: TABS[i] }, { replace: true })}
          >
            <span className="nav-icon">
              <Badge count={item.badge}>{item.icon}</Badge>
            </span>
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
      <div className="tabs" role="tablist">
        {['#réseau', 'JOURNAL'].map((label, i) => (
          <button
            key={label}
            role="tab"
            aria-selected={sub === i}
            className={`tab ${sub === i ? 'active' : ''}`}
            onClick={() => setSub(i)}
          >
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

const eventColor = (kind: string): string => {
  switch (kind) {
    case 'unmask':
    case 'alert':
      return NEON.red;
    case 'wrong':
    case 'mission':
      return NEON.amber;
    case 'start':
    case 'end':
      return NEON.cyan;
    default:
      return NEON.green;
  }
};

function EventLog() {
  const s = useGame();
  const guard = useGuard();
  const events = [...s.events].reverse();
  return (
    <div className="scroll">
      <div className="col gap-8" style={{ padding: 12 }}>
        <div className="refresh-row">
          <span className="muted small">{events.length} événement(s)</span>
          <button className="icon-btn small" onClick={() => void guard(s.loadEvents)} aria-label="Actualiser">
            <RefreshCw size={18} />
          </button>
        </div>
        {events.length === 0 && <div className="empty">&gt; aucun événement</div>}
        {events.map((e) => {
          const color = eventColor(e.kind);
          return (
            <Panel key={e.id} border={withAlpha(color, 0.5)} padding={10}>
              <div className="tiny" style={{ color, letterSpacing: 1 }}>
                [{hhmm(e.at)}] {e.private ? 'PRIVÉ' : e.kind.toUpperCase()}
              </div>
              <div style={{ marginTop: 4, lineHeight: 1.35 }}>{e.text}</div>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
