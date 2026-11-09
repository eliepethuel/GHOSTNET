import { Ban, Circle, Coins, Copy, Flag, Play, RefreshCw, Square, Trash } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Api } from '../lib/api';
import { countdown } from '../lib/format';
import type { Json } from '../lib/models';
import { AdminService } from '../lib/service';
import { NEON } from '../lib/theme';
import { AppBar, Panel, SectionLabel, Spinner, useBack } from '../ui/common';
import { Sheet, SheetItem, useOverlay } from '../ui/overlay';
import { useGuard, useToast } from '../ui/toast';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // http:// sur un autre appareil : l'API presse-papiers n'est pas disponible
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** Panneau du Maître du Jeu : voit les vraies identités, lance et arbitre la partie. */
export function AdminScreen() {
  const overlay = useOverlay();
  const guard = useGuard();
  const toast = useToast();
  const goBack = useBack('/welcome');
  const [session] = useState(() => AdminService.load());
  const api = useMemo(() => (session ? new Api(session.base, session.admin_token) : null), [session]);
  const [data, setData] = useState<Json | null>(null);

  const refresh = useCallback(async () => {
    if (!api) return;
    try {
      setData(await api.call<Json>('GET', '/admin/overview'));
    } catch {
      /* on réessaie au prochain tour */
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 5000);
    return () => clearInterval(id);
  }, [refresh]);

  if (!session || !api) {
    return (
      <div className="screen">
        <AppBar title="> MAÎTRE DU JEU" back="/welcome" />
        <div className="empty">Aucune partie de MJ sur cet appareil.</div>
      </div>
    );
  }

  const post = async (path: string, body?: Json, done?: string) => {
    const r = await guard(() => api.call('POST', path, { body }));
    if (r !== undefined && done) toast(done);
    await refresh();
  };

  const playerMenu = async (p: Json) => {
    const action = await overlay.open<'reward' | 'kick'>('sheet', (close) => (
      <Sheet>
        <div className="green bold" style={{ padding: '0 20px 8px' }}>
          {String(p.real_name)} · {String(p.alias)}
        </div>
        <SheetItem
          icon={<Coins size={22} color={NEON.amber} />}
          title="Donner des crédits (mission réussie)"
          onClick={() => close('reward')}
        />
        <SheetItem icon={<Ban size={22} color={NEON.red} />} title="Exclure du réseau" onClick={() => close('kick')} />
      </Sheet>
    ));
    if (action === 'reward') {
      const v = await overlay.prompt({
        title: `Crédits pour ${String(p.alias)}`,
        label: 'Montant (négatif pour retirer)',
        initial: '20',
      });
      if (v && /^-?\d+$/.test(v)) await post('/admin/reward', { player_id: p.id, amount: Number(v) }, 'Crédits versés.');
    } else if (action === 'kick') {
      if (await overlay.confirm({ title: `Exclure ${String(p.alias)} ?`, text: "Le joueur perd l'accès à la partie." })) {
        await post('/admin/kick', { player_id: p.id }, 'Joueur exclu.');
      }
    }
  };

  const deleteGame = async () => {
    const ok = await overlay.confirm({
      title: 'Supprimer la partie ?',
      text: 'Messages, fichiers, clés et scores seront effacés du serveur. Irréversible.',
    });
    if (!ok) return;
    const done = await guard(async () => {
      await api.call('DELETE', '/admin/game');
      return true;
    });
    if (done) {
      AdminService.forget();
      goBack();
    }
  };

  const g = data?.game as Json | undefined;
  const players = (data?.players ?? []) as Json[];
  const events = [...((data?.events ?? []) as Json[])].reverse();
  const status = typeof g?.status === 'string' ? g.status : '...';
  const statusText =
    status === 'lobby'
      ? `Salle d'attente : ${players.length} joueur(s)`
      : status === 'running'
        ? `En cours · fin dans ${countdown(Number(g?.ends_at ?? 0) - Date.now() / 1000)}`
        : status === 'ended'
          ? 'Partie terminée'
          : status;

  return (
    <div className="screen">
      <AppBar
        title="> MAÎTRE DU JEU"
        back="/welcome"
        actions={
          <button className="icon-btn" onClick={() => void refresh()} aria-label="Actualiser">
            <RefreshCw size={20} />
          </button>
        }
      />
      <div className="scroll">
        <div className="pad col gap-8">
          <Panel border={NEON.green}>
            <div className="col gap-10">
              <div className="bold" style={{ fontSize: 18 }}>
                {session.name}
              </div>
              <div className="row gap-8">
                <span className="muted">CODE</span>
                <span className="code-big">{session.code}</span>
                <button
                  className="icon-btn small"
                  aria-label="Copier le code"
                  onClick={async () => toast((await copyText(session.code)) ? 'Code copié' : 'Copie impossible')}
                >
                  <Copy size={18} />
                </button>
              </div>
              <div className="cyan">{data ? statusText : <Spinner size={14} />}</div>
            </div>
          </Panel>

          {status === 'lobby' && (
            <button
              className="btn btn-filled btn-block"
              disabled={players.length < 2}
              onClick={async () => {
                if (
                  await overlay.confirm({
                    title: 'Lancer la partie ?',
                    text: 'Plus personne ne pourra rejoindre.',
                    danger: false,
                  })
                ) {
                  await post('/admin/start', undefined, 'Le réseau est ouvert.');
                }
              }}
            >
              <Play size={18} /> {players.length < 2 ? 'IL FAUT 2 JOUEURS MINIMUM' : 'LANCER LA PARTIE'}
            </button>
          )}

          {status === 'running' && (
            <>
              <button
                className="btn btn-filled btn-block"
                onClick={async () => {
                  const t = await overlay.prompt({
                    title: 'Mission du jour',
                    label: 'Texte de la mission',
                    placeholder: 'ex. Envoyez une photo de votre bureau',
                  });
                  if (t) await post('/admin/mission', { text: t }, 'Mission publiée.');
                }}
              >
                <Flag size={18} /> PUBLIER UNE MISSION
              </button>
              <button
                className="btn btn-outlined btn-block"
                onClick={async () => {
                  if (await overlay.confirm({ title: 'Terminer la partie ?', text: 'Tous les alias seront révélés.' })) {
                    await post('/admin/end', undefined, 'Partie terminée.');
                  }
                }}
              >
                <Square size={16} color={NEON.red} /> TERMINER ET RÉVÉLER
              </button>
            </>
          )}

          <SectionLabel>Joueurs (confidentiel)</SectionLabel>
          {players.length === 0 && <div className="muted">&gt; personne pour l'instant</div>}
          {players.map((p) => {
            const kicked = p.kicked === true;
            const exposed = p.exposed === true;
            return (
              <button
                key={String(p.id)}
                className="tile"
                style={{ opacity: kicked ? 0.4 : 1, padding: '6px 0' }}
                disabled={kicked}
                onClick={() => void playerMenu(p)}
              >
                <Circle size={10} fill={p.online ? NEON.green : NEON.muted} color={p.online ? NEON.green : NEON.muted} />
                <span className="col grow">
                  <span style={{ color: exposed ? NEON.red : NEON.text }}>
                    {String(p.real_name)} → {String(p.alias)}
                  </span>
                  <span className="tile-sub">
                    {String(p.score)} pts · {String(p.credits)} ₵{exposed ? ' · GRILLÉ' : ''}
                    {kicked ? ' · EXCLU' : ''}
                  </span>
                </span>
              </button>
            );
          })}

          <SectionLabel>Journal public</SectionLabel>
          {events.map((e) => (
            <div key={String(e.id)} className="small" style={{ lineHeight: 1.4 }}>
              » {String(e.text)}
            </div>
          ))}

          <div style={{ height: 16 }} />
          <button className="btn btn-text red" onClick={() => void deleteGame()}>
            <Trash size={18} /> Supprimer la partie du serveur
          </button>
        </div>
      </div>
    </div>
  );
}
