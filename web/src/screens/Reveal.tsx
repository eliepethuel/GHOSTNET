import { Download, Share2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';

import { Api } from '../lib/api';
import { maskGrid } from '../lib/mask';
import type { Recap, RecapPlayer } from '../lib/models';
import { AdminService, useGame } from '../lib/service';
import { sound } from '../lib/sound';
import { store } from '../lib/storage';
import { INK } from '../lib/theme';
import { ScrambleText } from '../ui/ScrambleText';
import { AppBar, Polaroid, RuleTitle, Spinner, Stamp } from '../ui/common';
import { useGuard, useToast } from '../ui/toast';

const STEP_MS = 1300;

/** Révélation finale : les alias tombent un par un, puis les titres, le graphe des échanges et une carte à partager. */
export function RevealScreen() {
  const s = useGame();
  const [params] = useSearchParams();
  const asMj = params.get('mj') === '1';
  const [recap, setRecap] = useState<Recap | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(0);

  useEffect(() => {
    let alive = true;
    const admin = AdminService.load();
    const load = asMj
      ? admin
        ? new Api(admin.base, admin.admin_token).call<Recap>('GET', '/admin/recap')
        : Promise.reject(new Error('Aucune partie de MJ sur cet appareil'))
      : s.recap();
    load
      .then((r) => {
        if (!alive) return;
        setRecap(r);
        sound.play('reveal');
        store.set(`revealed:${r.game.id}`, '1');
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [asMj, s]);

  // Suspense : du plus petit score au vainqueur.
  const order = useMemo(() => (recap ? [...recap.players].reverse() : []), [recap]);

  useEffect(() => {
    if (!recap || shown >= order.length) return;
    const id = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 900 : STEP_MS);
    return () => clearTimeout(id);
  }, [recap, shown, order.length]);

  // Toutes les cartes sont tombées : petite fanfare.
  const allShown = recap !== null && shown >= order.length;
  useEffect(() => {
    if (allShown) sound.play('unmask');
  }, [allShown]);

  if (!asMj && !s.loggedIn) return <Navigate to="/welcome" replace />;

  const back = asMj ? '/admin' : '/home';
  if (error) {
    return (
      <div className="screen">
        <AppBar title="Révélation finale" back={back} />
        <div className="empty">{error}</div>
      </div>
    );
  }
  if (!recap) {
    return (
      <div className="screen">
        <AppBar title="Révélation finale" back={back} />
        <div className="empty">
          <Spinner size={28} />
        </div>
      </div>
    );
  }

  const done = shown >= order.length;
  const byId = new Map(recap.players.map((p) => [p.id, p]));

  return (
    <div className="screen">
      <AppBar title="Révélation finale" eyebrow={`« ${recap.game.name} »`} back={back} />
      <div className="scroll">
        <div className="reveal col gap-10" style={{ padding: '18px 16px 28px' }}>
          <div className="col gap-6 center" style={{ alignItems: 'center', padding: '6px 0 10px' }}>
            <Stamp rot={-6} slam>
              Dossier déclassifié
            </Stamp>
            <ScrambleText className="masthead" style={{ fontSize: 'clamp(34px, 10vw, 52px)', marginTop: 10 }} text="Tous les alias tombent." />
            <span className="caps muted">
              {recap.players.length} agents · {recap.totals.unmasked} démasqués en jeu · {recap.totals.public_messages + recap.totals.dm_messages} messages chiffrés
            </span>
          </div>

          {order.slice(0, shown).map((p, i) => (
            <RevealCard key={p.id} p={p} winner={i === order.length - 1} />
          ))}
          {!done && (
            <button className="btn btn-text" style={{ alignSelf: 'center' }} onClick={() => setShown(order.length)}>
              Tout révéler
            </button>
          )}

          {done && (
            <>
              <RuleTitle>Titres</RuleTitle>
              {recap.awards.map((a) => {
                const p = byId.get(a.player_id);
                if (!p) return null;
                return (
                  <div key={a.key} className="award">
                    <Polaroid seed={p.fingerprint} size={34} exposed={p.exposed} />
                    <span className="col">
                      <span className="title">{a.title}</span>
                      <span className="small">
                        {p.alias} <span className="muted">({p.real_name})</span> · <span className="marker-text">{a.detail}</span>
                      </span>
                    </span>
                  </div>
                );
              })}

              <RuleTitle>Qui parlait à qui</RuleTitle>
              <ExchangeGraph recap={recap} />
              <p className="faint tiny center" style={{ margin: 0 }}>
                {recap.links.length
                  ? "Messages privés entre chaque paire d'agents. Le serveur ne connaissait que ces métadonnées, jamais le contenu."
                  : "Aucun message privé échangé pendant la partie : tout s'est dit dans le salon public."}
              </p>

              <RuleTitle>Carte à partager</RuleTitle>
              <ShareCard recap={recap} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RevealCard({ p, winner }: { p: RecapPlayer; winner: boolean }) {
  return (
    <div className="reveal-card" style={winner ? { borderColor: INK.marker, boxShadow: `0 0 0 1px ${INK.marker}` } : undefined}>
      <Polaroid seed={p.fingerprint} size={winner ? 60 : 46} exposed={p.exposed} taped={winner} />
      <div className="col grow" style={{ gap: 4 }}>
        {winner && <span className="caps marker-text">Vainqueur</span>}
        <span className="display ellipsis" style={{ fontSize: winner ? 24 : 19 }}>
          {p.alias}
        </span>
        <span className="small">
          <span className="muted">était </span>
          <ScrambleText className="bold" text={p.real_name} duration={900} delay={250} />
        </span>
        <span>
          {p.exposed ? (
            <Stamp rot={-3} slam>
              {p.exposed_by ? `Grillé par ${p.exposed_by}` : 'Grillé'}
            </Stamp>
          ) : (
            <Stamp rot={2} slam variant="marker">
              Intact jusqu'au bout
            </Stamp>
          )}
        </span>
        <span className="caps faint" style={{ fontSize: 10 }}>
          {p.score} pts · {p.unmasked} démasqué(s) · visé {p.attacks} fois
        </span>
      </div>
    </div>
  );
}

/** Graphe en cercle : un masque par agent, un fil par paire qui s'est écrit en privé. */
function ExchangeGraph({ recap }: { recap: Recap }) {
  const players = recap.players;
  const size = 340;
  const c = size / 2;
  const R = players.length > 1 ? 104 : 0; // marge pour les étiquettes des agents placés sur les côtés
  const pos = new Map(players.map((p, i) => {
    const a = (i / players.length) * Math.PI * 2 - Math.PI / 2;
    return [p.id, { x: c + Math.cos(a) * R, y: c + Math.sin(a) * R }];
  }));
  const max = Math.max(1, ...recap.links.map((l) => l.count));
  const cell = 2.6;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', maxWidth: 380, alignSelf: 'center' }} role="img" aria-label="Graphe des échanges privés">
      {recap.links.map((l) => {
        const a = pos.get(l.a);
        const b = pos.get(l.b);
        if (!a || !b) return null;
        return (
          <line key={`${l.a}-${l.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c4271c" strokeOpacity={0.45 + (0.5 * l.count) / max} strokeWidth={1 + (5 * l.count) / max} strokeLinecap="round">
            <title>{`${l.count} message(s) privé(s)`}</title>
          </line>
        );
      })}
      {players.map((p) => {
        const at = pos.get(p.id)!;
        const g = maskGrid(p.fingerprint);
        const w = cell * 8 + 6;
        return (
          <g key={p.id} transform={`translate(${at.x - w / 2} ${at.y - w / 2})`}>
            <rect width={w} height={w + 6} fill={p.exposed ? '#d9b4a6' : INK.paper} />
            {g.flatMap((row, y) =>
              row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={3 + x * cell} y={3 + y * cell} width={cell} height={cell} fill={INK.ink} /> : null)),
            )}
            <text x={w / 2} y={w + 20} textAnchor="middle" style={{ fill: 'var(--paper)', font: 'italic 600 10.5px var(--display)' }}>
              {p.alias}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Dessine la carte récap (1080 × 1350) dans un canvas. */
async function renderCard(recap: Recap): Promise<Blob> {
  await Promise.all([
    document.fonts?.load('italic 600 80px "Bodoni Moda"'),
    document.fonts?.load('400 28px "Courier Prime"'),
    document.fonts?.load('700 28px "Courier Prime"'),
  ]).catch(() => {});
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext('2d');
  if (!x) throw new Error('Canvas indisponible');
  const serif = '"Bodoni Moda", Didot, Georgia, serif';
  const mono = '"Courier Prime", "Courier New", monospace';

  x.fillStyle = INK.ink;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = INK.rule2;
  x.lineWidth = 2;
  x.strokeRect(40, 40, W - 80, H - 80);

  x.fillStyle = INK.muted;
  x.font = `700 24px ${mono}`;
  x.fillText('GHOSTNET  ·  RÉVÉLATION FINALE', 80, 120);
  x.fillStyle = INK.paper;
  x.font = `italic 600 78px ${serif}`;
  x.fillText(recap.game.name.slice(0, 22), 80, 220);
  x.fillStyle = INK.paperDim;
  x.font = `400 26px ${mono}`;
  const t = recap.totals;
  x.fillText(`${recap.game.days} jours · ${recap.players.length} agents · ${t.unmasked} démasqués · ${t.public_messages + t.dm_messages} messages`, 80, 272);

  const winner = recap.players[0];
  if (winner) {
    const g = maskGrid(winner.fingerprint);
    x.save();
    x.translate(80, 330);
    x.rotate(-0.04);
    x.fillStyle = INK.paper;
    x.fillRect(0, 0, 220, 262);
    x.fillStyle = INK.ink;
    for (let yy = 0; yy < 8; yy++) for (let xx = 0; xx < 8; xx++) if (g[yy][xx]) x.fillRect(14 + xx * 24, 14 + yy * 24, 24, 24);
    x.restore();
    x.fillStyle = INK.marker;
    x.font = `700 24px ${mono}`;
    x.fillText('VAINQUEUR', 350, 380);
    x.fillStyle = INK.paper;
    x.font = `italic 600 64px ${serif}`;
    x.fillText(winner.alias.slice(0, 18), 350, 455);
    x.font = `400 32px ${mono}`;
    x.fillStyle = INK.paperDim;
    x.fillText(`était ${winner.real_name}`, 350, 508);
    x.fillText(`${winner.score} points`, 350, 552);
  }

  let y = 690;
  const byId = new Map(recap.players.map((p) => [p.id, p]));
  for (const a of recap.awards.filter((aw) => aw.key !== 'winner').slice(0, 4)) {
    const p = byId.get(a.player_id);
    if (!p) continue;
    x.fillStyle = INK.paper;
    x.font = `italic 600 44px ${serif}`;
    x.fillText(a.title, 80, y);
    x.fillStyle = INK.paperDim;
    x.font = `400 28px ${mono}`;
    x.fillText(`${p.alias} (${p.real_name}) · ${a.detail}`.slice(0, 58), 80, y + 42);
    x.strokeStyle = INK.rule2;
    x.setLineDash([4, 6]);
    x.beginPath();
    x.moveTo(80, y + 70);
    x.lineTo(W - 80, y + 70);
    x.stroke();
    x.setLineDash([]);
    y += 110;
  }

  x.save();
  x.translate(W - 340, H - 215);
  x.rotate(-0.12);
  x.strokeStyle = INK.red;
  x.fillStyle = INK.red;
  x.lineWidth = 5;
  x.strokeRect(0, 0, 260, 76);
  x.lineWidth = 2;
  x.strokeRect(9, 9, 242, 58);
  x.font = `700 30px ${mono}`;
  x.textAlign = 'center';
  x.fillText('CLASSÉ', 130, 50);
  x.restore();

  const date = recap.game.ended_at ? new Date(recap.game.ended_at * 1000).toLocaleDateString('fr-FR') : '';
  x.fillStyle = INK.faint;
  x.font = `400 22px ${mono}`;
  x.fillText(`Partie terminée le ${date}. Messages chiffrés de bout en bout.`, 80, H - 80);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image impossible'))), 'image/png'));
}

function ShareCard({ recap }: { recap: Recap }) {
  const guard = useGuard();
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    renderCard(recap)
      .then((b) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [recap]);

  if (!url || !blob) return <Spinner />;
  const file = new File([blob], 'ghostnet-revelation.png', { type: 'image/png' });
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const download = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ghostnet-revelation.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="col gap-10">
      <img src={url} alt={`Carte récapitulative de la partie ${recap.game.name}`} style={{ width: '100%', maxWidth: 420, alignSelf: 'center', border: '1px solid var(--rule)' }} />
      <div className="row wrap gap-8" style={{ justifyContent: 'center' }}>
        {canShare && (
          <button
            className="btn btn-paper"
            onClick={() =>
              void guard(async () => {
                try {
                  await navigator.share({ files: [file], title: `GHOSTNET · ${recap.game.name}` });
                } catch (e) {
                  if (!(e instanceof DOMException && e.name === 'AbortError')) throw e; // partage annulé
                }
              })
            }
          >
            <Share2 size={16} /> Partager
          </button>
        )}
        <button
          className="btn btn-line"
          onClick={() => {
            download();
            toast('Carte enregistrée.');
          }}
        >
          <Download size={16} /> Télécharger
        </button>
      </div>
    </div>
  );
}
