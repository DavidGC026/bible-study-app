import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  NotebookPen, Plus, Trash2, Loader2, BookMarked, Eye, FileEdit,
  Bold, Italic, Image as ImageIcon, Tag, Download, Upload,
  Heading1, Heading2, Heading3, Heading4,
  BookOpen, Search, ChevronRight, GripVertical, X, Menu,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../config';
import { useMediaQuery } from '../hooks/useMediaQuery';

async function api(token, path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function sanitizeFilename(s) {
  return (s || 'nota').replace(/[/\\?%*:|"<>]/g, '-').trim().slice(0, 120) || 'nota';
}

/** Parsea YAML frontmatter opcional y extrae título si existe. */
function parseImportedMarkdown(raw) {
  let text = raw.replace(/^\uFEFF/, '');
  let titleFromMeta = '';

  if (text.startsWith('---')) {
    const endBlock = text.indexOf('\n---', 3);
    if (endBlock !== -1) {
      const block = text.slice(3, endBlock);
      const titleLine = block.match(/^\s*title:\s*(.+)$/m);
      if (titleLine) {
        titleFromMeta = titleLine[1].trim().replace(/^["']|["']$/g, '');
      }
      text = text.slice(endBlock + 4).replace(/^\r?\n/, '');
    }
  }

  const m = text.match(/^#\s+(.+)$/m);
  const titleFromH1 = m ? m[1].trim() : '';

  return {
    title: titleFromMeta || titleFromH1 || 'Importada',
    body: text,
  };
}

function NotesPage() {
  const { token } = useAuth();
  const isSmall = useMediaQuery('(max-width: 640px)');
  const isTabletOrLess = useMediaQuery('(max-width: 900px)');
  const [notebooks, setNotebooks] = useState([]);
  const [activeNb, setActiveNb] = useState(null);
  const [notesList, setNotesList] = useState([]);
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [newNbName, setNewNbName] = useState('');
  const [panel, setPanel] = useState('split');
  const skipSave = useRef(true);
  const bodyRef = useRef(null);
  const importRef = useRef(null);

  const [showBiblePanel, setShowBiblePanel] = useState(false);
  const [bibleTab, setBibleTab] = useState('search');
  const [bibleQuery, setBibleQuery] = useState('');
  const [bibleResults, setBibleResults] = useState([]);
  const [bibleSearching, setBibleSearching] = useState(false);
  const [bibleBooks, setBibleBooks] = useState([]);
  const [bibleSelBook, setBibleSelBook] = useState(null);
  const [bibleChapterCount, setBibleChapterCount] = useState(0);
  const [bibleSelChapter, setBibleSelChapter] = useState(null);
  const [bibleVerses, setBibleVerses] = useState([]);
  const [bibleLoadingVerses, setBibleLoadingVerses] = useState(false);
  const [showNotebookMenu, setShowNotebookMenu] = useState(false);
  const lastCursorPos = useRef(null);

  useEffect(() => {
    setShowNotebookMenu(!isTabletOrLess);
  }, [isTabletOrLess]);

  const loadNotebooks = useCallback(async () => {
    const data = await api(token, '/api/notebooks');
    setNotebooks(Array.isArray(data) ? data : []);
    return Array.isArray(data) ? data : [];
  }, [token]);

  const loadNotes = useCallback(async (nbId) => {
    const data = await api(token, `/api/notebooks/${nbId}/notes`);
    setNotesList(Array.isArray(data) ? data : []);
  }, [token]);

  const loadNote = useCallback(async (nbId, noteId) => {
    const n = await api(token, `/api/notebooks/${nbId}/notes/${noteId}`);
    skipSave.current = true;
    setTitle(n.title || '');
    setBody(n.body || '');
    setTimeout(() => { skipSave.current = false; }, 100);
  }, [token]);

  const replaceRange = useCallback((newVal, selStart, selEnd) => {
    setBody(newVal);
    requestAnimationFrame(() => {
      const ta = bodyRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(selStart, selEnd);
    });
  }, []);

  const insertHeading = useCallback((level) => {
    const ta = bodyRef.current;
    if (!ta) return;
    const val = body;
    const start = ta.selectionStart;
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const lineEndIdx = val.indexOf('\n', start);
    const lineEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
    const line = val.slice(lineStart, lineEnd);
    const stripped = line.replace(/^#{1,6}\s*/, '');
    const hashes = `${'#'.repeat(level)} `;
    const newLine = hashes + stripped;
    const newVal = val.slice(0, lineStart) + newLine + val.slice(lineEnd);
    const cursor = lineStart + newLine.length;
    replaceRange(newVal, cursor, cursor);
  }, [body, replaceRange]);

  const wrapSelection = useCallback((before, after, placeholder = 'texto') => {
    const ta = bodyRef.current;
    if (!ta) return;
    const val = body;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const sel = val.slice(start, end);
    const mid = sel || placeholder;
    const ins = before + mid + after;
    const newVal = val.slice(0, start) + ins + val.slice(end);
    const newStart = start + before.length;
    const newEnd = newStart + mid.length;
    replaceRange(newVal, newStart, newEnd);
  }, [body, replaceRange]);

  const insertImage = useCallback(() => {
    const url = window.prompt('URL de la imagen:', 'https://');
    if (!url || !url.trim()) return;
    const alt = window.prompt('Texto alternativo (opcional):', 'imagen') || 'imagen';
    const ta = bodyRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const snippet = `![${alt}](${url.trim()})`;
    const newVal = body.slice(0, start) + snippet + body.slice(ta.selectionEnd);
    const pos = start + snippet.length;
    replaceRange(newVal, pos, pos);
  }, [body, replaceRange]);

  const insertTag = useCallback(() => {
    let tag = window.prompt('Etiqueta (sin #; se añadirá como #etiqueta):', '');
    if (tag == null) return;
    tag = tag.trim().replace(/^#+/, '').replace(/\s+/g, '-');
    if (!tag) return;
    const ta = bodyRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const snippet = ` #${tag}`;
    const newVal = body.slice(0, start) + snippet + body.slice(ta.selectionEnd);
    const pos = start + snippet.length;
    replaceRange(newVal, pos, pos);
  }, [body, replaceRange]);

  const downloadMd = useCallback(() => {
    const front = `---\ntitle: ${JSON.stringify(title.trim() || 'Sin título')}\n---\n\n`;
    const blob = new Blob([front + body], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${sanitizeFilename(title)}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, [title, body]);

  const onImportFile = useCallback((e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const { title: t, body: b } = parseImportedMarkdown(text);
        skipSave.current = true;
        setTitle(t);
        setBody(b);
        setTimeout(() => { skipSave.current = false; }, 150);
      } catch {
        setErr('No se pudo leer el archivo.');
      }
    };
    reader.readAsText(file, 'UTF-8');
  }, []);

  const bibleBooksCacheRef = useRef([]);
  const fetchBibleBooks = useCallback(async () => {
    if (bibleBooksCacheRef.current.length) {
      if (!bibleBooks.length) setBibleBooks(bibleBooksCacheRef.current);
      return bibleBooksCacheRef.current;
    }
    try {
      const res = await fetch(`${API_BASE}/api/books`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      bibleBooksCacheRef.current = list;
      setBibleBooks(list);
      return list;
    } catch { return []; }
  }, [bibleBooks.length]);

  const parseRef = useCallback((q) => {
    const m = q.trim().match(/^(\d?\s*[a-záéíóúñü]+(?:\s+[a-záéíóúñü]+)*)\s+(\d+)(?::(\d+)(?:\s*-\s*(\d+))?)?$/i);
    if (!m) return null;
    return { bookQuery: m[1].trim().toLowerCase(), chapter: parseInt(m[2], 10), verseStart: m[3] ? parseInt(m[3], 10) : null, verseEnd: m[4] ? parseInt(m[4], 10) : null };
  }, []);

  const matchBook = useCallback((books, query) => {
    const q = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    let best = null;
    for (const b of books) {
      const bn = b.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (bn === q) return b;
      if (bn.startsWith(q) && (!best || bn.length < best.name.length)) best = b;
    }
    if (best) return best;
    for (const b of books) {
      const bn = b.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (bn.includes(q)) return b;
    }
    return null;
  }, []);

  const searchBibleVerses = useCallback(async (q) => {
    if (!q.trim()) return;
    setBibleSearching(true);
    setBibleResults([]);

    const ref = parseRef(q);
    if (ref) {
      try {
        const books = await fetchBibleBooks();
        const book = matchBook(books, ref.bookQuery);
        if (book) {
          const res = await fetch(`${API_BASE}/api/books/${book.id}/chapters/${ref.chapter}`);
          const data = await res.json();
          let verses = Array.isArray(data) ? data : [];
          if (ref.verseStart != null) {
            const end = ref.verseEnd || ref.verseStart;
            verses = verses.filter((v) => v.verse >= ref.verseStart && v.verse <= end);
          }
          const mapped = verses.map((v) => ({ book_name: book.name, book_id: book.id, chapter: ref.chapter, verse: v.verse, text: v.text }));
          if (mapped.length) {
            setBibleResults(mapped);
            setBibleSearching(false);
            return;
          }
        }
      } catch { /* fall through to text search */ }
    }

    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(q.trim())}`);
      const data = await res.json();
      setBibleResults(Array.isArray(data) ? data : []);
    } catch { /* silent */ }
    setBibleSearching(false);
  }, [parseRef, matchBook, fetchBibleBooks]);

  const selectBibleBook = useCallback(async (book) => {
    setBibleSelBook(book);
    setBibleSelChapter(null);
    setBibleVerses([]);
    setBibleChapterCount(0);
    try {
      const res = await fetch(`${API_BASE}/api/books/${book.id}/chapter-count`);
      const data = await res.json();
      setBibleChapterCount(data.chapters || 0);
    } catch { /* silent */ }
  }, []);

  const selectBibleChapter = useCallback(async (ch) => {
    if (!bibleSelBook) return;
    setBibleSelChapter(ch);
    setBibleLoadingVerses(true);
    setBibleVerses([]);
    try {
      const res = await fetch(`${API_BASE}/api/books/${bibleSelBook.id}/chapters/${ch}`);
      const data = await res.json();
      setBibleVerses(Array.isArray(data) ? data : []);
    } catch { /* silent */ }
    setBibleLoadingVerses(false);
  }, [bibleSelBook]);

  const formatVerseMarkdown = useCallback((bookName, chapter, verse, text) => {
    return `\n> *"${text.trim()}"*\n> — **${bookName} ${chapter}:${verse}**\n`;
  }, []);

  const insertVerseAtCursor = useCallback((bookName, chapter, verse, text) => {
    const snippet = formatVerseMarkdown(bookName, chapter, verse, text);
    const ta = bodyRef.current;
    const pos = ta ? ta.selectionStart : body.length;
    const newVal = body.slice(0, pos) + snippet + body.slice(pos);
    const end = pos + snippet.length;
    replaceRange(newVal, end, end);
  }, [body, replaceRange, formatVerseMarkdown]);

  const handleVerseDragStart = useCallback((e, bookName, chapter, verse, text) => {
    const snippet = formatVerseMarkdown(bookName, chapter, verse, text);
    e.dataTransfer.setData('text/plain', snippet);
    e.dataTransfer.effectAllowed = 'copy';
  }, [formatVerseMarkdown]);

  const handleTextareaDrop = useCallback((e) => {
    const text = e.dataTransfer.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const ta = bodyRef.current;
    if (!ta) return;
    const rect = ta.getBoundingClientRect();
    const style = window.getComputedStyle(ta);
    const paddingTop = parseFloat(style.paddingTop);
    const paddingLeft = parseFloat(style.paddingLeft);
    const y = e.clientY - rect.top - paddingTop + ta.scrollTop;
    const x = e.clientX - rect.left - paddingLeft;
    void y; void x;
    const pos = ta.selectionStart;
    const val = body;
    const newVal = val.slice(0, pos) + text + val.slice(pos);
    const end = pos + text.length;
    replaceRange(newVal, end, end);
  }, [body, replaceRange]);

  const toggleBiblePanel = useCallback(() => {
    setShowBiblePanel((open) => {
      if (open) return false;
      const ta = bodyRef.current;
      if (ta) lastCursorPos.current = ta.selectionStart;
      fetchBibleBooks();
      return true;
    });
  }, [fetchBibleBooks]);

  useEffect(() => {
    if (!activeNoteId) return;
    const onKey = (e) => {
      if (!e.altKey || e.key.toLowerCase() !== 'b' || e.ctrlKey || e.metaKey) return;
      if (e.repeat) return;
      e.preventDefault();
      toggleBiblePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeNoteId, toggleBiblePanel]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setErr('');
      setLoading(true);
      try {
        const list = await loadNotebooks();
        if (cancelled) return;
        if (list.length && !activeNb) {
          setActiveNb(list[0].id);
        }
      } catch (e) {
        if (!cancelled) setErr(e.message);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [loadNotebooks]);

  useEffect(() => {
    if (!activeNb) {
      setNotesList([]);
      return;
    }
    loadNotes(activeNb).catch((e) => setErr(e.message));
  }, [activeNb, loadNotes]);

  useEffect(() => {
    if (!activeNb || !activeNoteId) return;
    loadNote(activeNb, activeNoteId).catch((e) => setErr(e.message));
  }, [activeNb, activeNoteId, loadNote]);

  useEffect(() => {
    if (!activeNb) return;
    if (!Array.isArray(notesList) || notesList.length === 0) {
      if (activeNoteId != null) setActiveNoteId(null);
      return;
    }

    const exists = activeNoteId != null && notesList.some((n) => n.id === activeNoteId);
    if (!exists) {
      setActiveNoteId(notesList[0].id);
    }
  }, [activeNb, notesList, activeNoteId]);

  useEffect(() => {
    if (!activeNb || !activeNoteId || skipSave.current) return;
    const t = setTimeout(async () => {
      setSaving(true);
      setErr('');
      try {
        await api(token, `/api/notebooks/${activeNb}/notes/${activeNoteId}`, {
          method: 'PUT',
          body: JSON.stringify({ title: title.trim() || 'Sin título', body }),
        });
        await loadNotes(activeNb);
        await loadNotebooks();
      } catch (e) {
        setErr(e.message);
      }
      setSaving(false);
    }, 900);
    return () => clearTimeout(t);
  }, [title, body, activeNb, activeNoteId, token, loadNotes, loadNotebooks]);

  const createNotebook = async (e) => {
    e.preventDefault();
    const name = newNbName.trim();
    if (!name) return;
    setErr('');
    try {
      const nb = await api(token, '/api/notebooks', { method: 'POST', body: JSON.stringify({ title: name }) });
      setNewNbName('');
      await loadNotebooks();
      setActiveNb(nb.id);
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteNotebook = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('¿Eliminar este cuaderno y todas sus notas?')) return;
    try {
      await api(token, `/api/notebooks/${id}`, { method: 'DELETE' });
      if (activeNb === id) {
        setActiveNb(null);
        setActiveNoteId(null);
        setTitle('');
        setBody('');
      }
      await loadNotebooks();
      const list = await api(token, '/api/notebooks');
      if (Array.isArray(list) && list.length) setActiveNb(list[0].id);
    } catch (e) {
      setErr(e.message);
    }
  };

  const createNote = async () => {
    if (!activeNb) return;
    setErr('');
    try {
      const n = await api(token, `/api/notebooks/${activeNb}/notes`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Nueva nota', body: '' }),
      });
      await loadNotes(activeNb);
      await loadNotebooks();
      setActiveNoteId(n.id);
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteNote = async (noteId) => {
    if (!activeNb || !window.confirm('¿Eliminar esta nota?')) return;
    try {
      await api(token, `/api/notebooks/${activeNb}/notes/${noteId}`, { method: 'DELETE' });
      if (activeNoteId === noteId) {
        setActiveNoteId(null);
        setTitle('');
        setBody('');
      }
      await loadNotes(activeNb);
      await loadNotebooks();
    } catch (e) {
      setErr(e.message);
    }
  };

  const showEditor = panel === 'edit' || panel === 'split';
  const toolBtn = {
    padding: '0.35rem 0.5rem',
    fontSize: '0.8rem',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    borderRadius: '6px',
    border: '1px solid var(--panel-border)',
    background: 'rgba(255,255,255,0.04)',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  };

  if (loading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <Loader2 size={32} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div className="notes-page-root" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 70px - 1.5rem)', maxHeight: 'none', minHeight: '520px' }}>
      <div className="notes-page-header" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem', minWidth: 0 }}>
        <NotebookPen size={26} color="var(--accent-color)" style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0, flex: '1 1 0' }}>
          <h2 className="text-xl font-bold">Notas</h2>
          <p className="text-secondary text-sm notes-header-subtitle">Cuadernos y notas en Markdown.</p>
        </div>
        {(saving || activeNoteId) && (
          <div className="notes-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
            {saving && (
              <span className="notes-save-indicator text-secondary" title="Guardando…" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Loader2 size={12} className="notes-save-spin" />
                <span className="notes-save-text" style={{ fontSize: '0.65rem', letterSpacing: '0.02em' }}>Guardando…</span>
              </span>
            )}
            {activeNoteId && (
              <>
                <button type="button" className="glass-button notes-md-header-btn" style={toolBtn} onClick={downloadMd} title="Descargar .md">
                  <Download size={14} /> <span className="notes-md-header-btn-label">Descargar</span>
                </button>
                <button type="button" className="glass-button notes-md-header-btn" style={toolBtn} onClick={() => importRef.current?.click()} title="Importar .md">
                  <Upload size={14} /> <span className="notes-md-header-btn-label">Importar</span>
                </button>
                <input ref={importRef} type="file" accept=".md,.markdown,text/markdown,text/plain" style={{ display: 'none' }} onChange={onImportFile} />
              </>
            )}
          </div>
        )}
      </div>

      {err && (
        <div style={{ marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', fontSize: '0.9rem' }}>
          {err}
        </div>
      )}

      <div className="notes-layout-row" style={{ display: 'flex', flex: 1, minHeight: 0, gap: isTabletOrLess ? 0 : '1rem', border: '1px solid var(--panel-border)', borderRadius: '12px', overflow: 'hidden', background: 'rgba(0,0,0,0.15)', position: 'relative' }}>
        {isTabletOrLess && showNotebookMenu && (
          <div
            role="presentation"
            onClick={() => setShowNotebookMenu(false)}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 24,
              background: 'rgba(2, 6, 23, 0.55)',
              backdropFilter: 'blur(3px)',
            }}
          />
        )}
        <div
          className="notes-sidebar-col"
          style={{
            width: isTabletOrLess
              ? 'min(320px, 86vw)'
              : showNotebookMenu
                ? 'min(300px, 34vw)'
                : 0,
            borderRight: showNotebookMenu ? '1px solid var(--panel-border)' : 'none',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--panel-bg)',
            overflow: 'hidden',
            position: isTabletOrLess ? 'absolute' : 'relative',
            inset: isTabletOrLess ? '0 auto 0 0' : undefined,
            zIndex: isTabletOrLess ? 30 : 1,
            transform: isTabletOrLess
              ? (showNotebookMenu ? 'translateX(0)' : 'translateX(-108%)')
              : 'translateX(0)',
            opacity: showNotebookMenu || isTabletOrLess ? 1 : 0,
            pointerEvents: showNotebookMenu ? 'auto' : 'none',
            transition: 'transform 0.22s ease, width 0.2s ease, opacity 0.15s ease',
            boxShadow: isTabletOrLess ? '10px 0 28px rgba(0,0,0,0.45)' : 'none',
          }}
        >
          <form onSubmit={createNotebook} style={{ padding: '0.75rem', borderBottom: '1px solid var(--panel-border)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>Nuevo cuaderno</div>
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              <input
                className="glass-input"
                placeholder="Nombre…"
                value={newNbName}
                onChange={(e) => setNewNbName(e.target.value)}
                style={{ flex: 1, fontSize: '0.85rem', padding: '0.45rem 0.6rem' }}
              />
              <button type="submit" className="glass-button primary" style={{ padding: '0.45rem' }}><Plus size={18} /></button>
            </div>
          </form>
          <div style={{ overflowY: 'auto', flex: 1, padding: '0.5rem' }}>
            {notebooks.map((nb) => (
              <div key={nb.id} style={{ marginBottom: '0.25rem' }}>
                <button
                  type="button"
                  onClick={() => { setActiveNb(nb.id); setActiveNoteId(null); }}
                  style={{
                    width: '100%', textAlign: 'left', padding: '0.5rem 0.65rem', borderRadius: '8px',
                    border: 'none', cursor: 'pointer',
                    background: activeNb === nb.id ? 'rgba(59,130,246,0.2)' : 'transparent',
                    color: '#fff', fontWeight: activeNb === nb.id ? 600 : 400, fontSize: '0.9rem',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden' }}>
                    <BookMarked size={16} style={{ flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nb.title}</span>
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => deleteNotebook(nb.id, e)}
                    onKeyDown={(e) => e.key === 'Enter' && deleteNotebook(nb.id, e)}
                    style={{ opacity: 0.6, padding: '2px' }}
                  >
                    <Trash2 size={14} />
                  </span>
                </button>
                {activeNb === nb.id && (
                  <div style={{ paddingLeft: '0.75rem', marginTop: '0.25rem' }}>
                    <button type="button" className="glass-button" style={{ width: '100%', fontSize: '0.8rem', padding: '0.35rem', marginBottom: '0.35rem' }} onClick={createNote}>
                      <Plus size={14} style={{ marginRight: '0.25rem', verticalAlign: 'middle' }} /> Nueva nota
                    </button>
                    {notesList.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setActiveNoteId(n.id)}
                        style={{
                          display: 'block', width: '100%', textAlign: 'left', padding: '0.35rem 0.5rem', marginBottom: '2px',
                          borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '0.82rem',
                          background: activeNoteId === n.id ? 'rgba(255,255,255,0.08)' : 'transparent',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {n.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {notebooks.length === 0 && <p className="text-secondary text-sm" style={{ padding: '0.5rem' }}>Crea un cuaderno para empezar.</p>}
          </div>
        </div>

        <div className="notes-editor-col" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {!activeNb || !activeNoteId ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
              {activeNb ? 'Selecciona o crea una nota.' : 'Selecciona o crea un cuaderno.'}
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--panel-border)', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`glass-button${showNotebookMenu ? ' primary' : ''}`}
                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }}
                  onClick={() => setShowNotebookMenu((v) => !v)}
                  title={showNotebookMenu ? 'Ocultar cuadernos' : 'Mostrar cuadernos'}
                >
                  <Menu size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Cuadernos
                </button>
                <button type="button" className={`glass-button ${panel === 'edit' ? 'primary' : ''}`} style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }} onClick={() => setPanel('edit')}><FileEdit size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Editar</button>
                <button type="button" className={`glass-button ${panel === 'preview' ? 'primary' : ''}`} style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }} onClick={() => setPanel('preview')}><Eye size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Vista previa</button>
                <button type="button" className={`glass-button ${panel === 'split' ? 'primary' : ''}`} style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }} onClick={() => setPanel('split')}>Dividido</button>
                <button
                  type="button"
                  className={`glass-button${showBiblePanel ? ' primary' : ''}`}
                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }}
                  onClick={toggleBiblePanel}
                  title="Panel de versículos (Alt+B)"
                >
                  <BookOpen size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Biblia
                </button>
                <button type="button" className="glass-button" style={{ marginLeft: 'auto', padding: '0.35rem 0.65rem', fontSize: '0.85rem', color: '#fca5a5' }} onClick={() => deleteNote(activeNoteId)}><Trash2 size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Eliminar</button>
              </div>
              <input
                className="glass-input"
                placeholder="Título"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{ margin: isSmall ? '0.55rem' : '0.75rem', fontSize: '1.1rem', fontWeight: 600 }}
              />

              {showEditor && (
                <div
                  style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem',
                    padding: '0 0.75rem 0.5rem', borderBottom: '1px solid var(--panel-border)',
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <span className="text-secondary" style={{ fontSize: '0.75rem', marginRight: '0.25rem' }}>Formato</span>
                  <button type="button" style={toolBtn} title="Encabezado 1" onClick={() => insertHeading(1)}><Heading1 size={16} /> H1</button>
                  <button type="button" style={toolBtn} title="Encabezado 2" onClick={() => insertHeading(2)}><Heading2 size={16} /> H2</button>
                  <button type="button" style={toolBtn} title="Encabezado 3" onClick={() => insertHeading(3)}><Heading3 size={16} /> H3</button>
                  <button type="button" style={toolBtn} title="Encabezado 4" onClick={() => insertHeading(4)}><Heading4 size={16} /> H4</button>
                  <span style={{ width: '1px', height: '18px', background: 'var(--panel-border)', margin: '0 0.15rem' }} />
                  <button type="button" style={toolBtn} title="Negrita" onClick={() => wrapSelection('**', '**')}><Bold size={16} /></button>
                  <button type="button" style={toolBtn} title="Cursiva" onClick={() => wrapSelection('*', '*')}><Italic size={16} /></button>
                  <button type="button" style={toolBtn} title="Imagen" onClick={insertImage}><ImageIcon size={16} /></button>
                  <button type="button" style={toolBtn} title="Etiqueta #tag" onClick={insertTag}><Tag size={16} /></button>
                </div>
              )}

              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: showBiblePanel && showEditor ? (isSmall ? 'column' : 'row') : 'column',
                  flexWrap: showBiblePanel && showEditor ? (isSmall ? 'nowrap' : 'wrap') : 'nowrap',
                  minHeight: 0,
                  gap: showBiblePanel && showEditor ? (isSmall ? '0.55rem' : '0.75rem') : panel === 'split' ? '0.75rem' : 0,
                  padding: '0 0.75rem 0.75rem',
                  alignContent: 'stretch',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    flex: showBiblePanel && showEditor ? (isSmall ? '0 0 auto' : '1 1 240px') : 1,
                    minWidth: showBiblePanel && showEditor ? 'min(180px, 100%)' : 0,
                    display: 'flex',
                    flexDirection: panel === 'split' ? (isSmall ? 'column' : 'row') : 'column',
                    minHeight: 0,
                    gap: panel === 'split' ? '0.75rem' : 0,
                  }}
                >
                  {(panel === 'edit' || panel === 'split') && (
                    <textarea
                      ref={bodyRef}
                      className="glass-input"
                      placeholder="Escribe en Markdown…"
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      onDrop={handleTextareaDrop}
                      style={{
                        flex: 1,
                        minWidth: panel === 'split' ? 0 : undefined,
                        height: '100%',
                        resize: 'none',
                        fontFamily: 'ui-monospace, monospace',
                        fontSize: '0.9rem',
                        lineHeight: 1.55,
                        minHeight: isSmall
                          ? (showBiblePanel && showEditor ? '72vh' : '320px')
                          : '200px',
                        display: panel === 'preview' ? 'none' : 'block',
                      }}
                    />
                  )}
                  {(panel === 'preview' || panel === 'split') && (
                    <div
                      className="notes-md-preview"
                      style={{
                        flex: 1,
                        minWidth: panel === 'split' ? 0 : undefined,
                        minHeight: 0,
                        overflowY: 'auto',
                        padding: '1rem',
                        borderRadius: '8px',
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--panel-border)',
                        fontSize: '0.92rem',
                        lineHeight: 1.65,
                        minHeight: isSmall && showBiblePanel && showEditor ? '72vh' : undefined,
                        maxHeight: isSmall && showBiblePanel && showEditor ? '72vh' : undefined,
                        display: panel === 'edit' ? 'none' : 'block',
                      }}
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{body || '*Sin contenido*'}</ReactMarkdown>
                    </div>
                  )}
                </div>

                {showBiblePanel && showEditor && (
                  <div
                    className="bible-search-panel notes-bible-dock"
                    style={{
                      flex: isSmall ? '1 1 auto' : '1 1 300px',
                      minWidth: isSmall ? '100%' : 'min(300px, 100%)',
                      maxWidth: '100%',
                      background: isSmall ? 'rgba(10, 13, 20, 0.98)' : 'var(--panel-bg)',
                      border: '1px solid var(--panel-border)',
                      borderRadius: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      minHeight: isSmall ? '72vh' : 'min(320px, 50vh)',
                      maxHeight: isSmall ? '72vh' : '100%',
                      boxShadow: '0 4px 24px rgba(0,0,0,0.25)',
                      position: 'relative',
                      zIndex: 'auto',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.65rem', borderBottom: '1px solid var(--panel-border)' }}>
                      <BookOpen size={16} color="var(--accent-color)" />
                      <span style={{ fontWeight: 600, fontSize: '0.85rem', flex: 1 }}>Versículos</span>
                      <button type="button" onClick={() => setShowBiblePanel(false)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '2px' }}><X size={16} /></button>
                    </div>

                    <div style={{ display: 'flex', borderBottom: '1px solid var(--panel-border)' }}>
                      <button
                        type="button"
                        onClick={() => setBibleTab('search')}
                        style={{
                          flex: 1, padding: '0.4rem', fontSize: '0.78rem', cursor: 'pointer',
                          background: bibleTab === 'search' ? 'rgba(59,130,246,0.15)' : 'transparent',
                          color: bibleTab === 'search' ? 'var(--accent-color)' : 'var(--text-secondary)',
                          border: 'none', borderBottom: bibleTab === 'search' ? '2px solid var(--accent-color)' : '2px solid transparent',
                        }}
                      >
                        <Search size={13} style={{ verticalAlign: 'middle', marginRight: '0.25rem' }} />Buscar
                      </button>
                      <button
                        type="button"
                        onClick={() => { setBibleTab('browse'); fetchBibleBooks(); }}
                        style={{
                          flex: 1, padding: '0.4rem', fontSize: '0.78rem', cursor: 'pointer',
                          background: bibleTab === 'browse' ? 'rgba(59,130,246,0.15)' : 'transparent',
                          color: bibleTab === 'browse' ? 'var(--accent-color)' : 'var(--text-secondary)',
                          border: 'none', borderBottom: bibleTab === 'browse' ? '2px solid var(--accent-color)' : '2px solid transparent',
                        }}
                      >
                        <BookMarked size={13} style={{ verticalAlign: 'middle', marginRight: '0.25rem' }} />Explorar
                      </button>
                    </div>

                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                      {bibleTab === 'search' && (
                        <>
                          <form onSubmit={(e) => { e.preventDefault(); searchBibleVerses(bibleQuery); }} style={{ display: 'flex', gap: '0.3rem', marginBottom: '0.5rem' }}>
                            <input
                              className="glass-input"
                              placeholder="Juan 3:16, Salmos 23, amor…"
                              value={bibleQuery}
                              onChange={(e) => setBibleQuery(e.target.value)}
                              style={{ flex: 1, fontSize: '0.82rem', padding: '0.4rem 0.55rem' }}
                            />
                            <button type="submit" className="glass-button primary" style={{ padding: '0.4rem 0.55rem', fontSize: '0.8rem' }} disabled={bibleSearching}>
                              <Search size={14} />
                            </button>
                          </form>
                          {bibleSearching && (
                            <div style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)' }}>
                              <Loader2 size={18} className="notes-save-spin" />
                            </div>
                          )}
                          {bibleResults.map((v, i) => (
                            <div
                              key={i}
                              className="bible-verse-item"
                              draggable
                              onDragStart={(e) => handleVerseDragStart(e, v.book_name, v.chapter, v.verse, v.text)}
                              onClick={() => insertVerseAtCursor(v.book_name, v.chapter, v.verse, v.text)}
                              title="Clic para insertar · Arrastra para colocar"
                            >
                              <div className="bible-verse-grip"><GripVertical size={12} /></div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="bible-verse-ref">{v.book_name} {v.chapter}:{v.verse}</div>
                                <div className="bible-verse-text">{v.text}</div>
                              </div>
                            </div>
                          ))}
                          {!bibleSearching && bibleResults.length === 0 && bibleQuery.trim() && (
                            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', textAlign: 'center', padding: '0.75rem' }}>Sin resultados.</p>
                          )}
                        </>
                      )}

                      {bibleTab === 'browse' && !bibleSelBook && (
                        <div className="bible-book-list">
                          {bibleBooks.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              className="bible-book-btn"
                              onClick={() => selectBibleBook(b)}
                            >
                              <span>{b.name}</span>
                              <ChevronRight size={14} style={{ opacity: 0.4, flexShrink: 0 }} />
                            </button>
                          ))}
                        </div>
                      )}

                      {bibleTab === 'browse' && bibleSelBook && !bibleSelChapter && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setBibleSelBook(null); setBibleChapterCount(0); }}
                            style={{ background: 'none', border: 'none', color: 'var(--accent-color)', cursor: 'pointer', fontSize: '0.78rem', marginBottom: '0.4rem', padding: '0.2rem 0' }}
                          >
                            ← {bibleSelBook.name}
                          </button>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                            {Array.from({ length: bibleChapterCount }, (_, i) => i + 1).map((ch) => (
                              <button
                                key={ch}
                                type="button"
                                className="bible-chapter-btn"
                                onClick={() => selectBibleChapter(ch)}
                              >
                                {ch}
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                      {bibleTab === 'browse' && bibleSelBook && bibleSelChapter && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setBibleSelChapter(null); setBibleVerses([]); }}
                            style={{ background: 'none', border: 'none', color: 'var(--accent-color)', cursor: 'pointer', fontSize: '0.78rem', marginBottom: '0.4rem', padding: '0.2rem 0' }}
                          >
                            ← {bibleSelBook.name} · Capítulos
                          </button>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>{bibleSelBook.name} {bibleSelChapter}</p>
                          {bibleLoadingVerses && (
                            <div style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)' }}>
                              <Loader2 size={18} className="notes-save-spin" />
                            </div>
                          )}
                          {bibleVerses.map((v, i) => (
                            <div
                              key={i}
                              className="bible-verse-item"
                              draggable
                              onDragStart={(e) => handleVerseDragStart(e, bibleSelBook.name, bibleSelChapter, v.verse, v.text)}
                              onClick={() => insertVerseAtCursor(bibleSelBook.name, bibleSelChapter, v.verse, v.text)}
                              title="Clic para insertar · Arrastra para colocar"
                            >
                              <div className="bible-verse-grip"><GripVertical size={12} /></div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="bible-verse-ref">{v.verse}</div>
                                <div className="bible-verse-text">{v.text}</div>
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                    <div style={{ padding: '0.35rem 0.5rem', borderTop: '1px solid var(--panel-border)', fontSize: '0.68rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                      Clic para insertar · Arrastra al editor
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <style>{`
        .notes-page-header { flex-wrap: nowrap; }
        .notes-header-subtitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        @keyframes notes-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .notes-save-spin { animation: notes-spin 0.9s linear infinite; flex-shrink: 0; }
        @media (max-width: 900px) {
          .notes-save-text { display: none; }
        }
        @media (max-width: 640px) {
          .notes-md-header-btn-label { display: none; }
          .notes-md-header-btn { padding: 0.3rem 0.45rem !important; }
          .notes-layout-row { border-radius: 10px; }
          .notes-sidebar-col { width: 100% !important; }
          .notes-editor-col textarea.glass-input { font-size: 0.92rem; }
        }
        .notes-md-preview h1 { font-size: 1.35rem; margin: 0.75rem 0 0.5rem; font-weight: 700; }
        .notes-md-preview h2 { font-size: 1.2rem; margin: 0.65rem 0 0.45rem; font-weight: 650; }
        .notes-md-preview h3 { font-size: 1.08rem; margin: 0.5rem 0 0.35rem; font-weight: 600; }
        .notes-md-preview h4 { font-size: 1rem; margin: 0.45rem 0 0.3rem; font-weight: 600; opacity: 0.95; }
        .notes-md-preview p { margin: 0.5rem 0; }
        .notes-md-preview ul, .notes-md-preview ol { margin: 0.5rem 0; padding-left: 1.35rem; }
        .notes-md-preview code { background: rgba(0,0,0,0.35); padding: 0.1rem 0.35rem; border-radius: 4px; font-size: 0.88em; }
        .notes-md-preview pre { background: rgba(0,0,0,0.4); padding: 0.75rem; border-radius: 8px; overflow-x: auto; }
        .notes-md-preview pre code { background: none; padding: 0; }
        .notes-md-preview blockquote { border-left: 3px solid var(--accent-color); margin: 0.5rem 0; padding-left: 0.75rem; color: var(--text-secondary); }
        .notes-md-preview table { border-collapse: collapse; width: 100%; margin: 0.5rem 0; font-size: 0.88rem; }
        .notes-md-preview th, .notes-md-preview td { border: 1px solid var(--panel-border); padding: 0.35rem 0.5rem; }
        .notes-md-preview a { color: var(--accent-color); }

        .bible-verse-item {
          display: flex; align-items: flex-start; gap: 0.35rem;
          padding: 0.45rem 0.4rem; margin-bottom: 0.3rem;
          border-radius: 7px; cursor: grab;
          border: 1px solid transparent;
          background: rgba(255,255,255,0.03);
          transition: background 0.15s, border-color 0.15s;
        }
        .bible-verse-item:hover {
          background: rgba(59,130,246,0.1);
          border-color: rgba(59,130,246,0.3);
        }
        .bible-verse-item:active { cursor: grabbing; }
        .bible-verse-grip {
          color: var(--text-secondary); opacity: 0.35;
          padding-top: 0.15rem; flex-shrink: 0;
        }
        .bible-verse-item:hover .bible-verse-grip { opacity: 0.7; }
        .bible-verse-ref {
          font-size: 0.72rem; font-weight: 600;
          color: var(--accent-color); margin-bottom: 0.1rem;
        }
        .bible-verse-text {
          font-size: 0.78rem; line-height: 1.45;
          color: var(--text-secondary);
          display: -webkit-box; -webkit-line-clamp: 3;
          -webkit-box-orient: vertical; overflow: hidden;
        }
        .notes-bible-dock { min-height: 0; }
        .bible-book-list { display: flex; flex-direction: column; gap: 0.15rem; }
        .bible-book-btn {
          display: flex; align-items: center; justify-content: space-between;
          width: 100%; text-align: left; padding: 0.4rem 0.5rem;
          border-radius: 6px; border: none; cursor: pointer;
          background: transparent; color: #ddd; font-size: 0.82rem;
          transition: background 0.12s;
        }
        .bible-book-btn:hover { background: rgba(59,130,246,0.12); }
        .bible-chapter-btn {
          width: 2.4rem; height: 2.1rem;
          display: inline-flex; align-items: center; justify-content: center;
          border-radius: 6px; border: 1px solid var(--panel-border);
          background: rgba(255,255,255,0.04); color: var(--text-secondary);
          font-size: 0.8rem; cursor: pointer;
          transition: background 0.12s, color 0.12s;
        }
        .bible-chapter-btn:hover {
          background: rgba(59,130,246,0.15);
          color: var(--accent-color);
          border-color: rgba(59,130,246,0.4);
        }
      `}</style>
    </div>
  );
}

export default NotesPage;
