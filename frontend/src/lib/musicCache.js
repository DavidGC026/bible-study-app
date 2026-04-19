/**
 * Caché local de audio (Cache API del navegador), estilo “offline” de Spotify.
 * Los datos no se guardan como archivos en disco; viven en el almacenamiento del sitio.
 */

import { streamUrl } from './subsonic';

export const MUSIC_CACHE_NAME = 'temploos-music-v1';

export async function getPlayableUrl(streamUrlString) {
  try {
    const cache = await caches.open(MUSIC_CACHE_NAME);
    const hit = await cache.match(streamUrlString);
    if (hit) {
      const blob = await hit.blob();
      return { href: URL.createObjectURL(blob), isBlob: true };
    }
  } catch {
    /* sin caché o API no disponible */
  }
  return { href: streamUrlString, isBlob: false };
}

/** Descarga el stream y lo guarda en Cache API (una vez por URL). */
export async function putStreamInCache(streamUrlString) {
  const cache = await caches.open(MUSIC_CACHE_NAME);
  const existing = await cache.match(streamUrlString);
  if (existing) return;
  const res = await fetch(streamUrlString);
  if (!res.ok) throw new Error(`Error de red (${res.status})`);
  await cache.put(streamUrlString, res.clone());
}

export async function removeStreamFromCache(streamUrlString) {
  const cache = await caches.open(MUSIC_CACHE_NAME);
  await cache.delete(streamUrlString);
}

export function trackStreamUrl(baseUrl, track, creds) {
  if (!track?.id) return null;
  return streamUrl(baseUrl, track.id, creds);
}

export async function cacheTracksSequentially(tracks, baseUrl, creds, onProgress) {
  const list = Array.isArray(tracks) ? tracks.filter((t) => t?.id) : [];
  for (let i = 0; i < list.length; i++) {
    const u = trackStreamUrl(baseUrl, list[i], creds);
    if (!u) continue;
    onProgress?.(i + 1, list.length);
    await putStreamInCache(u);
  }
}

export async function removeTracksFromCache(tracks, baseUrl, creds) {
  for (const t of tracks || []) {
    const u = trackStreamUrl(baseUrl, t, creds);
    if (u) await removeStreamFromCache(u);
  }
}

export async function countCachedInList(tracks, baseUrl, creds) {
  const list = Array.isArray(tracks) ? tracks.filter((t) => t?.id) : [];
  if (!list.length) return { cached: 0, total: 0 };
  const cache = await caches.open(MUSIC_CACHE_NAME);
  let cached = 0;
  for (const t of list) {
    const u = trackStreamUrl(baseUrl, t, creds);
    if (!u) continue;
    const hit = await cache.match(u);
    if (hit) cached += 1;
  }
  return { cached, total: list.length };
}
