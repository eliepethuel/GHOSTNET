import { GlitchText } from '../ui/GlitchText';

export function BootScreen() {
  return (
    <div className="screen" style={{ justifyContent: 'center', alignItems: 'center', gap: 16 }}>
      <GlitchText text="GHOSTNET" />
      <div className="muted">&gt; initialisation du tunnel chiffré...</div>
    </div>
  );
}
