interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface AssetsBindingLike {
  fetch(input: Request | string): Promise<Response>;
}

interface SqlStorageCursorLike {
  toArray(): Array<Record<string, unknown>>;
}

interface SqlStorageLike {
  exec(query: string, ...bindings: unknown[]): SqlStorageCursorLike;
}

interface DurableObjectStorageLike {
  sql?: SqlStorageLike;
  get?<T = unknown>(key: string): Promise<T | undefined>;
  put?(key: string, value: unknown): Promise<void>;
  delete?(key: string): Promise<boolean>;
}

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface DurableObjectStubLike {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface WorkerEnv {
  ASSETS?: AssetsBindingLike;
  AXIOZENT_DO?: DurableObjectNamespaceLike;
  AXIOZENT_KV?: KVNamespaceLike;
  GOOGLE_DRIVE_API_KEY?: string;
  SUPER_ADMIN_EMAIL?: string;
  SESSION_SECRET?: string;
}

export class AxiozentStoreDO {
  private ctx: DurableObjectStateLike;
  private env: WorkerEnv;
  private schemaReady = false;
  private mutationQueue: Promise<void> = Promise.resolve();
  private liveClients = new Map<WebSocket, { email: string; isAdmin: boolean }>();
  private rateLimitMemory = new Map<string, { count: number; resetAt: number }>();

  constructor(ctx: DurableObjectStateLike, env: WorkerEnv) {
    this.ctx = ctx;
    this.env = env;
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(() =>
      this.ctx.blockConcurrencyWhile ? this.ctx.blockConcurrencyWhile(fn) : fn()
    );
    this.mutationQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private ensureSchema(): void {
    if (this.schemaReady || !this.ctx.storage.sql) return;
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS kv_store (k TEXT PRIMARY KEY, v TEXT NOT NULL)'
    );
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)'
    );
    this.schemaReady = true;
  }

  private async getRaw(key: string): Promise<string | null> {
    if (this.ctx.storage.sql) {
      this.ensureSchema();
      const rows = this.ctx.storage.sql
        .exec('SELECT v FROM kv_store WHERE k = ? LIMIT 1', key)
        .toArray();
      if (rows.length > 0 && typeof rows[0]?.v === 'string') {
        return rows[0].v;
      }
      return null;
    }
    if (this.ctx.storage.get) {
      const val = await this.ctx.storage.get<string>(key);
      return typeof val === 'string' ? val : null;
    }
    return null;
  }

  private async putRaw(key: string, value: string): Promise<void> {
    if (this.ctx.storage.sql) {
      this.ensureSchema();
      this.ctx.storage.sql.exec(
        'INSERT INTO kv_store (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
        key,
        value
      );
      return;
    }
    if (this.ctx.storage.put) {
      await this.ctx.storage.put(key, value);
    }
  }

  private async deleteRaw(key: string): Promise<void> {
    if (this.ctx.storage.sql) {
      this.ensureSchema();
      this.ctx.storage.sql.exec('DELETE FROM kv_store WHERE k = ?', key);
      return;
    }
    if (this.ctx.storage.delete) {
      await this.ctx.storage.delete(key);
    }
  }

  private broadcastToClients(ownerEmail: string, slug: string, submitted: boolean): void {
    const normalizedOwner = ownerEmail.trim().toLowerCase();
    const payload = JSON.stringify({
      type: 'sync',
      slug,
      submitted,
      ts: Date.now(),
    });
    for (const [ws, client] of this.liveClients.entries()) {
      if (client.isAdmin || !normalizedOwner || client.email === normalizedOwner) {
        try {
          ws.send(payload);
        } catch {
          this.liveClients.delete(ws);
        }
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/do/live') {
      const upgrade = (request.headers.get('upgrade') || '').toLowerCase();
      const WsPair = (globalThis as unknown as {
        WebSocketPair?: new () => { 0: WebSocket; 1: WebSocket };
      }).WebSocketPair;
      if (upgrade !== 'websocket' || !WsPair) {
        return jsonResponse({ error: 'WebSocket upgrade required.' }, 426);
      }
      const pair = new WsPair();
      const client = pair[0];
      const server = pair[1] as WebSocket & { accept?: () => void };
      server.accept?.();

      server.addEventListener('message', (event: MessageEvent) => {
        void (async () => {
          try {
            const rawData = typeof event.data === 'string' ? event.data : '';
            const parsed = JSON.parse(rawData) as { type?: unknown; token?: unknown };
            if (parsed?.type === 'ping') {
              server.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
              return;
            }
            if (parsed?.type !== 'auth' || typeof parsed.token !== 'string') return;
            const secret = await getSessionSecret(this.env);
            const payload = await verifyToken(parsed.token, secret);
            if (!payload) {
              server.close(1008, 'Unauthorized');
              return;
            }
            const [rawIsolatedAllowlist, rawStore] = await Promise.all([
              this.getRaw(AXZ_ALLOWLIST_KEY),
              this.getRaw(KV_STORE_KEY),
            ]);
            let allowlist: Record<string, AllowlistEntry> = {};
            if (rawStore) {
              try {
                const parsedStore = JSON.parse(rawStore) as Partial<StoreState>;
                allowlist = { ...(parsedStore.allowlist || {}) };
              } catch {
                // ignore malformed legacy store
              }
            }
            if (rawIsolatedAllowlist) {
              try {
                const parsedIsolated = JSON.parse(rawIsolatedAllowlist) as Record<
                  string,
                  AllowlistEntry
                >;
                if (parsedIsolated && typeof parsedIsolated === 'object') {
                  allowlist = { ...allowlist, ...parsedIsolated };
                }
              } catch {
                // ignore malformed allowlist
              }
            }
            const superAdmin = getSuperAdminEmail(this.env);
            const seeded = seedAllowlist(allowlist, superAdmin);
            const entry = seeded[payload.email];
            if (!entry || !entry.enabled) {
              server.close(1008, 'Unauthorized');
              return;
            }
            const isAdmin = payload.email === superAdmin || Boolean(entry.isAdmin);
            this.liveClients.set(server, { email: payload.email, isAdmin });
            server.send(JSON.stringify({ type: 'connected', ts: Date.now() }));
          } catch {
            // ignore malformed frames
          }
        })();
      });

      const cleanup = () => {
        this.liveClients.delete(server);
      };
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);

      return new Response(null, { status: 101, webSocket: client } as ResponseInit & {
        webSocket: WebSocket;
      });
    }

    if (url.pathname === '/do/broadcast' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        ownerEmail?: unknown;
        slug?: unknown;
        submitted?: unknown;
      } | null;
      const ownerEmail = typeof body?.ownerEmail === 'string' ? body.ownerEmail : '';
      const slug = typeof body?.slug === 'string' ? body.slug : '';
      const submitted = body?.submitted === true;
      this.broadcastToClients(ownerEmail, slug, submitted);
      return jsonResponse({ ok: true, clients: this.liveClients.size });
    }

    if (url.pathname === '/do/rate-limit' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        key?: unknown;
        action?: unknown;
        max?: unknown;
        windowMs?: unknown;
      } | null;
      const rlKey = typeof body?.key === 'string' ? body.key.slice(0, 200) : '';
      const action = typeof body?.action === 'string' ? body.action : 'check';
      const max = typeof body?.max === 'number' && body.max > 0 ? Math.round(body.max) : 10;
      const windowMs =
        typeof body?.windowMs === 'number' && body.windowMs > 0 ? Math.round(body.windowMs) : 60000;
      if (!rlKey) {
        return jsonResponse({ blocked: false, count: 0 });
      }

      const result = await this.runSerialized(async () => {
        const now = Date.now();
        if (this.ctx.storage.sql) {
          this.ensureSchema();
          if (action === 'reset') {
            this.ctx.storage.sql.exec('DELETE FROM rate_limits WHERE k = ?', rlKey);
            return { blocked: false, count: 0 };
          }
          const rows = this.ctx.storage.sql
            .exec('SELECT count, reset_at FROM rate_limits WHERE k = ? LIMIT 1', rlKey)
            .toArray();
          const row = rows[0] as { count?: number; reset_at?: number } | undefined;
          let count = row && Number(row.reset_at || 0) > now ? Number(row.count || 0) : 0;
          let resetAt =
            row && Number(row.reset_at || 0) > now ? Number(row.reset_at) : now + windowMs;

          if (action === 'check') {
            return { blocked: count >= max, count };
          }
          if (action === 'check_consume' && count >= max) {
            return { blocked: true, count };
          }
          count += 1;
          if (count === 1 || !row || Number(row.reset_at || 0) <= now) {
            resetAt = now + windowMs;
          }
          this.ctx.storage.sql.exec(
            'INSERT INTO rate_limits (k, count, reset_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at',
            rlKey,
            count,
            resetAt
          );
          return { blocked: count >= max, count };
        }

        if (action === 'reset') {
          this.rateLimitMemory.delete(rlKey);
          return { blocked: false, count: 0 };
        }
        const existing = this.rateLimitMemory.get(rlKey);
        let count = existing && existing.resetAt > now ? existing.count : 0;
        let resetAt = existing && existing.resetAt > now ? existing.resetAt : now + windowMs;
        if (action === 'check') {
          return { blocked: count >= max, count };
        }
        if (action === 'check_consume' && count >= max) {
          return { blocked: true, count };
        }
        count += 1;
        if (count === 1) resetAt = now + windowMs;
        this.rateLimitMemory.set(rlKey, { count, resetAt });
        return { blocked: count >= max, count };
      });
      return jsonResponse(result);
    }

    if (url.pathname === '/do/allowlist-mutate' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        op?: unknown;
        email?: unknown;
        studioName?: unknown;
        enabled?: unknown;
        entries?: unknown;
        superAdmin?: unknown;
      } | null;
      const superAdmin =
        typeof body?.superAdmin === 'string' && body.superAdmin
          ? body.superAdmin.trim().toLowerCase()
          : getSuperAdminEmail(this.env);

      const res = await this.runSerialized(async () => {
        const [rawIsolated, rawStore] = await Promise.all([
          this.getRaw(AXZ_ALLOWLIST_KEY),
          this.getRaw(KV_STORE_KEY),
        ]);
        let merged: Record<string, AllowlistEntry> = {};
        if (rawStore) {
          try {
            const parsedStore = JSON.parse(rawStore) as Partial<StoreState>;
            if (parsedStore.allowlist && typeof parsedStore.allowlist === 'object') {
              merged = { ...parsedStore.allowlist };
            }
          } catch {
            // ignore
          }
        }
        if (rawIsolated) {
          try {
            const parsedIsolated = JSON.parse(rawIsolated) as Record<string, AllowlistEntry>;
            if (parsedIsolated && typeof parsedIsolated === 'object') {
              merged = { ...merged, ...parsedIsolated };
            }
          } catch {
            // ignore
          }
        }
        merged = seedAllowlist(merged, superAdmin);

        const now = new Date().toISOString();
        if (body?.op === 'upsert' && isValidEmail(body.email)) {
          const email = body.email.trim().toLowerCase();
          const studioName =
            typeof body.studioName === 'string' ? body.studioName.trim().slice(0, 120) : '';
          const enabled = email === superAdmin ? true : body.enabled !== false;
          const existing = merged[email];
          merged[email] = {
            email,
            studioName,
            enabled,
            isAdmin: email === superAdmin,
            createdAt: existing?.createdAt || now,
          };
          await this.putRaw(AXZ_ALLOWLIST_KEY, JSON.stringify(merged));
          return { status: 200, payload: { ok: true, entry: merged[email], allowlist: merged } };
        }

        if (body?.op === 'toggle' && isValidEmail(body.email)) {
          const email = body.email.trim().toLowerCase();
          const existing = merged[email];
          if (!existing) {
            return { status: 404, payload: { error: 'Email not found.' } };
          }
          merged[email] = {
            ...existing,
            enabled: email === superAdmin ? true : Boolean(body.enabled),
          };
          await this.putRaw(AXZ_ALLOWLIST_KEY, JSON.stringify(merged));
          return { status: 200, payload: { ok: true, entry: merged[email], allowlist: merged } };
        }

        if (body?.op === 'delete' && isValidEmail(body.email)) {
          const email = body.email.trim().toLowerCase();
          delete merged[email];
          if (rawStore) {
            try {
              const parsedStore = JSON.parse(rawStore) as Partial<StoreState>;
              if (parsedStore.allowlist && parsedStore.allowlist[email]) {
                delete parsedStore.allowlist[email];
                await this.putRaw(KV_STORE_KEY, JSON.stringify(parsedStore));
              }
            } catch {
              // ignore
            }
          }
          await this.putRaw(AXZ_ALLOWLIST_KEY, JSON.stringify(merged));
          return { status: 200, payload: { ok: true, allowlist: merged } };
        }

        if (body?.op === 'import' && Array.isArray(body.entries)) {
          let imported = 0;
          for (const item of body.entries) {
            if (item && typeof item === 'object' && isValidEmail((item as { email?: unknown }).email)) {
              const raw = item as { email: string; studioName?: unknown; enabled?: unknown };
              const email = raw.email.trim().toLowerCase();
              merged[email] = {
                email,
                studioName:
                  typeof raw.studioName === 'string' ? raw.studioName.trim().slice(0, 120) : '',
                enabled: email === superAdmin ? true : raw.enabled !== false,
                isAdmin: email === superAdmin,
                createdAt: merged[email]?.createdAt || now,
              };
              imported += 1;
            }
          }
          await this.putRaw(AXZ_ALLOWLIST_KEY, JSON.stringify(merged));
          return { status: 200, payload: { ok: true, imported, allowlist: merged } };
        }

        return { status: 400, payload: { error: 'Invalid allowlist mutation.' } };
      });
      return jsonResponse(res.payload, res.status);
    }

    const key = url.searchParams.get('key') || '';
    if (!key) {
      return jsonResponse({ error: 'Missing key.' }, 400);
    }

    if (url.pathname === '/do/kv') {
      if (request.method === 'GET') {
        const value = await this.getRaw(key);
        return jsonResponse({ value });
      }
      if (request.method === 'PUT') {
        const body = (await request.json().catch(() => null)) as { value?: unknown } | null;
        if (!body || typeof body.value !== 'string') {
          return jsonResponse({ error: 'Invalid value.' }, 400);
        }
        await this.runSerialized(() => this.putRaw(key, body.value as string));
        return jsonResponse({ ok: true });
      }
      if (request.method === 'DELETE') {
        await this.runSerialized(() => this.deleteRaw(key));
        return jsonResponse({ ok: true });
      }
    }

    if (url.pathname === '/do/list-prepend' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        item?: unknown;
        idField?: string;
        maxItems?: number;
      } | null;
      if (!body || body.item === undefined) {
        return jsonResponse({ error: 'Invalid payload.' }, 400);
      }
      await this.runSerialized(async () => {
        const raw = await this.getRaw(key);
        let list: unknown[] = [];
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) list = parsed;
          } catch {
            list = [];
          }
        }
        const idField = typeof body.idField === 'string' ? body.idField : '';
        const newItem = body.item;
        let next: unknown[];
        if (idField && newItem && typeof newItem === 'object') {
          const newId = (newItem as Record<string, unknown>)[idField];
          next = [
            newItem,
            ...list.filter(
              (existing) =>
                !(existing && typeof existing === 'object' && (existing as Record<string, unknown>)[idField] === newId)
            ),
          ];
        } else if (typeof newItem === 'string') {
          next = list.includes(newItem) ? list : [newItem, ...list];
        } else {
          next = [newItem, ...list];
        }
        const cap =
          typeof body.maxItems === 'number' && body.maxItems > 0 ? body.maxItems : 1000;
        await this.putRaw(key, JSON.stringify(next.slice(0, cap)));
      });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Not found.' }, 404);
  }
}

interface AllowlistEntry {
  email: string;
  studioName: string;
  enabled: boolean;
  isAdmin: boolean;
  createdAt: string;
}

interface WorkerGallery {
  id: string;
  slug: string;
  ownerEmail: string;
  studioName: string;
  clientName: string;
  driveFolderId: string;
  driveFolderUrl: string;
  targetCount: number | null;
  createdAt: string;
  submittedAt: string | null;
  whatsappNumber?: string;
  passcodeHash?: string;
}

interface WorkerSelection {
  filename: string;
  drive_file_id: string;
  selected_at: string;
}

interface SubmissionNotification {
  id: string;
  gallerySlug: string;
  ownerEmail: string;
  studioName: string;
  clientName: string;
  driveFolderId?: string;
  selectedCount: number;
  submittedAt: string;
  read: boolean;
  csv?: string;
  selections?: WorkerSelection[];
}

interface StoreState {
  allowlist: Record<string, AllowlistEntry>;
  galleries: Record<string, WorkerGallery>;
  selections: Record<string, WorkerSelection[]>;
  notifications: SubmissionNotification[];
}

interface SessionPayload {
  email: string;
  isAdmin: boolean;
  exp: number;
}

interface GalleryUnlockPayload {
  kind: 'gallery_unlock';
  slug: string;
  pv: string;
  exp: number;
}

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const GALLERY_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const PIN_RATE_LIMIT_MAX = 10;
const PIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX = 30;
const AUTH_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const KV_STORE_KEY = 'axiozent_pick_store_v1';
const AXZ_ALLOWLIST_KEY = 'axz_allowlist_v1';

const SAMPLE_ASSETS = [
  '/src/assets/images/sample_wedding_ceremony_1797083683625.jpg',
  '/src/assets/images/sample_bridal_portrait_1797083683614.jpg',
  '/src/assets/images/sample_reception_toast_1797083683812.jpg',
  '/src/assets/images/sample_architectural_couple_1797083683637.jpg',
  '/src/assets/images/sample_detail_rings_1797083684704.jpg',
  '/src/assets/images/hero_studio_culling_1797083684236.jpg',
];

const KV_SECRET_KEY = 'axz_session_secret_v1';
let cachedSessionSecret = '';
const memoryStoreCache: { data: StoreState | null } = { data: null };
const workerRateLimits = new Map<string, { count: number; resetAt: number }>();

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function resolvePersistentKv(env: WorkerEnv): KVNamespaceLike | null {
  if (env.AXIOZENT_DO) {
    const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
    const stub = env.AXIOZENT_DO.get(id);
    return {
      async get(key: string): Promise<string | null> {
        const res = await stub.fetch(`https://do.internal/do/kv?key=${encodeURIComponent(key)}`);
        if (!res.ok) return null;
        const data = (await res.json().catch(() => null)) as { value?: unknown } | null;
        return typeof data?.value === 'string' ? data.value : null;
      },
      async put(key: string, value: string): Promise<void> {
        await stub.fetch(`https://do.internal/do/kv?key=${encodeURIComponent(key)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value }),
        });
      },
      async delete(key: string): Promise<void> {
        await stub.fetch(`https://do.internal/do/kv?key=${encodeURIComponent(key)}`, {
          method: 'DELETE',
        });
      },
    };
  }
  return env.AXIOZENT_KV || null;
}

async function doListPrepend(
  env: WorkerEnv,
  key: string,
  item: unknown,
  idField?: string,
  maxItems?: number
): Promise<boolean> {
  if (!env.AXIOZENT_DO) return false;
  try {
    const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
    const stub = env.AXIOZENT_DO.get(id);
    const res = await stub.fetch(`https://do.internal/do/list-prepend?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item, idField, maxItems }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function doBroadcastSync(
  env: WorkerEnv,
  ownerEmail: string,
  slug: string,
  submitted: boolean
): Promise<void> {
  if (!env.AXIOZENT_DO) return;
  try {
    const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
    const stub = env.AXIOZENT_DO.get(id);
    await stub.fetch('https://do.internal/do/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerEmail, slug, submitted }),
    });
  } catch {
    // ignore broadcast failures
  }
}

function escapeCsvCellWorker(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildWorkerCsv(rows: WorkerSelection[]): string {
  const header = 'filename,drive_file_id,selected_at';
  const lines = rows.map((r) =>
    [
      escapeCsvCellWorker(r.filename),
      escapeCsvCellWorker(r.drive_file_id),
      escapeCsvCellWorker(r.selected_at),
    ].join(',')
  );
  return [header, ...lines].join('\r\n');
}

async function getSessionSecret(env: WorkerEnv): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim()) {
    return env.SESSION_SECRET.trim();
  }
  if (cachedSessionSecret) {
    return cachedSessionSecret;
  }
  const kv = resolvePersistentKv(env);
  if (kv) {
    try {
      const existing = await kv.get(KV_SECRET_KEY);
      if (existing && existing.length >= 32) {
        cachedSessionSecret = existing;
        return existing;
      }
      const buf = new Uint8Array(32);
      crypto.getRandomValues(buf);
      const generated = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
      await kv.put(KV_SECRET_KEY, generated);
      cachedSessionSecret = generated;
      return generated;
    } catch {
      // fall through to deterministic cross-isolate secret
    }
  }
  cachedSessionSecret = await sha256Hex(
    `axz-worker-session-v1:${getSuperAdminEmail(env)}:${env.GOOGLE_DRIVE_API_KEY || ''}`
  );
  return cachedSessionSecret;
}

function getSuperAdminEmail(env: WorkerEnv): string {
  return (env.SUPER_ADMIN_EMAIL || 'photoatsiddhimovies@gmail.com').trim().toLowerCase();
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded && forwarded.trim()) return forwarded.split(',')[0].trim();
  return 'unknown';
}

async function runRateLimit(
  env: WorkerEnv,
  key: string,
  action: 'check' | 'consume' | 'reset' | 'check_consume',
  max: number,
  windowMs: number
): Promise<{ blocked: boolean; count: number }> {
  if (env.AXIOZENT_DO) {
    try {
      const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
      const stub = env.AXIOZENT_DO.get(id);
      const res = await stub.fetch('https://do.internal/do/rate-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, action, max, windowMs }),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          blocked?: boolean;
          count?: number;
        } | null;
        if (data && typeof data.blocked === 'boolean') {
          return { blocked: data.blocked, count: Number(data.count || 0) };
        }
      }
    } catch {
      // fall back to isolate map
    }
  }

  const now = Date.now();
  if (action === 'reset') {
    workerRateLimits.delete(key);
    return { blocked: false, count: 0 };
  }
  const existing = workerRateLimits.get(key);
  let count = existing && existing.resetAt > now ? existing.count : 0;
  let resetAt = existing && existing.resetAt > now ? existing.resetAt : now + windowMs;
  if (action === 'check') {
    return { blocked: count >= max, count };
  }
  if (action === 'check_consume' && count >= max) {
    return { blocked: true, count };
  }
  count += 1;
  if (count === 1) resetAt = now + windowMs;
  workerRateLimits.set(key, { count, resetAt });
  return { blocked: count >= max, count };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cache-Control': 'no-store',
    },
  });
}

function buildSamplePhotos(count = 30) {
  const scenes = [
    'Ceremony_Arch',
    'Bridal_Window',
    'Reception_Toast',
    'Coastal_Terrace',
    'Detail_Rings',
    'Studio_Proof',
  ];
  return Array.from({ length: count }, (_, idx) => {
    const asset = SAMPLE_ASSETS[idx % SAMPLE_ASSETS.length];
    const num = String(idx + 1).padStart(3, '0');
    const scene = scenes[idx % scenes.length];
    return {
      id: `sample_drive_id_${num}`,
      name: `AXZ_${num}_${scene}.JPG`,
      mimeType: 'image/jpeg',
      thumbnailUrl: asset,
      previewUrl: asset,
    };
  });
}

function seedAllowlist(
  allowlist: Record<string, AllowlistEntry>,
  superAdmin: string
): Record<string, AllowlistEntry> {
  const now = new Date().toISOString();
  const next = { ...allowlist };
  next[superAdmin] = {
    email: superAdmin,
    studioName: next[superAdmin]?.studioName || 'Axiozent Studio',
    enabled: true,
    isAdmin: true,
    createdAt: next[superAdmin]?.createdAt || now,
  };
  if (!next['studio@axiozent.com']) {
    next['studio@axiozent.com'] = {
      email: 'studio@axiozent.com',
      studioName: 'Axiozent Creative Collective',
      enabled: true,
      isAdmin: false,
      createdAt: now,
    };
  }
  return next;
}

function createInitialStore(superAdmin: string): StoreState {
  return {
    allowlist: seedAllowlist({}, superAdmin),
    galleries: {
      'demo-editorial-wedding': {
        id: 'gal_demo_01',
        slug: 'demo-editorial-wedding',
        ownerEmail: superAdmin,
        studioName: 'Axiozent Studio',
        clientName: 'Elena & Marcus — Editorial Wedding',
        driveFolderId: 'demo',
        driveFolderUrl: 'https://drive.google.com/drive/folders/demo',
        targetCount: 15,
        createdAt: '2026-12-01T10:00:00.000Z',
        submittedAt: null,
        whatsappNumber: '',
      },
    },
    selections: {
      'demo-editorial-wedding': [],
    },
    notifications: [],
  };
}

async function loadStore(env: WorkerEnv): Promise<StoreState> {
  const superAdmin = getSuperAdminEmail(env);
  const kv = resolvePersistentKv(env);
  if (kv) {
    try {
      const [raw, rawIsolatedAllowlist] = await Promise.all([
        kv.get(KV_STORE_KEY),
        kv.get(AXZ_ALLOWLIST_KEY),
      ]);
      const parsed = raw ? (JSON.parse(raw) as Partial<StoreState>) : {};
      const isolatedAllowlist = rawIsolatedAllowlist
        ? (JSON.parse(rawIsolatedAllowlist) as Record<string, AllowlistEntry>)
        : {};
      const mergedAllowlist = {
        ...(parsed.allowlist || {}),
        ...(isolatedAllowlist && typeof isolatedAllowlist === 'object' ? isolatedAllowlist : {}),
      };
      return {
        allowlist: seedAllowlist(mergedAllowlist, superAdmin),
        galleries: parsed.galleries || createInitialStore(superAdmin).galleries,
        selections: parsed.selections || {},
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      };
    } catch {
      // fall through
    }
  }
  if (!memoryStoreCache.data) {
    memoryStoreCache.data = createInitialStore(superAdmin);
  } else {
    memoryStoreCache.data.allowlist = seedAllowlist(memoryStoreCache.data.allowlist, superAdmin);
    if (!Array.isArray(memoryStoreCache.data.notifications)) {
      memoryStoreCache.data.notifications = [];
    }
  }
  return memoryStoreCache.data;
}

async function saveStore(env: WorkerEnv, data: StoreState): Promise<void> {
  memoryStoreCache.data = data;
  const kv = resolvePersistentKv(env);
  if (kv) {
    try {
      await kv.put(KV_STORE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage write errors in fallback
    }
  }
}

async function saveAllowlistFallback(
  env: WorkerEnv,
  store: StoreState,
  allowlist: Record<string, AllowlistEntry>
): Promise<void> {
  store.allowlist = allowlist;
  const kv = resolvePersistentKv(env);
  if (kv) {
    await Promise.all([
      kv.put(AXZ_ALLOWLIST_KEY, JSON.stringify(allowlist)).catch(() => {}),
      saveStore(env, store),
    ]);
  } else {
    memoryStoreCache.data = store;
  }
}

async function mutateAllowlistDo(
  env: WorkerEnv,
  payload: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  if (!env.AXIOZENT_DO) return null;
  try {
    const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
    const stub = env.AXIOZENT_DO.get(id);
    const res = await stub.fetch('https://do.internal/do/allowlist-mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, superAdmin: getSuperAdminEmail(env) }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  } catch {
    return null;
  }
}

function selectionKvKey(slug: string): string {
  return `axz_sel:${slug}`;
}

function galleryKvKey(slug: string): string {
  return `axz_gal:${slug}`;
}

function ownerGalleriesKvKey(email: string): string {
  return `axz_owner_gals:${email.trim().toLowerCase()}`;
}

function ownerNotificationsKvKey(email: string): string {
  return `axz_notif:${email.trim().toLowerCase()}`;
}

async function kvGetJson<T>(env: WorkerEnv, key: string): Promise<T | null> {
  const kv = resolvePersistentKv(env);
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function kvPutJson(env: WorkerEnv, key: string, value: unknown): Promise<void> {
  const kv = resolvePersistentKv(env);
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value));
  } catch {
    // ignore storage write errors
  }
}

async function loadGallery(
  env: WorkerEnv,
  store: StoreState,
  slug: string
): Promise<WorkerGallery | null> {
  const isolated = await kvGetJson<WorkerGallery>(env, galleryKvKey(slug));
  if (isolated && isolated.slug === slug) {
    return isolated;
  }
  return store.galleries[slug] || null;
}

async function saveGalleryIsolated(
  env: WorkerEnv,
  store: StoreState,
  gallery: WorkerGallery
): Promise<void> {
  store.galleries[gallery.slug] = gallery;
  const kv = resolvePersistentKv(env);
  if (!kv) {
    await saveStore(env, store);
    return;
  }
  const owner = gallery.ownerEmail.trim().toLowerCase();
  const slugIndexKey = ownerGalleriesKvKey(owner);
  if (env.AXIOZENT_DO) {
    await Promise.all([
      kvPutJson(env, galleryKvKey(gallery.slug), gallery),
      doListPrepend(env, slugIndexKey, gallery.slug, undefined, 2000),
    ]);
    return;
  }
  const existingSlugs = (await kvGetJson<string[]>(env, slugIndexKey)) || [];
  const nextSlugs = existingSlugs.includes(gallery.slug)
    ? existingSlugs
    : [gallery.slug, ...existingSlugs];
  await Promise.all([
    kvPutJson(env, galleryKvKey(gallery.slug), gallery),
    kvPutJson(env, slugIndexKey, nextSlugs),
  ]);
}

async function deleteGalleryIsolated(
  env: WorkerEnv,
  store: StoreState,
  slug: string,
  ownerEmail: string
): Promise<void> {
  const normalizedOwner = ownerEmail.trim().toLowerCase();
  delete store.galleries[slug];
  delete store.selections[slug];
  const kv = resolvePersistentKv(env);
  if (!kv) {
    await saveStore(env, store);
    return;
  }
  const existingSlugs =
    (await kvGetJson<string[]>(env, ownerGalleriesKvKey(normalizedOwner))) || [];
  const nextSlugs = existingSlugs.filter((s) => s !== slug);
  await Promise.all([
    kv.delete?.(galleryKvKey(slug)).catch(() => {}),
    kv.delete?.(selectionKvKey(slug)).catch(() => {}),
    kvPutJson(env, ownerGalleriesKvKey(normalizedOwner), nextSlugs),
  ]);
}

async function listOwnerGalleries(
  env: WorkerEnv,
  store: StoreState,
  ownerEmail: string
): Promise<WorkerGallery[]> {
  const normalized = ownerEmail.trim().toLowerCase();
  const slugSet = new Set<string>();
  for (const g of Object.values(store.galleries)) {
    if (g.ownerEmail.toLowerCase() === normalized) {
      slugSet.add(g.slug);
    }
  }
  if (resolvePersistentKv(env)) {
    const indexed = (await kvGetJson<string[]>(env, ownerGalleriesKvKey(normalized))) || [];
    for (const s of indexed) slugSet.add(s);
  }
  const loaded = await Promise.all(
    Array.from(slugSet).map((slug) => loadGallery(env, store, slug))
  );
  return loaded.filter(
    (g): g is WorkerGallery => Boolean(g) && g!.ownerEmail.toLowerCase() === normalized
  );
}

async function listAllGalleriesForAdmin(
  env: WorkerEnv,
  store: StoreState
): Promise<WorkerGallery[]> {
  const slugSet = new Set<string>(Object.keys(store.galleries));
  if (resolvePersistentKv(env)) {
    const owners = Object.keys(store.allowlist);
    const ownerIndexes = await Promise.all(
      owners.map((email) => kvGetJson<string[]>(env, ownerGalleriesKvKey(email)))
    );
    for (const list of ownerIndexes) {
      if (Array.isArray(list)) {
        for (const s of list) slugSet.add(s);
      }
    }
  }
  const loaded = await Promise.all(
    Array.from(slugSet).map((slug) => loadGallery(env, store, slug))
  );
  return loaded.filter((g): g is WorkerGallery => Boolean(g));
}

async function loadOwnerNotifications(
  env: WorkerEnv,
  store: StoreState,
  ownerEmail: string
): Promise<SubmissionNotification[]> {
  const normalized = ownerEmail.trim().toLowerCase();
  const isolated = (await kvGetJson<SubmissionNotification[]>(
    env,
    ownerNotificationsKvKey(normalized)
  )) || [];
  const legacy = (store.notifications || []).filter(
    (n) => n.ownerEmail && n.ownerEmail.toLowerCase() === normalized
  );
  const byId = new Map<string, SubmissionNotification>();
  for (const item of [...isolated, ...legacy]) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.submittedAt.localeCompare(a.submittedAt)
  );
}

async function saveOwnerNotifications(
  env: WorkerEnv,
  store: StoreState,
  ownerEmail: string,
  notifications: SubmissionNotification[]
): Promise<void> {
  const normalized = ownerEmail.trim().toLowerCase();
  const kv = resolvePersistentKv(env);
  if (!kv || !normalized) {
    const others = (store.notifications || []).filter(
      (n) => n.ownerEmail.toLowerCase() !== normalized
    );
    store.notifications = [...notifications, ...others].slice(0, 200);
    await saveStore(env, store);
    return;
  }
  await kvPutJson(env, ownerNotificationsKvKey(normalized), notifications.slice(0, 100));
}

async function appendOwnerNotification(
  env: WorkerEnv,
  store: StoreState,
  ownerEmail: string,
  notification: SubmissionNotification
): Promise<void> {
  const normalized = ownerEmail.trim().toLowerCase();
  if (normalized && env.AXIOZENT_DO) {
    const ok = await doListPrepend(
      env,
      ownerNotificationsKvKey(normalized),
      notification,
      'id',
      100
    );
    if (ok) return;
  }
  const existingNotifs = await loadOwnerNotifications(env, store, normalized);
  const updatedNotifs = [
    notification,
    ...existingNotifs.filter((n) => n.id !== notification.id),
  ].slice(0, 100);
  await saveOwnerNotifications(env, store, normalized, updatedNotifs);
}

async function loadGallerySelections(
  env: WorkerEnv,
  store: StoreState,
  slug: string
): Promise<WorkerSelection[]> {
  if (resolvePersistentKv(env)) {
    const parsed = await kvGetJson<unknown>(env, selectionKvKey(slug));
    if (Array.isArray(parsed)) {
      return parsed as WorkerSelection[];
    }
  }
  return store.selections[slug] || [];
}

async function saveGallerySelections(
  env: WorkerEnv,
  store: StoreState,
  slug: string,
  selections: WorkerSelection[]
): Promise<void> {
  store.selections[slug] = selections;
  if (resolvePersistentKv(env)) {
    await kvPutJson(env, selectionKvKey(slug), selections);
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function signToken(payload: SessionPayload, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const body = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  const sig = base64UrlEncode(new Uint8Array(sigBuf));
  return `${body}.${sig}`;
}

async function verifyToken(token: string, secret: string): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  try {
    const sigBytes = base64UrlDecode(sig);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const valid = await crypto.subtle.verify('HMAC', key, sigBuffer, enc.encode(body));
    if (!valid) return null;
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(body))) as SessionPayload;
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function signGalleryUnlockToken(
  slug: string,
  passcodeHash: string,
  secret: string
): Promise<string> {
  const payload: GalleryUnlockPayload = {
    kind: 'gallery_unlock',
    slug,
    pv: passcodeHash.slice(0, 16),
    exp: Date.now() + GALLERY_TOKEN_TTL_MS,
  };
  const enc = new TextEncoder();
  const body = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  const sig = base64UrlEncode(new Uint8Array(sigBuf));
  return `${body}.${sig}`;
}

async function verifyGalleryUnlockToken(
  token: string,
  slug: string,
  passcodeHash: string,
  secret: string
): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  try {
    const sigBytes = base64UrlDecode(sig);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const valid = await crypto.subtle.verify('HMAC', key, sigBuffer, enc.encode(body));
    if (!valid) return false;
    const parsed = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(body))
    ) as GalleryUnlockPayload;
    if (
      !parsed ||
      parsed.kind !== 'gallery_unlock' ||
      parsed.slug !== slug ||
      parsed.pv !== passcodeHash.slice(0, 16) ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function authenticateRequest(
  request: Request,
  env: WorkerEnv,
  store: StoreState
): Promise<SessionPayload | null> {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const payload = await verifyToken(token, await getSessionSecret(env));
  if (!payload) return null;
  const entry = store.allowlist[payload.email];
  if (!entry || !entry.enabled) return null;
  return {
    ...payload,
    isAdmin: payload.email === getSuperAdminEmail(env) || entry.isAdmin,
  };
}

async function verifyGalleryAccess(
  request: Request,
  env: WorkerEnv,
  gallery: WorkerGallery,
  auth: SessionPayload | null
): Promise<boolean> {
  if (!gallery.passcodeHash) return true;
  if (auth && (auth.isAdmin || gallery.ownerEmail.toLowerCase() === auth.email)) {
    return true;
  }
  const galleryToken = (request.headers.get('x-gallery-token') || '').trim();
  if (!galleryToken) return false;
  return verifyGalleryUnlockToken(
    galleryToken,
    gallery.slug,
    gallery.passcodeHash,
    await getSessionSecret(env)
  );
}

function isValidFolderId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(value);
}

function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{3,80}$/.test(value);
}

function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) && value.length <= 160;
}

function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

async function hashWorkerPasscode(slug: string, passcode: string): Promise<string> {
  const input = new TextEncoder().encode(`axz-pick-v1:${slug}:${passcode.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  if (!isValidSha256Hex(a) || !isValidSha256Hex(b) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toPublicGallery(gallery: WorkerGallery) {
  const { passcodeHash, ...rest } = gallery;
  return {
    ...rest,
    hasPasscode: Boolean(passcodeHash),
  };
}

function toRedactedGallery(gallery: WorkerGallery) {
  return {
    id: gallery.id,
    slug: gallery.slug,
    ownerEmail: '',
    studioName: gallery.studioName,
    clientName: gallery.clientName,
    driveFolderId: '',
    driveFolderUrl: '',
    targetCount: gallery.targetCount,
    createdAt: gallery.createdAt,
    submittedAt: gallery.submittedAt,
    whatsappNumber: '',
    hasPasscode: true,
  };
}

function upgradeDriveThumb(url: string | undefined, fileId: string, size: number): string {
  if (url && /^https:\/\/[a-zA-Z0-9.-]+\.googleusercontent\.com\//.test(url)) {
    return url.replace(/=s\d+(-[a-zA-Z0-9]+)?$/, `=s${size}`);
  }
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${size}`;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

async function fetchPublicDriveFolderHtml(folderId: string) {
  const viewUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
  const res = await fetch(viewUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const entryRegex =
    /id="entry-([a-zA-Z0-9_-]{10,128})"[\s\S]{0,1200}?<div class="flip-entry-title">([^<]+)<\/div>/g;
  const files: Array<{
    id: string;
    name: string;
    mimeType: string;
    thumbnailUrl: string;
    previewUrl: string;
  }> = [];
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(html)) !== null && files.length < 2000) {
    const id = match[1];
    const name = decodeHtmlEntities(match[2].trim());
    if (/\.(jpe?g|png|webp|gif|heic|bmp)$/i.test(name)) {
      files.push({
        id,
        name,
        mimeType: 'image/jpeg',
        thumbnailUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w600`,
        previewUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1600`,
      });
    }
  }
  return files;
}

function computeGalleryCounts(galleries: WorkerGallery[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of galleries) {
    const owner = g.ownerEmail.toLowerCase();
    counts[owner] = (counts[owner] || 0) + 1;
  }
  return counts;
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const superAdmin = getSuperAdminEmail(env);

  if (path === '/api/health' && method === 'GET') {
    return jsonResponse({ status: 'ok', runtime: 'cloudflare-worker' });
  }

  if (path === '/api/live' && method === 'GET') {
    if (!env.AXIOZENT_DO) {
      return jsonResponse({ error: 'Live WebSocket stream requires Durable Object binding.' }, 501);
    }
    const id = env.AXIOZENT_DO.idFromName('axiozent-pick-global-v1');
    const stub = env.AXIOZENT_DO.get(id);
    return stub.fetch(new Request('https://do.internal/do/live', request));
  }

  if (path === '/api/config' && method === 'GET') {
    return jsonResponse({
      driveApiConfigured: Boolean(env.GOOGLE_DRIVE_API_KEY?.trim()),
      persistentStorage: Boolean(env.AXIOZENT_DO || env.AXIOZENT_KV),
      realtimeSse: false,
      realtimeWs: Boolean(env.AXIOZENT_DO),
    });
  }

  if (path === '/api/auth/session' && method === 'POST') {
    const authRl = await runRateLimit(
      env,
      `auth:${getClientIp(request)}`,
      'check_consume',
      AUTH_RATE_LIMIT_MAX + 1,
      AUTH_RATE_LIMIT_WINDOW_MS
    );
    if (authRl.blocked) {
      return jsonResponse(
        { error: 'Too many sign-in attempts. Please wait a minute and try again.' },
        429
      );
    }

    const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
    if (!isValidEmail(body?.email)) {
      return jsonResponse({ error: 'Enter a valid email address.' }, 400);
    }
    const email = body.email.trim().toLowerCase();
    const store = await loadStore(env);
    const entry = store.allowlist[email];
    const approved = Boolean(entry && entry.enabled);
    const isAdmin = approved && (email === superAdmin || Boolean(entry?.isAdmin));

    if (!approved) {
      return jsonResponse({
        approved: false,
        isAdmin: false,
        email,
      });
    }

    const token = await signToken(
      { email, isAdmin, exp: Date.now() + TOKEN_TTL_MS },
      await getSessionSecret(env)
    );
    return jsonResponse({
      approved: true,
      isAdmin,
      email,
      studioName: entry?.studioName || '',
      ...(isAdmin ? { superAdminEmail: superAdmin } : {}),
      token,
    });
  }

  if (path === '/api/drive-files' && method === 'GET') {
    const folderId = url.searchParams.get('folderId');
    const useSample = url.searchParams.get('sample') === '1';

    if (!isValidFolderId(folderId)) {
      return jsonResponse({ error: 'Invalid Google Drive folder ID format.' }, 400);
    }

    if (useSample || folderId === 'demo') {
      return jsonResponse({
        source: 'sample-fallback',
        folderId,
        notice: 'Serving 30 sample editorial proofs.',
        files: buildSamplePhotos(30),
      });
    }

    const apiKey = env.GOOGLE_DRIVE_API_KEY?.trim();
    if (apiKey) {
      try {
        const files: Array<{
          id: string;
          name: string;
          mimeType: string;
          thumbnailUrl: string;
          previewUrl: string;
        }> = [];
        let pageToken: string | undefined;

        do {
          const params = new URLSearchParams({
            q: `'${folderId}' in parents and mimeType contains 'image/' and trashed = false`,
            fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)',
            pageSize: '200',
            orderBy: 'name',
            key: apiKey,
          });
          if (pageToken) params.set('pageToken', pageToken);

          const driveRes = await fetch(
            `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
            { headers: { Accept: 'application/json' } }
          );
          if (!driveRes.ok) {
            return jsonResponse(
              {
                error:
                  driveRes.status === 404 || driveRes.status === 403
                    ? 'Folder is not publicly accessible or Drive API rejected the request. Ensure "Anyone with the link" can view.'
                    : 'Unable to fetch files from Google Drive API.',
              },
              driveRes.status === 404 ? 404 : 502
            );
          }

          const data = (await driveRes.json()) as {
            nextPageToken?: string;
            files?: Array<{
              id: string;
              name: string;
              mimeType: string;
              thumbnailLink?: string;
            }>;
          };
          for (const item of data.files || []) {
            if (!item.id || !item.name) continue;
            files.push({
              id: item.id,
              name: item.name,
              mimeType: item.mimeType || 'image/jpeg',
              thumbnailUrl: upgradeDriveThumb(item.thumbnailLink, item.id, 600),
              previewUrl: upgradeDriveThumb(item.thumbnailLink, item.id, 1600),
            });
          }
          pageToken = data.nextPageToken;
        } while (pageToken && files.length < 2000);

        return jsonResponse({ source: 'google-drive', folderId, files });
      } catch {
        return jsonResponse({ error: 'Network error communicating with Google Drive API.' }, 502);
      }
    }

    // No GOOGLE_DRIVE_API_KEY configured: attempt public Drive folder view parse, else return helpful message / fallback
    try {
      const publicFiles = await fetchPublicDriveFolderHtml(folderId);
      if (publicFiles && publicFiles.length > 0) {
        return jsonResponse({
          source: 'google-drive-public',
          folderId,
          files: publicFiles,
        });
      }
    } catch {
      // fall through
    }

    return jsonResponse({
      source: 'sample-fallback',
      folderId,
      notice:
        'GOOGLE_DRIVE_API_KEY is not configured and no public image index was returned; serving 30 sample editorial proofs for testing.',
      files: buildSamplePhotos(30),
    });
  }

  if (path === '/api/drive-image' && method === 'GET') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const fileId = url.searchParams.get('fileId');
    if (typeof fileId !== 'string' || !/^[a-zA-Z0-9_-]{10,128}$/.test(fileId)) {
      return jsonResponse({ error: 'Invalid Google Drive file ID.' }, 400);
    }

    const apiKey = env.GOOGLE_DRIVE_API_KEY?.trim();
    const candidates: string[] = [];
    if (apiKey) {
      candidates.push(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(apiKey)}`
      );
    }
    candidates.push(
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w2400`
    );

    for (const targetUrl of candidates) {
      try {
        const upstream = await fetch(targetUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          redirect: 'follow',
        });
        if (!upstream.ok) continue;
        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        if (!ct.startsWith('image/')) continue;
        const buf = await upstream.arrayBuffer();
        if (buf.byteLength === 0 || buf.byteLength > 35 * 1024 * 1024) continue;
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': ct.split(';')[0],
            'Cache-Control': 'private, max-age=300',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      } catch {
        // try next source
      }
    }

    return jsonResponse({ error: 'Unable to fetch image bytes from Google Drive.' }, 404);
  }

  if (path === '/api/admin/allowlist' || path.startsWith('/api/admin/allowlist/')) {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);
    if (!auth.isAdmin) return jsonResponse({ error: 'Super Admin privileges required.' }, 403);

    if (path === '/api/admin/allowlist' && method === 'GET') {
      const allowlist = Object.values(store.allowlist).sort((a, b) => {
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
      const allGalleries = await listAllGalleriesForAdmin(env, store);
      return jsonResponse({
        allowlist,
        galleryCounts: computeGalleryCounts(allGalleries),
      });
    }

    if (path === '/api/admin/allowlist' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        email?: unknown;
        studioName?: unknown;
        enabled?: unknown;
      } | null;
      if (!isValidEmail(body?.email)) {
        return jsonResponse({ error: 'Invalid email address.' }, 400);
      }
      const email = body.email.trim().toLowerCase();
      const studioName =
        typeof body.studioName === 'string' ? body.studioName.trim().slice(0, 120) : '';
      const enabled = email === superAdmin ? true : body.enabled !== false;

      const doRes = await mutateAllowlistDo(env, {
        op: 'upsert',
        email,
        studioName,
        enabled,
      });
      if (doRes) {
        return jsonResponse(doRes.data, doRes.status);
      }

      const existing = store.allowlist[email];
      store.allowlist[email] = {
        email,
        studioName,
        enabled,
        isAdmin: email === superAdmin,
        createdAt: existing?.createdAt || new Date().toISOString(),
      };
      await saveAllowlistFallback(env, store, store.allowlist);
      return jsonResponse({ ok: true, entry: store.allowlist[email] });
    }

    if (path === '/api/admin/allowlist/import' && method === 'POST') {
      const body = (await request.json().catch(() => null)) as { allowlist?: unknown } | null;
      if (!Array.isArray(body?.allowlist) || body.allowlist.length > 2000) {
        return jsonResponse({ error: 'Invalid allowlist import payload.' }, 400);
      }
      const doRes = await mutateAllowlistDo(env, {
        op: 'import',
        entries: body.allowlist,
      });
      if (doRes) {
        return jsonResponse(doRes.data, doRes.status);
      }

      let imported = 0;
      const now = new Date().toISOString();
      for (const item of body.allowlist) {
        if (item && typeof item === 'object' && isValidEmail((item as { email?: unknown }).email)) {
          const raw = item as { email: string; studioName?: unknown; enabled?: unknown };
          const email = raw.email.trim().toLowerCase();
          store.allowlist[email] = {
            email,
            studioName: typeof raw.studioName === 'string' ? raw.studioName.trim().slice(0, 120) : '',
            enabled: email === superAdmin ? true : raw.enabled !== false,
            isAdmin: email === superAdmin,
            createdAt: store.allowlist[email]?.createdAt || now,
          };
          imported += 1;
        }
      }
      await saveAllowlistFallback(env, store, store.allowlist);
      return jsonResponse({ ok: true, imported });
    }

    const emailParam = decodeURIComponent(path.replace('/api/admin/allowlist/', '')).trim().toLowerCase();
    if (!isValidEmail(emailParam)) {
      return jsonResponse({ error: 'Invalid email address.' }, 400);
    }
    if (emailParam === superAdmin) {
      return jsonResponse({ error: 'Super Admin account cannot be modified.' }, 400);
    }

    if (method === 'PATCH') {
      const body = (await request.json().catch(() => null)) as { enabled?: unknown } | null;
      const doRes = await mutateAllowlistDo(env, {
        op: 'toggle',
        email: emailParam,
        enabled: Boolean(body?.enabled),
      });
      if (doRes) {
        return jsonResponse(doRes.data, doRes.status);
      }

      const existing = store.allowlist[emailParam];
      if (!existing) return jsonResponse({ error: 'Email not found.' }, 404);
      store.allowlist[emailParam] = { ...existing, enabled: Boolean(body?.enabled) };
      await saveAllowlistFallback(env, store, store.allowlist);
      return jsonResponse({ ok: true, entry: store.allowlist[emailParam] });
    }

    if (method === 'DELETE') {
      const doRes = await mutateAllowlistDo(env, {
        op: 'delete',
        email: emailParam,
      });
      if (doRes) {
        return jsonResponse(doRes.data, doRes.status);
      }

      delete store.allowlist[emailParam];
      await saveAllowlistFallback(env, store, store.allowlist);
      return jsonResponse({ ok: true });
    }
  }

  if (path === '/api/galleries' && method === 'GET') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const owned = (
      auth.isAdmin
        ? await listAllGalleriesForAdmin(env, store)
        : await listOwnerGalleries(env, store, auth.email)
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const list = await Promise.all(
      owned.map(async (g) => {
        const sels = await loadGallerySelections(env, store, g.slug);
        return {
          ...toPublicGallery(g),
          selectionCount: sels.length,
        };
      })
    );

    return jsonResponse({ galleries: list });
  }

  if (path === '/api/galleries' && method === 'POST') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const body = (await request.json().catch(() => null)) as
      | (Partial<WorkerGallery> & { clearPasscode?: unknown })
      | null;
    if (
      !body ||
      !isValidSlug(body.slug) ||
      typeof body.studioName !== 'string' ||
      typeof body.clientName !== 'string' ||
      !isValidFolderId(body.driveFolderId)
    ) {
      return jsonResponse({ error: 'Invalid gallery payload.' }, 400);
    }

    const existing = await loadGallery(env, store, body.slug);
    if (existing && !auth.isAdmin && existing.ownerEmail.toLowerCase() !== auth.email) {
      return jsonResponse({ error: 'Forbidden.' }, 403);
    }

    let nextPasscodeHash = existing?.passcodeHash || '';
    if (body.clearPasscode === true) {
      nextPasscodeHash = '';
    } else if (isValidSha256Hex(body.passcodeHash)) {
      nextPasscodeHash = body.passcodeHash;
    }

    const requestedOwner =
      auth.isAdmin && isValidEmail(body.ownerEmail) ? body.ownerEmail.trim().toLowerCase() : '';
    const gallery: WorkerGallery = {
      id: existing?.id || (typeof body.id === 'string' ? body.id.slice(0, 64) : `gal_${Date.now()}`),
      slug: body.slug,
      ownerEmail: existing ? existing.ownerEmail : requestedOwner || auth.email,
      studioName: body.studioName.trim().slice(0, 120),
      clientName: body.clientName.trim().slice(0, 160),
      driveFolderId: body.driveFolderId,
      driveFolderUrl:
        typeof body.driveFolderUrl === 'string'
          ? body.driveFolderUrl.slice(0, 500)
          : `https://drive.google.com/drive/folders/${body.driveFolderId}`,
      targetCount:
        typeof body.targetCount === 'number' && Number.isFinite(body.targetCount) && body.targetCount > 0
          ? Math.min(Math.round(body.targetCount), 10000)
          : null,
      createdAt: existing?.createdAt || (typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString()),
      submittedAt: existing?.submittedAt || (typeof body.submittedAt === 'string' ? body.submittedAt : null),
      whatsappNumber:
        typeof body.whatsappNumber === 'string'
          ? body.whatsappNumber.replace(/[^0-9+]/g, '').slice(0, 20)
          : '',
      passcodeHash: nextPasscodeHash,
    };

    await saveGalleryIsolated(env, store, gallery);
    return jsonResponse({ ok: true, gallery: toPublicGallery(gallery) });
  }

  if (path.startsWith('/api/galleries/')) {
    const remainder = path.replace('/api/galleries/', '');
    if (remainder.endsWith('/verify-passcode') && method === 'POST') {
      const slug = remainder.slice(0, -'/verify-passcode'.length);
      if (!isValidSlug(slug)) {
        return jsonResponse({ error: 'Invalid gallery slug.' }, 400);
      }
      const rateKey = `pin:${getClientIp(request)}:${slug}`;
      const preCheck = await runRateLimit(
        env,
        rateKey,
        'check',
        PIN_RATE_LIMIT_MAX,
        PIN_RATE_LIMIT_WINDOW_MS
      );
      if (preCheck.blocked) {
        return jsonResponse(
          {
            valid: false,
            error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
          },
          429
        );
      }
      const store = await loadStore(env);
      const gallery = await loadGallery(env, store, slug);
      if (!gallery) {
        return jsonResponse({ error: 'Gallery not found.' }, 404);
      }
      if (!gallery.passcodeHash) {
        const selections = await loadGallerySelections(env, store, slug);
        return jsonResponse({
          valid: true,
          gallery: toPublicGallery(gallery),
          selections,
        });
      }
      const body = (await request.json().catch(() => null)) as { passcode?: unknown } | null;
      const passcodeRaw = body?.passcode;
      if (typeof passcodeRaw !== 'string' || !passcodeRaw.trim() || passcodeRaw.length > 128) {
        const hit = await runRateLimit(
          env,
          rateKey,
          'consume',
          PIN_RATE_LIMIT_MAX,
          PIN_RATE_LIMIT_WINDOW_MS
        );
        if (hit.blocked) {
          return jsonResponse(
            {
              valid: false,
              error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
            },
            429
          );
        }
        return jsonResponse({ valid: false });
      }
      const candidate = await hashWorkerPasscode(slug, passcodeRaw);
      const valid = constantTimeStringEqual(candidate, gallery.passcodeHash);
      if (!valid) {
        const hit = await runRateLimit(
          env,
          rateKey,
          'consume',
          PIN_RATE_LIMIT_MAX,
          PIN_RATE_LIMIT_WINDOW_MS
        );
        if (hit.blocked) {
          return jsonResponse(
            {
              valid: false,
              error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
            },
            429
          );
        }
        return jsonResponse({ valid: false });
      }

      await runRateLimit(env, rateKey, 'reset', PIN_RATE_LIMIT_MAX, PIN_RATE_LIMIT_WINDOW_MS);
      const [unlockToken, selections] = await Promise.all([
        signGalleryUnlockToken(slug, gallery.passcodeHash, await getSessionSecret(env)),
        loadGallerySelections(env, store, slug),
      ]);
      return jsonResponse({
        valid: true,
        unlockToken,
        gallery: toPublicGallery(gallery),
        selections,
      });
    }

    const slug = remainder;
    if (!isValidSlug(slug)) {
      return jsonResponse({ error: 'Invalid gallery slug.' }, 400);
    }
    const store = await loadStore(env);

    if (method === 'GET') {
      const gallery = await loadGallery(env, store, slug);
      if (!gallery) return jsonResponse({ error: 'Gallery not found.' }, 404);
      const auth = await authenticateRequest(request, env, store);
      const canAccess = await verifyGalleryAccess(request, env, gallery, auth);
      if (!canAccess) {
        return jsonResponse({
          gallery: toRedactedGallery(gallery),
          selections: [],
        });
      }
      const selections = await loadGallerySelections(env, store, slug);
      return jsonResponse({
        gallery: toPublicGallery(gallery),
        selections,
      });
    }

    if (method === 'DELETE') {
      const auth = await authenticateRequest(request, env, store);
      if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);
      const existing = await loadGallery(env, store, slug);
      if (existing && !auth.isAdmin && existing.ownerEmail.toLowerCase() !== auth.email) {
        return jsonResponse({ error: 'Forbidden.' }, 403);
      }
      await deleteGalleryIsolated(env, store, slug, existing?.ownerEmail || auth.email);
      return jsonResponse({ ok: true });
    }
  }

  if (path === '/api/selections' && method === 'GET') {
    const slug = url.searchParams.get('slug');
    if (!isValidSlug(slug)) return jsonResponse({ error: 'Invalid gallery slug.' }, 400);
    const store = await loadStore(env);
    const gallery = await loadGallery(env, store, slug);
    if (gallery?.passcodeHash) {
      const auth = await authenticateRequest(request, env, store);
      const canAccess = await verifyGalleryAccess(request, env, gallery, auth);
      if (!canAccess) {
        return jsonResponse({ error: 'Gallery passcode verification required.' }, 401);
      }
    }
    const selections = await loadGallerySelections(env, store, slug);
    return jsonResponse({
      slug,
      selections,
      submittedAt: gallery?.submittedAt || null,
    });
  }

  if (path === '/api/selections' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as {
      slug?: unknown;
      selections?: unknown;
      submitted?: unknown;
      studioName?: unknown;
      clientName?: unknown;
      ownerEmail?: unknown;
      driveFolderId?: unknown;
      targetCount?: unknown;
    } | null;

    if (!body || !isValidSlug(body.slug) || !Array.isArray(body.selections)) {
      return jsonResponse({ error: 'Invalid selections payload.' }, 400);
    }
    if (body.selections.length > 5000) {
      return jsonResponse({ error: 'Too many selections.' }, 400);
    }

    const store = await loadStore(env);
    let gal = await loadGallery(env, store, body.slug);
    if (gal?.passcodeHash) {
      const auth = await authenticateRequest(request, env, store);
      const canAccess = await verifyGalleryAccess(request, env, gal, auth);
      if (!canAccess) {
        return jsonResponse({ error: 'Gallery passcode verification required.' }, 401);
      }
    }

    const sanitized: WorkerSelection[] = [];
    for (const item of body.selections) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as WorkerSelection).filename === 'string' &&
        typeof (item as WorkerSelection).drive_file_id === 'string'
      ) {
        const s = item as WorkerSelection;
        sanitized.push({
          filename: s.filename.slice(0, 255),
          drive_file_id: s.drive_file_id.slice(0, 128),
          selected_at:
            typeof s.selected_at === 'string' && s.selected_at.length <= 64
              ? s.selected_at
              : new Date().toISOString(),
        });
      }
    }

    await saveGallerySelections(env, store, body.slug, sanitized);
    const now = new Date().toISOString();

    const requestedOwner = isValidEmail(body.ownerEmail)
      ? body.ownerEmail.trim().toLowerCase()
      : '';
    const allowlistedOwner =
      requestedOwner && store.allowlist[requestedOwner]?.enabled ? requestedOwner : '';

    let needsGallerySave = false;
    if (!gal && allowlistedOwner) {
      const folderId = isValidFolderId(body.driveFolderId) ? body.driveFolderId : 'demo';
      gal = {
        id: `gal_recovered_${Date.now()}`,
        slug: body.slug,
        ownerEmail: allowlistedOwner,
        studioName:
          typeof body.studioName === 'string' && body.studioName.trim()
            ? body.studioName.trim().slice(0, 120)
            : store.allowlist[allowlistedOwner]?.studioName || 'Studio',
        clientName:
          typeof body.clientName === 'string' && body.clientName.trim()
            ? body.clientName.trim().slice(0, 160)
            : body.slug,
        driveFolderId: folderId,
        driveFolderUrl: `https://drive.google.com/drive/folders/${folderId}`,
        targetCount:
          typeof body.targetCount === 'number' && Number.isFinite(body.targetCount) && body.targetCount > 0
            ? Math.min(Math.round(body.targetCount), 10000)
            : null,
        createdAt: now,
        submittedAt: body.submitted === true ? now : null,
        whatsappNumber: '',
      };
      needsGallerySave = true;
    }

    const resolvedOwner = (gal?.ownerEmail || allowlistedOwner || '').trim().toLowerCase();
    const resolvedFolderId =
      gal?.driveFolderId || (isValidFolderId(body.driveFolderId) ? body.driveFolderId : 'demo');

    if (body.submitted === true) {
      if (gal) {
        gal.submittedAt = now;
        needsGallerySave = true;
      }
      if (needsGallerySave && gal) {
        await saveGalleryIsolated(env, store, gal);
      }
      const notification: SubmissionNotification = {
        id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        gallerySlug: body.slug,
        ownerEmail: resolvedOwner,
        studioName:
          gal?.studioName ||
          (typeof body.studioName === 'string' ? body.studioName.trim().slice(0, 120) : 'Studio'),
        clientName:
          gal?.clientName ||
          (typeof body.clientName === 'string' ? body.clientName.trim().slice(0, 160) : body.slug),
        driveFolderId: resolvedFolderId,
        selectedCount: sanitized.length,
        submittedAt: now,
        read: false,
        csv: buildWorkerCsv(sanitized),
        selections: sanitized,
      };
      if (resolvedOwner) {
        await appendOwnerNotification(env, store, resolvedOwner, notification);
      } else {
        store.notifications = [
          notification,
          ...(store.notifications || []).filter((n) => n.id !== notification.id),
        ].slice(0, 100);
        await saveStore(env, store);
      }
    } else if (needsGallerySave && gal) {
      await saveGalleryIsolated(env, store, gal);
    } else if (!resolvePersistentKv(env)) {
      await saveStore(env, store);
    }

    await doBroadcastSync(env, resolvedOwner, body.slug, body.submitted === true);

    return jsonResponse({
      ok: true,
      count: sanitized.length,
      submittedAt: gal?.submittedAt || (body.submitted === true ? now : null),
    });
  }

  if (path === '/api/notifications' && method === 'GET') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const rawSlugs = (url.searchParams.get('slugs') || '').split(',');
    const ownedSlugs = new Set(rawSlugs.map((s) => s.trim()).filter((s) => isValidSlug(s)));

    let visible: SubmissionNotification[] = [];
    if (auth.isAdmin) {
      const owners = new Set<string>(Object.keys(store.allowlist));
      const allLists = await Promise.all(
        Array.from(owners).map((email) => loadOwnerNotifications(env, store, email))
      );
      const byId = new Map<string, SubmissionNotification>();
      for (const n of [...allLists.flat(), ...(store.notifications || [])]) {
        if (!byId.has(n.id)) byId.set(n.id, n);
      }
      visible = Array.from(byId.values()).sort((a, b) =>
        b.submittedAt.localeCompare(a.submittedAt)
      );
    } else {
      const ownerNotifs = await loadOwnerNotifications(env, store, auth.email);
      const unownedFallback = (store.notifications || []).filter(
        (n) => !n.ownerEmail && ownedSlugs.has(n.gallerySlug)
      );
      const filteredUnowned: SubmissionNotification[] = [];
      for (const n of unownedFallback) {
        const gal = await loadGallery(env, store, n.gallerySlug);
        if (!gal || gal.ownerEmail.toLowerCase() === auth.email) {
          filteredUnowned.push(n);
        }
      }
      const byId = new Map<string, SubmissionNotification>();
      for (const n of [...ownerNotifs, ...filteredUnowned]) {
        if (!byId.has(n.id)) byId.set(n.id, n);
      }
      visible = Array.from(byId.values()).sort((a, b) =>
        b.submittedAt.localeCompare(a.submittedAt)
      );
    }

    const ownedGalleries = auth.isAdmin
      ? await listAllGalleriesForAdmin(env, store)
      : await listOwnerGalleries(env, store, auth.email);

    const galleryStates = await Promise.all(
      ownedGalleries.map(async (g) => {
        const sels = await loadGallerySelections(env, store, g.slug);
        return {
          slug: g.slug,
          ownerEmail: g.ownerEmail,
          studioName: g.studioName,
          clientName: g.clientName,
          driveFolderId: g.driveFolderId,
          targetCount: g.targetCount,
          selectionCount: sels.length,
          submittedAt: g.submittedAt,
        };
      })
    );

    const unreadCount = visible.filter((n) => !n.read).length;
    return jsonResponse({ notifications: visible, unreadCount, galleryStates });
  }

  if (path === '/api/notifications/read' && method === 'POST') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      all?: unknown;
      slugs?: unknown;
    } | null;
    const rawSlugs = Array.isArray(body?.slugs) ? body.slugs : [];
    const ownedSlugs = new Set(
      rawSlugs.filter((s): s is string => typeof s === 'string' && isValidSlug(s))
    );

    const targetOwners = auth.isAdmin ? Object.keys(store.allowlist) : [auth.email];
    let totalUnread = 0;

    for (const owner of targetOwners) {
      const ownerNotifs = await loadOwnerNotifications(env, store, owner);
      let changed = false;
      for (const n of ownerNotifs) {
        if (body?.all === true || (typeof body?.id === 'string' && n.id === body.id)) {
          if (!n.read) {
            n.read = true;
            changed = true;
          }
        }
      }
      if (changed) {
        await saveOwnerNotifications(env, store, owner, ownerNotifs);
      }
      totalUnread += ownerNotifs.filter((n) => !n.read).length;
    }

    let legacyChanged = false;
    for (const n of store.notifications || []) {
      const canAccess =
        auth.isAdmin ||
        (n.ownerEmail
          ? n.ownerEmail.toLowerCase() === auth.email
          : ownedSlugs.has(n.gallerySlug));
      if (!canAccess) continue;
      if (body?.all === true || (typeof body?.id === 'string' && n.id === body.id)) {
        if (!n.read) {
          n.read = true;
          legacyChanged = true;
        }
      }
    }
    if (legacyChanged) {
      await saveStore(env, store);
    }

    return jsonResponse({ ok: true, unreadCount: totalUnread });
  }

  if (path === '/api/notifications/clear' && method === 'POST') {
    const store = await loadStore(env);
    const auth = await authenticateRequest(request, env, store);
    if (!auth) return jsonResponse({ error: 'Authentication required.' }, 401);

    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      all?: unknown;
      slugs?: unknown;
      clearSelections?: unknown;
    } | null;
    const rawSlugs = Array.isArray(body?.slugs) ? body.slugs : [];
    const ownedSlugs = new Set(
      rawSlugs.filter((s): s is string => typeof s === 'string' && isValidSlug(s))
    );

    const targetOwners = auth.isAdmin ? Object.keys(store.allowlist) : [auth.email];
    const clearedSlugs = new Set<string>();
    let totalUnread = 0;

    for (const owner of targetOwners) {
      const ownerNotifs = await loadOwnerNotifications(env, store, owner);
      const remaining: SubmissionNotification[] = [];
      for (const n of ownerNotifs) {
        const shouldClear = body?.all === true || (typeof body?.id === 'string' && n.id === body.id);
        if (shouldClear) {
          clearedSlugs.add(n.gallerySlug);
        } else {
          remaining.push(n);
        }
      }
      if (remaining.length !== ownerNotifs.length) {
        await saveOwnerNotifications(env, store, owner, remaining);
      }
      totalUnread += remaining.filter((n) => !n.read).length;
    }

    let legacyChanged = false;
    const nextLegacy: SubmissionNotification[] = [];
    for (const n of store.notifications || []) {
      const canAccess =
        auth.isAdmin ||
        (n.ownerEmail
          ? n.ownerEmail.toLowerCase() === auth.email
          : ownedSlugs.has(n.gallerySlug));
      const shouldClear =
        canAccess && (body?.all === true || (typeof body?.id === 'string' && n.id === body.id));
      if (shouldClear) {
        clearedSlugs.add(n.gallerySlug);
        legacyChanged = true;
      } else {
        nextLegacy.push(n);
      }
    }
    if (legacyChanged) {
      store.notifications = nextLegacy;
      await saveStore(env, store);
    }

    if (body?.clearSelections !== false && clearedSlugs.size > 0) {
      const kv = resolvePersistentKv(env);
      for (const slug of clearedSlugs) {
        const gal = await loadGallery(env, store, slug);
        const galOwner = gal?.ownerEmail?.toLowerCase();
        if (auth.isAdmin || !galOwner || galOwner === auth.email) {
          delete store.selections[slug];
          if (kv) {
            await kv.delete?.(selectionKvKey(slug)).catch(() => {});
          }
        }
      }
      if (!kv) {
        await saveStore(env, store);
      }
    }

    return jsonResponse({ ok: true, unreadCount: totalUnread, clearedCount: clearedSlugs.size });
  }

  return jsonResponse({ error: 'API route not found.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (
        url.pathname === '/' ||
        url.pathname.startsWith('/g/') ||
        url.pathname.startsWith('/dashboard') ||
        url.pathname.endsWith('.html') ||
        url.pathname.endsWith('sw.js') ||
        url.pathname.endsWith('manifest.webmanifest')
      ) {
        const headers = new Headers(assetRes.headers);
        headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
      }
      return assetRes;
    }
    return new Response('Not Found', { status: 404 });
  },
};
