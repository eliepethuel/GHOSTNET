import { useEffect, useMemo, useRef, useState } from 'react';

import { store } from '../lib/storage';
import { ScrambleText } from '../ui/ScrambleText';
import { Polaroid, Stamp } from '../ui/common';

/*
 * Introduction au lancement :
 *   1. un terminal ouvre la liaison chiffrée,
 *   2. neuf photos d'identité tombent sur la table et changent de visage,
 *      puis toutes sont grillées sauf une,
 *   3. le titre se déchiffre, le tampon s'abat, la devise se découvre sous le caviardage.
 * Version longue la première fois, courte ensuite. Un toucher passe l'introduction.
 */

type Phase = 'boot' | 'deal' | 'title' | 'hold' | 'leave';

const LINES = ['> GHOSTNET · liaison sécurisée', '> échange de clés X25519 … ok', '> canal chiffré de bout en bout : ouvert'];
const CARDS = 9;
const SURVIVOR = 4;

const reduceMotion = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
const randomSeed = () => Math.floor(Math.random() * 0xffffffff).toString(16).toUpperCase();

function useTyped(lines: string[], active: boolean, speed = 20): string {
  const full = lines.join('\n');
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((v) => (v >= full.length ? v : v + 1)), speed);
    return () => clearInterval(id);
  }, [active, full.length, speed]);
  return full.slice(0, n);
}

export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [mode] = useState<'full' | 'short' | 'still'>(() => (reduceMotion() ? 'still' : store.get('intro.seen') ? 'short' : 'full'));
  const [phase, setPhase] = useState<Phase>(mode === 'full' ? 'boot' : mode === 'short' ? 'title' : 'hold');
  const [wantLeave, setWantLeave] = useState(false);
  const [seeds, setSeeds] = useState(() => Array.from({ length: CARDS }, randomSeed));
  const [burned, setBurned] = useState<number[]>(mode === 'full' ? [] : Array.from({ length: CARDS }, (_, i) => i).filter((i) => i !== SURVIVOR));
  const doneRef = useRef(false);
  const tilts = useMemo(() => Array.from({ length: CARDS }, () => (Math.random() - 0.5) * 14), []);
  const typed = useTyped(LINES, phase === 'boot');

  // Chronologie.
  useEffect(() => {
    store.set('intro.seen', '1');
    const t: ReturnType<typeof setTimeout>[] = [];
    if (mode === 'full') {
      t.push(setTimeout(() => setPhase('deal'), 1250));
      t.push(setTimeout(() => setPhase('title'), 2850));
      t.push(setTimeout(() => setPhase('hold'), 4000));
      t.push(setTimeout(() => setWantLeave(true), 4900));
    } else if (mode === 'short') {
      t.push(setTimeout(() => setPhase('hold'), 1100));
      t.push(setTimeout(() => setWantLeave(true), 1800));
    } else {
      t.push(setTimeout(() => setWantLeave(true), 700));
    }
    return () => t.forEach(clearTimeout);
  }, [mode]);

  // Les visages changent pendant la distribution, puis les cartes sont grillées une à une.
  useEffect(() => {
    if (phase !== 'deal') return;
    const shuffle = setInterval(() => setSeeds((s) => s.map((v, i) => (i === SURVIVOR && Math.random() < 0.5 ? v : randomSeed()))), 110);
    const stop = setTimeout(() => clearInterval(shuffle), 900);
    const burns = Array.from({ length: CARDS }, (_, i) => i)
      .filter((i) => i !== SURVIVOR)
      .map((i, k) => setTimeout(() => setBurned((b) => [...b, i]), 950 + k * 70));
    return () => {
      clearInterval(shuffle);
      clearTimeout(stop);
      burns.forEach(clearTimeout);
    };
  }, [phase]);

  // On ne quitte l'introduction que quand l'app est prête (session restaurée).
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (!wantLeave || !ready || doneRef.current) return;
    doneRef.current = true;
    setPhase('leave');
    setTimeout(() => onDoneRef.current(), mode === 'still' ? 0 : 480);
  }, [wantLeave, ready, mode]);

  const skip = () => setWantLeave(true);
  const showTitle = phase === 'title' || phase === 'hold' || phase === 'leave';

  return (
    <div
      className={`intro phase-${phase}`}
      onClick={skip}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') && skip()}
      role="dialog"
      aria-label="Introduction de GHOSTNET"
      tabIndex={-1}
    >
      <button className="intro-skip" onClick={skip}>
        Passer
      </button>

      {phase === 'boot' && (
        <pre className="intro-term" aria-hidden>
          {typed}
          <span className="caret">▌</span>
        </pre>
      )}

      {phase !== 'boot' && (
        <div className="intro-grid" aria-hidden>
          {seeds.map((seed, i) => (
            <span key={i} className="intro-card" style={{ animationDelay: `${i * 70}ms`, ['--r' as string]: `${tilts[i].toFixed(1)}deg` }}>
              <Polaroid seed={seed} size={52} tilt={false} exposed={burned.includes(i)} />
            </span>
          ))}
        </div>
      )}

      {showTitle && (
        <div className="intro-title">
          <Stamp rot={-8} slam>
            Confidentiel
          </Stamp>
          <ScrambleText className="masthead" style={{ fontSize: 'clamp(50px, 15.5vw, 112px)', whiteSpace: 'nowrap' }} text="GHOSTNET" duration={850} />
          <span className="intro-rule" />
          <p className="intro-tag">
            Tout le monde est quelqu'un.
            <br />
            Personne n'est qui il dit.
          </p>
        </div>
      )}

      {phase === 'hold' && !ready && <div className="intro-wait caps">connexion au réseau…</div>}
    </div>
  );
}
