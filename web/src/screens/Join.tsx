import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useGame } from '../lib/service';
import { ServerConfig } from '../lib/storage';
import { AppBar, SectionLabel, Spinner } from '../ui/common';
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
  const [code, setCode] = useState('');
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
        ServerConfig.load(),
        code,
        name.trim(),
        Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, v.trim()])),
      );
      return true;
    });
    setBusy(false);
    if (ok) navigate('/home', { replace: true });
  };

  return (
    <div className="screen">
      <AppBar title="> REJOINDRE" back="/welcome" />
      <div className="scroll">
        <form
          className="pad-lg col gap-12"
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
            <span className="field-helper" style={{ textAlign: 'right' }}>
              {code.length}/6
            </span>
          </label>
          <label className="field">
            <span className="field-label">Ton vrai nom</span>
            <input
              className="input"
              value={name}
              autoCapitalize="words"
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
            <span className="field-helper">Visible dans la liste des suspects, jamais relié à ton alias</span>
          </label>

          <SectionLabel>Questionnaire secret</SectionLabel>
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.4 }}>
            Ces réponses deviennent tes fragments : les autres pourront les extraire avec des outils. Réponds vrai, mais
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
            <span>
              J'accepte les règles : mes réponses servent d'indices, mes heures d'activité peuvent être tracées en jeu.
            </span>
          </label>

          <button className="btn btn-filled btn-block" type="submit" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? <Spinner /> : 'GÉNÉRER MES CLÉS ET ENTRER'}
          </button>
        </form>
      </div>
    </div>
  );
}
