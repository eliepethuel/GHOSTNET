import { X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { store } from '../lib/storage';

/** « Note du QG » : aide contextuelle affichée à la première visite d'un onglet. */
export function Tip({ id, title, children, chapter }: { id: string; title: string; children: ReactNode; chapter?: number }) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => Boolean(store.get(`tip:${id}`)));
  if (hidden) return null;
  const dismiss = () => {
    store.set(`tip:${id}`, '1');
    setHidden(true);
  };
  return (
    <div className="tip" role="note">
      <div className="tip-head">
        <span className="caps marker-text" style={{ fontSize: 10 }}>
          Note du QG
        </span>
        <button className="icon-btn small" aria-label="Fermer la note" onClick={dismiss}>
          <X size={16} />
        </button>
      </div>
      <span className="display" style={{ fontSize: 17 }}>
        {title}
      </span>
      <p>{children}</p>
      <div className="row gap-8">
        <button className="btn btn-text" onClick={dismiss}>
          Compris
        </button>
        <button className="btn btn-text" onClick={() => navigate(chapter ? `/guide?ch=${chapter}` : '/guide')}>
          Voir le guide
        </button>
      </div>
    </div>
  );
}
