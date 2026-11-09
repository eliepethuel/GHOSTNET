import { BookOpen, ChevronRight, Lock, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { accuseCooldownLabel, durationLabel } from '../lib/format';
import { RULES, toolCost } from '../lib/rules';
import { game, useGame } from '../lib/service';
import { sound } from '../lib/sound';
import { store } from '../lib/storage';
import { Fiche, Polaroid, Stamp } from './common';
import { type CloseFn, useOverlay } from './overlay';

const seenKey = (gameId: string) => `briefing:${gameId}`;

/** Ordre de mission : les règles du jeu, personnalisées pour l'agent. */
function MissionOrder({ close }: { close: CloseFn<'guide' | 'ok'> }) {
  const s = useGame();
  const [signed, setSigned] = useState(false);
  const me = s.me;
  const g = s.game;
  if (!me || !g) return null;
  const cost = (tool: string) => toolCost(tool, s.tools);

  const steps: [string, string][] = [
    ['Ta couverture', `Sur ce réseau, tu es ${me.alias}. Ton vrai nom, ${me.realName}, figure dans la liste des suspects comme celui de tout le monde. Personne ne doit pouvoir relier les deux.`],
    ['Ton objectif', `Découvrir qui se cache derrière chaque alias. Une bonne accusation rapporte ${RULES.unmaskPoints} points et ${RULES.unmaskCredits} ₵, plus les primes posées sur sa tête.`],
    ['Tes secrets', 'Tes 5 réponses au questionnaire sont tes fragments. Les autres peuvent les voler avec un SCAN. Écris naturellement, mais surveille ce que tu laisses échapper.'],
    [
      'Tes outils',
      `PING ${cost('PING')} ₵, SCAN ${cost('SCAN')} ₵, TRACE ${cost('TRACE')} ₵, PRIME dès ${s.bountyMin} ₵. STYLO est gratuit. Tu gagnes des crédits chaque jour (+${RULES.dailyCredits} ₵) et en écrivant (+${RULES.messageCredits} ₵ par message, ${RULES.messageCreditsCap} ₵ par jour au plus).`,
    ],
    [
      'Ta défense',
      `Le pare-feu (${cost('FIREWALL')} ₵) bloque SCAN et TRACE pendant 12 h. Le honeypot (${cost('HONEYPOT')} ₵) donne un faux fragment au prochain qui te scanne et te révèle son alias.`,
    ],
    [
      'Accuser',
      `Une accusation toutes les ${accuseCooldownLabel(g)}. Si tu te trompes : -${RULES.wrongPoints} points, -${RULES.wrongCredits} ₵, et un de tes fragments fuite publiquement. Accuse quand tu es sûr.`,
    ],
    ['Survivre', `Chaque jour sans être démasqué rapporte ${RULES.surviveDayPoints} points, et tenir jusqu'à la fin ${RULES.surviveEndPoints} de plus. À la fin, tous les alias tombent.`],
  ];

  const sign = () => {
    setSigned(true);
    setTimeout(() => close('ok'), 650);
  };

  return (
    <div className="full">
      <div className="appbar">
        <div className="appbar-title">
          <span className="grow">
            <span className="eyebrow">Transmission chiffrée · QG</span>
            <span className="display ellipsis" style={{ display: 'block' }}>
              Ordre de mission
            </span>
          </span>
        </div>
        <button className="icon-btn" aria-label="Fermer" onClick={() => close('ok')}>
          <X size={22} />
        </button>
      </div>
      <div className="scroll">
        <div className="mission">
          <Fiche tab={`Partie ${g.code}`}>
            <div className="row gap-14" style={{ alignItems: 'flex-start' }}>
              <Polaroid seed={me.fingerprint} size={58} taped />
              <div className="col grow" style={{ gap: 3 }}>
                <span className="caps muted">Agent</span>
                <span className="display ellipsis" style={{ fontSize: 26 }}>
                  {me.alias}
                </span>
                <span className="small muted">
                  « {g.name} » · {durationLabel(g)}
                </span>
                <div style={{ marginTop: 6 }}>
                  <Stamp rot={-4}>Top secret</Stamp>
                </div>
              </div>
            </div>
          </Fiche>
          {g.status === 'lobby' && (
            <p className="memo small" style={{ margin: 0 }}>
              La partie n'a pas encore commencé : le Maître du Jeu l'ouvrira quand tout le monde sera là. Profites-en pour
              lire le guide.
            </p>
          )}
          <div>
            {steps.map(([title, text], i) => (
              <div key={title} className="mission-step">
                <span className="num">{i + 1}</span>
                <span className="title">{title}</span>
                <span className="small" style={{ lineHeight: 1.55 }}>
                  {text}
                </span>
              </div>
            ))}
          </div>
          <p className="faint tiny" style={{ margin: 0 }}>
            Tes messages sont chiffrés sur ton téléphone : même le serveur ne peut pas les lire. Le Maître du Jeu arbitre,
            il ne joue pas.
          </p>
          <div className="col gap-8">
            <button className="btn btn-paper btn-block" disabled={signed} onClick={sign}>
              {signed ? 'Bonne chance, agent' : "Compris, j'entre dans le réseau"}
            </button>
            <button className="btn btn-line btn-block" onClick={() => close('guide')}>
              <BookOpen size={16} /> Lire le guide complet
            </button>
          </div>
          {signed && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <Stamp rot={-9} slam style={{ fontSize: 14, padding: '6px 12px' }}>
                Lu et approuvé
              </Stamp>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Ouvre l'ordre de mission ; renvoie vers le guide si le joueur le demande. */
export function useMissionOrder(): () => Promise<void> {
  const overlay = useOverlay();
  const navigate = useNavigate();
  return useCallback(async () => {
    const choice = await overlay.open<'guide' | 'ok'>('full', (close) => <MissionOrder close={close} />);
    if (game.game?.id) store.set(seenKey(game.game.id), '1');
    if (choice === 'guide') navigate('/guide');
  }, [overlay, navigate]);
}

/** Notification qui arrive à l'entrée dans une partie, tant que l'ordre de mission n'a pas été lu. */
export function BriefingBanner() {
  const s = useGame();
  const openOrder = useMissionOrder();
  const gameId = s.game?.id;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!gameId || store.get(seenKey(gameId))) return;
    const id = setTimeout(() => {
      setVisible(true);
      sound.play('telex');
      try {
        navigator.vibrate?.([60, 40, 60]);
      } catch {
        /* vibration indisponible */
      }
    }, 900);
    return () => clearTimeout(id);
  }, [gameId]);

  if (!visible || !gameId) return null;

  return (
    <button
      className="notif-banner"
      role="alert"
      onClick={() => {
        setVisible(false);
        void openOrder();
      }}
    >
      <span className="notif-icon">
        <Lock size={18} />
      </span>
      <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="caps red" style={{ fontSize: 10 }}>
          Transmission chiffrée · QG
        </span>
        <span className="display" style={{ fontSize: 17 }}>
          Ton ordre de mission est arrivé
        </span>
        <span className="faint tiny">Les règles du jeu · touche pour ouvrir</span>
      </span>
      <ChevronRight size={20} style={{ flex: 'none', color: 'var(--muted)' }} />
    </button>
  );
}
