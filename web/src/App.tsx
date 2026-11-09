import { useEffect, useState } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';

import { game, useGame } from './lib/service';
import { AdminScreen } from './screens/Admin';
import { DmScreen } from './screens/Chat';
import { CreateGameScreen } from './screens/CreateGame';
import { GuideScreen } from './screens/Guide';
import { HomeScreen } from './screens/Home';
import { ImportScreen } from './screens/Import';
import { Intro } from './screens/Intro';
import { JoinScreen } from './screens/Join';
import { RevealScreen } from './screens/Reveal';
import { WelcomeScreen } from './screens/Welcome';
import { SoundBridge } from './ui/SoundBridge';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/toast';

let bootPromise: Promise<void> | null = null;

/** Restaure la session une seule fois (même si React monte deux fois en développement). */
function bootOnce(): Promise<void> {
  bootPromise ??= (async () => {
    try {
      await game.restore();
    } catch {
      /* on repart de l'accueil */
    }
  })();
  return bootPromise;
}

/** Écrans de jeu : session obligatoire, temps réel actif. */
function RequireSession() {
  const s = useGame();
  const loggedIn = s.loggedIn;
  useEffect(() => {
    if (!loggedIn) return;
    game.resume();
    const onVisible = () => {
      if (document.visibilityState === 'visible') game.resume();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loggedIn]);
  return loggedIn ? <Outlet /> : <Navigate to="/welcome" replace />;
}

/** Accueil / rejoindre / créer : inaccessibles une fois dans une partie (évite d'écraser ses clés). */
function PublicOnly() {
  const s = useGame();
  return s.loggedIn ? <Navigate to="/home" replace /> : <Outlet />;
}

function Shell() {
  const s = useGame();
  const [booted, setBooted] = useState(false);
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    let alive = true;
    void bootOnce().then(() => alive && setBooted(true));
    return () => {
      alive = false;
    };
  }, []);

  // L'introduction se joue pendant que la session se restaure, et ne s'efface qu'une fois l'app prête.
  if (!introDone || !booted) return <Intro ready={booted} onDone={() => setIntroDone(true)} />;

  return (
    <Routes>
      <Route path="/" element={<Navigate to={s.loggedIn ? '/home' : '/welcome'} replace />} />
      <Route element={<PublicOnly />}>
        <Route path="/welcome" element={<WelcomeScreen />} />
        <Route path="/join" element={<JoinScreen />} />
        <Route path="/create" element={<CreateGameScreen />} />
      </Route>
      <Route path="/guide" element={<GuideScreen />} />
      <Route path="/admin" element={<AdminScreen />} />
      <Route path="/import" element={<ImportScreen />} />
      <Route path="/reveal" element={<RevealScreen />} />
      <Route element={<RequireSession />}>
        <Route path="/home" element={<HomeScreen />} />
        <Route path="/dm/:playerId" element={<DmScreen />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <OverlayProvider>
          <div className="app">
            <SoundBridge />
            <Shell />
          </div>
        </OverlayProvider>
      </ToastProvider>
    </HashRouter>
  );
}
