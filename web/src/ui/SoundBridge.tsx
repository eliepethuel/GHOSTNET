import { useEffect } from 'react';

import type { GameEvent } from '../lib/models';
import { game } from '../lib/service';
import { type Sfx, sound } from '../lib/sound';

const TAPPABLE = 'button, a[href], [role="tab"], select, .checkbox-row, input[type="range"], input[type="checkbox"]';

/** Son des événements de partie reçus en direct. */
function eventSound(ev: GameEvent): Sfx | null {
  if (ev.private) return /versé/i.test(ev.text) ? 'coin' : 'alarm';
  switch (ev.kind) {
    case 'unmask':
      return 'stamp';
    case 'wrong':
      return 'fail';
    case 'mission':
      return 'telex';
    case 'bounty':
      return 'coin';
    case 'start':
      return 'access';
    case 'end':
      return 'reveal';
    case 'join':
      return 'ping';
    case 'kick':
      return 'denied';
    default:
      return null;
  }
}

/**
 * Relie le son au reste de l'app : premier geste (déblocage audio), déclic des boutons,
 * frappe au clavier, messages et événements reçus, mise en veille quand l'app est masquée.
 */
export function SoundBridge() {
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      sound.unlock();
      const el = (e.target as Element | null)?.closest?.(TAPPABLE) as HTMLButtonElement | null;
      if (el && !el.disabled && el.getAttribute('aria-disabled') !== 'true') sound.play('tap');
    };
    const onKey = () => sound.unlock();
    // « input » se déclenche à chaque caractère, y compris avec les claviers de téléphone
    // (qui n'envoient souvent pas de touche exploitable dans « keydown »).
    const TEXT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'number', '']);
    const onInput = (e: Event) => {
      const t = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!t) return;
      const typing = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT_TYPES.has((t as HTMLInputElement).type));
      if (typing) sound.play('key');
    };
    const onVisibility = () => sound.setBackground(document.visibilityState === 'hidden');

    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('input', onInput, true);
    document.addEventListener('visibilitychange', onVisibility);

    const offMessage = game.onMessage((msg) => {
      if (msg.senderId === game.playerId) return;
      sound.play(msg.channel.startsWith('dm:') ? 'dm' : 'receive');
    });
    const offAlert = game.onAlert((ev) => {
      const s = eventSound(ev);
      if (s) sound.play(s);
    });

    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('input', onInput, true);
      document.removeEventListener('visibilitychange', onVisibility);
      offMessage();
      offAlert();
    };
  }, []);
  return null;
}
