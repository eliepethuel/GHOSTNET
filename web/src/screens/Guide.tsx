import { ArrowLeft, ArrowRight } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { stableUnit } from '../lib/format';
import { RULES } from '../lib/rules';
import { store } from '../lib/storage';
import { INK } from '../lib/theme';
import { Redacted } from '../ui/Redacted';
import { TraceClock } from '../ui/TraceClock';
import { AppBar, Fiche, Polaroid, Stamp, useBack } from '../ui/common';

/* ------------------------------------------------------------ illustrations --- */

const SUSPECTS = ['Awa', 'Koffi', 'Mariam', 'Yao'];
const ALIASES: [string, string][] = [
  ['PHANTOM_NOMAD', '5011-051F'],
  ['viper_C0C7', '1E07-9CCC'],
  ['ZERO_VECTOR', 'CD10-CFC6'],
  ['shadow_9462', 'D3CA-B5A4'],
];

const tag = (name: string, extra = '') => (
  <span key={name} className={`name-tag ${extra}`} style={{ transform: `rotate(${((stableUnit(name) - 0.5) * 6).toFixed(1)}deg)` }}>
    {name}
  </span>
);

function IllPrinciple() {
  return (
    <div className="col gap-18" style={{ alignItems: 'center' }}>
      <div className="row gap-14 wrap" style={{ justifyContent: 'center' }}>
        {ALIASES.map(([alias, fp]) => (
          <span key={alias} className="col gap-6" style={{ alignItems: 'center' }}>
            <Polaroid seed={fp} size={44} />
            <span className="display tiny">{alias}</span>
          </span>
        ))}
      </div>
      <span className="caps faint">qui est qui ?</span>
      <div className="tags" style={{ justifyContent: 'center' }}>
        {SUSPECTS.map((n) => tag(n))}
      </div>
    </div>
  );
}

function IllIdentity() {
  const [revealed, setRevealed] = useState(false);
  return (
    <Fiche tab="Ta fiche" style={{ width: '100%', maxWidth: 360 }}>
      <div className="row gap-12" style={{ marginBottom: 10 }}>
        <Polaroid seed="D3CA-B5A4" size={44} />
        <span className="col">
          <span className="display" style={{ fontSize: 20 }}>
            shadow_9462
          </span>
          <span className="small muted">Identité secrète : toi</span>
        </span>
      </div>
      {[
        ['Couleur préférée', 'vert'],
        ['Plat préféré', 'alloco'],
        ['Objet fétiche', 'lunettes'],
      ].map(([label, value], i) => (
        <div key={label} className="frag-line" style={{ padding: '3px 0' }}>
          <span className="lbl">{label}</span>
          <span className="dots" />
          <span className="val">{i === 0 || revealed ? <mark className="found">{value}</mark> : <Redacted value={null} seed={label} />}</span>
        </div>
      ))}
      <button className="btn btn-text" style={{ marginTop: 6 }} onClick={() => setRevealed((r) => !r)}>
        {revealed ? 'Recaviarder' : 'Simuler un SCAN réussi'}
      </button>
    </Fiche>
  );
}

function IllNetwork() {
  return (
    <div className="col gap-10" style={{ width: '100%', maxWidth: 380 }}>
      <div className="bubble" style={{ maxWidth: '88%' }}>
        <div className="bubble-head">
          <Polaroid seed="5011-051F" size={16} tilt={false} />
          <span className="bubble-sender">PHANTOM_NOMAD</span>
        </div>
        <div className="bubble-text">Quelqu'un a vu qui est arrivé en retard ce matin ?</div>
      </div>
      <div className="bubble mine" style={{ maxWidth: '80%' }}>
        <div className="bubble-text">Alliance ? Écris-moi en privé.</div>
      </div>
      <pre className="cipher-view" style={{ fontSize: 10 }}>
        {'"ciphertext": "R+P1m9X9NCEyyjBlkt5N1/hXds4GTsk3…"\n"key": { "wrapped": "aYtqNd8h6bYwx…" }'}
      </pre>
      <span className="caps faint center" style={{ fontSize: 10 }}>
        ce que voit le serveur
      </span>
    </div>
  );
}

const sampleSlots = (() => {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  return [7.5, 7.75, 12.75, 13, 13.25, 13.5, 19, 19.25, 22.5].map((h) => base.getTime() / 1000 + h * 3600);
})();

function IllInvestigate() {
  return (
    <div className="row gap-18 wrap" style={{ justifyContent: 'center' }}>
      <div className="col gap-6" style={{ minWidth: 180 }}>
        {(['PING', 'SCAN', 'TRACE'] as const).map((t) => (
          <div key={t} className="tool-btn" style={{ cursor: 'default' }}>
            <span className="name">{t}</span>
            <span className="grow" />
            <span className="cost">{RULES.tools[t]} ₵</span>
          </div>
        ))}
        <div className="tool-btn" style={{ cursor: 'default' }}>
          <span className="name">STYLO</span>
          <span className="grow" />
          <span className="cost">gratuit</span>
        </div>
      </div>
      <TraceClock slots={sampleSlots} size={150} />
    </div>
  );
}

function IllNotebook() {
  return (
    <div className="board" style={{ width: '100%', maxWidth: 360 }}>
      <svg className="strings" viewBox="0 0 300 130" preserveAspectRatio="none" aria-hidden>
        <path d="M78,30 Q160,120 222,32" fill="none" stroke="#c4271c" strokeWidth="2.2" />
        <path d="M78,96 Q160,140 222,98" fill="none" stroke={INK.paperDim} strokeWidth="1.6" strokeDasharray="5 4" />
        <circle cx="78" cy="30" r="4" fill="#e0402f" />
        <circle cx="222" cy="32" r="4" fill="#e0402f" />
        <circle cx="78" cy="96" r="4" fill={INK.paperDim} />
        <circle cx="222" cy="98" r="4" fill={INK.paperDim} />
      </svg>
      <div className="board-cols">
        <div className="board-col">
          <span className="pin">
            <Polaroid seed="5011-051F" size={30} />
            <span className="lbl">PHANTOM_ NOMAD</span>
          </span>
          <span className="pin">
            <Polaroid seed="CD10-CFC6" size={30} exposed />
            <span className="lbl" style={{ color: INK.red }}>
              ZERO_ VECTOR
            </span>
          </span>
        </div>
        <div className="board-col names">
          {tag('Kouadio')}
          {tag('Yao', 'burned')}
        </div>
      </div>
    </div>
  );
}

function IllDefense() {
  return (
    <div className="col gap-14" style={{ alignItems: 'center' }}>
      <div className="row gap-14 wrap" style={{ justifyContent: 'center' }}>
        <Stamp rot={-5} variant="paper" style={{ fontSize: 13, padding: '6px 10px' }}>
          Pare-feu actif · 12 h
        </Stamp>
        <Stamp rot={4} variant="marker" style={{ fontSize: 13, padding: '6px 10px' }}>
          Honeypot posé
        </Stamp>
      </div>
      <div className="small muted center" style={{ maxWidth: 300 }}>
        « Ton honeypot a piégé viper_C0C7 : c'est lui qui t'a scanné. »
      </div>
    </div>
  );
}

function IllAccuse() {
  return (
    <div className="row gap-18" style={{ alignItems: 'center' }}>
      <Polaroid seed="CD10-CFC6" size={64} exposed taped />
      <div className="col gap-10">
        <Stamp rot={-8} slam style={{ fontSize: 16, padding: '6px 14px' }}>
          Grillé
        </Stamp>
        <Stamp rot={4} variant="marker">
          Prime 40 ₵ empochée
        </Stamp>
      </div>
    </div>
  );
}

function IllPoints() {
  const rows: [string, string][] = [
    ['Démasquer un alias', `+${RULES.unmaskPoints}`],
    ['Chaque jour sans être grillé', `+${RULES.surviveDayPoints}`],
    ["Tenir jusqu'à la fin", `+${RULES.surviveEndPoints}`],
    ['Être démasqué', `-${RULES.exposedPoints}`],
    ['Fausse accusation', `-${RULES.wrongPoints}`],
  ];
  return (
    <table className="points-table" style={{ maxWidth: 360 }}>
      <tbody>
        {rows.map(([label, pts]) => (
          <tr key={label}>
            <td>{label}</td>
            <td style={{ color: pts.startsWith('-') ? INK.red : INK.marker }}>{pts} pts</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function IllMJ() {
  return (
    <Fiche tab="Panneau du MJ" style={{ width: '100%', maxWidth: 340 }}>
      <div className="col gap-8">
        <span className="caps muted">Code de la partie</span>
        <span className="bold" style={{ fontSize: 30, letterSpacing: '0.3em' }}>
          2Z5JTC
        </span>
        <span className="small muted">Partage le lien d'invitation : tes amis arrivent directement sur le formulaire.</span>
      </div>
    </Fiche>
  );
}

/* --------------------------------------------------------------- chapitres --- */

interface Chapter {
  kicker: string;
  title: string;
  ill: ReactNode;
  body: ReactNode;
  keep: string;
}

const CHAPTERS: Chapter[] = [
  {
    kicker: 'Le principe',
    title: 'Un réseau, des masques',
    ill: <IllPrinciple />,
    body: (
      <>
        <p>
          En entrant dans la partie, chaque joueur reçoit un alias tiré au hasard. Tout le monde discute sous son alias,
          et la liste des vrais noms des participants est publique.
        </p>
        <p>
          Le jeu consiste à relier chaque alias au bon vrai nom avant que les autres ne découvrent le tien. Le Maître du
          Jeu crée la partie et arbitre ; il ne joue pas.
        </p>
      </>
    ),
    keep: 'Tout le monde est quelqu’un. Personne n’est qui il dit.',
  },
  {
    kicker: 'Ton identité',
    title: 'Tes secrets sont tes fragments',
    ill: <IllIdentity />,
    body: (
      <>
        <p>
          Les 5 réponses de ton questionnaire (couleur, plat, mois de naissance, place en salle, objet) deviennent tes
          fragments. Les autres agents peuvent les voler avec un SCAN, un par un.
        </p>
        <p>
          Réponds vrai, sinon le jeu ne marche plus. Ensuite, sur le réseau, tu peux bluffer : rien ne t'oblige à dire la
          vérité dans tes messages.
        </p>
      </>
    ),
    keep: "Ne donne jamais toi-même un indice qui ressemble à l'une de tes réponses.",
  },
  {
    kicker: 'Communiquer',
    title: 'Parler sans se trahir',
    ill: <IllNetwork />,
    body: (
      <>
        <p>
          Le salon #réseau est public. Les lignes privées servent aux alliances et aux confidences. Tout est chiffré sur
          ton téléphone : même le serveur ne lit rien. Fais un appui long sur un message pour voir ce qu'il reçoit.
        </p>
        <p>
          Écrire rapporte des crédits (+{RULES.messageCredits} ₵ par message, {RULES.messageCreditsCap} ₵ par jour au plus).
          Les photos envoyées sont nettoyées de leurs métadonnées.
        </p>
      </>
    ),
    keep: 'Ta façon d’écrire est un indice. Les autres peuvent l’analyser.',
  },
  {
    kicker: 'Enquêter',
    title: 'Les outils du hacker',
    ill: <IllInvestigate />,
    body: (
      <>
        <p>
          <b>PING</b> dit si un alias est en ligne. <b>SCAN</b> vole un de ses fragments. <b>TRACE</b> montre ses heures
          d'activité sur 48 h sous forme d'horloge. <b>STYLO</b>, gratuit, analyse son écriture : émojis, majuscules,
          accents, mots fétiches.
        </p>
        <p>Tu gagnes +{RULES.dailyCredits} ₵ chaque jour où tu te connectes. Dépense-les avec méthode.</p>
      </>
    ),
    keep: 'Croise les indices : un pic d’activité à 13 h et trois messages sur le garba, ça réduit la liste.',
  },
  {
    kicker: 'Le carnet',
    title: 'Le tableau d’enquête',
    ill: <IllNotebook />,
    body: (
      <>
        <p>
          Dans l'onglet Carnet, touche un alias puis le nom que tu soupçonnes : un fil rouge les relie. Les fils clairs
          montrent les identités déjà confirmées.
        </p>
        <p>Chaque dossier regroupe les fragments volés et tes notes. Tout reste sur ton appareil, personne ne les voit.</p>
      </>
    ),
    keep: 'Note tout de suite ce que tu remarques : l’heure, le mot, la faute d’orthographe.',
  },
  {
    kicker: 'Se défendre',
    title: 'Pare-feu et honeypot',
    ill: <IllDefense />,
    body: (
      <>
        <p>
          Le <b>pare-feu</b> ({RULES.tools.FIREWALL} ₵) bloque les SCAN et TRACE lancés contre toi pendant 12 h. Le
          <b> honeypot</b> ({RULES.tools.HONEYPOT} ₵) renvoie un faux fragment au prochain qui te scanne, et te révèle qui
          c'est.
        </p>
        <p>Tu reçois une alerte quand quelqu'un te scanne ou trace ton activité.</p>
      </>
    ),
    keep: 'Varie tes horaires et ton style d’écriture : c’est ta meilleure protection.',
  },
  {
    kicker: 'Passer à l’action',
    title: 'Accuser et mettre à prix',
    ill: <IllAccuse />,
    body: (
      <>
        <p>
          Quand tu es sûr, ouvre le dossier d'un alias et accuse-le en choisissant un vrai nom. Juste : +{RULES.unmaskPoints}{' '}
          points, +{RULES.unmaskCredits} ₵ et toutes les primes. Faux : -{RULES.wrongPoints} points, -{RULES.wrongCredits} ₵,
          et un de tes fragments fuite publiquement. Une seule accusation toutes les {RULES.accuseCooldownHours} h.
        </p>
        <p>
          Tu peux aussi mettre un alias à prix (dès {RULES.bountyMin} ₵), anonymement : ça pousse les autres à le chasser à
          ta place. Les primes non réclamées sont remboursées à la fin.
        </p>
      </>
    ),
    keep: 'Une fausse accusation te coûte un fragment : n’accuse pas au hasard.',
  },
  {
    kicker: 'Gagner',
    title: 'Les points et la fin',
    ill: <IllPoints />,
    body: (
      <p>
        La partie dure le nombre de jours choisi par le MJ, ou s'arrête quand il ne reste qu'un alias intact. Alors tous
        les alias tombent : la révélation finale montre qui était qui, les titres (meilleur détective, fantôme…) et qui
        parlait à qui.
      </p>
    ),
    keep: 'Survivre rapporte autant que chasser. Les deux à la fois, c’est la victoire.',
  },
  {
    kicker: 'Organiser une partie',
    title: 'Le rôle du Maître du Jeu',
    ill: <IllMJ />,
    body: (
      <p>
        Le MJ crée la partie, partage le code ou le lien d'invitation, puis la lance quand tout le monde a rejoint (2
        joueurs minimum). Pendant la partie, il publie des missions, récompense les joueurs, exclut si besoin, et peut
        terminer la partie à tout moment. Il voit les vraies identités : c'est pour ça qu'il ne joue pas.
      </p>
    ),
    keep: 'Une mission par jour garde le réseau vivant : « envoyez une photo de votre trousse ».',
  },
];

/* ------------------------------------------------------------------- écran --- */

export function GuideScreen() {
  const [params] = useSearchParams();
  const goBack = useBack('/');
  const start = Math.min(CHAPTERS.length - 1, Math.max(0, Number(params.get('ch') ?? 1) - 1 || 0));
  const [idx, setIdx] = useState(start);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const scrollRef = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);

  const go = (to: number) => {
    if (to < 0 || to >= CHAPTERS.length) return;
    setDir(to > idx ? 'next' : 'back');
    setIdx(to);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  // Lien vers un chapitre précis (#/guide?ch=4) alors que le guide est déjà ouvert.
  useEffect(() => {
    setIdx(start);
  }, [start]);

  useEffect(() => {
    if (idx === CHAPTERS.length - 1) store.set('guide.done', '1');
  }, [idx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(idx + 1);
      if (e.key === 'ArrowLeft') go(idx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ch = CHAPTERS[idx];
  const last = idx === CHAPTERS.length - 1;

  return (
    <div className="screen">
      <AppBar title="Guide de l’agent" eyebrow={`Chapitre ${idx + 1} sur ${CHAPTERS.length}`} back="/" />
      <nav className="guide-progress" aria-label="Chapitres">
        {CHAPTERS.map((c, i) => (
          <button
            key={c.kicker}
            aria-label={`Chapitre ${i + 1} : ${c.title}`}
            aria-current={i === idx ? 'step' : undefined}
            className={i < idx ? 'done' : ''}
            onClick={() => go(i)}
          >
            <span />
          </button>
        ))}
      </nav>
      <div
        className="scroll"
        ref={scrollRef}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 60) go(dx < 0 ? idx + 1 : idx - 1);
        }}
      >
        <article key={idx} className={`guide-page ${dir === 'back' ? 'back' : ''}`}>
          <span className="caps red">{ch.kicker}</span>
          <h2>{ch.title}</h2>
          <div className="guide-ill">{ch.ill}</div>
          {ch.body}
          <p className="guide-keep small">
            <span className="caps marker-text" style={{ display: 'block', fontSize: 10, marginBottom: 2 }}>
              À retenir
            </span>
            {ch.keep}
          </p>
        </article>
      </div>
      <div className="guide-nav">
        <button className="btn btn-line" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Chapitre précédent">
          <ArrowLeft size={18} />
        </button>
        <span className="grow center caps faint">{ch.kicker}</span>
        {last ? (
          <button className="btn btn-paper" onClick={goBack}>
            Terminer
          </button>
        ) : (
          <button className="btn btn-paper" onClick={() => go(idx + 1)}>
            Suivant <ArrowRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
