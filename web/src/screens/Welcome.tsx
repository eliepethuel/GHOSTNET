import { LogIn, Server, ShieldUser } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ServerConfig } from '../lib/storage';
import { GlitchText } from '../ui/GlitchText';
import { Panel } from '../ui/common';
import { useToast } from '../ui/toast';

export function WelcomeScreen() {
  const navigate = useNavigate();
  const toast = useToast();
  const [server, setServer] = useState(() => ServerConfig.load());

  const go = (path: string) => {
    const url = server.trim();
    if (!url.startsWith('http')) {
      toast('Adresse du serveur invalide (http:// ou https://)', { error: true });
      return;
    }
    ServerConfig.save(url);
    navigate(path);
  };

  return (
    <div className="screen">
      <div className="scroll">
        <div className="pad-lg col gap-12" style={{ maxWidth: 520, margin: '0 auto' }}>
          <div style={{ height: 40 }} />
          <div className="center">
            <GlitchText text="GHOSTNET" size={40} />
          </div>
          <p className="muted center" style={{ margin: 0, lineHeight: 1.5 }}>
            Tout le monde est quelqu'un.
            <br />
            Personne n'est qui il dit.
          </p>
          <div style={{ height: 36 }} />
          <label className="field">
            <span className="field-label">Serveur</span>
            <span className="input-icon">
              <Server size={18} />
              <input
                className="input"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={server}
                onChange={(e) => setServer(e.target.value)}
              />
            </span>
          </label>
          <div style={{ height: 12 }} />
          <button className="btn btn-filled btn-block" onClick={() => go('/join')}>
            <LogIn size={18} /> REJOINDRE UNE PARTIE
          </button>
          <button className="btn btn-outlined btn-block" onClick={() => go('/create')}>
            <ShieldUser size={18} /> CRÉER UNE PARTIE (MJ)
          </button>
          <button className="btn btn-text muted" onClick={() => navigate('/admin')}>
            Reprendre ma partie de MJ
          </button>
          <div style={{ height: 20 }} />
          <Panel>
            <div className="green small tall pre">
              {'> Tes messages et fichiers sont chiffrés sur ton appareil.\n' +
                '> Le serveur ne voit que du bruit.\n' +
                "> Démasque les autres avant qu'ils ne te démasquent."}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
