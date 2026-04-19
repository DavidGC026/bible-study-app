import { openDB } from 'idb';

/**
 * IndexedDB de Estudio Bíblico — almacenamiento offline-first.
 *
 * Object stores:
 *  - meta: clave/valor (last_sync_at, bible_loaded_at, ...)
 *  - books: { id, name, testament }
 *  - verses: { id, book, chapter, verse, text }
 *  - notebooks: { id, title, sort_order, created_at, updated_at, deleted_at, dirty? }
 *  - personal_notes: { id, notebook_id, title, body, sort_order, created_at, updated_at, deleted_at, dirty? }
 *  - verse_notes: { verse_id, note, updated_at, deleted_at?, dirty? }
 *  - highlights:  { verse_id, color, updated_at, deleted_at?, dirty? }
 *  - bookmarks:   { verse_id, created_at, updated_at, deleted_at?, dirty? }
 *  - read_chapters: { key: "<book>:<chapter>", book_id, chapter, updated_at, deleted_at?, dirty? }
 *  - outbox: { id (auto), op (objeto compatible con /api/sync/push), created_at, attempts }
 */

const DB_NAME = 'estudio-biblico-v1';
const DB_VERSION = 1;

let dbPromise = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
        if (!db.objectStoreNames.contains('books')) {
          db.createObjectStore('books', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('verses')) {
          const v = db.createObjectStore('verses', { keyPath: 'id' });
          v.createIndex('by_book_chapter', ['book', 'chapter']);
          v.createIndex('by_book', 'book');
        }
        if (!db.objectStoreNames.contains('notebooks')) {
          const n = db.createObjectStore('notebooks', { keyPath: 'id' });
          n.createIndex('by_updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('personal_notes')) {
          const n = db.createObjectStore('personal_notes', { keyPath: 'id' });
          n.createIndex('by_notebook', 'notebook_id');
          n.createIndex('by_updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('verse_notes')) {
          const s = db.createObjectStore('verse_notes', { keyPath: 'verse_id' });
          s.createIndex('by_updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('highlights')) {
          const s = db.createObjectStore('highlights', { keyPath: 'verse_id' });
          s.createIndex('by_updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('bookmarks')) {
          const s = db.createObjectStore('bookmarks', { keyPath: 'verse_id' });
          s.createIndex('by_updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('read_chapters')) {
          const s = db.createObjectStore('read_chapters', { keyPath: 'key' });
          s.createIndex('by_book', 'book_id');
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
        }
      },
    });
  }
  return dbPromise;
}

// ─── meta ────────────────────────────────────────────────────────

export async function getMeta(key) {
  const db = await getDB();
  return db.get('meta', key);
}

export async function setMeta(key, value) {
  const db = await getDB();
  await db.put('meta', value, key);
}

// ─── Bible ───────────────────────────────────────────────────────

export async function isBibleLoaded() {
  return (await getMeta('bible_loaded_at')) != null;
}

export async function saveBibleSnapshot({ books, verses }) {
  const db = await getDB();
  const tx = db.transaction(['books', 'verses', 'meta'], 'readwrite');
  await Promise.all([
    tx.objectStore('books').clear(),
    tx.objectStore('verses').clear(),
  ]);
  const bs = tx.objectStore('books');
  for (const b of books) bs.put(b);
  const vs = tx.objectStore('verses');
  for (const v of verses) vs.put(v);
  tx.objectStore('meta').put(new Date().toISOString(), 'bible_loaded_at');
  tx.objectStore('meta').put(books.length, 'bible_books_count');
  tx.objectStore('meta').put(verses.length, 'bible_verses_count');
  await tx.done;
}

export async function getAllBooks() {
  const db = await getDB();
  const all = await db.getAll('books');
  return all.sort((a, b) => a.id - b.id);
}

export async function getBook(bookId) {
  const db = await getDB();
  return db.get('books', Number(bookId));
}

export async function getChaptersOfBook(bookId) {
  const db = await getDB();
  const idx = db.transaction('verses').store.index('by_book');
  let max = 0;
  for await (const cursor of idx.iterate(IDBKeyRange.only(Number(bookId)))) {
    if (cursor.value.chapter > max) max = cursor.value.chapter;
  }
  return max;
}

export async function getVersesOfChapter(bookId, chapter) {
  const db = await getDB();
  const idx = db.transaction('verses').store.index('by_book_chapter');
  const out = [];
  for await (const cursor of idx.iterate(IDBKeyRange.only([Number(bookId), Number(chapter)]))) {
    out.push(cursor.value);
  }
  return out.sort((a, b) => a.verse - b.verse);
}

export async function searchVersesLocal(query, limit = 50) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const db = await getDB();
  const out = [];
  const tx = db.transaction(['verses', 'books']);
  const booksAll = await tx.objectStore('books').getAll();
  const booksById = new Map(booksAll.map((b) => [b.id, b]));
  for await (const cursor of tx.objectStore('verses').iterate()) {
    const v = cursor.value;
    if (v.text.toLowerCase().includes(q)) {
      const b = booksById.get(v.book);
      out.push({
        book_id: v.book,
        book_name: b ? b.name : '',
        chapter: v.chapter,
        verse: v.verse,
        text: v.text,
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}

// ─── Notebooks / Personal notes ─────────────────────────────────

export async function listNotebooks() {
  const db = await getDB();
  const all = await db.getAll('notebooks');
  return all
    .filter((n) => !n.deleted_at)
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || (b.updated_at || '').localeCompare(a.updated_at || ''));
}

export async function getNotebook(id) {
  const db = await getDB();
  const nb = await db.get('notebooks', id);
  if (!nb || nb.deleted_at) return null;
  const idx = db.transaction('personal_notes').store.index('by_notebook');
  let count = 0;
  for await (const cursor of idx.iterate(IDBKeyRange.only(id))) {
    if (!cursor.value.deleted_at) count += 1;
  }
  return { ...nb, note_count: count };
}

export async function listNotesOfNotebook(notebookId) {
  const db = await getDB();
  const idx = db.transaction('personal_notes').store.index('by_notebook');
  const out = [];
  for await (const cursor of idx.iterate(IDBKeyRange.only(notebookId))) {
    if (!cursor.value.deleted_at) out.push(cursor.value);
  }
  return out.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
}

export async function getPersonalNote(noteId) {
  const db = await getDB();
  const n = await db.get('personal_notes', noteId);
  if (!n || n.deleted_at) return null;
  return n;
}

export async function putNotebook(nb) {
  const db = await getDB();
  await db.put('notebooks', nb);
}

export async function putPersonalNote(n) {
  const db = await getDB();
  await db.put('personal_notes', n);
}

export async function deleteNotebookLocal(id) {
  const db = await getDB();
  const tx = db.transaction(['notebooks', 'personal_notes'], 'readwrite');
  const nb = await tx.objectStore('notebooks').get(id);
  if (nb) {
    const now = new Date().toISOString();
    await tx.objectStore('notebooks').put({ ...nb, deleted_at: now, updated_at: now });
    const idx = tx.objectStore('personal_notes').index('by_notebook');
    for await (const cursor of idx.iterate(IDBKeyRange.only(id))) {
      const v = cursor.value;
      if (!v.deleted_at) {
        await cursor.update({ ...v, deleted_at: now, updated_at: now });
      }
    }
  }
  await tx.done;
}

export async function deletePersonalNoteLocal(id) {
  const db = await getDB();
  const n = await db.get('personal_notes', id);
  if (n) {
    const now = new Date().toISOString();
    await db.put('personal_notes', { ...n, deleted_at: now, updated_at: now });
  }
}

// ─── Verse-level entities ───────────────────────────────────────

export async function getVerseNotesByChapter(bookId, chapter) {
  const verses = await getVersesOfChapter(bookId, chapter);
  if (!verses.length) return [];
  const ids = new Set(verses.map((v) => v.id));
  const verseById = new Map(verses.map((v) => [v.id, v]));
  const db = await getDB();
  const all = await db.getAll('verse_notes');
  return all
    .filter((vn) => ids.has(vn.verse_id) && !vn.deleted_at && vn.note)
    .map((vn) => ({ verse_id: vn.verse_id, verse: verseById.get(vn.verse_id)?.verse || 0, note: vn.note }))
    .sort((a, b) => a.verse - b.verse);
}

export async function getHighlightsByChapter(bookId, chapter) {
  const verses = await getVersesOfChapter(bookId, chapter);
  if (!verses.length) return [];
  const ids = new Set(verses.map((v) => v.id));
  const verseById = new Map(verses.map((v) => [v.id, v]));
  const db = await getDB();
  const all = await db.getAll('highlights');
  return all
    .filter((h) => ids.has(h.verse_id) && !h.deleted_at && h.color)
    .map((h) => ({ verse_id: h.verse_id, verse: verseById.get(h.verse_id)?.verse || 0, color: h.color }))
    .sort((a, b) => a.verse - b.verse);
}

export async function getBookmarksByChapter(bookId, chapter) {
  const verses = await getVersesOfChapter(bookId, chapter);
  if (!verses.length) return [];
  const ids = new Set(verses.map((v) => v.id));
  const verseById = new Map(verses.map((v) => [v.id, v]));
  const db = await getDB();
  const all = await db.getAll('bookmarks');
  return all
    .filter((b) => ids.has(b.verse_id) && !b.deleted_at)
    .map((b) => ({ verse_id: b.verse_id, verse: verseById.get(b.verse_id)?.verse || 0 }))
    .sort((a, b) => a.verse - b.verse);
}

export async function getAllHighlights(limit = 400) {
  const db = await getDB();
  const all = await db.getAll('highlights');
  const live = all.filter((h) => !h.deleted_at && h.color);
  live.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const slice = live.slice(0, limit);
  return enrichWithVerseInfo(slice, ['color', 'updated_at']);
}

export async function getAllBookmarks(limit = 400) {
  const db = await getDB();
  const all = await db.getAll('bookmarks');
  const live = all.filter((b) => !b.deleted_at);
  live.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  const slice = live.slice(0, limit);
  return enrichWithVerseInfo(slice, ['created_at']);
}

async function enrichWithVerseInfo(rows, extraKeys) {
  if (!rows.length) return [];
  const db = await getDB();
  const tx = db.transaction(['verses', 'books']);
  const booksAll = await tx.objectStore('books').getAll();
  const booksById = new Map(booksAll.map((b) => [b.id, b]));
  const out = [];
  for (const row of rows) {
    const v = await tx.objectStore('verses').get(row.verse_id);
    if (!v) continue;
    const b = booksById.get(v.book);
    const item = {
      verse_id: row.verse_id,
      book_id: v.book,
      book_name: b ? b.name : '',
      chapter: v.chapter,
      verse: v.verse,
      text: v.text,
    };
    for (const k of extraKeys) item[k] = row[k];
    out.push(item);
  }
  return out;
}

export async function setVerseNoteLocal(verseId, note) {
  const db = await getDB();
  const now = new Date().toISOString();
  const text = (note || '').trim();
  if (!text) {
    const existing = await db.get('verse_notes', verseId);
    if (existing) {
      await db.put('verse_notes', { ...existing, note: '', deleted_at: now, updated_at: now });
    } else {
      await db.put('verse_notes', { verse_id: verseId, note: '', deleted_at: now, updated_at: now });
    }
    return { verse_id: verseId, note: '', deleted: true, updated_at: now };
  }
  await db.put('verse_notes', { verse_id: verseId, note: text, updated_at: now, deleted_at: null });
  return { verse_id: verseId, note: text, updated_at: now };
}

export async function setHighlightLocal(verseId, color) {
  const db = await getDB();
  const now = new Date().toISOString();
  if (!color) {
    const existing = await db.get('highlights', verseId);
    if (existing) {
      await db.put('highlights', { ...existing, color: '', deleted_at: now, updated_at: now });
    } else {
      await db.put('highlights', { verse_id: verseId, color: '', deleted_at: now, updated_at: now });
    }
    return { verse_id: verseId, color: '', deleted: true, updated_at: now };
  }
  await db.put('highlights', { verse_id: verseId, color, updated_at: now, deleted_at: null });
  return { verse_id: verseId, color, updated_at: now };
}

export async function setBookmarkLocal(verseId, saved) {
  const db = await getDB();
  const now = new Date().toISOString();
  if (!saved) {
    const existing = await db.get('bookmarks', verseId);
    if (existing) {
      await db.put('bookmarks', { ...existing, deleted_at: now, updated_at: now });
    } else {
      await db.put('bookmarks', { verse_id: verseId, deleted_at: now, updated_at: now, created_at: now });
    }
    return { verse_id: verseId, saved: false, updated_at: now };
  }
  const existing = await db.get('bookmarks', verseId);
  const created_at = existing && !existing.deleted_at ? existing.created_at || now : now;
  await db.put('bookmarks', { verse_id: verseId, created_at, updated_at: now, deleted_at: null });
  return { verse_id: verseId, saved: true, updated_at: now };
}

export async function setReadChapterLocal(bookId, chapter, read) {
  const db = await getDB();
  const now = new Date().toISOString();
  const key = `${bookId}:${chapter}`;
  if (!read) {
    const existing = await db.get('read_chapters', key);
    await db.put('read_chapters', {
      key,
      book_id: bookId,
      chapter,
      updated_at: now,
      deleted_at: now,
      created_at: existing?.created_at || now,
    });
    return { book_id: bookId, chapter, read: false, updated_at: now };
  }
  await db.put('read_chapters', {
    key,
    book_id: bookId,
    chapter,
    updated_at: now,
    deleted_at: null,
    created_at: now,
  });
  return { book_id: bookId, chapter, read: true, updated_at: now };
}

export async function isChapterRead(bookId, chapter) {
  const db = await getDB();
  const v = await db.get('read_chapters', `${bookId}:${chapter}`);
  return !!(v && !v.deleted_at);
}

export async function getReadingProgress() {
  const db = await getDB();
  const tx = db.transaction(['read_chapters', 'books', 'verses']);
  const books = await tx.objectStore('books').getAll();
  books.sort((a, b) => a.id - b.id);

  const chapterTotals = new Map();
  for await (const cursor of tx.objectStore('verses').iterate()) {
    const v = cursor.value;
    const cur = chapterTotals.get(v.book) || 0;
    if (v.chapter > cur) chapterTotals.set(v.book, v.chapter);
  }

  const readByBook = new Map();
  for await (const cursor of tx.objectStore('read_chapters').iterate()) {
    const r = cursor.value;
    if (r.deleted_at) continue;
    readByBook.set(r.book_id, (readByBook.get(r.book_id) || 0) + 1);
  }

  let bibleTotal = 0;
  let bibleRead = 0;
  const out = books.map((b) => {
    const total = chapterTotals.get(b.id) || 0;
    const read = readByBook.get(b.id) || 0;
    bibleTotal += total;
    bibleRead += read;
    return {
      id: b.id,
      name: b.name,
      testament: b.testament,
      chapters_total: total,
      chapters_read: read,
      percent: total > 0 ? (read * 100) / total : 0,
    };
  });

  return {
    bible: {
      chapters_total: bibleTotal,
      chapters_read: bibleRead,
      percent: bibleTotal > 0 ? (bibleRead * 100) / bibleTotal : 0,
    },
    books: out,
  };
}

// ─── Outbox ──────────────────────────────────────────────────────

export async function enqueueOp(op) {
  const db = await getDB();
  await db.add('outbox', { op, created_at: new Date().toISOString(), attempts: 0 });
}

export async function listOutbox() {
  const db = await getDB();
  return db.getAll('outbox');
}

export async function deleteOutbox(id) {
  const db = await getDB();
  await db.delete('outbox', id);
}

export async function outboxCount() {
  const db = await getDB();
  return db.count('outbox');
}

export async function getCacheStats() {
  const db = await getDB();
  const [
    booksCount, versesCount, notebooks, personalNotes,
    verseNotes, highlights, bookmarks, readChapters, outbox,
    bibleLoadedAt, lastSyncAt,
  ] = await Promise.all([
    db.count('books'),
    db.count('verses'),
    db.getAll('notebooks'),
    db.getAll('personal_notes'),
    db.getAll('verse_notes'),
    db.getAll('highlights'),
    db.getAll('bookmarks'),
    db.getAll('read_chapters'),
    db.count('outbox'),
    getMeta('bible_loaded_at'),
    getMeta('last_sync_at'),
  ]);
  const live = (rows, hasContentKey) =>
    rows.filter((r) => !r.deleted_at && (!hasContentKey || r[hasContentKey])).length;
  return {
    bible: {
      loaded: !!bibleLoadedAt,
      loaded_at: bibleLoadedAt || null,
      books: booksCount,
      verses: versesCount,
    },
    notebooks: live(notebooks),
    personal_notes: live(personalNotes),
    verse_notes: live(verseNotes, 'note'),
    highlights: live(highlights, 'color'),
    bookmarks: live(bookmarks),
    read_chapters: live(readChapters),
    outbox,
    last_sync_at: lastSyncAt || null,
  };
}

// ─── Reset (logout) ──────────────────────────────────────────────

export async function clearAllUserData() {
  const db = await getDB();
  const stores = ['notebooks', 'personal_notes', 'verse_notes', 'highlights', 'bookmarks', 'read_chapters', 'outbox', 'meta'];
  const tx = db.transaction(stores, 'readwrite');
  await Promise.all(stores.map((s) => tx.objectStore(s).clear()));
  await tx.done;
}
