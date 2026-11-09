import { Music, Volume2, VolumeX } from 'lucide-react';

import { sound, useSoundPrefs } from '../lib/sound';

/** Coupe ou remet tout le son d'un geste (pratique en classe). */
export function SoundToggle({ labeled = false }: { labeled?: boolean }) {
  const prefs = useSoundPrefs();
  const toggle = () => {
    const enabled = !prefs.enabled;
    sound.setPrefs({ enabled });
    if (enabled) sound.unlock();
  };
  const Icon = prefs.enabled ? Volume2 : VolumeX;
  if (labeled) {
    return (
      <button className="btn btn-text" onClick={toggle} aria-pressed={prefs.enabled}>
        <Icon size={16} /> Son : {prefs.enabled ? 'activé' : 'coupé'}
      </button>
    );
  }
  return (
    <button
      className="icon-btn"
      onClick={toggle}
      aria-pressed={prefs.enabled}
      aria-label={prefs.enabled ? 'Couper le son' : 'Remettre le son'}
      title={prefs.enabled ? 'Couper le son' : 'Remettre le son'}
    >
      <Icon size={21} />
    </button>
  );
}

/** Réglages détaillés : musique d'ambiance, effets, volume. */
export function SoundSettings() {
  const prefs = useSoundPrefs();
  const on = prefs.enabled;
  return (
    <div className="col gap-8">
      <div className="row gap-10">
        <button
          className="btn btn-line grow"
          style={{ fontSize: 12, letterSpacing: '0.08em' }}
          aria-pressed={on && prefs.music}
          disabled={!on}
          onClick={() => {
            sound.setPrefs({ music: !prefs.music });
            sound.unlock();
          }}
        >
          <Music size={15} /> {prefs.music ? 'Musique : oui' : 'Musique : non'}
        </button>
        <button
          className="btn btn-line grow"
          style={{ fontSize: 12, letterSpacing: '0.08em' }}
          aria-pressed={on && prefs.sfx}
          disabled={!on}
          onClick={() => {
            sound.setPrefs({ sfx: !prefs.sfx });
            sound.unlock();
            if (!prefs.sfx) sound.play('tap');
          }}
        >
          {prefs.sfx ? 'Effets : oui' : 'Effets : non'}
        </button>
      </div>
      <label className="field">
        <span className="field-label">Volume · {Math.round(prefs.volume * 100)} %</span>
        <input
          className="range"
          type="range"
          min={0}
          max={100}
          step={5}
          disabled={!on}
          value={Math.round(prefs.volume * 100)}
          onChange={(e) => sound.setPrefs({ volume: Number(e.target.value) / 100 })}
          onPointerUp={() => sound.play('ping')}
        />
      </label>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="faint tiny">
          {on ? "Ambiance générée en direct, effets pour chaque action. Le son s'arrête quand l'app est en arrière-plan." : 'Tout le son est coupé.'}
        </span>
        <SoundToggle />
      </div>
    </div>
  );
}
