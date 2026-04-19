// En desarrollo, Vite proxy → '' (relativo). En producción, mismo origen (el backend Go sirve API + SPA).
// Si se despliega con API en otro dominio, se puede inyectar VITE_API_ORIGIN al build.
const REMOTE_ORIGIN = import.meta.env.VITE_API_ORIGIN || '';
export const API_BASE = import.meta.env.DEV ? '' : REMOTE_ORIGIN;

function apiOrigin() {
  if (API_BASE) return API_BASE;
  if (typeof window === 'undefined') return '';
  return `${window.location.protocol}//${window.location.host}`;
}

/** WebSocket del debate: en dev, mismo origen que el front (proxy /api). */
export function getDebateWebSocketURL(token, bookId, chapter, verse) {
  const u = new URL(apiOrigin());
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = '/api/ws/debate';
  u.search = new URLSearchParams({
    token,
    book_id: String(bookId),
    chapter: String(chapter),
    verse: String(verse),
  }).toString();
  return u.toString();
}
