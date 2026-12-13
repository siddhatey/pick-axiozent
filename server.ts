import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';

dotenv.config();

const PORT = 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const SECRET_PATH = path.resolve(DATA_DIR, '.session_secret');
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'photoatsiddhimovies@gmail.com')
  .trim()
  .toLowerCase();

function getOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET?.trim()) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SECRET_PATH)) {
      const existing = fs.readFileSync(SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto
      .createHash('sha256')
      .update(`axz-local-secret-v1:${SUPER_ADMIN_EMAIL}:${ROOT_DIR}`)
      .digest('hex');
  }
}

const SESSION_SECRET = getOrCreateSessionSecret();
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

interface ServerAllowlistEntry {
  email: string;
  studioName: string;
  enabled: boolean;
  isAdmin: boolean;
  createdAt: string;
}

interface ServerGallery {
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

interface ServerSelection {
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
  selections?: ServerSelection[];
}

interface StoreData {
  allowlist: Record<string, ServerAllowlistEntry>;
  galleries: Record<string, ServerGallery>;
  selections: Record<string, ServerSelection[]>;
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

interface AuthedRequest extends Request {
  auth?: SessionPayload;
}

const GALLERY_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const PIN_RATE_LIMIT_MAX = 10;
const PIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX = 30;
const AUTH_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function pruneRateLimits(now: number) {
  if (rateLimitBuckets.size < 2000) return;
  for (const [k, v] of rateLimitBuckets.entries()) {
    if (v.resetAt <= now) rateLimitBuckets.delete(k);
  }
}

function isRateLimited(key: string, max: number): boolean {
  const now = Date.now();
  const entry = rateLimitBuckets.get(key);
  if (!entry) return false;
  if (entry.resetAt <= now) {
    rateLimitBuckets.delete(key);
    return false;
  }
  return entry.count >= max;
}

function recordRateLimitHit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  pruneRateLimits(now);
  const existing = rateLimitBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return 1 >= max;
  }
  existing.count += 1;
  return existing.count >= max;
}

function clearRateLimit(key: string): void {
  rateLimitBuckets.delete(key);
}

const SAMPLE_ASSETS = [
  '/src/assets/images/sample_wedding_ceremony_1797083683625.jpg',
  '/src/assets/images/sample_bridal_portrait_1797083683614.jpg',
  '/src/assets/images/sample_reception_toast_1797083683812.jpg',
  '/src/assets/images/sample_architectural_couple_1797083683637.jpg',
  '/src/assets/images/sample_detail_rings_1797083684704.jpg',
  '/src/assets/images/hero_studio_culling_1797083684236.jpg',
];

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

function seedStoreAllowlist(allowlist: Record<string, ServerAllowlistEntry>): Record<string, ServerAllowlistEntry> {
  const now = new Date().toISOString();
  const next = { ...allowlist };
  if (!next[SUPER_ADMIN_EMAIL]) {
    next[SUPER_ADMIN_EMAIL] = {
      email: SUPER_ADMIN_EMAIL,
      studioName: 'Axiozent Studio',
      enabled: true,
      isAdmin: true,
      createdAt: now,
    };
  } else {
    next[SUPER_ADMIN_EMAIL] = {
      ...next[SUPER_ADMIN_EMAIL],
      enabled: true,
      isAdmin: true,
    };
  }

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

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      allowlist: seedStoreAllowlist({}),
      galleries: {
        'demo-editorial-wedding': {
          id: 'gal_demo_01',
          slug: 'demo-editorial-wedding',
          ownerEmail: SUPER_ADMIN_EMAIL,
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
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      allowlist: seedStoreAllowlist(parsed.allowlist || {}),
      galleries: parsed.galleries || {},
      selections: parsed.selections || {},
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch {
    return {
      allowlist: seedStoreAllowlist({}),
      galleries: {},
      selections: {},
      notifications: [],
    };
  }
}

function saveStore(data: StoreData) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function isValidFolderId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(value);
}

function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{3,80}$/.test(value);
}

function isValidEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) && value.length <= 160;
}

function isValidSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function hashServerPasscode(slug: string, passcode: string): string {
  return crypto
    .createHash('sha256')
    .update(`axz-pick-v1:${slug}:${passcode.trim()}`, 'utf8')
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!isValidSha256Hex(a) || !isValidSha256Hex(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function toPublicGallery(gallery: ServerGallery) {
  const { passcodeHash, ...rest } = gallery;
  return {
    ...rest,
    hasPasscode: Boolean(passcodeHash),
  };
}

function toRedactedGallery(gallery: ServerGallery) {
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

function signToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function signGalleryUnlockToken(slug: string, passcodeHash: string): string {
  const payload: GalleryUnlockPayload = {
    kind: 'gallery_unlock',
    slug,
    pv: passcodeHash.slice(0, 16),
    exp: Date.now() + GALLERY_TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyGalleryUnlockToken(token: string, slug: string, passcodeHash: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as GalleryUnlockPayload;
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

function tryAuthenticate(req: Request, store: StoreData): SessionPayload | null {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload) return null;
  const entry = store.allowlist[payload.email];
  if (!entry || !entry.enabled) return null;
  return {
    ...payload,
    isAdmin: payload.email === SUPER_ADMIN_EMAIL || entry.isAdmin,
  };
}

function verifyGalleryAccess(req: Request, gallery: ServerGallery, auth: SessionPayload | null): boolean {
  if (!gallery.passcodeHash) return true;
  if (auth && (auth.isAdmin || gallery.ownerEmail.toLowerCase() === auth.email)) {
    return true;
  }
  const rawToken = req.headers['x-gallery-token'];
  const galleryToken = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!galleryToken) return false;
  return verifyGalleryUnlockToken(galleryToken, gallery.slug, gallery.passcodeHash);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const store = ensureStore();
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const entry = store.allowlist[payload.email];
  if (!entry || !entry.enabled) {
    res.status(403).json({ error: 'Studio email access is disabled.' });
    return;
  }
  req.auth = {
    ...payload,
    isAdmin: payload.email === SUPER_ADMIN_EMAIL || entry.isAdmin,
  };
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (!req.auth?.isAdmin) {
      res.status(403).json({ error: 'Super Admin privileges required.' });
      return;
    }
    next();
  });
}

function upgradeDriveThumb(url: string | undefined, fileId: string, size: number): string {
  if (url && /^https:\/\/[a-zA-Z0-9.-]+\.googleusercontent\.com\//.test(url)) {
    return url.replace(/=s\d+(-[a-zA-Z0-9]+)?$/, `=s${size}`);
  }
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${size}`;
}

function computeGalleryCounts(galleries: Record<string, ServerGallery>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of Object.values(galleries)) {
    const owner = g.ownerEmail.toLowerCase();
    counts[owner] = (counts[owner] || 0) + 1;
  }
  return counts;
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildServerCsv(rows: ServerSelection[]): string {
  const header = 'filename,drive_file_id,selected_at';
  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.filename),
      escapeCsvCell(row.drive_file_id),
      escapeCsvCell(row.selected_at),
    ].join(',')
  );
  return [header, ...lines].join('\r\n');
}

const sseSubscribers = new Set<{
  email: string;
  isAdmin: boolean;
  res: Response;
}>();

function broadcastSseSync(ownerEmail: string, slug: string, submitted: boolean) {
  const normalized = ownerEmail.trim().toLowerCase();
  const payload = JSON.stringify({ type: 'sync', slug, submitted, ts: Date.now() });
  for (const sub of sseSubscribers) {
    if (sub.isAdmin || (normalized && sub.email === normalized)) {
      try {
        sub.res.write(`data: ${payload}\n\n`);
      } catch {
        sseSubscribers.delete(sub);
      }
    }
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Baseline security & no-store API caching headers compatible with iframe embedding
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      driveApiConfigured: Boolean(process.env.GOOGLE_DRIVE_API_KEY),
      persistentStorage: true,
      realtimeSse: true,
      realtimeWs: false,
    });
  });

  // Authenticate studio email against server allowlist and issue signed Bearer token
  app.post('/api/auth/session', (req, res) => {
    const authLimitKey = `auth:${getClientIp(req)}`;
    if (isRateLimited(authLimitKey, AUTH_RATE_LIMIT_MAX)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' });
      return;
    }
    recordRateLimitHit(authLimitKey, AUTH_RATE_LIMIT_MAX + 1, AUTH_RATE_LIMIT_WINDOW_MS);

    const emailRaw = (req.body as { email?: unknown })?.email;
    if (!isValidEmailAddress(emailRaw)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    const email = emailRaw.trim().toLowerCase();
    const store = ensureStore();
    const entry = store.allowlist[email];
    const approved = Boolean(entry && entry.enabled);
    const isAdmin = approved && (email === SUPER_ADMIN_EMAIL || Boolean(entry?.isAdmin));

    if (!approved) {
      res.json({
        approved: false,
        isAdmin: false,
        email,
      });
      return;
    }

    const token = signToken({
      email,
      isAdmin,
      exp: Date.now() + TOKEN_TTL_MS,
    });

    res.json({
      approved: true,
      isAdmin,
      email,
      studioName: entry?.studioName || '',
      ...(isAdmin ? { superAdminEmail: SUPER_ADMIN_EMAIL } : {}),
      token,
    });
  });

  // Super Admin Allowlist Management API
  app.get('/api/admin/allowlist', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const allowlist = Object.values(store.allowlist).sort((a, b) => {
      if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
    res.json({
      allowlist,
      galleryCounts: computeGalleryCounts(store.galleries),
    });
  });

  app.post('/api/admin/allowlist', requireAdmin, (req: AuthedRequest, res: Response) => {
    const body = req.body as { email?: unknown; studioName?: unknown; enabled?: unknown };
    if (!isValidEmailAddress(body?.email)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    const email = body.email.trim().toLowerCase();
    const studioName = typeof body.studioName === 'string' ? body.studioName.trim().slice(0, 120) : '';
    const enabled = email === SUPER_ADMIN_EMAIL ? true : body.enabled !== false;

    const store = ensureStore();
    const existing = store.allowlist[email];
    store.allowlist[email] = {
      email,
      studioName,
      enabled,
      isAdmin: email === SUPER_ADMIN_EMAIL,
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
    saveStore(store);

    res.json({ ok: true, entry: store.allowlist[email] });
  });

  app.patch('/api/admin/allowlist/:email', requireAdmin, (req: AuthedRequest, res: Response) => {
    const email = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    if (email === SUPER_ADMIN_EMAIL) {
      res.status(400).json({ error: 'Super Admin account cannot be disabled.' });
      return;
    }
    const store = ensureStore();
    const existing = store.allowlist[email];
    if (!existing) {
      res.status(404).json({ error: 'Email not found in allowlist.' });
      return;
    }
    const enabled = Boolean((req.body as { enabled?: unknown })?.enabled);
    store.allowlist[email] = { ...existing, enabled };
    saveStore(store);
    res.json({ ok: true, entry: store.allowlist[email] });
  });

  app.delete('/api/admin/allowlist/:email', requireAdmin, (req: AuthedRequest, res: Response) => {
    const email = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }
    if (email === SUPER_ADMIN_EMAIL) {
      res.status(400).json({ error: 'Super Admin account cannot be removed.' });
      return;
    }
    const store = ensureStore();
    delete store.allowlist[email];
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/admin/allowlist/import', requireAdmin, (req: AuthedRequest, res: Response) => {
    const entries = (req.body as { allowlist?: unknown })?.allowlist;
    if (!Array.isArray(entries) || entries.length > 2000) {
      res.status(400).json({ error: 'Invalid allowlist import payload.' });
      return;
    }
    const store = ensureStore();
    let imported = 0;
    const now = new Date().toISOString();
    for (const item of entries) {
      if (item && typeof item === 'object' && isValidEmailAddress((item as { email?: unknown }).email)) {
        const raw = item as { email: string; studioName?: unknown; enabled?: unknown };
        const email = raw.email.trim().toLowerCase();
        store.allowlist[email] = {
          email,
          studioName: typeof raw.studioName === 'string' ? raw.studioName.trim().slice(0, 120) : '',
          enabled: email === SUPER_ADMIN_EMAIL ? true : raw.enabled !== false,
          isAdmin: email === SUPER_ADMIN_EMAIL,
          createdAt: store.allowlist[email]?.createdAt || now,
        };
        imported += 1;
      }
    }
    saveStore(store);
    res.json({ ok: true, imported });
  });

  // Google Drive API v3 Proxy + Sample Fallback
  app.get('/api/drive-files', async (req, res) => {
    const folderId = req.query.folderId;
    const useSample = req.query.sample === '1';

    if (!isValidFolderId(folderId)) {
      res.status(400).json({ error: 'Invalid Google Drive folder ID format.' });
      return;
    }

    const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();

    if (useSample || folderId === 'demo') {
      res.json({
        source: 'sample-fallback',
        folderId,
        notice: 'Serving 30 sample editorial proofs for testing.',
        files: buildSamplePhotos(30),
      });
      return;
    }

    if (!apiKey) {
      try {
        const viewUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const pubRes = await fetch(viewUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (pubRes.ok) {
          const html = await pubRes.text();
          const entryRegex =
            /id="entry-([a-zA-Z0-9_-]{10,128})"[\s\S]{0,1200}?<div class="flip-entry-title">([^<]+)<\/div>/g;
          const publicFiles: Array<{
            id: string;
            name: string;
            mimeType: string;
            thumbnailUrl: string;
            previewUrl: string;
          }> = [];
          let match: RegExpExecArray | null;
          while ((match = entryRegex.exec(html)) !== null && publicFiles.length < 2000) {
            const id = match[1];
            const name = match[2]
              .trim()
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'");
            if (/\.(jpe?g|png|webp|gif|heic|bmp)$/i.test(name)) {
              publicFiles.push({
                id,
                name,
                mimeType: 'image/jpeg',
                thumbnailUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w600`,
                previewUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1600`,
              });
            }
          }
          if (publicFiles.length > 0) {
            res.json({
              source: 'google-drive-public',
              folderId,
              files: publicFiles,
            });
            return;
          }
        }
      } catch {
        // fall through to sample fallback
      }

      res.json({
        source: 'sample-fallback',
        folderId,
        notice:
          'GOOGLE_DRIVE_API_KEY is not configured and no public image index was returned; serving 30 sample editorial proofs for testing.',
        files: buildSamplePhotos(30),
      });
      return;
    }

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
        if (pageToken) {
          params.set('pageToken', pageToken);
        }

        const driveRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });

        if (!driveRes.ok) {
          res.status(driveRes.status === 404 ? 404 : 502).json({
            error:
              driveRes.status === 404 || driveRes.status === 403
                ? 'Folder is not publicly accessible or Drive API rejected the request. Ensure "Anyone with the link" can view.'
                : 'Unable to fetch files from Google Drive API.',
          });
          return;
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

      res.json({
        source: 'google-drive',
        folderId,
        files,
      });
    } catch {
      res.status(502).json({
        error: 'Network error communicating with Google Drive API.',
      });
    }
  });

  // Authenticated Google Drive image download proxy for Studio ZIP bundling
  app.get('/api/drive-image', requireAuth, async (req: AuthedRequest, res: Response) => {
    const fileId = req.query.fileId;
    if (typeof fileId !== 'string' || !/^[a-zA-Z0-9_-]{10,128}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid Google Drive file ID.' });
      return;
    }

    const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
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
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.byteLength === 0 || buf.byteLength > 35 * 1024 * 1024) continue;
        res.setHeader('Content-Type', ct.split(';')[0]);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(buf);
        return;
      } catch {
        // try next source
      }
    }

    res.status(404).json({ error: 'Unable to fetch image bytes from Google Drive.' });
  });

  // List authenticated studio galleries (or all for Super Admin)
  app.get('/api/galleries', requireAuth, (req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const list = Object.values(store.galleries)
      .filter((g) => req.auth?.isAdmin || g.ownerEmail.toLowerCase() === req.auth?.email)
      .map((g) => ({
        ...toPublicGallery(g),
        selectionCount: (store.selections[g.slug] || []).length,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ galleries: list });
  });

  // Public client gallery lookup by slug (redacts folder ID & selections until PIN unlocked)
  app.get('/api/galleries/:slug', (req, res) => {
    const { slug } = req.params;
    if (!isValidSlug(slug)) {
      res.status(400).json({ error: 'Invalid gallery slug.' });
      return;
    }
    const store = ensureStore();
    const gallery = store.galleries[slug];
    if (!gallery) {
      res.status(404).json({ error: 'Gallery not found.' });
      return;
    }
    const auth = tryAuthenticate(req, store);
    if (!verifyGalleryAccess(req, gallery, auth)) {
      res.json({
        gallery: toRedactedGallery(gallery),
        selections: [],
      });
      return;
    }
    res.json({
      gallery: toPublicGallery(gallery),
      selections: store.selections[slug] || [],
    });
  });

  // Verify optional client gallery passcode and issue signed in-memory unlock token
  app.post('/api/galleries/:slug/verify-passcode', (req, res) => {
    const { slug } = req.params;
    if (!isValidSlug(slug)) {
      res.status(400).json({ error: 'Invalid gallery slug.' });
      return;
    }
    const rateKey = `pin:${getClientIp(req)}:${slug}`;
    if (isRateLimited(rateKey, PIN_RATE_LIMIT_MAX)) {
      res.status(429).json({
        valid: false,
        error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
      });
      return;
    }
    const store = ensureStore();
    const gallery = store.galleries[slug];
    if (!gallery) {
      res.status(404).json({ error: 'Gallery not found.' });
      return;
    }
    if (!gallery.passcodeHash) {
      res.json({
        valid: true,
        gallery: toPublicGallery(gallery),
        selections: store.selections[slug] || [],
      });
      return;
    }
    const passcodeRaw = (req.body as { passcode?: unknown })?.passcode;
    if (typeof passcodeRaw !== 'string' || !passcodeRaw.trim() || passcodeRaw.length > 128) {
      const blocked = recordRateLimitHit(rateKey, PIN_RATE_LIMIT_MAX, PIN_RATE_LIMIT_WINDOW_MS);
      if (blocked) {
        res.status(429).json({
          valid: false,
          error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
        });
        return;
      }
      res.json({ valid: false });
      return;
    }
    const candidateHash = hashServerPasscode(slug, passcodeRaw);
    const valid = timingSafeHexEqual(candidateHash, gallery.passcodeHash);
    if (!valid) {
      const blocked = recordRateLimitHit(rateKey, PIN_RATE_LIMIT_MAX, PIN_RATE_LIMIT_WINDOW_MS);
      if (blocked) {
        res.status(429).json({
          valid: false,
          error: 'Too many incorrect password attempts. Please try again in 15 minutes.',
        });
        return;
      }
      res.json({ valid: false });
      return;
    }

    clearRateLimit(rateKey);
    const unlockToken = signGalleryUnlockToken(slug, gallery.passcodeHash);
    res.json({
      valid: true,
      unlockToken,
      gallery: toPublicGallery(gallery),
      selections: store.selections[slug] || [],
    });
  });

  // Create or update a gallery (authenticated studio owner or Super Admin)
  app.post('/api/galleries', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<ServerGallery> & { clearPasscode?: unknown };
    if (
      !body ||
      !isValidSlug(body.slug) ||
      typeof body.studioName !== 'string' ||
      typeof body.clientName !== 'string' ||
      !isValidFolderId(body.driveFolderId)
    ) {
      res.status(400).json({ error: 'Invalid gallery payload.' });
      return;
    }

    const store = ensureStore();
    const existing = store.galleries[body.slug];
    if (existing && !req.auth?.isAdmin && existing.ownerEmail.toLowerCase() !== req.auth?.email) {
      res.status(403).json({ error: 'You do not have permission to update this gallery.' });
      return;
    }

    const requestedOwner =
      req.auth?.isAdmin && isValidEmailAddress(body.ownerEmail)
        ? body.ownerEmail.trim().toLowerCase()
        : '';
    const ownerEmail = existing
      ? existing.ownerEmail
      : requestedOwner || (req.auth?.email || '').toLowerCase();

    let nextPasscodeHash = existing?.passcodeHash || '';
    if (body.clearPasscode === true) {
      nextPasscodeHash = '';
    } else if (isValidSha256Hex(body.passcodeHash)) {
      nextPasscodeHash = body.passcodeHash;
    }

    const gallery: ServerGallery = {
      id: existing?.id || (typeof body.id === 'string' ? body.id.slice(0, 64) : `gal_${Date.now()}`),
      slug: body.slug,
      ownerEmail,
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

    store.galleries[gallery.slug] = gallery;
    if (!store.selections[gallery.slug]) {
      store.selections[gallery.slug] = [];
    }
    saveStore(store);

    res.json({ ok: true, gallery: toPublicGallery(gallery) });
  });

  app.delete('/api/galleries/:slug', requireAuth, (req: AuthedRequest, res: Response) => {
    const { slug } = req.params;
    if (!isValidSlug(slug)) {
      res.status(400).json({ error: 'Invalid gallery slug.' });
      return;
    }
    const store = ensureStore();
    const existing = store.galleries[slug];
    if (existing && !req.auth?.isAdmin && existing.ownerEmail.toLowerCase() !== req.auth?.email) {
      res.status(403).json({ error: 'You do not have permission to delete this gallery.' });
      return;
    }
    delete store.galleries[slug];
    delete store.selections[slug];
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/selections', (req, res) => {
    const slug = req.query.slug;
    if (!isValidSlug(slug)) {
      res.status(400).json({ error: 'Invalid gallery slug.' });
      return;
    }
    const store = ensureStore();
    const gal = store.galleries[slug];
    if (gal?.passcodeHash) {
      const auth = tryAuthenticate(req, store);
      if (!verifyGalleryAccess(req, gal, auth)) {
        res.status(401).json({ error: 'Gallery passcode verification required.' });
        return;
      }
    }
    res.json({
      slug,
      selections: store.selections[slug] || [],
      submittedAt: gal?.submittedAt || null,
    });
  });

  app.post('/api/selections', (req, res) => {
    const body = req.body as {
      slug?: unknown;
      selections?: unknown;
      submitted?: unknown;
      studioName?: unknown;
      clientName?: unknown;
      ownerEmail?: unknown;
      driveFolderId?: unknown;
      targetCount?: unknown;
    };

    if (!body || !isValidSlug(body.slug) || !Array.isArray(body.selections)) {
      res.status(400).json({ error: 'Invalid selections payload.' });
      return;
    }

    if (body.selections.length > 5000) {
      res.status(400).json({ error: 'Too many selections.' });
      return;
    }

    const store = ensureStore();
    let gal = store.galleries[body.slug];
    if (gal?.passcodeHash) {
      const auth = tryAuthenticate(req, store);
      if (!verifyGalleryAccess(req, gal, auth)) {
        res.status(401).json({ error: 'Gallery passcode verification required.' });
        return;
      }
    }

    const sanitized: ServerSelection[] = [];
    for (const item of body.selections) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as ServerSelection).filename === 'string' &&
        typeof (item as ServerSelection).drive_file_id === 'string'
      ) {
        const s = item as ServerSelection;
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

    store.selections[body.slug] = sanitized;
    const now = new Date().toISOString();

    const requestedOwner = isValidEmailAddress(body.ownerEmail)
      ? body.ownerEmail.trim().toLowerCase()
      : '';
    const allowlistedOwner =
      requestedOwner && store.allowlist[requestedOwner]?.enabled ? requestedOwner : '';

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
      store.galleries[body.slug] = gal;
    }

    const resolvedOwner = gal?.ownerEmail || allowlistedOwner || '';
    const resolvedFolderId =
      gal?.driveFolderId || (isValidFolderId(body.driveFolderId) ? body.driveFolderId : 'demo');

    if (body.submitted === true) {
      if (gal) {
        gal.submittedAt = now;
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
        csv: buildServerCsv(sanitized),
        selections: sanitized,
      };
      store.notifications = [
        notification,
        ...(store.notifications || []).filter((n) => n.id !== notification.id),
      ].slice(0, 100);
    }

    saveStore(store);
    broadcastSseSync(resolvedOwner, body.slug, body.submitted === true);

    res.json({
      ok: true,
      count: sanitized.length,
      submittedAt: store.galleries[body.slug]?.submittedAt || (body.submitted === true ? now : null),
    });
  });

  // Real-time SSE sync stream for open Studio Dashboards
  app.get('/api/events', requireAuth, (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const subscriber = {
      email: req.auth?.email || '',
      isAdmin: Boolean(req.auth?.isAdmin),
      res,
    };
    sseSubscribers.add(subscriber);
    res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseSubscribers.delete(subscriber);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseSubscribers.delete(subscriber);
    });
  });

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const rawSlugs = typeof req.query.slugs === 'string' ? req.query.slugs.split(',') : [];
    const ownedSlugs = new Set(rawSlugs.map((s) => s.trim()).filter((s) => isValidSlug(s)));
    const visible = (store.notifications || []).filter((n) => {
      if (req.auth?.isAdmin) return true;
      const galOwner = store.galleries[n.gallerySlug]?.ownerEmail?.toLowerCase();
      if (galOwner && galOwner !== req.auth?.email) return false;
      if (n.ownerEmail) return n.ownerEmail.toLowerCase() === req.auth?.email;
      return ownedSlugs.has(n.gallerySlug);
    });
    const galleryStates = Object.values(store.galleries)
      .filter((g) => req.auth?.isAdmin || g.ownerEmail.toLowerCase() === req.auth?.email)
      .map((g) => ({
        slug: g.slug,
        ownerEmail: g.ownerEmail,
        studioName: g.studioName,
        clientName: g.clientName,
        driveFolderId: g.driveFolderId,
        targetCount: g.targetCount,
        selectionCount: (store.selections[g.slug] || []).length,
        submittedAt: g.submittedAt,
      }));
    const unreadCount = visible.filter((n) => !n.read).length;
    res.json({ notifications: visible, unreadCount, galleryStates });
  });

  app.post('/api/notifications/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = (req.body as { id?: unknown; all?: unknown; slugs?: unknown }) || {};
    const store = ensureStore();
    const rawSlugs = Array.isArray(body.slugs) ? body.slugs : [];
    const ownedSlugs = new Set(
      rawSlugs.filter((s): s is string => typeof s === 'string' && isValidSlug(s))
    );

    const canAccess = (n: SubmissionNotification) => {
      if (req.auth?.isAdmin) return true;
      const galOwner = store.galleries[n.gallerySlug]?.ownerEmail?.toLowerCase();
      if (galOwner && galOwner !== req.auth?.email) return false;
      if (n.ownerEmail) return n.ownerEmail.toLowerCase() === req.auth?.email;
      return ownedSlugs.has(n.gallerySlug);
    };

    for (const n of store.notifications || []) {
      if (!canAccess(n)) continue;
      if (body.all === true || (typeof body.id === 'string' && n.id === body.id)) {
        n.read = true;
      }
    }
    saveStore(store);

    const unreadCount = (store.notifications || []).filter((n) => canAccess(n) && !n.read).length;
    res.json({ ok: true, unreadCount });
  });

  app.post('/api/notifications/clear', requireAuth, (req: AuthedRequest, res: Response) => {
    const body =
      (req.body as { id?: unknown; all?: unknown; slugs?: unknown; clearSelections?: unknown }) || {};
    const store = ensureStore();
    const rawSlugs = Array.isArray(body.slugs) ? body.slugs : [];
    const ownedSlugs = new Set(
      rawSlugs.filter((s): s is string => typeof s === 'string' && isValidSlug(s))
    );

    const canAccess = (n: SubmissionNotification) => {
      if (req.auth?.isAdmin) return true;
      const galOwner = store.galleries[n.gallerySlug]?.ownerEmail?.toLowerCase();
      if (galOwner && galOwner !== req.auth?.email) return false;
      if (n.ownerEmail) return n.ownerEmail.toLowerCase() === req.auth?.email;
      return ownedSlugs.has(n.gallerySlug);
    };

    const clearedSlugs = new Set<string>();
    store.notifications = (store.notifications || []).filter((n) => {
      if (!canAccess(n)) return true;
      const shouldClear = body.all === true || (typeof body.id === 'string' && n.id === body.id);
      if (shouldClear) {
        clearedSlugs.add(n.gallerySlug);
        return false;
      }
      return true;
    });

    if (body.clearSelections !== false) {
      for (const slug of clearedSlugs) {
        const galOwner = store.galleries[slug]?.ownerEmail?.toLowerCase();
        if (req.auth?.isAdmin || !galOwner || galOwner === req.auth?.email) {
          delete store.selections[slug];
        }
      }
    }

    saveStore(store);
    const unreadCount = (store.notifications || []).filter((n) => canAccess(n) && !n.read).length;
    res.json({ ok: true, unreadCount, clearedCount: clearedSlugs.size });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-store');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Axiozent Pick server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
