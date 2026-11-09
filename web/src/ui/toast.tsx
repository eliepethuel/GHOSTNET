import { type ReactNode, createContext, useCallback, useContext, useState } from 'react';

import { ApiError } from '../lib/api';
import { sound } from '../lib/sound';

interface ToastOptions {
  error?: boolean;
  color?: string;
  duration?: number;
}

type ShowToast = (text: string, opts?: ToastOptions) => void;

interface ToastItem {
  id: number;
  text: string;
  color: string;
}

const ToastContext = createContext<ShowToast>(() => {});
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback<ShowToast>(
    (text, opts = {}) => {
      const id = ++seq;
      const color = opts.color ?? (opts.error ? 'var(--red)' : 'var(--paper)');
      setToasts((t) => [...t.slice(-2), { id, text, color }]);
      setTimeout(() => dismiss(id), opts.duration ?? (opts.error ? 4000 : 3000));
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" style={{ color: t.color }} onClick={() => dismiss(t.id)}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = (): ShowToast => useContext(ToastContext);

/** Exécute une action et affiche l'erreur éventuelle. Renvoie undefined en cas d'échec. */
export function useGuard() {
  const toast = useToast();
  return useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await action();
      } catch (e) {
        sound.play('denied');
        if (e instanceof ApiError) toast(e.message, { error: true });
        else toast(`Erreur : ${e instanceof Error ? e.message : String(e)}`, { error: true });
        return undefined;
      }
    },
    [toast],
  );
}
