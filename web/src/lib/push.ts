import type { Api } from './api';

/**
 * Notifications push (Web Push). Le serveur n'envoie que des textes génériques :
 * le contenu des messages reste chiffré. Fonctionne sur https:// ou http://localhost
 * (les navigateurs refusent le push sur une simple adresse http://IP).
 */

export type PushState = 'unsupported' | 'insecure' | 'denied' | 'on' | 'off';

export const pushSupported = (): boolean =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* l'app marche aussi sans */
  });
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function pushState(): Promise<PushState> {
  if (!window.isSecureContext) return 'insecure';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush(api: Api): Promise<void> {
  if (!window.isSecureContext) throw new Error('Les notifications demandent https:// ou localhost');
  if (!pushSupported()) throw new Error("Ce navigateur ne gère pas les notifications. Installe l'app sur l'écran d'accueil.");
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications refusées dans les réglages du navigateur');
  registerServiceWorker();
  const reg = await navigator.serviceWorker.ready;
  const { public_key } = await api.call<{ public_key: string }>('GET', '/push/key');
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) }));
  await api.call('POST', '/push/subscribe', { body: sub.toJSON() });
}

export async function disablePush(api: Api | null): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  if (api) await api.call('POST', '/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
