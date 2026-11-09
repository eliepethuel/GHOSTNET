import { type CSSProperties, useEffect, useState } from 'react';

import { sound as audio } from '../lib/sound';

const GLYPHS = '█▓▒░#%&@$*+=/<>';
const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const noise = (text: string, from: number) => {
  let out = text.slice(0, from);
  for (let i = from; i < text.length; i++) out += text[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  return out;
};

/** Texte qui se « déchiffre » sous les yeux : du bruit, puis les lettres une à une. */
export function ScrambleText(props: {
  text: string;
  className?: string;
  style?: CSSProperties;
  duration?: number;
  delay?: number;
  /** Joue le son de déchiffrement au début de l'animation. */
  sound?: boolean;
}) {
  const { text, className, style, duration = 700, delay = 0, sound = false } = props;
  const [shown, setShown] = useState(() => (reduceMotion() ? text : '█'.repeat(text.length)));

  useEffect(() => {
    if (reduceMotion()) {
      setShown(text);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const blip = sound ? setTimeout(() => audio.play('decrypt'), delay) : undefined;
    const tick = (t: number) => {
      if (t < start) {
        setShown('█'.repeat(text.length));
      } else {
        const p = Math.min(1, (t - start) / duration);
        setShown(p >= 1 ? text : noise(text, Math.floor(p * text.length)));
        if (p >= 1) return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // requestAnimationFrame est suspendu dans un onglet en arrière-plan : le texte final s'affiche quand même.
    const fallback = setTimeout(() => {
      cancelAnimationFrame(raf);
      setShown(text);
    }, delay + duration + 150);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
      clearTimeout(blip);
    };
  }, [text, duration, delay, sound]);

  return (
    <span className={className} style={style} aria-label={text}>
      <span aria-hidden>{shown}</span>
    </span>
  );
}
