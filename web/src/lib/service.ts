import { useSyncExternalStore } from 'react';

import { Api, ApiError } from './api';
import { GhostCrypto } from './crypto';
import {
  type ChatMessage,
  type Conversation,
  type GameEvent,
  type GameInfo,
  type Intel,
  type Json,
  type LeaderboardRow,
  type Me,
  type Player,
  type Recap,
  type ToolInfo,
  fromEpoch,
  parseEvent,
  parseGame,
  parseIntel,
  parseMe,
  parsePlayer,
} from './models';
import { disablePush } from './push';
import { store } from './storage';
import type { PortableSession } from './transfer';

type StoredSession = PortableSession;

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' ? Math.trunc(v) : null);

/** Session joueur : état du jeu, messages déchiffrés, temps réel. */
export class GameService {
  static readonly instance = new GameService();

  api: Api | null = null;
  crypto: GhostCrypto | null = null;
  playerId: string | null = null;

  game: GameInfo | null = null;
  me: Me | null = null;
  players: Player[] = [];
  suspects: string[] = [];
  fragmentLabels: Record<string, string> = {};
  tools: Record<string, ToolInfo> = {};
  bountyMin = 10;
  serverOffset = 0; // serveur - local, en secondes

  channels = new Map<string, ChatMessage[]>();
  unread = new Map<string, number>();
  openChannels = new Set<string>();
  events: GameEvent[] = [];
  intel: Intel[] = [];
  conversations: Conversation[] = [];
  connected = false;

  private listeners = new Set<() => void>();
  private alertListeners = new Set<(e: GameEvent) => void>();
  private messageListeners = new Set<(m: ChatMessage) => void>();
  private version = 0;
  private ws: WebSocket | null = null;
  private hb: ReturnType<typeof setInterval> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private active = false;
  private wsQueue: Promise<void> = Promise.resolve();
  private fileCache = new Map<string, Uint8Array>();

  private constructor() {}

  // ------------------------------------------------------------- abonnement ---
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private notify(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  onAlert(listener: (e: GameEvent) => void): () => void {
    this.alertListeners.add(listener);
    return () => {
      this.alertListeners.delete(listener);
    };
  }

  /** Nouveau message reçu en direct (pour le son, par exemple). */
  onMessage(listener: (m: ChatMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  /** Force un rafraîchissement de l'interface (compte à rebours). */
  touch(): void {
    this.notify();
  }

  markRead(channel: string): void {
    if (!this.unread.get(channel)) return;
    this.unread.set(channel, 0);
    this.notify();
  }

  unreadCount(channel: string): number {
    return this.unread.get(channel) ?? 0;
  }

  get loggedIn(): boolean {
    return this.api !== null && this.crypto !== null;
  }

  get now(): number {
    return Date.now() / 1000 + this.serverOffset;
  }

  player(id: string): Player | null {
    return this.players.find((p) => p.id === id) ?? null;
  }

  private requireApi(): Api {
    if (!this.api) throw new ApiError('Session expirée', 401);
    return this.api;
  }

  private requireCrypto(): GhostCrypto {
    if (!this.crypto) throw new ApiError('Session expirée', 401);
    return this.crypto;
  }

  // --------------------------------------------------------------- session ---
  async restore(): Promise<boolean> {
    const s = store.getJSON<StoredSession>('session');
    if (!s) return false;
    try {
      this.api = new Api(s.base, s.token);
      this.crypto = GhostCrypto.fromSeed(s.seed);
      this.playerId = s.player_id;
      await this.refreshState();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) return true; // hors ligne : on garde la session
      this.logout(); // jeton refusé ou session corrompue
      return false;
    }
  }

  async join(base: string, code: string, realName: string, answers: Record<string, string>): Promise<void> {
    const { crypto, seed } = GhostCrypto.generate();
    const res = await new Api(base, null).call<{ token: string; player_id: string }>(
      'POST',
      `/games/${encodeURIComponent(code.trim().toUpperCase())}/join`,
      { body: { real_name: realName, public_key: crypto.publicKeyB64, answers } },
    );
    this.api = new Api(base, res.token);
    this.crypto = crypto;
    this.playerId = res.player_id;
    store.setJSON('session', { base, token: res.token, seed, player_id: res.player_id } satisfies StoredSession);
    await this.refreshState();
  }

  /** Session portable, pour le transfert d'identité vers un autre appareil. */
  exportSession(): PortableSession | null {
    return store.getJSON<StoredSession>('session');
  }

  /** Reprend une identité venue d'un autre appareil, après vérification auprès du serveur. */
  async importSession(session: PortableSession): Promise<void> {
    const api = new Api(session.base, session.token);
    const crypto = GhostCrypto.fromSeed(session.seed);
    await api.call('GET', '/state'); // jeton valide ?
    this.api = api;
    this.crypto = crypto;
    this.playerId = session.player_id;
    store.setJSON('session', session);
    await this.refreshState();
  }

  logout(): void {
    void disablePush(this.api);
    this.pause();
    store.remove('session');
    this.api = null;
    this.crypto = null;
    this.playerId = null;
    this.game = null;
    this.me = null;
    this.players = [];
    this.channels.clear();
    this.unread.clear();
    this.openChannels.clear();
    this.fileCache.clear();
    this.events = [];
    this.intel = [];
    this.conversations = [];
    this.notify();
  }

  // ----------------------------------------------------------------- state ---
  async refreshState(): Promise<void> {
    const s = await this.requireApi().call<Json>('GET', '/state');
    this.game = parseGame(s.game);
    this.me = parseMe(s.me);
    this.players = ((s.players ?? []) as Json[]).map(parsePlayer);
    this.suspects = ((s.suspects ?? []) as unknown[]).map(String);
    this.fragmentLabels = { ...((s.fragment_labels ?? {}) as Record<string, string>) };
    this.tools = { ...((s.tools ?? {}) as Record<string, ToolInfo>) };
    this.bountyMin = Math.trunc(Number(s.bounty_min ?? 10));
    this.serverOffset = Number(s.server_time) - Date.now() / 1000;
    this.notify();
  }

  refreshAll = async (): Promise<void> => {
    await this.refreshState();
    await Promise.all([this.loadEvents(), this.loadIntel(), this.loadConversations()]);
  };

  loadEvents = async (): Promise<void> => {
    const r = await this.requireApi().call<{ events: Json[] }>('GET', '/events');
    this.events = r.events.map(parseEvent);
    this.notify();
  };

  loadIntel = async (): Promise<void> => {
    const r = await this.requireApi().call<{ intel: Json[] }>('GET', '/intel');
    this.intel = r.intel.map(parseIntel);
    this.notify();
  };

  loadConversations = async (): Promise<void> => {
    const r = await this.requireApi().call<{ conversations: Conversation[] }>('GET', '/conversations');
    this.conversations = r.conversations;
    this.notify();
  };

  async leaderboard(): Promise<LeaderboardRow[]> {
    const r = await this.requireApi().call<{ leaderboard: LeaderboardRow[] }>('GET', '/leaderboard');
    return r.leaderboard;
  }

  recap(): Promise<Recap> {
    return this.requireApi().call<Recap>('GET', '/recap');
  }

  async placeBounty(targetId: string, amount: number): Promise<Json> {
    const r = await this.requireApi().call<Json>('POST', '/bounties', { body: { target_id: targetId, amount } });
    await this.refreshState();
    return r;
  }

  // -------------------------------------------------------------- messages ---
  static dmChannel(a: string, b: string): string {
    const ids = [a, b].sort();
    return `dm:${ids[0]}:${ids[1]}`;
  }

  private decode(m: Json): ChatMessage {
    const base = {
      id: Math.trunc(Number(m.id)),
      channel: String(m.channel),
      senderId: String(m.sender_id),
      at: fromEpoch(Number(m.created_at)),
      raw: { ciphertext: String(m.ciphertext), nonce: String(m.nonce), key: m.key ?? null },
    };
    try {
      const sender = this.player(base.senderId);
      if (!sender) throw new Error('Expéditeur inconnu');
      const p = this.requireCrypto().decryptMessage(
        { ciphertext: String(m.ciphertext), nonce: String(m.nonce), key: m.key },
        sender.publicKey,
      );
      return {
        ...base,
        type: str(p.type) ?? 'text',
        text: str(p.text),
        fileId: str(p.file_id),
        fileKey: str(p.file_key),
        fileName: str(p.name),
        size: num(p.size),
      };
    } catch {
      return { ...base, type: 'error', text: 'Message illisible (clé absente ou altérée)' };
    }
  }

  loadChannel = async (channel: string, opts: { markRead?: boolean } = {}): Promise<void> => {
    const r = await this.requireApi().call<{ channel: string; messages: Json[] }>('GET', '/messages', {
      query: { channel },
    });
    this.channels.set(
      r.channel,
      r.messages.map((m) => this.decode(m)),
    );
    if (opts.markRead !== false) this.unread.set(r.channel, 0);
    this.notify();
  };

  private recipients(channel: string): Record<string, string> {
    if (channel === 'public') return Object.fromEntries(this.players.map((p) => [p.id, p.publicKey]));
    const ids = channel.slice(3).split(':');
    return Object.fromEntries(this.players.filter((p) => ids.includes(p.id)).map((p) => [p.id, p.publicKey]));
  }

  private async send(channel: string, payload: Json): Promise<void> {
    const body = this.requireCrypto().encryptMessage(channel, payload, this.recipients(channel));
    await this.requireApi().call('POST', '/messages', { body });
  }

  sendText(channel: string, text: string): Promise<void> {
    return this.send(channel, { type: 'text', text });
  }

  async sendFile(channel: string, data: Uint8Array, opts: { image: boolean; name?: string }): Promise<void> {
    const { blob, key } = GhostCrypto.encryptBlob(data);
    const fileId = await this.requireApi().upload(blob);
    await this.send(channel, {
      type: opts.image ? 'image' : 'file',
      file_id: fileId,
      file_key: key,
      size: data.length,
      ...(opts.name != null ? { name: opts.name } : {}),
    });
  }

  async fetchFile(fileId: string, key: string): Promise<Uint8Array> {
    const cached = this.fileCache.get(fileId);
    if (cached) return cached;
    const clear = GhostCrypto.decryptBlob(await this.requireApi().download(fileId), key);
    this.fileCache.set(fileId, clear);
    return clear;
  }

  // ----------------------------------------------------- outils / accuser ---
  async useTool(tool: string, opts: { targetId?: string; fakeKey?: string; fakeValue?: string } = {}): Promise<Json> {
    const r = await this.requireApi().call<Json>('POST', `/tools/${tool}`, {
      body: { target_id: opts.targetId ?? null, fake_key: opts.fakeKey ?? null, fake_value: opts.fakeValue ?? null },
    });
    await Promise.all([this.refreshState(), this.loadIntel()]);
    return r;
  }

  async accuse(targetId: string, realName: string): Promise<Json> {
    const r = await this.requireApi().call<Json>('POST', '/accuse', {
      body: { target_id: targetId, real_name: realName },
    });
    await Promise.all([this.refreshState(), this.loadEvents()]);
    return r;
  }

  // ------------------------------------------------------------ temps réel ---
  resume(): void {
    this.active = true;
    this.connect();
  }

  pause(): void {
    this.active = false;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.hb);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.connected = false;
  }

  private connect(): void {
    if (!this.active || !this.api || this.ws) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.api.wsUrl());
    } catch {
      this.onWsClosed();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connected = true;
      clearInterval(this.hb);
      this.hb = setInterval(() => this.ws?.readyState === WebSocket.OPEN && this.ws.send('hb'), 60_000);
      ws.send('hb');
      // Rattrape ce qui a été manqué pendant une coupure.
      this.refreshAll()
        .then(() => Promise.all([...this.openChannels].map((c) => this.loadChannel(c))))
        .catch(() => {});
      this.notify();
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      const raw = e.data;
      this.wsQueue = this.wsQueue.then(() => this.onWs(raw)).catch(() => {});
    };
    ws.onclose = () => {
      if (this.ws === ws) this.onWsClosed();
    };
  }

  private onWsClosed(): void {
    this.ws = null;
    this.connected = false;
    clearInterval(this.hb);
    this.notify();
    if (this.active) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), 4000);
    }
  }

  private async onWs(raw: string): Promise<void> {
    const data = JSON.parse(raw) as Json;
    switch (data.type) {
      case 'message': {
        const m = data.message as Json;
        if (!this.player(String(m.sender_id))) await this.refreshState();
        const msg = this.decode(m);
        const list = this.channels.get(msg.channel) ?? [];
        if (!list.some((x) => x.id === msg.id)) {
          this.channels.set(msg.channel, [...list, msg]);
          for (const l of this.messageListeners) l(msg);
        }
        if (!this.openChannels.has(msg.channel) && msg.senderId !== this.playerId) {
          this.unread.set(msg.channel, this.unreadCount(msg.channel) + 1);
        }
        if (msg.channel.startsWith('dm:')) this.loadConversations().catch(() => {});
        this.refreshState().catch(() => {});
        this.notify();
        break;
      }
      case 'event':
      case 'alert': {
        const ev = parseEvent(data.event as Json);
        this.events = [...this.events, ev];
        for (const l of this.alertListeners) l(ev);
        this.refreshState().catch(() => {});
        if (data.type === 'alert') this.loadIntel().catch(() => {});
        this.notify();
        break;
      }
      case 'roster':
      case 'game_ended':
        this.refreshState().catch(() => {});
        break;
    }
  }
}

export const game = GameService.instance;

/** Hook React : re-rend le composant à chaque changement de l'état du jeu. */
export function useGame(): GameService {
  useSyncExternalStore(game.subscribe, game.getVersion);
  return game;
}

// ------------------------------------------------------------- session MJ ---
export interface AdminSession {
  base: string;
  admin_token: string;
  code: string;
  name: string;
}

/** Session Maître du Jeu (indépendante de la session joueur). */
export const AdminService = {
  load(): AdminSession | null {
    return store.getJSON<AdminSession>('admin');
  },
  async create(base: string, name: string, days: number, minutes?: number): Promise<AdminSession> {
    const r = await new Api(base, null).call<AdminSession>('POST', '/games', {
      body: minutes ? { name, days: 1, minutes } : { name, days },
    });
    const s: AdminSession = { base, admin_token: r.admin_token, code: r.code, name: r.name };
    store.setJSON('admin', s);
    return s;
  },
  forget(): void {
    store.remove('admin');
  },
};
