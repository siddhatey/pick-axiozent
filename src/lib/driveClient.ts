import type { GalleryRecord } from './wasmDb';

export interface DrivePhoto {
  id: string;
  name: string;
  mimeType: string;
  thumbnailUrl: string;
  previewUrl: string;
}

const SAMPLE_ASSETS = [
  '/src/assets/images/sample_wedding_ceremony_1797083683625.jpg',
  '/src/assets/images/sample_bridal_portrait_1797083683614.jpg',
  '/src/assets/images/sample_reception_toast_1797083683812.jpg',
  '/src/assets/images/sample_architectural_couple_1797083683637.jpg',
  '/src/assets/images/sample_detail_rings_1797083684704.jpg',
  '/src/assets/images/hero_studio_culling_1797083684236.jpg',
];

export function resolvePhotoUrls(driveFileId: string): {
  thumbnailUrl: string;
  previewUrl: string;
} {
  if (driveFileId.startsWith('sample_drive_id_')) {
    const num = Number.parseInt(driveFileId.replace('sample_drive_id_', ''), 10);
    const idx = Number.isFinite(num) && num > 0 ? (num - 1) % SAMPLE_ASSETS.length : 0;
    const asset = SAMPLE_ASSETS[idx];
    return { thumbnailUrl: asset, previewUrl: asset };
  }
  return {
    thumbnailUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFileId)}&sz=w600`,
    previewUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFileId)}&sz=w1600`,
  };
}

export function buildClientSamplePhotos(count = 30): DrivePhoto[] {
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

export async function safeFetchJson<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; isJsonApi: boolean; data: T | null }> {
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      ...init,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { ok: false, status: res.status, isJsonApi: false, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: res.ok, status: res.status, isJsonApi: true, data };
  } catch {
    return { ok: false, status: 0, isJsonApi: false, data: null };
  }
}

function upgradeDriveThumb(url: string | undefined, fileId: string, size: number): string {
  if (url && /^https:\/\/[a-zA-Z0-9.-]+\.googleusercontent\.com\//.test(url)) {
    return url.replace(/=s\d+(-[a-zA-Z0-9]+)?$/, `=s${size}`);
  }
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${size}`;
}

export async function fetchDriveFilesClient(
  folderId: string,
  useSample = false
): Promise<{
  ok: boolean;
  source: string;
  notice?: string;
  error?: string;
  files: DrivePhoto[];
  backendAvailable: boolean;
}> {
  const apiUrl = `/api/drive-files?folderId=${encodeURIComponent(folderId)}${
    useSample ? '&sample=1' : ''
  }`;

  const apiRes = await safeFetchJson<{
    source?: string;
    notice?: string;
    error?: string;
    files?: DrivePhoto[];
  }>(apiUrl);

  if (apiRes.isJsonApi) {
    if (apiRes.ok && apiRes.data) {
      return {
        ok: true,
        source: apiRes.data.source || 'api',
        notice: apiRes.data.notice,
        files: apiRes.data.files || [],
        backendAvailable: true,
      };
    }
    return {
      ok: false,
      source: 'api-error',
      error: apiRes.data?.error || 'Unable to verify Google Drive folder.',
      files: [],
      backendAvailable: true,
    };
  }

  // Static hosting fallback (e.g., Cloudflare Pages/Workers serving dist/ without Worker script)
  if (useSample || folderId === 'demo') {
    return {
      ok: true,
      source: 'sample-fallback',
      notice: 'Running in browser-local mode with 30 sample editorial proofs.',
      files: buildClientSamplePhotos(30),
      backendAvailable: false,
    };
  }

  const publicKey = (import.meta.env.VITE_GOOGLE_DRIVE_API_KEY as string | undefined)?.trim();
  if (publicKey) {
    try {
      const files: DrivePhoto[] = [];
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          q: `'${folderId}' in parents and mimeType contains 'image/' and trashed = false`,
          fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)',
          pageSize: '200',
          orderBy: 'name',
          key: publicKey,
        });
        if (pageToken) params.set('pageToken', pageToken);

        const driveRes = await fetch(
          `https://www.googleapis.com/drive/v3/files?${params.toString()}`
        );
        if (!driveRes.ok) {
          return {
            ok: false,
            source: 'google-drive-error',
            error:
              driveRes.status === 404 || driveRes.status === 403
                ? 'Folder is not publicly accessible or Drive API rejected the request. Ensure "Anyone with the link" can view.'
                : 'Unable to fetch files from Google Drive API.',
            files: [],
            backendAvailable: false,
          };
        }
        const payload = (await driveRes.json()) as {
          nextPageToken?: string;
          files?: Array<{
            id: string;
            name: string;
            mimeType: string;
            thumbnailLink?: string;
          }>;
        };
        for (const item of payload.files || []) {
          if (!item.id || !item.name) continue;
          files.push({
            id: item.id,
            name: item.name,
            mimeType: item.mimeType || 'image/jpeg',
            thumbnailUrl: upgradeDriveThumb(item.thumbnailLink, item.id, 600),
            previewUrl: upgradeDriveThumb(item.thumbnailLink, item.id, 1600),
          });
        }
        pageToken = payload.nextPageToken;
      } while (pageToken && files.length < 2000);

      return {
        ok: true,
        source: 'google-drive',
        files,
        backendAvailable: false,
      };
    } catch {
      return {
        ok: false,
        source: 'network-error',
        error: 'Could not connect to Google Drive API from browser.',
        files: [],
        backendAvailable: false,
      };
    }
  }

  return {
    ok: false,
    source: 'static-no-api',
    error:
      'API server route (/api/drive-files) is not active on this static deployment. Deploy with the included Cloudflare Worker (wrangler.jsonc) or set VITE_GOOGLE_DRIVE_API_KEY, or click "Use Sample Folder" to test.',
    files: [],
    backendAvailable: false,
  };
}

export function encodeGalleryShareParam(gallery: GalleryRecord): string {
  const owner =
    gallery.ownerEmail && gallery.ownerEmail !== 'shared@axiozent.com'
      ? gallery.ownerEmail.trim().toLowerCase()
      : '';
  const hasPasscode = Boolean(gallery.hasPasscode || gallery.passcodeHash);
  const compact = {
    s: gallery.studioName,
    c: gallery.clientName,
    f: hasPasscode ? '' : gallery.driveFolderId,
    t: gallery.targetCount,
    w: gallery.whatsappNumber || '',
    p: hasPasscode ? 1 : 0,
    o: owner,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeGalleryShareParam(
  slug: string,
  encoded: string
): GalleryRecord | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      s?: string;
      c?: string;
      f?: string;
      t?: number | null;
      w?: string;
      p?: number | boolean;
      h?: string;
      o?: string;
    };
    const hasPasscode = Boolean(parsed.p || parsed.h);
    if (!parsed.s || !parsed.c || (!parsed.f && !hasPasscode)) return null;
    const folderId = typeof parsed.f === 'string' && !hasPasscode ? parsed.f.slice(0, 128) : '';
    const ownerEmail =
      typeof parsed.o === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.o.trim())
        ? parsed.o.trim().toLowerCase().slice(0, 160)
        : 'shared@axiozent.com';
    return {
      id: `shared_${slug}`,
      slug,
      ownerEmail,
      studioName: String(parsed.s).slice(0, 120),
      clientName: String(parsed.c).slice(0, 160),
      driveFolderId: folderId,
      driveFolderUrl: folderId ? `https://drive.google.com/drive/folders/${folderId}` : '',
      targetCount:
        typeof parsed.t === 'number' && Number.isFinite(parsed.t) && parsed.t > 0
          ? Math.round(parsed.t)
          : null,
      createdAt: new Date().toISOString(),
      submittedAt: null,
      whatsappNumber: typeof parsed.w === 'string' ? parsed.w.slice(0, 20) : '',
      passcodeHash: '',
      hasPasscode,
    };
  } catch {
    return null;
  }
}
