import { useEffect, useRef, useState } from 'react';

import { stableUnit } from '../lib/format';
import { sound } from '../lib/sound';
import { ScrambleText } from './ScrambleText';

/**
 * Valeur caviardée tant qu'elle est inconnue. Quand elle est découverte (SCAN réussi),
 * elle se déchiffre sous les yeux puis reste surlignée.
 */
export function Redacted({ value, seed }: { value: string | null | undefined; seed: string }) {
  const previous = useRef(value);
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    if (!previous.current && value) {
      setFresh(true);
      sound.play('decrypt');
    }
    previous.current = value;
  }, [value]);

  if (!value) {
    return <span className="redact" style={{ width: Math.round(42 + stableUnit(seed) * 58) }} role="img" aria-label="caviardé" />;
  }
  return <mark className="found">{fresh ? <ScrambleText text={value} duration={900} /> : value}</mark>;
}
