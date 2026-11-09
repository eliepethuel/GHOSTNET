/* Modèles de données renvoyés par le serveur (JSON snake_case -> camelCase). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;

export const fromEpoch = (seconds: number): Date => new Date(Math.round(seconds * 1000));

export interface Player {
  id: string;
  alias: string;
  publicKey: string;
  fingerprint: string;
  exposed: boolean;
  realName: string | null;
  bounty: number;
}

export const parsePlayer = (j: Json): Player => ({
  id: String(j.id),
  alias: String(j.alias),
  publicKey: String(j.public_key),
  fingerprint: String(j.fingerprint),
  exposed: j.exposed === true,
  realName: typeof j.real_name === 'string' ? j.real_name : null,
  bounty: Math.trunc(Number(j.bounty ?? 0)),
});

export interface Effect {
  kind: string;
  expires_at: number;
}

export interface Me {
  id: string;
  alias: string;
  realName: string;
  credits: number;
  score: number;
  exposed: boolean;
  fragments: Record<string, string>;
  leaked: string[];
  nextAccuseAt: number;
  effects: Effect[];
  fingerprint: string;
}

export const parseMe = (j: Json): Me => ({
  id: String(j.id),
  alias: String(j.alias),
  realName: String(j.real_name),
  credits: Math.trunc(Number(j.credits)),
  score: Math.trunc(Number(j.score)),
  exposed: j.exposed === true,
  fragments: Object.fromEntries(Object.entries((j.fragments ?? {}) as Json).map(([k, v]) => [k, String(v)])),
  leaked: ((j.leaked ?? []) as unknown[]).map(String),
  nextAccuseAt: Number(j.next_accuse_at ?? 0),
  effects: (j.effects ?? []) as Effect[],
  fingerprint: String(j.fingerprint),
});

export const hasEffect = (me: Me, kind: string, now: number): boolean =>
  me.effects.some((e) => e.kind === kind && Number(e.expires_at) > now);

export interface GameInfo {
  id: string;
  name: string;
  code: string;
  status: string; // lobby | running | ended
  days: number;
  minutes: number | null; // partie express
  startedAt: number | null;
  endsAt: number | null;
}

export const parseGame = (j: Json): GameInfo => ({
  id: String(j.id),
  name: String(j.name),
  code: String(j.code),
  status: String(j.status),
  days: Math.trunc(Number(j.days)),
  minutes: typeof j.minutes === 'number' ? j.minutes : null,
  startedAt: typeof j.started_at === 'number' ? j.started_at : null,
  endsAt: typeof j.ends_at === 'number' ? j.ends_at : null,
});

export interface ToolInfo {
  label?: string;
  cost?: number;
}

/** Message déchiffré prêt à afficher. */
export interface ChatMessage {
  id: number;
  channel: string;
  senderId: string;
  at: Date;
  type: string; // text | image | file | error
  text?: string | null;
  fileId?: string | null;
  fileKey?: string | null;
  fileName?: string | null;
  size?: number | null;
  /** Ce que le serveur a réellement reçu et stocké (pour la « vue serveur »). */
  raw: { ciphertext: string; nonce: string; key: unknown };
}

export interface GameEvent {
  id: number;
  kind: string;
  text: string;
  at: Date;
  private: boolean;
}

export const parseEvent = (j: Json): GameEvent => ({
  id: Math.trunc(Number(j.id)),
  kind: String(j.kind),
  text: String(j.text),
  at: fromEpoch(Number(j.created_at)),
  private: j.private === true,
});

export interface Intel {
  id: number;
  targetId: string;
  kind: string; // fragment | trace | ping | blocked | honeypot_catch
  content: Json;
  at: Date;
}

export const parseIntel = (j: Json): Intel => ({
  id: Math.trunc(Number(j.id)),
  targetId: String(j.target_id),
  kind: String(j.kind),
  content: (j.content ?? {}) as Json,
  at: fromEpoch(Number(j.created_at)),
});

export interface Conversation {
  channel: string;
  other_id: string;
  last_id: number;
  last_at: number;
}

export interface LeaderboardRow {
  alias: string;
  score: number;
  exposed?: boolean;
  real_name?: string | null;
}

/** Révélation finale (GET /recap). */
export interface RecapPlayer {
  id: string;
  alias: string;
  real_name: string;
  fingerprint: string;
  score: number;
  exposed: boolean;
  exposed_by: string | null;
  unmasked: number;
  attacks: number;
  messages: number;
  accuse_ok: number;
  accuse_wrong: number;
  bounty_earned: number;
}

export interface Recap {
  game: { id: string; name: string; code: string; days: number; started_at: number | null; ended_at: number | null };
  players: RecapPlayer[];
  awards: { key: string; title: string; player_id: string; detail: string }[];
  links: { a: string; b: string; count: number }[];
  totals: { public_messages: number; dm_messages: number; attacks: number; unmasked: number };
}
