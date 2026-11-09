import { Ban, Coins, Copy, Flag, Link, Play, RefreshCw, Square, Trash } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Api } from '../lib/api';
import { countdown, hhmm } from '../lib/format';
import { type Json, fromEpoch } from '../lib/models';
import { AdminService } from '../lib/service';
import { ServerConfig } from '../lib/storage';
import { INK } from '../lib/theme';
import { AppBar, Fiche, RuleTitle, Spinner, Stamp, useBack } from '../ui/common';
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
  const navigate = useNavigate();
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
        <AppBar title="Maître du Jeu" back="/welcome" />
        <div className="empty">Aucune partie de MJ sur cet appareil.</div>
      </div>
    );
  }

  /** Lien qui ouvre directement le formulaire d'adhésion avec le code (et le serveur s'il n'est pas celui par défaut). */
  const inviteLink = () => {
    const url = new URL(`${location.origin}${location.pathname}`);
    const query = new URLSearchParams({ code: session.code });
    if (session.base.replace(/\/+$/, '') !== ServerConfig.fallback()) query.set('server', session.base);
    return `${url.toString()}#/join?${query.toString()}`;
  };

  const shareInvite = async () => {
    const link = inviteLink();
    const text = `Rejoins ma partie GHOSTNET « ${session.name} » (code ${session.code})`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'GHOSTNET', text, url: link });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    toast((await copyText(link)) ? "Lien d'invitation copié" : 'Copie impossible');
  };

  const post = async (path: string, body?: Json, done?: string) => {
    const r = await guard(() => api.call('POST', path, { body }));
    if (r !== undefined && done) toast(done);
    await refresh();
  };

  const playerMenu = async (p: Json) => {
    const action = await overlay.open<'reward' | 'kick'>('sheet', (close) => (
      <Sheet>
        <div className="display" style={{ padding: '0 20px 8px', fontSize: 20 }}>
          {String(p.real_name)} · {String(p.alias)}
        </div>
        <SheetItem icon={<Coins size={22} color={INK.marker} />} title="Donner des crédits (mission réussie)" onClick={() => close('reward')} />
        <SheetItem icon={<Ban size={22} color={INK.red} />} title="Exclure du réseau" onClick={() => close('kick')} />
      </Sheet>
    ));
    if (action === 'reward') {
      const v = await overlay.prompt({ title: `Crédits pour ${String(p.alias)}`, label: 'Montant (négatif pour retirer)', initial: '20' });
      if (v && /^-?\d+$/.test(v)) await post('/admin/reward', { player_id: p.id, amount: Number(v) }, 'Crédits versés.');
    } else if (action === 'kick') {
      if (await overlay.confirm({ title: `Exclure ${String(p.alias)} ?`, text: "Le joueur perd l'accès à la partie. Les primes sur sa tête sont remboursées." })) {
        await post('/admin/kick', { player_id: p.id }, 'Joueur exclu.');
      }
    }
  };

  const deleteGame = async () => {
    const ok = await overlay.confirm({
      title: 'Supprimer la partie ?',
      text: 'Messages, fichiers, clés et scores seront effacés du serveur. Irréversible.',
      confirmLabel: 'Supprimer',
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
        title="Maître du Jeu"
        eyebrow="Accès confidentiel"
        back="/welcome"
        actions={
          <button className="icon-btn" onClick={() => void refresh()} aria-label="Actualiser">
            <RefreshCw size={20} />
          </button>
        }
      />
      <div className="scroll">
        <div className="col gap-10" style={{ padding: '6px 14px 24px' }}>
          <Fiche tab="Partie">
            <div className="col gap-8">
              <span className="display" style={{ fontSize: 24 }}>
                {session.name}
              </span>
              <div className="row gap-8">
                <span className="caps muted">Code</span>
                <span className="bold" style={{ fontSize: 30, letterSpacing: '0.3em', userSelect: 'all' }}>
                  {session.code}
                </span>
                <button className="icon-btn small" aria-label="Copier le code" onClick={async () => toast((await copyText(session.code)) ? 'Code copié' : 'Copie impossible')}>
                  <Copy size={18} />
                </button>
              </div>
              <span className="caps marker-text">{data ? statusText : <Spinner size={14} />}</span>
              {status === 'lobby' && (
                <button className="btn btn-line btn-block" onClick={() => void shareInvite()}>
                  <Link size={16} /> Inviter (lien à partager)
                </button>
              )}
            </div>
          </Fiche>

          {status === 'lobby' && (
            <button
              className="btn btn-paper btn-block"
              disabled={players.length < 2}
              onClick={async () => {
                if (await overlay.confirm({ title: 'Lancer la partie ?', text: 'Plus personne ne pourra rejoindre.', danger: false, confirmLabel: 'Lancer' })) {
                  await post('/admin/start', undefined, 'Le réseau est ouvert.');
                }
              }}
            >
              <Play size={17} /> {players.length < 2 ? 'Il faut 2 joueurs minimum' : 'Lancer la partie'}
            </button>
          )}

          {status === 'running' && (
            <>
              <button
                className="btn btn-paper btn-block"
                onClick={async () => {
                  const t = await overlay.prompt({ title: 'Mission du jour', label: 'Texte de la mission', placeholder: 'ex. Envoyez une photo de votre bureau' });
                  if (t) await post('/admin/mission', { text: t }, 'Mission publiée.');
                }}
              >
                <Flag size={17} /> Publier une mission
              </button>
              <button
                className="btn btn-line btn-block"
                onClick={async () => {
                  if (await overlay.confirm({ title: 'Terminer la partie ?', text: 'Tous les alias seront révélés.', confirmLabel: 'Terminer' })) {
                    await post('/admin/end', undefined, 'Partie terminée.');
                  }
                }}
              >
                <Square size={15} color={INK.red} /> Terminer et révéler
              </button>
            </>
          )}

          {status === 'ended' && (
            <button className="btn btn-paper btn-block" onClick={() => navigate('/reveal?mj=1')}>
              Révélation finale
            </button>
          )}

          <RuleTitle>Joueurs · confidentiel</RuleTitle>
          {players.length === 0 && <div className="muted">Personne pour l'instant.</div>}
          {players.map((p) => {
            const kicked = p.kicked === true;
            const exposed = p.exposed === true;
            return (
              <button
                key={String(p.id)}
                className="dossier-row"
                style={{ opacity: kicked ? 0.4 : 1, padding: '6px 0' }}
                disabled={kicked}
                onClick={() => void playerMenu(p)}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: p.online ? INK.ok : INK.rule2 }} />
                <span className="col grow">
                  <span>
                    <span className="bold">{String(p.real_name)}</span> <span className="muted">→</span>{' '}
                    <span className="display" style={{ fontSize: 16, color: exposed ? INK.red : INK.paper }}>
                      {String(p.alias)}
                    </span>
                  </span>
                  <span className="caps faint" style={{ fontSize: 10 }}>
                    {String(p.score)} pts · {String(p.credits)} ₵{kicked ? ' · exclu' : ''}
                  </span>
                </span>
                {exposed && <Stamp rot={-5}>Grillé</Stamp>}
              </button>
            );
          })}

          <RuleTitle>Journal public</RuleTitle>
          {events.map((e) => (
            <div key={String(e.id)} className="telex">
              <span className="meta muted">{hhmm(fromEpoch(Number(e.created_at)))}</span>
              <span className="small">{String(e.text)}</span>
            </div>
          ))}

          <div style={{ height: 14 }} />
          <button className="btn btn-text red" onClick={() => void deleteGame()}>
            <Trash size={16} /> Supprimer la partie du serveur
          </button>
        </div>
      </div>
    </div>
  );
}
