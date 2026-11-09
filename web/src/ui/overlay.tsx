import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/*
 * Boîtes de dialogue et volets du bas, à la manière de showDialog / showModalBottomSheet :
 *   const choix = await overlay.open('sheet', (close) => <... onClick={() => close('x')} />);
 */

export type OverlayKind = 'dialog' | 'sheet' | 'full';
export type CloseFn<T> = (value?: T) => void;

interface Entry {
  id: number;
  kind: OverlayKind;
  render: (close: CloseFn<unknown>) => ReactNode;
  resolve: (value: unknown) => void;
}

interface OverlayApi {
  open<T>(kind: OverlayKind, render: (close: CloseFn<T>) => ReactNode): Promise<T | undefined>;
  confirm(o: { title: string; text: string; confirmLabel?: string; danger?: boolean }): Promise<boolean>;
  prompt(o: { title: string; label: string; initial?: string; placeholder?: string }): Promise<string | undefined>;
  alert(o: { title: ReactNode; content: ReactNode; titleColor?: string }): Promise<void>;
}

const OverlayContext = createContext<OverlayApi | null>(null);
let seq = 0;

export function useOverlay(): OverlayApi {
  const api = useContext(OverlayContext);
  if (!api) throw new Error('OverlayProvider manquant');
  return api;
}

export function Dialog(props: { title: ReactNode; titleColor?: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="dialog" role="dialog" aria-modal="true">
      <h2 className="dialog-title" style={props.titleColor ? { color: props.titleColor } : undefined}>
        {props.title}
      </h2>
      <div className="dialog-body">{props.children}</div>
      <div className="dialog-actions">{props.actions}</div>
    </div>
  );
}

export function Sheet({ children }: { children: ReactNode }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true">
      <div className="sheet-handle" />
      {children}
    </div>
  );
}

export function SheetItem(props: { icon: ReactNode; title: ReactNode; subtitle?: ReactNode; onClick: () => void }) {
  return (
    <button className="sheet-item" onClick={props.onClick}>
      {props.icon}
      <span className="col gap-4">
        <span>{props.title}</span>
        {props.subtitle && <span className="muted small">{props.subtitle}</span>}
      </span>
    </button>
  );
}

function PromptDialog(props: {
  title: string;
  label: string;
  initial: string;
  placeholder?: string;
  close: CloseFn<string>;
}) {
  const [value, setValue] = useState(props.initial);
  return (
    <Dialog
      title={props.title}
      actions={
        <>
          <button className="btn btn-text" onClick={() => props.close()}>
            Annuler
          </button>
          <button className="btn btn-filled" onClick={() => props.close(value.trim())}>
            OK
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{props.label}</span>
        <textarea
          className="input"
          rows={2}
          autoFocus
          value={value}
          placeholder={props.placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
    </Dialog>
  );
}

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const close = useCallback((entry: Entry, value?: unknown) => {
    entry.resolve(value);
    setEntries((list) => list.filter((e) => e !== entry));
  }, []);

  const open = useCallback(
    <T,>(kind: OverlayKind, render: (close: CloseFn<T>) => ReactNode) =>
      new Promise<T | undefined>((resolve) => {
        const entry: Entry = {
          id: ++seq,
          kind,
          render: render as (close: CloseFn<unknown>) => ReactNode,
          resolve: resolve as (value: unknown) => void,
        };
        setEntries((list) => [...list, entry]);
      }),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = entriesRef.current[entriesRef.current.length - 1];
      if (top) close(top);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  const api = useMemo<OverlayApi>(
    () => ({
      open,
      confirm: async ({ title, text, confirmLabel = 'CONFIRMER', danger = true }) =>
        (await open<boolean>('dialog', (done) => (
          <Dialog
            title={title}
            actions={
              <>
                <button className="btn btn-text" onClick={() => done(false)}>
                  Annuler
                </button>
                <button className={`btn ${danger ? 'btn-danger' : 'btn-filled'}`} onClick={() => done(true)}>
                  {confirmLabel}
                </button>
              </>
            }
          >
            <div>{text}</div>
          </Dialog>
        ))) === true,
      prompt: ({ title, label, initial = '', placeholder }) =>
        open<string>('dialog', (done) => (
          <PromptDialog title={title} label={label} initial={initial} placeholder={placeholder} close={done} />
        )),
      alert: async ({ title, content, titleColor }) => {
        await open<void>('dialog', (done) => (
          <Dialog
            title={title}
            titleColor={titleColor}
            actions={
              <button className="btn btn-text" autoFocus onClick={() => done()}>
                OK
              </button>
            }
          >
            {content}
          </Dialog>
        ));
      },
    }),
    [open],
  );

  return (
    <OverlayContext.Provider value={api}>
      {children}
      {entries.map((entry) => (
        <div
          key={entry.id}
          className={`overlay overlay-${entry.kind}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && entry.kind !== 'full') close(entry);
          }}
        >
          {entry.render((value) => close(entry, value))}
        </div>
      ))}
    </OverlayContext.Provider>
  );
}
