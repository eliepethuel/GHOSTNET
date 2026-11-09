import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ServerConfig } from '../lib/storage';
import { ScrambleText } from '../ui/ScrambleText';
import { Fiche, Stamp } from '../ui/common';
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
        <div className="pad col gap-12" style={{ maxWidth: 520, margin: '0 auto', paddingTop: 44 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="caps muted">Réseau scolaire · accès restreint</span>
            <Stamp rot={9}>Confidentiel</Stamp>
          </div>
          <ScrambleText className="masthead" style={{ fontSize: 'clamp(56px, 16vw, 84px)' }} text="GHOSTNET" delay={200} />
          <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
            Tout le monde est quelqu'un.
            <br />
            Personne n'est qui il dit.
          </p>
          <div style={{ height: 18 }} />
          <label className="field">
            <span className="field-label">Adresse du serveur</span>
            <input
              className="input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
          </label>
          <div style={{ height: 6 }} />
          <button className="btn btn-paper btn-block" onClick={() => go('/join')}>
            Rejoindre une partie
          </button>
          <button className="btn btn-line btn-block" onClick={() => go('/create')}>
            Créer une partie (MJ)
          </button>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <button className="btn btn-text" onClick={() => navigate('/admin')}>
              Reprendre ma partie de MJ
            </button>
            <button className="btn btn-text" onClick={() => navigate('/import')}>
              Importer mon identité
            </button>
          </div>
          <Fiche tab="Note de service" style={{ marginTop: 10 }}>
            <div className="memo small tall pre">
              {'Tes messages et fichiers sont chiffrés sur ton appareil.\n' +
                'Le serveur ne voit que du bruit.\n' +
                "Démasque les autres avant qu'ils ne te démasquent."}
            </div>
          </Fiche>
        </div>
      </div>
    </div>
  );
}
