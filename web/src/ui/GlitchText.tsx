import { useEffect, useState } from 'react';

const CHARS = '!<>-_\\/[]{}=+*^?#01';

/** Titre qui « glitche » de temps en temps. */
export function GlitchText({ text, size = 34 }: { text: string; size?: number }) {
  const [state, setState] = useState({ shown: text, dx: 0 });

  useEffect(() => {
    setState({ shown: text, dx: 0 });
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => {
      const glitch = Math.random() < 0.12;
      setState((prev) => {
        if (!glitch) return prev.dx === 0 && prev.shown === text ? prev : { shown: text, dx: 0 };
        const shown = [...text]
          .map((c) => (Math.random() < 0.25 ? CHARS[Math.floor(Math.random() * CHARS.length)] : c))
          .join('');
        return { shown, dx: Math.random() * 6 - 3 };
      });
    }, 90);
    return () => clearInterval(id);
  }, [text]);

  const { shown, dx } = state;
  return (
    <span className="glitch" style={{ fontSize: size }} aria-label={text}>
      {dx !== 0 && (
        <>
          <span className="glitch-layer glitch-red" style={{ transform: `translateX(${-dx}px)` }} aria-hidden>
            {shown}
          </span>
          <span className="glitch-layer glitch-cyan" style={{ transform: `translateX(${dx}px)` }} aria-hidden>
            {shown}
          </span>
        </>
      )}
      <span className="glitch-main" aria-hidden>
        {shown}
      </span>
    </span>
  );
}
