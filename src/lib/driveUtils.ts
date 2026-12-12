export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase() === 'demo') {
    return 'demo';
  }

  // Standard /folders/<ID> pattern
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,128})/);
  if (folderMatch?.[1]) {
    return folderMatch[1];
  }

  // ?id=<ID> or &id=<ID> pattern
  const idQueryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,128})/);
  if (idQueryMatch?.[1]) {
    return idQueryMatch[1];
  }

  // Raw folder ID
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const suffix = Math.random().toString(36).slice(2, 6);
  return base ? `${base}-${suffix}` : `gallery-${suffix}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
