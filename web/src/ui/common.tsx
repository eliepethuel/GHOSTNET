import { ArrowLeft } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

import { stableUnit } from '../lib/format';
import { drawMask } from '../lib/mask';
import { sound } from '../lib/sound';
import { INK } from '../lib/theme';

/** Fiche cartonnée, avec un onglet de chemise optionnel. */
export function Fiche(props: {
  children: ReactNode;
  tab?: string;
  className?: string;
  style?: CSSProperties;
  border?: string;
}) {
  const { children, tab, className, style, border } = props;
  return (
    <div className={`fiche ${tab ? 'tabbed' : ''} ${className ?? ''}`} style={{ ...(border ? { borderColor: border } : {}), ...style }}>
      {tab && <span className="fiche-tab" style={border ? { borderColor: border } : undefined}>{tab}</span>}
      {children}
    </div>
  );
}

export const RuleTitle = ({ children }: { children: ReactNode }) => <div className="rule-title">{children}</div>;

/** Masque génératif d'un alias (graine = empreinte de sa clé publique). */
export function Mask({ seed, size, ink = INK.ink }: { seed: string; size: number; ink?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawMask(ref.current, seed, ink);
  }, [seed, ink]);
  return <canvas ref={ref} className="mask" width={64} height={64} style={{ width: size, height: size }} aria-hidden />;
}

/** Photo d'identité façon polaroïd ; barrée de rouge quand l'alias est grillé. */
export function Polaroid(props: { seed: string; size?: number; exposed?: boolean; taped?: boolean; tilt?: boolean }) {
  const { seed, size = 40, exposed = false, taped = false, tilt = true } = props;
  const angle = tilt ? (stableUnit(seed) - 0.5) * 8 : 0;
  const pad = Math.max(3, Math.round(size * 0.09));
  return (
    <span
      className={`polaroid ${taped ? 'taped' : ''} ${exposed ? 'burned' : ''}`}
      style={{ padding: `${pad}px ${pad}px ${Math.round(size * 0.24)}px`, transform: `rotate(${angle.toFixed(1)}deg)` }}
      aria-hidden
    >
      <Mask seed={seed} size={size} ink={exposed ? '#4a1810' : INK.ink} />
      {exposed && (
        <svg className="x" viewBox="0 0 10 10" preserveAspectRatio="none">
          <path d="M1 1 L9 9 M9 1 L1 9" stroke={INK.red} strokeWidth="0.9" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

export function Stamp(props: { children: ReactNode; rot?: number; variant?: 'red' | 'marker' | 'paper'; slam?: boolean; style?: CSSProperties }) {
  const { children, rot = -6, variant = 'red', slam = false, style } = props;
  // Le tampon qui s'abat fait « boum ».
  useEffect(() => {
    if (slam) sound.play('stamp');
  }, [slam]);
  return (
    <span
      className={`stamp ${variant === 'red' ? '' : variant} ${slam ? 'slam' : ''}`}
      style={{ ['--rot' as string]: `${rot}deg`, transform: `rotate(${rot}deg)`, ...style }}
    >
      {children}
    </span>
  );
}

export const Spinner = ({ size = 18 }: { size?: number }) => (
  <span className="spinner" style={{ width: size, height: size }} role="progressbar" aria-label="Chargement" />
);

export function Badge({ count, children }: { count: number; children: ReactNode }) {
  return (
    <span className="badge-wrap">
      {children}
      {count > 0 && <span className="badge">{count > 99 ? '99+' : count}</span>}
    </span>
  );
}

/** Retour arrière : page précédente de l'app si elle existe, sinon [fallback]. */
export function useBack(fallback: string): () => void {
  const navigate = useNavigate();
  return () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

export function AppBar(props: { title: ReactNode; eyebrow?: string; lead?: ReactNode; back?: string; actions?: ReactNode }) {
  const { title, eyebrow, lead, back, actions } = props;
  const goBack = useBack(back ?? '/');
  return (
    <header className="appbar">
      {back !== undefined && (
        <button className="icon-btn" onClick={goBack} aria-label="Retour">
          <ArrowLeft size={22} />
        </button>
      )}
      <div className="appbar-title">
        {lead}
        <span className="grow" style={{ minWidth: 0 }}>
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <span className="display ellipsis" style={{ display: 'block' }}>
            {title}
          </span>
        </span>
      </div>
      {actions}
    </header>
  );
}
