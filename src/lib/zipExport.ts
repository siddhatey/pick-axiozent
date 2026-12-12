import JSZip from 'jszip';
import { resolvePhotoUrls } from './driveClient';

export interface ZipSelectionItem {
  filename: string;
  drive_file_id: string;
}

export interface ZipDownloadResult {
  addedCount: number;
  skippedCount: number;
  skippedNames: string[];
}

function sanitizeZipFilename(rawName: string, fallbackId: string): string {
  const cleaned = String(rawName || '')
    .replace(/[/\\:*?"<>|\x00-\x1f]+/g, '_')
    .trim();
  if (!cleaned) return `${fallbackId}.jpg`;
  return cleaned.slice(0, 180);
}

function makeUniqueFilename(name: string, used: Set<string>): string {
  let candidate = name;
  const dotIdx = name.lastIndexOf('.');
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const ext = dotIdx > 0 ? name.slice(dotIdx) : '';
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}_${counter}${ext}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function downloadSelectedPhotosZip(
  slug: string,
  items: ZipSelectionItem[],
  authHeaders: Record<string, string>,
  onProgress?: (completed: number, total: number) => void
): Promise<ZipDownloadResult> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const total = items.length;
  let completed = 0;
  let addedCount = 0;
  const skippedNames: string[] = [];

  // Deduplicate selected file IDs first
  const uniqueItems: ZipSelectionItem[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    const id = String(item.drive_file_id || '').trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    uniqueItems.push({ filename: item.filename, drive_file_id: id });
  }

  const queue = [...uniqueItems];
  const concurrency = Math.min(4, Math.max(1, queue.length));

  async function worker() {
    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) break;
      const safeName = makeUniqueFilename(
        sanitizeZipFilename(next.filename, next.drive_file_id),
        usedNames
      );

      try {
        let res: Response;
        if (next.drive_file_id.startsWith('sample_drive_id_')) {
          const urls = resolvePhotoUrls(next.drive_file_id);
          res = await fetch(urls.previewUrl);
        } else {
          res = await fetch(
            `/api/drive-image?fileId=${encodeURIComponent(next.drive_file_id)}`,
            { headers: authHeaders }
          );
        }

        if (res.ok) {
          const blob = await res.blob();
          if (blob.size > 0) {
            zip.file(safeName, blob);
            addedCount += 1;
          } else {
            skippedNames.push(next.filename || next.drive_file_id);
          }
        } else {
          skippedNames.push(next.filename || next.drive_file_id);
        }
      } catch {
        skippedNames.push(next.filename || next.drive_file_id);
      } finally {
        completed += 1;
        onProgress?.(completed, uniqueItems.length);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (addedCount === 0) {
    return {
      addedCount: 0,
      skippedCount: skippedNames.length,
      skippedNames,
    };
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });
  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  const safeSlug = slug.replace(/[^a-z0-9-_]/gi, '-') || 'gallery';
  link.href = url;
  link.download = `${safeSlug}-selected-photos.zip`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return {
    addedCount,
    skippedCount: skippedNames.length,
    skippedNames,
  };
}
