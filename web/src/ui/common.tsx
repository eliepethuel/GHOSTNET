import { ArrowLeft, EyeOff, UserX } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { aliasColor, withAlpha } from '../lib/format';
import { NEON } from '../lib/theme';

export function Panel(props: {
  children: ReactNode;
  border?: string;
  padding?: number | string;
  className?: string;
  style?: CSSProperties;
}) {
  const { children, border, padding, className, style } = props;
  return (
    <div
      className={`panel ${className ?? ''}`}
      style={{ ...(border ? { borderColor: border } : {}), ...(padding !== undefined ? { padding } : {}), ...style }}
    >
      {children}
    </div>
  );
}

export const SectionLabel = ({ children }: { children: string }) => (
  <div className="section-label">{`// ${children}`}</div>
);

export function AliasAvatar({ alias, exposed = false, size = 40 }: { alias: string; exposed?: boolean; size?: number }) {
  const c = exposed ? NEON.red : aliasColor(alias);
  const Icon = exposed ? UserX : EyeOff;
  return (
    <span
      className="avatar"
      aria-hidden
      style={{ width: size, height: size, borderRadius: size * 0.22, borderColor: c, background: withAlpha(c, 0.12), color: c }}
    >
      <Icon size={size * 0.5} />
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

export function AppBar({ title, back, actions }: { title: ReactNode; back?: string; actions?: ReactNode }) {
  const goBack = useBack(back ?? '/');
  return (
    <header className="appbar">
      {back !== undefined && (
        <button className="icon-btn" onClick={goBack} aria-label="Retour">
          <ArrowLeft size={22} />
        </button>
      )}
      <div className="appbar-title">{title}</div>
      {actions}
    </header>
  );
}
