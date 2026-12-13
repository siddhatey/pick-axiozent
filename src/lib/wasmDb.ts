import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

export const DEFAULT_SUPER_ADMIN_EMAIL =
  (import.meta.env.VITE_SUPER_ADMIN_EMAIL as string | undefined)?.trim().toLowerCase() ||
  'photoatsiddhimovies@gmail.com';

const IDB_NAME = 'axiozent_pick_wasm_store';
const IDB_STORE = 'sqlite_binaries';
const IDB_KEY = 'main_db_v1';

export interface ApprovedEmailRecord {
  email: string;
  studioName: string;
  enabled: boolean;
  isAdmin: boolean;
  createdAt: string;
}

export interface StudioProfileRecord {
  email: string;
  studioName: string;
  whatsappNumber: string;
  updatedAt: string;
}

export interface GalleryRecord {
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
  whatsappNumber: string;
  passcodeHash?: string;
  hasPasscode?: boolean;
  selectionCount?: number;
}

export interface SelectionRecord {
  id?: number;
  gallerySlug: string;
  filename: string;
  driveFileId: string;
  selectedAt: string;
}

let sqlPromise: Promise<SqlJsStatic> | null = null;
let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;
let activeSuperAdminEmail = DEFAULT_SUPER_ADMIN_EMAIL;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBinaryFromIdb(): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        const res = req.result;
        resolve(res instanceof Uint8Array ? res : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function saveBinaryToIdb(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(bytes, IDB_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function createSchema(db: Database) {
  db.run(`
    CREATE TABLE IF NOT EXISTS approved_emails (
      email TEXT PRIMARY KEY,
      studio_name TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_profiles (
      email TEXT PRIMARY KEY,
      studio_name TEXT NOT NULL DEFAULT '',
      whatsapp_number TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS galleries (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      owner_email TEXT NOT NULL,
      studio_name TEXT NOT NULL,
      client_name TEXT NOT NULL,
      drive_folder_id TEXT NOT NULL,
      drive_folder_url TEXT NOT NULL,
      target_count INTEGER,
      created_at TEXT NOT NULL,
      submitted_at TEXT,
      whatsapp_number TEXT NOT NULL DEFAULT '',
      passcode_hash TEXT NOT NULL DEFAULT '',
      has_passcode INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS selections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gallery_slug TEXT NOT NULL,
      filename TEXT NOT NULL,
      drive_file_id TEXT NOT NULL,
      selected_at TEXT NOT NULL,
      UNIQUE(gallery_slug, drive_file_id)
    );
  `);

  try {
    db.run(`ALTER TABLE galleries ADD COLUMN passcode_hash TEXT NOT NULL DEFAULT ''`);
  } catch {
    // Column already exists
  }
  try {
    db.run(`ALTER TABLE galleries ADD COLUMN has_passcode INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }
  try {
    db.run(`UPDATE galleries SET has_passcode = 1 WHERE passcode_hash != '' AND has_passcode = 0`);
  } catch {
    // ignore
  }
}

function seedDefaults(db: Database, superAdminEmail: string) {
  const now = new Date().toISOString();
  db.run(
    `INSERT OR IGNORE INTO approved_emails (email, studio_name, enabled, is_admin, created_at)
     VALUES (?, ?, 1, 1, ?)`,
    [superAdminEmail, 'Axiozent Studio', now]
  );
  // Ensure Super Admin remains enabled and admin
  db.run(
    `UPDATE approved_emails SET enabled = 1, is_admin = 1 WHERE email = ?`,
    [superAdminEmail]
  );

  db.run(
    `INSERT OR IGNORE INTO approved_emails (email, studio_name, enabled, is_admin, created_at)
     VALUES (?, ?, 1, 0, ?)`,
    ['studio@axiozent.com', 'Axiozent Creative Collective', now]
  );

  db.run(
    `INSERT OR IGNORE INTO studio_profiles (email, studio_name, whatsapp_number, updated_at)
     VALUES (?, ?, ?, ?)`,
    [superAdminEmail, 'Axiozent Studio', '', now]
  );

  db.run(
    `INSERT OR IGNORE INTO galleries (
      id, slug, owner_email, studio_name, client_name,
      drive_folder_id, drive_folder_url, target_count, created_at, submitted_at, whatsapp_number
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [
      'gal_demo_01',
      'demo-editorial-wedding',
      superAdminEmail,
      'Axiozent Studio',
      'Elena & Marcus — Editorial Wedding',
      'demo',
      'https://drive.google.com/drive/folders/demo',
      15,
      '2026-12-01T10:00:00.000Z',
      '',
    ]
  );
}

async function persistDb(db: Database) {
  const bytes = db.export();
  await saveBinaryToIdb(bytes);
}

export async function getSuperAdminEmail(): Promise<string> {
  return activeSuperAdminEmail;
}

export function setActiveSuperAdminEmail(email: string): void {
  const normalized = email.trim().toLowerCase();
  if (normalized) {
    activeSuperAdminEmail = normalized;
  }
}

export async function getWasmDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const adminEmail = await getSuperAdminEmail();
    if (!sqlPromise) {
      sqlPromise = initSqlJs({
        locateFile: () => '/sql-wasm.wasm',
      });
    }
    const SQL = await sqlPromise;
    const savedBytes = await loadBinaryFromIdb();
    const db = savedBytes ? new SQL.Database(savedBytes) : new SQL.Database();
    createSchema(db);
    seedDefaults(db, adminEmail);
    await persistDb(db);
    dbInstance = db;
    return db;
  })();

  return initPromise;
}

export function getActiveSuperAdminEmailSync(): string {
  return activeSuperAdminEmail;
}

export async function checkEmailAccess(rawEmail: string): Promise<{
  approved: boolean;
  isAdmin: boolean;
  record: ApprovedEmailRecord | null;
}> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return { approved: false, isAdmin: false, record: null };
  const db = await getWasmDb();
  const stmt = db.prepare(
    `SELECT email, studio_name, enabled, is_admin, created_at FROM approved_emails WHERE email = ?`
  );
  stmt.bind([email]);
  if (!stmt.step()) {
    stmt.free();
    return { approved: false, isAdmin: false, record: null };
  }
  const row = stmt.getAsObject() as {
    email: string;
    studio_name: string;
    enabled: number;
    is_admin: number;
    created_at: string;
  };
  stmt.free();

  const record: ApprovedEmailRecord = {
    email: row.email,
    studioName: row.studio_name || '',
    enabled: row.enabled === 1,
    isAdmin: row.is_admin === 1 || row.email === activeSuperAdminEmail,
    createdAt: row.created_at,
  };

  return {
    approved: record.enabled,
    isAdmin: record.enabled && record.isAdmin,
    record,
  };
}

export async function listApprovedEmails(): Promise<ApprovedEmailRecord[]> {
  const db = await getWasmDb();
  const stmt = db.prepare(
    `SELECT email, studio_name, enabled, is_admin, created_at FROM approved_emails ORDER BY is_admin DESC, created_at DESC`
  );
  const items: ApprovedEmailRecord[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as {
      email: string;
      studio_name: string;
      enabled: number;
      is_admin: number;
      created_at: string;
    };
    items.push({
      email: row.email,
      studioName: row.studio_name || '',
      enabled: row.enabled === 1,
      isAdmin: row.is_admin === 1 || row.email === activeSuperAdminEmail,
      createdAt: row.created_at,
    });
  }
  stmt.free();
  return items;
}

export async function upsertApprovedEmail(
  rawEmail: string,
  studioName: string,
  enabled = true
): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const db = await getWasmDb();
  const isAdmin = email === activeSuperAdminEmail ? 1 : 0;
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO approved_emails (email, studio_name, enabled, is_admin, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       studio_name = excluded.studio_name,
       enabled = excluded.enabled`,
    [email, studioName.trim(), enabled ? 1 : 0, isAdmin, now]
  );
  await persistDb(db);
}

export async function toggleApprovedEmail(rawEmail: string, enabled: boolean): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (email === activeSuperAdminEmail) return;
  const db = await getWasmDb();
  db.run(`UPDATE approved_emails SET enabled = ? WHERE email = ?`, [enabled ? 1 : 0, email]);
  await persistDb(db);
}

export async function removeApprovedEmail(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (email === activeSuperAdminEmail) return;
  const db = await getWasmDb();
  db.run(`DELETE FROM approved_emails WHERE email = ?`, [email]);
  await persistDb(db);
}

export async function getGalleryCountsByEmail(): Promise<Record<string, number>> {
  const db = await getWasmDb();
  const stmt = db.prepare(
    `SELECT owner_email, COUNT(*) AS cnt FROM galleries GROUP BY owner_email`
  );
  const map: Record<string, number> = {};
  while (stmt.step()) {
    const row = stmt.getAsObject() as { owner_email: string; cnt: number };
    map[row.owner_email] = Number(row.cnt || 0);
  }
  stmt.free();
  return map;
}

export async function getStudioProfile(rawEmail: string): Promise<StudioProfileRecord> {
  const email = rawEmail.trim().toLowerCase();
  const db = await getWasmDb();
  const stmt = db.prepare(
    `SELECT email, studio_name, whatsapp_number, updated_at FROM studio_profiles WHERE email = ?`
  );
  stmt.bind([email]);
  if (stmt.step()) {
    const row = stmt.getAsObject() as {
      email: string;
      studio_name: string;
      whatsapp_number: string;
      updated_at: string;
    };
    stmt.free();
    return {
      email: row.email,
      studioName: row.studio_name || '',
      whatsappNumber: row.whatsapp_number || '',
      updatedAt: row.updated_at,
    };
  }
  stmt.free();

  // Check approved_emails fallback studio name
  const access = await checkEmailAccess(email);
  return {
    email,
    studioName: access.record?.studioName || '',
    whatsappNumber: '',
    updatedAt: new Date().toISOString(),
  };
}

export async function saveStudioProfile(
  rawEmail: string,
  studioName: string,
  whatsappNumber: string
): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const db = await getWasmDb();
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO studio_profiles (email, studio_name, whatsapp_number, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       studio_name = excluded.studio_name,
       whatsapp_number = excluded.whatsapp_number,
       updated_at = excluded.updated_at`,
    [email, studioName.trim(), whatsappNumber.trim(), now]
  );
  await persistDb(db);
}

export async function listGalleries(ownerEmail?: string): Promise<GalleryRecord[]> {
  const db = await getWasmDb();
  const query = ownerEmail
    ? `SELECT g.*, (SELECT COUNT(*) FROM selections s WHERE s.gallery_slug = g.slug) AS selection_count
       FROM galleries g WHERE g.owner_email = ? ORDER BY g.created_at DESC`
    : `SELECT g.*, (SELECT COUNT(*) FROM selections s WHERE s.gallery_slug = g.slug) AS selection_count
       FROM galleries g ORDER BY g.created_at DESC`;

  const stmt = db.prepare(query);
  if (ownerEmail) {
    stmt.bind([ownerEmail.trim().toLowerCase()]);
  }

  const rows: GalleryRecord[] = [];
  while (stmt.step()) {
    const r = stmt.getAsObject() as {
      id: string;
      slug: string;
      owner_email: string;
      studio_name: string;
      client_name: string;
      drive_folder_id: string;
      drive_folder_url: string;
      target_count: number | null;
      created_at: string;
      submitted_at: string | null;
      whatsapp_number: string;
      passcode_hash: string;
      has_passcode?: number;
      selection_count: number;
    };
    rows.push({
      id: r.id,
      slug: r.slug,
      ownerEmail: r.owner_email,
      studioName: r.studio_name,
      clientName: r.client_name,
      driveFolderId: r.drive_folder_id,
      driveFolderUrl: r.drive_folder_url,
      targetCount: r.target_count !== null ? Number(r.target_count) : null,
      createdAt: r.created_at,
      submittedAt: r.submitted_at,
      whatsappNumber: r.whatsapp_number || '',
      passcodeHash: r.passcode_hash || '',
      hasPasscode: Boolean(r.has_passcode || r.passcode_hash),
      selectionCount: Number(r.selection_count || 0),
    });
  }
  stmt.free();
  return rows;
}

export async function getGalleryBySlug(slug: string): Promise<GalleryRecord | null> {
  const db = await getWasmDb();
  const stmt = db.prepare(`SELECT * FROM galleries WHERE slug = ?`);
  stmt.bind([slug]);
  if (!stmt.step()) {
    stmt.free();
    return null;
  }
  const r = stmt.getAsObject() as {
    id: string;
    slug: string;
    owner_email: string;
    studio_name: string;
    client_name: string;
    drive_folder_id: string;
    drive_folder_url: string;
    target_count: number | null;
    created_at: string;
    submitted_at: string | null;
    whatsapp_number: string;
    passcode_hash: string;
    has_passcode?: number;
  };
  stmt.free();
  return {
    id: r.id,
    slug: r.slug,
    ownerEmail: r.owner_email,
    studioName: r.studio_name,
    clientName: r.client_name,
    driveFolderId: r.drive_folder_id,
    driveFolderUrl: r.drive_folder_url,
    targetCount: r.target_count !== null ? Number(r.target_count) : null,
    createdAt: r.created_at,
    submittedAt: r.submitted_at,
    whatsappNumber: r.whatsapp_number || '',
    passcodeHash: r.passcode_hash || '',
    hasPasscode: Boolean(r.has_passcode || r.passcode_hash),
  };
}

export async function saveGallery(gallery: GalleryRecord): Promise<void> {
  const db = await getWasmDb();
  const hasPasscodeFlag = gallery.hasPasscode || Boolean(gallery.passcodeHash) ? 1 : 0;
  db.run(
    `INSERT INTO galleries (
      id, slug, owner_email, studio_name, client_name,
      drive_folder_id, drive_folder_url, target_count, created_at, submitted_at, whatsapp_number, passcode_hash, has_passcode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      owner_email = CASE WHEN excluded.owner_email != '' THEN excluded.owner_email ELSE galleries.owner_email END,
      studio_name = excluded.studio_name,
      client_name = excluded.client_name,
      drive_folder_id = CASE WHEN excluded.drive_folder_id != '' THEN excluded.drive_folder_id ELSE galleries.drive_folder_id END,
      drive_folder_url = CASE WHEN excluded.drive_folder_url != '' THEN excluded.drive_folder_url ELSE galleries.drive_folder_url END,
      target_count = excluded.target_count,
      submitted_at = COALESCE(excluded.submitted_at, galleries.submitted_at),
      whatsapp_number = excluded.whatsapp_number,
      has_passcode = excluded.has_passcode,
      passcode_hash = CASE
        WHEN excluded.has_passcode = 0 THEN ''
        WHEN excluded.passcode_hash != '' THEN excluded.passcode_hash
        ELSE galleries.passcode_hash
      END`,
    [
      gallery.id,
      gallery.slug,
      gallery.ownerEmail.trim().toLowerCase(),
      gallery.studioName,
      gallery.clientName,
      gallery.driveFolderId,
      gallery.driveFolderUrl,
      gallery.targetCount,
      gallery.createdAt,
      gallery.submittedAt,
      gallery.whatsappNumber || '',
      gallery.passcodeHash || '',
      hasPasscodeFlag,
    ]
  );
  await persistDb(db);
}

export async function deleteGalleryBySlug(slug: string): Promise<void> {
  const db = await getWasmDb();
  db.run(`DELETE FROM selections WHERE gallery_slug = ?`, [slug]);
  db.run(`DELETE FROM galleries WHERE slug = ?`, [slug]);
  await persistDb(db);
}

export async function markGallerySubmitted(slug: string, submittedAt: string): Promise<void> {
  const db = await getWasmDb();
  db.run(`UPDATE galleries SET submitted_at = ? WHERE slug = ?`, [submittedAt, slug]);
  await persistDb(db);
}

export async function getSelections(slug: string): Promise<SelectionRecord[]> {
  const db = await getWasmDb();
  const stmt = db.prepare(
    `SELECT id, gallery_slug, filename, drive_file_id, selected_at
     FROM selections WHERE gallery_slug = ? ORDER BY filename ASC`
  );
  stmt.bind([slug]);
  const list: SelectionRecord[] = [];
  while (stmt.step()) {
    const r = stmt.getAsObject() as {
      id: number;
      gallery_slug: string;
      filename: string;
      drive_file_id: string;
      selected_at: string;
    };
    list.push({
      id: Number(r.id),
      gallerySlug: r.gallery_slug,
      filename: r.filename,
      driveFileId: r.drive_file_id,
      selectedAt: r.selected_at,
    });
  }
  stmt.free();
  return list;
}

export async function toggleSelection(
  slug: string,
  file: { id: string; name: string }
): Promise<boolean> {
  const db = await getWasmDb();
  const check = db.prepare(
    `SELECT id FROM selections WHERE gallery_slug = ? AND drive_file_id = ?`
  );
  check.bind([slug, file.id]);
  const exists = check.step();
  check.free();

  if (exists) {
    db.run(`DELETE FROM selections WHERE gallery_slug = ? AND drive_file_id = ?`, [slug, file.id]);
    await persistDb(db);
    return false;
  } else {
    db.run(
      `INSERT INTO selections (gallery_slug, filename, drive_file_id, selected_at) VALUES (?, ?, ?, ?)`,
      [slug, file.name, file.id, new Date().toISOString()]
    );
    await persistDb(db);
    return true;
  }
}

export async function replaceSelections(
  slug: string,
  rows: Array<{ filename: string; drive_file_id: string; selected_at: string }>
): Promise<void> {
  const db = await getWasmDb();
  const fallbackNow = new Date().toISOString();
  db.run('BEGIN TRANSACTION');
  try {
    db.run(`DELETE FROM selections WHERE gallery_slug = ?`, [slug]);
    for (const row of rows) {
      if (!row) continue;
      const driveFileId = String(row.drive_file_id ?? '').trim();
      if (!driveFileId) continue;
      const filename = String(row.filename ?? '').trim() || `${driveFileId}.jpg`;
      const selectedAt = String(row.selected_at ?? '').trim() || fallbackNow;
      db.run(
        `INSERT OR IGNORE INTO selections (gallery_slug, filename, drive_file_id, selected_at) VALUES (?, ?, ?, ?)`,
        [slug, filename, driveFileId, selectedAt]
      );
    }
    db.run('COMMIT');
  } catch (err) {
    try {
      db.run('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
  await persistDb(db);
}

export async function exportSqliteBinary(): Promise<Uint8Array> {
  const db = await getWasmDb();
  return db.export();
}

export async function importSqliteBinary(bytes: Uint8Array): Promise<void> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });
  }
  const SQL = await sqlPromise;
  const newDb = new SQL.Database(bytes);
  createSchema(newDb);
  seedDefaults(newDb, activeSuperAdminEmail);
  dbInstance = newDb;
  await persistDb(newDb);
}

export async function exportJsonBackup(): Promise<string> {
  const emails = await listApprovedEmails();
  const galleries = await listGalleries();
  const allSelections: Record<string, SelectionRecord[]> = {};
  for (const g of galleries) {
    allSelections[g.slug] = await getSelections(g.slug);
  }
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'Axiozent Pick',
      approvedEmails: emails,
      galleries,
      selections: allSelections,
    },
    null,
    2
  );
}

export async function exportAllowlistJson(): Promise<string> {
  const emails = await listApprovedEmails();
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      allowlist: emails.map((e) => ({
        email: e.email,
        studioName: e.studioName,
        enabled: e.enabled,
      })),
    },
    null,
    2
  );
}

export async function replaceApprovedEmails(
  entries: Array<{
    email: string;
    studioName?: string;
    enabled?: boolean;
    isAdmin?: boolean;
    createdAt?: string;
  }>
): Promise<void> {
  const db = await getWasmDb();
  const now = new Date().toISOString();
  db.run(`DELETE FROM approved_emails`);
  for (const item of entries) {
    const email = item.email.trim().toLowerCase();
    if (!email) continue;
    const isAdmin = item.isAdmin || email === activeSuperAdminEmail ? 1 : 0;
    const enabled = isAdmin === 1 || item.enabled !== false ? 1 : 0;
    db.run(
      `INSERT INTO approved_emails (email, studio_name, enabled, is_admin, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [email, (item.studioName || '').trim(), enabled, isAdmin, item.createdAt || now]
    );
  }
  seedDefaults(db, activeSuperAdminEmail);
  await persistDb(db);
}

export async function importJsonBackup(raw: string): Promise<{ galleries: number; emails: number }> {
  const parsed = JSON.parse(raw) as {
    approvedEmails?: Array<{
      email: string;
      studioName?: string;
      enabled?: boolean;
      isAdmin?: boolean;
      createdAt?: string;
    }>;
    galleries?: GalleryRecord[];
    selections?: Record<string, SelectionRecord[]>;
  };

  let emailCount = 0;
  let galleryCount = 0;

  if (Array.isArray(parsed.approvedEmails)) {
    for (const item of parsed.approvedEmails) {
      if (item && typeof item.email === 'string' && item.email.includes('@')) {
        await upsertApprovedEmail(item.email, item.studioName || '', item.enabled !== false);
        emailCount += 1;
      }
    }
  }

  if (Array.isArray(parsed.galleries)) {
    for (const gal of parsed.galleries) {
      if (gal && typeof gal.slug === 'string' && typeof gal.driveFolderId === 'string') {
        await saveGallery(gal);
        galleryCount += 1;
      }
    }
  }

  if (parsed.selections && typeof parsed.selections === 'object') {
    for (const [slug, rows] of Object.entries(parsed.selections)) {
      if (Array.isArray(rows)) {
        await replaceSelections(
          slug,
          rows.map((r) => ({
            filename: r.filename,
            drive_file_id: r.driveFileId,
            selected_at: r.selectedAt,
          }))
        );
      }
    }
  }

  return { galleries: galleryCount, emails: emailCount };
}

export async function importAllowlistJson(raw: string): Promise<number> {
  const parsed = JSON.parse(raw) as {
    allowlist?: Array<{ email?: string; studioName?: string; enabled?: boolean }>;
  };
  const list = Array.isArray(parsed) ? parsed : parsed.allowlist;
  if (!Array.isArray(list)) {
    throw new Error('Expected JSON array or { allowlist: [...] }.');
  }
  let count = 0;
  for (const entry of list) {
    if (entry && typeof entry.email === 'string' && entry.email.includes('@')) {
      await upsertApprovedEmail(
        entry.email,
        typeof entry.studioName === 'string' ? entry.studioName : '',
        entry.enabled !== false
      );
      count += 1;
    }
  }
  return count;
}
