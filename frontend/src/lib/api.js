/**
 * Cliente API unificado offline-first.
 *
 * Lee SIEMPRE de IndexedDB (que recibe pulls del servidor).
 * Las mutaciones se aplican primero localmente y luego se encolan en outbox
 * para enviarse al servidor cuando haya conexión.
 *
 * Esto permite que toda la UI funcione idéntica online y offline.
 */

import {
  getAllBooks,
  getBook,
  getChaptersOfBook,
  getVersesOfChapter,
  searchVersesLocal,
  listNotebooks,
  getNotebook,
  listNotesOfNotebook,
  getPersonalNote,
  putNotebook,
  putPersonalNote,
  deleteNotebookLocal,
  deletePersonalNoteLocal,
  getVerseNotesByChapter,
  getHighlightsByChapter,
  getBookmarksByChapter,
  getAllHighlights,
  getAllBookmarks,
  setVerseNoteLocal,
  setHighlightLocal,
  setBookmarkLocal,
  setReadChapterLocal,
  isChapterRead,
  getReadingProgress,
  enqueueOp,
} from './db';
import { refreshAfterMutation } from './syncEngine';

function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ─── Bible (lectura local) ───────────────────────────────────────

export const bible = {
  getBooks: () => getAllBooks(),
  getBook,
  getChapterCount: (bookId) => getChaptersOfBook(bookId),
  getVerses: (bookId, chapter) => getVersesOfChapter(bookId, chapter),
  search: (q, limit) => searchVersesLocal(q, limit),
};

// ─── Notebooks ──────────────────────────────────────────────────

export const notebooks = {
  list: listNotebooks,
  get: getNotebook,
  async create({ title }) {
    const id = uuid();
    const now = new Date().toISOString();
    const nb = {
      id,
      title: title?.trim() || 'Sin título',
      sort_order: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    await putNotebook(nb);
    await enqueueOp({
      type: 'notebook',
      id,
      title: nb.title,
      client_updated_at: now,
    });
    refreshAfterMutation();
    return { ...nb, note_count: 0 };
  },
  async rename(id, title) {
    const cur = await getNotebook(id);
    if (!cur) throw new Error('No encontrado');
    const now = new Date().toISOString();
    const updated = { ...cur, title: title.trim() || 'Sin título', updated_at: now };
    delete updated.note_count;
    await putNotebook(updated);
    await enqueueOp({ type: 'notebook', id, title: updated.title, client_updated_at: now });
    refreshAfterMutation();
  },
  async delete(id) {
    await deleteNotebookLocal(id);
    const now = new Date().toISOString();
    await enqueueOp({ type: 'notebook', id, deleted: true, client_updated_at: now });
    refreshAfterMutation();
  },
};

export const personalNotes = {
  listByNotebook: listNotesOfNotebook,
  get: getPersonalNote,
  async create(notebookId, { title, body }) {
    const id = uuid();
    const now = new Date().toISOString();
    const note = {
      id,
      notebook_id: notebookId,
      title: title?.trim() || 'Sin título',
      body: body || '',
      sort_order: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    await putPersonalNote(note);
    await enqueueOp({
      type: 'personal_note',
      id,
      notebook_id: notebookId,
      title: note.title,
      body: note.body,
      client_updated_at: now,
    });
    refreshAfterMutation();
    return note;
  },
  async update(notebookId, noteId, { title, body }) {
    const cur = await getPersonalNote(noteId);
    if (!cur) throw new Error('No encontrado');
    const now = new Date().toISOString();
    const updated = {
      ...cur,
      title: title?.trim() || 'Sin título',
      body: body ?? cur.body,
      updated_at: now,
    };
    await putPersonalNote(updated);
    await enqueueOp({
      type: 'personal_note',
      id: noteId,
      notebook_id: notebookId,
      title: updated.title,
      body: updated.body,
      client_updated_at: now,
    });
    refreshAfterMutation();
    return updated;
  },
  async delete(notebookId, noteId) {
    await deletePersonalNoteLocal(noteId);
    const now = new Date().toISOString();
    await enqueueOp({
      type: 'personal_note',
      id: noteId,
      notebook_id: notebookId,
      deleted: true,
      client_updated_at: now,
    });
    refreshAfterMutation();
  },
};

// ─── Verse notes / highlights / bookmarks ───────────────────────

export const verseNotes = {
  listByChapter: getVerseNotesByChapter,
  async set(verseId, note) {
    const result = await setVerseNoteLocal(verseId, note);
    await enqueueOp({
      type: 'verse_note',
      verse_id: verseId,
      note: result.note || '',
      deleted: !!result.deleted,
      client_updated_at: result.updated_at,
    });
    refreshAfterMutation();
    return result;
  },
};

export const highlights = {
  listByChapter: getHighlightsByChapter,
  listAll: getAllHighlights,
  async set(verseId, color) {
    const result = await setHighlightLocal(verseId, color);
    await enqueueOp({
      type: 'highlight',
      verse_id: verseId,
      color: result.color || '',
      deleted: !!result.deleted,
      client_updated_at: result.updated_at,
    });
    refreshAfterMutation();
    return result;
  },
};

export const bookmarks = {
  listByChapter: getBookmarksByChapter,
  listAll: getAllBookmarks,
  async set(verseId, saved) {
    const result = await setBookmarkLocal(verseId, saved);
    await enqueueOp({
      type: 'bookmark',
      verse_id: verseId,
      saved: !!saved,
      deleted: !saved,
      client_updated_at: result.updated_at,
    });
    refreshAfterMutation();
    return result;
  },
};

export const readingProgress = {
  get: getReadingProgress,
  isChapterRead,
  async setChapterRead(bookId, chapter, read) {
    const result = await setReadChapterLocal(bookId, chapter, read);
    await enqueueOp({
      type: 'read_chapter',
      book_id: bookId,
      chapter,
      read: !!read,
      deleted: !read,
      client_updated_at: result.updated_at,
    });
    refreshAfterMutation();
    return result;
  },
};
