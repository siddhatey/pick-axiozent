export async function hashGalleryPasscode(slug: string, passcode: string): Promise<string> {
  const clean = passcode.trim();
  if (!clean) return '';
  const input = new TextEncoder().encode(`axz-pick-v1:${slug}:${clean}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
