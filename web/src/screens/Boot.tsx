import { ScrambleText } from '../ui/ScrambleText';
import { Stamp } from '../ui/common';

export function BootScreen() {
  return (
    <div className="screen" style={{ justifyContent: 'center', alignItems: 'center', gap: 16 }}>
      <Stamp rot={-7}>Confidentiel</Stamp>
      <ScrambleText className="masthead" style={{ fontSize: 50 }} text="GHOSTNET" />
      <div className="caps muted">ouverture du dossier chiffré…</div>
    </div>
  );
}
