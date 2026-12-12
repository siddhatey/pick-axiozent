// Session Bearer token held strictly in JS memory (never written to localStorage/sessionStorage)
let sessionToken = '';
let sessionEmail = '';

export function setInMemorySession(email: string, token: string) {
  sessionEmail = email.trim().toLowerCase();
  sessionToken = token;
}

export function clearInMemorySession() {
  sessionEmail = '';
  sessionToken = '';
}

export function getInMemorySession(): { email: string; token: string } {
  return { email: sessionEmail, token: sessionToken };
}

export function getAuthHeaders(): Record<string, string> {
  if (!sessionToken) return {};
  return { Authorization: `Bearer ${sessionToken}` };
}
