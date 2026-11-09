export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type Method = 'GET' | 'POST' | 'DELETE';

/** Appels HTTP bas niveau vers le serveur GHOSTNET. */
export class Api {
  readonly baseUrl: string;
  readonly token: string | null;

  constructor(base: string, token: string | null) {
    this.baseUrl = base.trim().replace(/\/+$/, '');
    this.token = token;
  }

  private headers(json: boolean): Record<string, string> {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  private async send(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
        throw new ApiError('Le serveur ne répond pas', 0);
      }
      throw new ApiError('Connexion impossible au serveur', 0);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async call<T = any>(method: Method, path: string, opts: { body?: unknown; query?: Record<string, string> } = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    const r = await this.send(
      url.toString(),
      {
        method,
        headers: this.headers(true),
        body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
      },
      method === 'POST' ? 30_000 : 20_000,
    );
    const text = await r.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (r.status >= 400) {
      let msg = `Erreur ${r.status}`;
      const detail = (data as { detail?: unknown } | null)?.detail;
      if (Array.isArray(detail) && detail.length > 0) {
        msg = String((detail[0] as { msg?: unknown })?.msg ?? msg);
      } else if (detail != null) {
        msg = String(detail);
      }
      throw new ApiError(msg, r.status);
    }
    return data as T;
  }

  async upload(blob: Uint8Array): Promise<string> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(blob)]), 'blob');
    const r = await this.send(`${this.baseUrl}/files`, { method: 'POST', headers: this.headers(false), body: form }, 120_000);
    if (r.status >= 400) throw new ApiError(`Envoi du fichier refusé (${r.status})`, r.status);
    const data = (await r.json()) as { file_id: string };
    return data.file_id;
  }

  async download(fileId: string): Promise<Uint8Array> {
    const r = await this.send(
      `${this.baseUrl}/files/${encodeURIComponent(fileId)}`,
      { headers: this.headers(false) },
      120_000,
    );
    if (r.status >= 400) throw new ApiError('Fichier introuvable', r.status);
    return new Uint8Array(await r.arrayBuffer());
  }

  wsUrl(): string {
    const u = new URL(this.baseUrl);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = `${u.pathname.replace(/\/+$/, '')}/ws`;
    u.search = '';
    if (this.token) u.searchParams.set('token', this.token);
    return u.toString();
  }
}
