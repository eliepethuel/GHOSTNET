/**
 * Stockage local du navigateur (session, adresse du serveur, notes du carnet).
 * Attention : localStorage n'est pas chiffré au repos.
 * Chaque accès est protégé (navigation privée, stockage bloqué...).
 */
const PREFIX = 'ghostnet.';

export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(PREFIX + key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(PREFIX + key, value);
    } catch {
      /* stockage indisponible */
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* stockage indisponible */
    }
  },
  getJSON<T>(key: string): T | null {
    const raw = store.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  setJSON(key: string, value: unknown): void {
    store.set(key, JSON.stringify(value));
  },
};

/** Adresse du serveur fixée au déploiement (variable VITE_GHOSTNET_SERVER), vide sinon. */
const PRESET = String(import.meta.env.VITE_GHOSTNET_SERVER ?? '')
  .trim()
  .replace(/\/+$/, '');

/** Adresse du serveur, mémorisée entre deux lancements. */
export const ServerConfig = {
  preset(): string {
    return PRESET;
  },
  /**
   * Par défaut : l'adresse fixée au déploiement, sinon la machine qui sert la page, port 8000
   * (marche aussi depuis un téléphone sur le Wi-Fi).
   */
  fallback(): string {
    if (PRESET) return PRESET;
    const host = typeof location !== 'undefined' && location.hostname ? location.hostname : 'localhost';
    return `http://${host}:8000`;
  },
  load(): string {
    return store.get('server_url') ?? ServerConfig.fallback();
  },
  save(url: string): void {
    store.set('server_url', url.trim());
  },
};
