/**
 * Cliente mínimo del API Subsonic (Navidrome y compatibles).
 * Las credenciales solo se usan en el navegador del usuario.
 */

const API_VER = '1.16.1';
const CLIENT = 'TemploOS';

/** Codificación `enc:` (UTF-8 → hex) que espera Subsonic/Navidrome. */
export function encodePassword(password) {
  const bytes = new TextEncoder().encode(password);
  return `enc:${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function normalizeBaseUrl(url) {
  const t = (url || '').trim().replace(/\/+$/, '');
  if (!t) return '';
  if (!/^https?:\/\//i.test(t)) return `https://${t}`;
  return t;
}

export function buildQuery(creds) {
  const { user, password } = creds;
  return new URLSearchParams({
    u: user,
    p: encodePassword(password),
    v: API_VER,
    c: CLIENT,
    f: 'json',
  });
}

export async function subsonicJson(baseUrl, endpoint, extraParams = {}, creds) {
  const base = normalizeBaseUrl(baseUrl);
  const q = buildQuery(creds);
  Object.entries(extraParams).forEach(([k, v]) => {
    if (v == null || v === '') return;
    if (Array.isArray(v)) {
      v.forEach((item) => {
        if (item != null && item !== '') q.append(k, String(item));
      });
    } else {
      q.set(k, String(v));
    }
  });
  const path = endpoint.endsWith('.view') ? endpoint : `${endpoint}.view`;
  const url = `${base}/rest/${path}?${q.toString()}`;
  const res = await fetch(url, { method: 'GET', credentials: 'omit' });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Respuesta no JSON del servidor de música');
  }
  const sr = data['subsonic-response'];
  if (!sr) throw new Error('Respuesta Subsonic inválida');
  if (sr.status !== 'ok') {
    const msg = sr.error?.message || sr.error || 'Error del servidor de música';
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return sr;
}

export function streamUrl(baseUrl, songId, creds) {
  const base = normalizeBaseUrl(baseUrl);
  const q = buildQuery(creds);
  q.set('id', songId);
  return `${base}/rest/stream.view?${q.toString()}`;
}

export function coverArtUrl(baseUrl, coverArtId, creds, size = 300) {
  if (!coverArtId) return null;
  const base = normalizeBaseUrl(baseUrl);
  const q = buildQuery(creds);
  q.set('id', coverArtId);
  q.set('size', String(size));
  return `${base}/rest/getCoverArt.view?${q.toString()}`;
}

export function asList(node) {
  if (!node) return [];
  return Array.isArray(node) ? node : [node];
}

/** Crea playlist en el servidor (cero o más canciones). */
export async function createPlaylist(baseUrl, creds, name, songIds = []) {
  const params = { name: name.trim() };
  if (songIds.length) params.songId = songIds.map((id) => String(id));
  return subsonicJson(baseUrl, 'createPlaylist', params, creds);
}

/** Pide canciones aleatorias de toda la biblioteca (hasta `size`). */
export async function getRandomSongs(baseUrl, creds, size = 100) {
  const sr = await subsonicJson(normalizeBaseUrl(baseUrl), 'getRandomSongs', { size }, creds);
  return asList(sr.randomSongs?.song);
}

/** Añade canciones al final de una playlist existente (`updatePlaylist` / `songIdToAdd`). */
export async function updatePlaylistAddSongs(baseUrl, creds, playlistId, songIds) {
  const unique = [...new Set(songIds.map(String).filter(Boolean))];
  if (!unique.length) {
    throw new Error('No hay canciones para añadir.');
  }
  const b = normalizeBaseUrl(baseUrl);
  const chunkSize = 75;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    await subsonicJson(b, 'updatePlaylist', {
      playlistId: String(playlistId),
      songIdToAdd: chunk,
    }, creds);
  }
}

/**
 * Quita una entrada de la playlist en el servidor (Navidrome/Subsonic).
 * Índice 0-based según el orden devuelto por getPlaylist.
 */
export async function updatePlaylistRemoveSongAtIndex(baseUrl, creds, playlistId, songIndex) {
  const idx = Number(songIndex);
  if (!Number.isInteger(idx) || idx < 0) {
    throw new Error('Índice de canción inválido.');
  }
  return subsonicJson(normalizeBaseUrl(baseUrl), 'updatePlaylist', {
    playlistId: String(playlistId),
    songIndexToRemove: idx,
  }, creds);
}
