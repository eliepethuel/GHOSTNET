import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { ApiError } from '../lib/api';
import { useGame } from '../lib/service';
import { ServerConfig } from '../lib/storage';
import { type PortableSession, openSession, rebaseServer } from '../lib/transfer';
import { AppBar, Fiche, Spinner } from '../ui/common';

/** Reprend une identité scellée sur un autre appareil (QR code ou code collé). */
export function ImportScreen() {
  const s = useGame();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get('d') ?? '');
  const [pass, setPass] = useState('');
  const [session, setSession] = useState<PortableSession | null>(null);
  const [server, setServer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (s.loggedIn) {
    return (
      <div className="screen">
        <AppBar title="Importer une identité" back="/home" />
        <div className="pad col gap-12">
          <Fiche tab="Impossible">
            <p className="memo" style={{ margin: 0 }}>
              Cet appareil a déjà une identité dans une partie. Pour en importer une autre, efface d'abord la tienne
              depuis l'onglet MOI.
            </p>
          </Fiche>
          <button className="btn btn-paper btn-block" onClick={() => navigate('/home', { replace: true })}>
            Retour à ma partie
          </button>
        </div>
      </div>
    );
  }

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      const opened = await openSession(code, pass);
      setSession(opened);
      setServer(rebaseServer(opened.base, location.hostname));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const enter = async () => {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      await s.importSession({ ...session, base: server.trim() });
      ServerConfig.save(server.trim());
      navigate('/home', { replace: true });
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? 'Le serveur ne reconnaît pas cette identité (partie supprimée ou joueur exclu).'
          : e instanceof Error
            ? e.message
            : String(e),
      );
    }
    setBusy(false);
  };

  return (
    <div className="screen">
      <AppBar title="Importer une identité" eyebrow="Transfert sécurisé" back="/welcome" />
      <div className="scroll">
        <form
          className="pad col gap-12"
          onSubmit={(e) => {
            e.preventDefault();
            void (session ? enter() : unlock());
          }}
        >
          {!session ? (
            <>
              <p className="memo" style={{ margin: 0 }}>
                Sur ton autre appareil : onglet MOI, « Transférer vers un autre appareil ». Scanne le QR code, ou colle le
                code ci-dessous, puis entre la phrase secrète choisie là-bas.
              </p>
              <label className="field">
                <span className="field-label">Code de transfert</span>
                <textarea className="input" rows={4} spellCheck={false} value={code} onChange={(e) => setCode(e.target.value.trim())} />
              </label>
              <label className="field">
                <span className="field-label">Phrase secrète</span>
                <input className="input" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
              </label>
              {error && <div className="red small">{error}</div>}
              <button className="btn btn-paper btn-block" type="submit" disabled={busy || !code || !pass}>
                {busy ? <Spinner /> : 'Déchiffrer'}
              </button>
            </>
          ) : (
            <>
              <Fiche tab="Identité déchiffrée">
                <p className="memo" style={{ margin: 0 }}>
                  Clé privée récupérée. Vérifie l'adresse du serveur vue depuis cet appareil, puis entre dans la partie.
                </p>
              </Fiche>
              <label className="field">
                <span className="field-label">Adresse du serveur</span>
                <input className="input" type="url" spellCheck={false} value={server} onChange={(e) => setServer(e.target.value)} />
              </label>
              {error && <div className="red small">{error}</div>}
              <button className="btn btn-paper btn-block" type="submit" disabled={busy || !server.startsWith('http')}>
                {busy ? <Spinner /> : 'Entrer dans la partie'}
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
