import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useGame } from '../lib/service';
import { sound } from '../lib/sound';
import { ServerConfig } from '../lib/storage';
import { AppBar, RuleTitle, Spinner } from '../ui/common';
import { useGuard, useToast } from '../ui/toast';

const QUESTIONS: [key: string, label: string, hint: string][] = [
  ['couleur', 'Couleur préférée', 'ex. vert'],
  ['plat', 'Plat préféré', 'ex. garba'],
  ['mois', 'Mois de naissance', 'ex. mars'],
  ['place', 'Place habituelle dans la salle', 'ex. près de la fenêtre'],
  ['objet', 'Objet toujours sur toi', 'ex. casquette rouge'],
];

export function JoinScreen() {
  const s = useGame();
  const navigate = useNavigate();
  const toast = useToast();
  const guard = useGuard();
  const [params] = useSearchParams();
  // Lien d'invitation : #/join?code=XXXXXX (et &server=... si le MJ n'utilise pas le serveur par défaut).
  const [server] = useState(() => {
    const fromLink = params.get('server');
    if (fromLink?.startsWith('http')) ServerConfig.save(fromLink);
    return ServerConfig.load();
  });
  const [code, setCode] = useState(() => (params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(QUESTIONS.map(([k]) => [k, ''])),
  );
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const join = async () => {
    if (busy) return;
    if (code.trim().length !== 6) return toast('Le code fait 6 caractères', { error: true });
    if (!name.trim()) return toast('Ton vrai nom est requis', { error: true });
    if (Object.values(answers).some((a) => !a.trim())) return toast('Réponds aux 5 questions', { error: true });
    if (!consent) return toast('Accepte les règles pour entrer', { error: true });
    setBusy(true);
    const ok = await guard(async () => {
      await s.join(
        server,
        code,
        name.trim(),
        Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, v.trim()])),
      );
      return true;
    });
    setBusy(false);
    if (ok) {
      sound.play('access');
      navigate('/home', { replace: true });
    }
  };

  return (
    <div className="screen">
      <AppBar title="Adhésion au réseau" eyebrow="Formulaire 7-B" back="/welcome" />
      <div className="scroll">
        <form
          className="pad col gap-12"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label className="field">
            <span className="field-label">Code de la partie</span>
            <input
              className="input input-code"
              value={code}
              maxLength={6}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
            />
            <span className="field-helper row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <span className="ellipsis">Serveur : {server.replace(/^https?:\/\//, '')}</span>
              <span>{code.length}/6</span>
            </span>
          </label>
          <label className="field">
            <span className="field-label">Ton vrai nom</span>
            <input className="input" value={name} autoCapitalize="words" autoComplete="name" onChange={(e) => setName(e.target.value)} />
            <span className="field-helper">Visible dans la liste des suspects, jamais relié à ton alias.</span>
          </label>

          <RuleTitle>Questionnaire secret</RuleTitle>
          <p className="memo small" style={{ margin: 0 }}>
            Ces réponses deviennent tes fragments : les autres pourront les extraire avec leurs outils. Réponds vrai, mais
            rien de sensible.
          </p>
          {QUESTIONS.map(([key, label, hint]) => (
            <label className="field" key={key}>
              <span className="field-label">{label}</span>
              <input
                className="input"
                placeholder={hint}
                value={answers[key]}
                onChange={(e) => setAnswers((a) => ({ ...a, [key]: e.target.value }))}
              />
            </label>
          ))}

          <label className="checkbox-row" style={{ marginTop: 4 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>J'accepte les règles : mes réponses servent d'indices, mes heures d'activité peuvent être tracées en jeu.</span>
          </label>

          <button className="btn btn-paper btn-block" type="submit" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? <Spinner /> : 'Générer mes clés et entrer'}
          </button>
        </form>
      </div>
    </div>
  );
}
