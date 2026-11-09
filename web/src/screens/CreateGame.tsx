import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { AdminService } from '../lib/service';
import { sound } from '../lib/sound';
import { ServerConfig } from '../lib/storage';
import { AppBar, Spinner } from '../ui/common';
import { useOverlay } from '../ui/overlay';
import { useGuard } from '../ui/toast';

export function CreateGameScreen() {
  const navigate = useNavigate();
  const overlay = useOverlay();
  const guard = useGuard();
  const [name, setName] = useState('Salle 204');
  const [days, setDays] = useState(3);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim() || busy) return;
    const existing = AdminService.load();
    if (existing) {
      const replace = await overlay.confirm({
        title: 'Remplacer ta partie de MJ ?',
        text: `Tu es déjà MJ de « ${existing.name} » (code ${existing.code}). Cet appareil ne garde qu'une partie de MJ.`,
        confirmLabel: 'Remplacer',
        danger: false,
      });
      if (!replace) return;
    }
    setBusy(true);
    const r = await guard(() => AdminService.create(ServerConfig.load(), name.trim(), days));
    setBusy(false);
    if (r) {
      sound.play('access');
      navigate('/admin', { replace: true });
    }
  };

  return (
    <div className="screen">
      <AppBar title="Nouvelle partie" eyebrow="Maître du Jeu" back="/welcome" />
      <div className="scroll">
        <form
          className="pad col gap-12"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <p className="memo" style={{ margin: '0 0 8px' }}>
            Tu seras le Maître du Jeu : tu arbitres, tu ne joues pas.
          </p>
          <label className="field">
            <span className="field-label">Nom de la partie</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </label>
          <label className="field" style={{ marginTop: 10 }}>
            <span className="field-label">
              Durée : {days} jour{days > 1 ? 's' : ''}
            </span>
            <input className="range" type="range" min={1} max={14} step={1} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </label>
          <button className="btn btn-paper btn-block" type="submit" disabled={busy || !name.trim()} style={{ marginTop: 12 }}>
            {busy ? <Spinner /> : 'Créer le réseau'}
          </button>
        </form>
      </div>
    </div>
  );
}
