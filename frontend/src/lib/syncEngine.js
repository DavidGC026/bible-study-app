import { API_BASE } from '../config';
import {
  getMeta,
  setMeta,
  saveBibleSnapshot,
  isBibleLoaded,
  putNotebook,
  putPersonalNote,
  listOutbox,
  deleteOutbox,
  outboxCount,
} from './db';

/**
 * Motor de sincronización offline-first.
 *
 *  - online detection (navigator.onLine + reachability ping al servidor)
 *  - pull incremental (GET /api/sync/pull?since=...)
 *  - push de outbox (POST /api/sync/push)
 *  - bible snapshot (GET /api/bible/snapshot) la primera vez
 *
 * Eventos publicados via window.dispatchEvent('estudio-sync', { detail: {...} }):
 *  - { state: 'online'|'offline'|'syncing'|'idle'|'error', pending: number, lastSync: string|null, ... }
 */

const META_LAST_SYNC = 'last_sync_at';

let listeners = new Set();
let state = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  pending: 0,
  lastSync: null,
  bibleReady: false,
  error: null,
};

function notify() {
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      /* ignore */
    }
  }
}

export function getSyncState() {
  return state;
}

export function subscribeSync(fn) {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

async function refreshPending() {
  try {
    state.pending = await outboxCount();
  } catch {
    state.pending = 0;
  }
}

async function refreshBibleReady() {
  try {
    state.bibleReady = await isBibleLoaded();
  } catch {
    state.bibleReady = false;
  }
}

// ─── Auth helpers ────────────────────────────────────────────────

function getToken() {
  try {
    return localStorage.getItem('token') || null;
  } catch {
    return null;
  }
}

async function authedFetch(path, init = {}) {
  const token = getToken();
  const headers = { ...(init.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

// ─── Bible snapshot ──────────────────────────────────────────────

export async function ensureBibleLoaded({ force = false } = {}) {
  if (!force && (await isBibleLoaded())) {
    state.bibleReady = true;
    notify();
    return;
  }
  if (!state.online) {
    return;
  }
  try {
    const data = await fetch(`${API_BASE}/api/bible/snapshot`).then((r) => {
      if (!r.ok) throw new Error('snapshot failed');
      return r.json();
    });
    if (data && Array.isArray(data.books) && Array.isArray(data.verses)) {
      await saveBibleSnapshot(data);
      state.bibleReady = true;
      notify();
    }
  } catch (e) {
    state.error = `Biblia: ${e.message}`;
    notify();
  }
}

// ─── PULL ────────────────────────────────────────────────────────

async function applyPullPayload(payload) {
  if (!payload) return;
  for (const nb of payload.notebooks || []) {
    await putNotebook({
      id: nb.id,
      title: nb.title,
      sort_order: nb.sort_order || 0,
      created_at: nb.created_at,
      updated_at: nb.updated_at,
      deleted_at: nb.deleted ? nb.deleted_at || nb.updated_at : null,
    });
  }
  for (const n of payload.personal_notes || []) {
    await putPersonalNote({
      id: n.id,
      notebook_id: n.notebook_id,
      title: n.title,
      body: n.body,
      sort_order: n.sort_order || 0,
      created_at: n.created_at,
      updated_at: n.updated_at,
      deleted_at: n.deleted ? n.deleted_at || n.updated_at : null,
    });
  }
  const { openDB } = await import('idb');
  const db = await openDB('estudio-biblico-v1', 1);
  const tx = db.transaction(
    ['verse_notes', 'highlights', 'bookmarks', 'read_chapters'],
    'readwrite',
  );
  for (const v of payload.verse_notes || []) {
    tx.objectStore('verse_notes').put({
      verse_id: v.verse_id,
      note: v.note,
      updated_at: v.updated_at,
      deleted_at: v.deleted ? v.updated_at : null,
    });
  }
  for (const h of payload.highlights || []) {
    tx.objectStore('highlights').put({
      verse_id: h.verse_id,
      color: h.color,
      updated_at: h.updated_at,
      deleted_at: h.deleted ? h.updated_at : null,
    });
  }
  for (const b of payload.bookmarks || []) {
    tx.objectStore('bookmarks').put({
      verse_id: b.verse_id,
      created_at: b.created_at,
      updated_at: b.updated_at,
      deleted_at: b.deleted ? b.updated_at : null,
    });
  }
  for (const rc of payload.read_chapters || []) {
    tx.objectStore('read_chapters').put({
      key: `${rc.book_id}:${rc.chapter}`,
      book_id: rc.book_id,
      chapter: rc.chapter,
      updated_at: rc.updated_at,
      deleted_at: rc.deleted ? rc.updated_at : null,
    });
  }
  await tx.done;
}

export async function pullFromServer() {
  if (!state.online || !getToken()) return false;
  const since = (await getMeta(META_LAST_SYNC)) || '';
  const qs = since ? `?since=${encodeURIComponent(since)}` : '';
  try {
    const data = await authedFetch(`/api/sync/pull${qs}`);
    if (data) {
      await applyPullPayload(data);
      if (data.server_now) await setMeta(META_LAST_SYNC, data.server_now);
      state.lastSync = new Date().toISOString();
      state.error = null;
      notify();
      return true;
    }
  } catch (e) {
    if (e.status === 401) {
      state.error = 'Sesión expirada';
    } else {
      state.error = `Pull: ${e.message}`;
    }
    notify();
  }
  return false;
}

// ─── PUSH ────────────────────────────────────────────────────────

export async function pushOutbox() {
  if (!state.online || !getToken()) return false;
  const items = await listOutbox();
  if (!items.length) return true;
  const ops = items.map((it) => ({ ...it.op, client_id: String(it.id) }));
  try {
    const res = await authedFetch('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ ops }),
    });
    if (res && Array.isArray(res.results)) {
      for (const r of res.results) {
        if (r.ok) {
          const idNum = Number(r.client_id);
          if (!Number.isNaN(idNum)) await deleteOutbox(idNum);
        }
      }
      await refreshPending();
      notify();
    }
    return true;
  } catch (e) {
    state.error = `Push: ${e.message}`;
    notify();
    return false;
  }
}

// ─── Coordinador principal ──────────────────────────────────────

export async function runSyncCycle() {
  if (state.syncing) return;
  state.syncing = true;
  state.error = null;
  notify();
  try {
    await ensureBibleLoaded();
    await pushOutbox();
    await pullFromServer();
    await refreshPending();
  } finally {
    state.syncing = false;
    notify();
  }
}

let syncTimer = null;
let initialized = false;

export function initSync({ intervalMs = 30000 } = {}) {
  if (initialized) return;
  initialized = true;

  refreshPending();
  refreshBibleReady();
  notify();

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      state.online = true;
      notify();
      runSyncCycle();
    });
    window.addEventListener('offline', () => {
      state.online = false;
      notify();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.online) runSyncCycle();
    });
  }

  if (state.online && getToken()) {
    runSyncCycle();
  }

  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (state.online && getToken()) runSyncCycle();
  }, intervalMs);
}

export function stopSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  initialized = false;
}

export async function refreshAfterMutation() {
  await refreshPending();
  notify();
  if (state.online && getToken()) {
    runSyncCycle();
  }
}
