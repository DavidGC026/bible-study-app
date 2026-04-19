import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronDown, Bookmark, BookmarkCheck, Loader2, CheckCircle2, StickyNote, Highlighter, Copy, X,
} from 'lucide-react';
import { API_BASE } from '../config';
import { useAuth } from '../context/AuthContext';
import { HIGHLIGHT_PALETTE, verseHighlightBackground } from '../lib/highlightColors';

function scrollToVerseSafe(verseId) {
  const run = () => {
    const el = document.getElementById(`verse-line-${verseId}`);
    if (!el || !el.isConnected) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      /* Safari / extension quirks */
    }
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(run);
  });
}

function BibleReader({ onVerseSelect, navigationTarget, onNavigationConsumed }) {
  const { token } = useAuth();
  const [books, setBooks] = useState([]);
  const [selectedBook, setSelectedBook] = useState(null);
  const [chapter, setChapter] = useState(1);
  const [maxChapter, setMaxChapter] = useState(1);
  const [verses, setVerses] = useState([]);
  const [selectedVerse, setSelectedVerse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showBookSelector, setShowBookSelector] = useState(false);
  const [showChapterPicker, setShowChapterPicker] = useState(false);
  const [chapterRead, setChapterRead] = useState(false);
  const [readStatusLoading, setReadStatusLoading] = useState(false);
  const [verseNotesMap, setVerseNotesMap] = useState({});
  const [personalNoteDraft, setPersonalNoteDraft] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [highlightMap, setHighlightMap] = useState({});
  /** `idVerse` → true si el versículo está en marcadores */
  const [bookmarkMap, setBookmarkMap] = useState({});
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  /** IDs de versículos (`idVerse`) seleccionados para resaltar / copiar en bloque */
  const [highlightSelectionIds, setHighlightSelectionIds] = useState([]);
  const scrollRef = useRef(null);

  const onVerseSelectRef = useRef(onVerseSelect);
  onVerseSelectRef.current = onVerseSelect;
  const onNavigationConsumedRef = useRef(onNavigationConsumed);
  onNavigationConsumedRef.current = onNavigationConsumed;

  const pendingChapterRef = useRef(null);
  const verseToSelectAfterLoadRef = useRef(null);
  const selectedBookRef = useRef(null);
  const chapterRef = useRef(1);
  const versesRef = useRef([]);

  useEffect(() => {
    selectedBookRef.current = selectedBook;
  }, [selectedBook]);
  useEffect(() => {
    chapterRef.current = chapter;
  }, [chapter]);
  useEffect(() => {
    versesRef.current = verses;
  }, [verses]);

  useEffect(() => {
    fetch(`${API_BASE}/api/books`)
      .then((res) => res.json())
      .then((data) => {
        setBooks(data);
        if (data.length > 0) {
          const juan = data.find((b) => b.id === 43) || data[0];
          setSelectedBook(juan);
        }
      })
      .catch((err) => console.error('Error cargando libros:', err));
  }, []);

  useEffect(() => {
    if (!selectedBook) return;
    fetch(`${API_BASE}/api/books/${selectedBook.id}/chapter-count`)
      .then((res) => res.json())
      .then((data) => {
        setMaxChapter(data.chapters);
        const want = pendingChapterRef.current;
        if (want != null) {
          setChapter(Math.min(Math.max(1, want), data.chapters));
          pendingChapterRef.current = null;
        } else {
          setChapter(1);
        }
      })
      .catch((err) => console.error('Error cargando capítulos:', err));
  }, [selectedBook]);

  const loadVerseNotesForChapter = useCallback(async (bookId, ch) => {
    if (!token) {
      setVerseNotesMap({});
      return;
    }
    try {
      const res = await fetch(
        `${API_BASE}/api/my-verse-notes?book_id=${bookId}&chapter=${ch}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) return;
      const list = await res.json();
      const m = {};
      (list || []).forEach((row) => {
        m[row.verse_id] = row.note;
      });
      setVerseNotesMap(m);
    } catch {
      /* ignore */
    }
  }, [token]);

  const loadHighlightsForChapter = useCallback(async (bookId, ch) => {
    if (!token) {
      setHighlightMap({});
      return;
    }
    try {
      const res = await fetch(
        `${API_BASE}/api/my-verse-highlights?book_id=${bookId}&chapter=${ch}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) return;
      const list = await res.json();
      const m = {};
      (list || []).forEach((row) => {
        m[row.verse_id] = row.color;
      });
      setHighlightMap(m);
    } catch {
      /* ignore */
    }
  }, [token]);

  const loadBookmarksForChapter = useCallback(async (bookId, ch) => {
    if (!token) {
      setBookmarkMap({});
      return;
    }
    try {
      const res = await fetch(
        `${API_BASE}/api/my-verse-bookmarks?book_id=${bookId}&chapter=${ch}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) return;
      const list = await res.json();
      const m = {};
      (list || []).forEach((row) => {
        m[row.verse_id] = true;
      });
      setBookmarkMap(m);
    } catch {
      /* ignore */
    }
  }, [token]);

  const handleVerseClick = useCallback((verse) => {
    setSelectedVerse(verse.verse);
    if (onVerseSelect) {
      onVerseSelect({
        id: verse.id,
        bookId: selectedBook.id,
        book: selectedBook.name,
        chapter,
        verse: verse.verse,
        text: verse.text,
      });
    }
  }, [onVerseSelect, selectedBook, chapter]);

  const selectedVerseRowId = verses.find((v) => Number(v.verse) === Number(selectedVerse))?.id;
  const noteForSelectedRow = selectedVerseRowId != null ? (verseNotesMap[selectedVerseRowId] ?? '') : '';

  useEffect(() => {
    if (selectedVerseRowId == null) {
      setPersonalNoteDraft('');
      return;
    }
    setPersonalNoteDraft(noteForSelectedRow);
  }, [selectedVerseRowId, noteForSelectedRow]);

  useEffect(() => {
    if (!selectedBook) return;
    setLoading(true);

    fetch(`${API_BASE}/api/books/${selectedBook.id}/chapters/${chapter}`)
      .then((res) => res.json())
      .then((data) => {
        const list = data || [];
        const vNum = verseToSelectAfterLoadRef.current;

        setVerses(list);
        setLoading(false);

        if (vNum != null && list.length > 0) {
          const verse = list.find((x) => x.verse === vNum);
          verseToSelectAfterLoadRef.current = null;
          if (verse) {
            setSelectedVerse(verse.verse);
            const notify = onVerseSelectRef.current;
            if (notify) {
              notify({
                id: verse.id,
                bookId: selectedBook.id,
                book: selectedBook.name,
                chapter,
                verse: verse.verse,
                text: verse.text,
              });
            }
            scrollToVerseSafe(verse.id);
            onNavigationConsumedRef.current?.();
          } else {
            setSelectedVerse(null);
            onVerseSelectRef.current?.(null);
            onNavigationConsumedRef.current?.();
          }
        } else {
          verseToSelectAfterLoadRef.current = null;
          setSelectedVerse(null);
          onVerseSelectRef.current?.(null);
          if (scrollRef.current) scrollRef.current.scrollTop = 0;
        }
      })
      .catch((err) => {
        console.error('Error cargando versículos:', err);
        setLoading(false);
      });
  }, [selectedBook, chapter]);

  useEffect(() => {
    if (!selectedBook) return;
    loadVerseNotesForChapter(selectedBook.id, chapter);
  }, [selectedBook, chapter, loadVerseNotesForChapter]);

  useEffect(() => {
    if (!selectedBook) return;
    loadHighlightsForChapter(selectedBook.id, chapter);
  }, [selectedBook, chapter, loadHighlightsForChapter]);

  useEffect(() => {
    if (!selectedBook) return;
    loadBookmarksForChapter(selectedBook.id, chapter);
  }, [selectedBook, chapter, loadBookmarksForChapter]);

  useEffect(() => {
    setHighlightSelectionIds([]);
  }, [selectedBook?.id, chapter]);

  useEffect(() => {
    if (!token) {
      setHighlightMap({});
      setBookmarkMap({});
      setHighlightSelectionIds([]);
    }
  }, [token]);

  const handleVerseClickRef = useRef(handleVerseClick);
  handleVerseClickRef.current = handleVerseClick;

  const navigationTargetRef = useRef(navigationTarget);
  navigationTargetRef.current = navigationTarget;

  useEffect(() => {
    const nt = navigationTargetRef.current;
    if (!nt || books.length === 0) return;
    const { bookId, chapter: ch, verse: vNum } = nt;
    const book = books.find((b) => b.id === bookId);
    if (!book) {
      onNavigationConsumedRef.current?.();
      return;
    }

    const sb = selectedBookRef.current;
    const curCh = chapterRef.current;
    const vs = versesRef.current;

    if (sb?.id === bookId) {
      if (curCh === ch && vs.length > 0) {
        const verse = vs.find((x) => x.verse === vNum);
        if (verse) {
          handleVerseClickRef.current(verse);
          scrollToVerseSafe(verse.id);
        }
        onNavigationConsumedRef.current?.();
        return;
      }
      if (curCh !== ch) {
        verseToSelectAfterLoadRef.current = vNum;
        setChapter(ch);
        return;
      }
    }

    pendingChapterRef.current = ch;
    verseToSelectAfterLoadRef.current = vNum;
    setSelectedBook(book);
  }, [navigationTarget?.nonce, books]);

  useEffect(() => {
    if (!selectedBook || !token) {
      setChapterRead(false);
      return;
    }
    let cancelled = false;
    setReadStatusLoading(true);
    fetch(
      `${API_BASE}/api/reading-progress/status?book_id=${selectedBook.id}&chapter=${chapter}`,
      { headers: { Authorization: `Bearer ${token}` } },
    )
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setChapterRead(!!data.read);
      })
      .catch(() => {
        if (!cancelled) setChapterRead(false);
      })
      .finally(() => {
        if (!cancelled) setReadStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBook, chapter, token]);

  const toggleChapterRead = async () => {
    if (!selectedBook || !token) return;
    const next = !chapterRead;
    setChapterRead(next);
    try {
      const res = await fetch(`${API_BASE}/api/reading-progress`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ book_id: selectedBook.id, chapter, read: next }),
      });
      if (!res.ok) setChapterRead(!next);
    } catch {
      setChapterRead(!next);
    }
  };

  const handlePrevChapter = () => {
    setShowBookSelector(false);
    setShowChapterPicker(false);
    if (chapter > 1) setChapter((c) => c - 1);
  };

  const handleNextChapter = () => {
    setShowBookSelector(false);
    setShowChapterPicker(false);
    if (chapter < maxChapter) setChapter((c) => c + 1);
  };

  const handleBookSelect = (book) => {
    pendingChapterRef.current = null;
    verseToSelectAfterLoadRef.current = null;
    setSelectedBook(book);
    setShowBookSelector(false);
    setShowChapterPicker(false);
  };

  const selectChapter = (ch) => {
    setChapter(ch);
    setShowChapterPicker(false);
    setShowBookSelector(false);
  };

  const persistVerseNote = async (verseRow, noteText) => {
    if (!token || !verseRow) return;
    setNoteSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/my-verse-notes`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ verse_id: verseRow.id, note: noteText }),
      });
      if (res.ok || res.status === 204) {
        setVerseNotesMap((prev) => {
          const next = { ...prev };
          if (noteText === '') delete next[verseRow.id];
          else next[verseRow.id] = noteText;
          return next;
        });
      }
    } catch {
      /* ignore */
    }
    setNoteSaving(false);
  };

  const savePersonalNote = () => {
    const verseRow = verses.find((v) => Number(v.verse) === Number(selectedVerse));
    if (!verseRow) return;
    persistVerseNote(verseRow, personalNoteDraft.trim());
  };

  const clearPersonalNote = () => {
    const verseRow = verses.find((v) => Number(v.verse) === Number(selectedVerse));
    if (!verseRow) return;
    setPersonalNoteDraft('');
    persistVerseNote(verseRow, '');
  };

  const selectedVerseRow = verses.find((v) => Number(v.verse) === Number(selectedVerse));
  /** Marcador: versículo del debate o, si solo hay selección múltiple, el último tocado. */
  const bookmarkTargetRow =
    selectedVerseRow
    ?? (highlightSelectionIds.length > 0
      ? verses.find((v) => v.id === highlightSelectionIds[highlightSelectionIds.length - 1])
      : null);

  const toggleCurrentBookmark = async () => {
    if (!token || !bookmarkTargetRow) return;
    const vid = bookmarkTargetRow.id;
    const nextSaved = !bookmarkMap[vid];
    setBookmarkBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/my-verse-bookmarks`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ verse_id: vid, saved: nextSaved }),
      });
      if (res.ok || res.status === 204) {
        setBookmarkMap((prev) => {
          const copy = { ...prev };
          if (nextSaved) copy[vid] = true;
          else delete copy[vid];
          return copy;
        });
      }
    } catch {
      /* ignore */
    }
    setBookmarkBusy(false);
  };

  const onVerseRowActivate = (verse) => {
    handleVerseClick(verse);
    if (!token) {
      setHighlightSelectionIds([]);
      return;
    }
    setHighlightSelectionIds((prev) => {
      if (prev.includes(verse.id)) return prev.filter((id) => id !== verse.id);
      return [...prev, verse.id];
    });
  };

  const clearHighlightSelection = () => setHighlightSelectionIds([]);

  const applyHighlightToSelection = async (color) => {
    if (!token || highlightSelectionIds.length === 0) return;
    const ids = [...highlightSelectionIds];
    try {
      const results = await Promise.all(
        ids.map((verseId) =>
          fetch(`${API_BASE}/api/my-verse-highlights`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ verse_id: verseId, color }),
          }),
        ),
      );
      const ok = results.every((r) => r.ok || r.status === 204);
      if (ok) {
        setHighlightMap((prev) => {
          const next = { ...prev };
          ids.forEach((verseId) => {
            if (!color) delete next[verseId];
            else next[verseId] = color;
          });
          return next;
        });
      }
    } catch {
      /* ignore */
    }
  };

  const copySelectionFromToolbar = () => {
    if (!selectedBook || highlightSelectionIds.length === 0) return;
    const rows = verses
      .filter((v) => highlightSelectionIds.includes(v.id))
      .sort((a, b) => a.verse - b.verse);
    const text = rows
      .map((v) => `${selectedBook.name} ${chapter}:${v.verse} — ${v.text}`)
      .join('\n\n');
    navigator.clipboard?.writeText(text).catch(() => {});
  };

  const selectedHighlightRows = verses
    .filter((v) => highlightSelectionIds.includes(v.id))
    .sort((a, b) => a.verse - b.verse);
  const selectedVersesLabel = selectedHighlightRows.map((v) => v.verse).join(', ');
  const highlightColorsInSelection = [...new Set(selectedHighlightRows.map((r) => highlightMap[r.id]).filter(Boolean))];
  const allSelectedSameHighlight =
    selectedHighlightRows.length > 0 &&
    highlightColorsInSelection.length === 1 &&
    selectedHighlightRows.every((r) => highlightMap[r.id] === highlightColorsInSelection[0]);
  const sharedHighlightColor = allSelectedSameHighlight ? highlightColorsInSelection[0] : null;
  const anySelectedHasHighlight = selectedHighlightRows.some((r) => highlightMap[r.id]);

  return (
    <div
      className="glass-card bible-reader-card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        padding: '0',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <div
        className="bible-reader-header"
        style={{
          padding: '1.2rem 2rem',
          borderBottom: '1px solid var(--panel-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(255, 255, 255, 0.02)',
        }}
      >
        <div className="bible-reader-header__nav" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button
            type="button"
            className="glass-button"
            style={{ padding: '0.4rem', border: 'none', opacity: chapter <= 1 ? 0.3 : 1 }}
            onClick={handlePrevChapter}
            disabled={chapter <= 1}
          >
            <ChevronLeft size={20} />
          </button>
          <div style={{ textAlign: 'center', minWidth: 'min(200px, 46vw)' }}>
            <h3
              className="font-bold text-lg"
              style={{
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.35rem',
                flexWrap: 'wrap',
                lineHeight: 1.25,
              }}
            >
              {selectedBook ? (
                <>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setShowChapterPicker(false);
                      setShowBookSelector((s) => !s);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setShowChapterPicker(false);
                        setShowBookSelector((s) => !s);
                      }
                    }}
                    style={{ cursor: 'pointer', borderBottom: showBookSelector ? '2px solid var(--accent-color)' : '2px solid transparent' }}
                    title="Elegir libro"
                  >
                    {selectedBook.name}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setShowBookSelector(false);
                      setShowChapterPicker((p) => !p);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setShowBookSelector(false);
                        setShowChapterPicker((p) => !p);
                      }
                    }}
                    style={{
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.15rem',
                      color: '#e2e8f0',
                      borderBottom: showChapterPicker ? '2px solid var(--accent-color)' : '2px solid transparent',
                    }}
                    title="Elegir capítulo"
                  >
                    {chapter}
                    <ChevronDown size={18} aria-hidden />
                  </span>
                </>
              ) : (
                'Cargando...'
              )}
            </h3>
            <button
              type="button"
              className="text-secondary text-sm"
              style={{
                transition: 'color 0.2s',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                font: 'inherit',
                marginTop: '0.15rem',
                padding: '0.1rem 0.25rem',
              }}
              onClick={() => {
                setShowChapterPicker(false);
                setShowBookSelector((s) => !s);
              }}
            >
              Reina-Valera 1960 ▾
            </button>
          </div>
          <button
            type="button"
            className="glass-button"
            style={{ padding: '0.4rem', border: 'none', opacity: chapter >= maxChapter ? 0.3 : 1 }}
            onClick={handleNextChapter}
            disabled={chapter >= maxChapter}
          >
            <ChevronRight size={20} />
          </button>
        </div>

        <div
          className="bible-reader-header__actions"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            className="glass-button"
            disabled={readStatusLoading || !token}
            onClick={toggleChapterRead}
            title={chapterRead ? 'Quitar capítulo de leídos' : 'Marcar capítulo como leído'}
            style={{
              padding: '0.35rem 0.65rem',
              fontSize: '0.78rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              borderColor: chapterRead ? 'rgba(34,197,94,0.45)' : undefined,
              color: chapterRead ? '#86efac' : undefined,
            }}
          >
            <CheckCircle2 size={15} />
            {chapterRead ? 'Leído' : 'Marcar leído'}
          </button>
          <label
            className="bible-chapter-select-wrap text-secondary text-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              cursor: maxChapter >= 1 ? 'pointer' : 'default',
            }}
            title="Elegir capítulo"
          >
            <span>Cap.</span>
            <select
              className="glass-input bible-chapter-select"
              value={maxChapter >= 1 ? chapter : 1}
              disabled={!selectedBook || maxChapter < 1}
              onChange={(e) => selectChapter(Number(e.target.value))}
              aria-label="Ir al capítulo"
            >
              {maxChapter >= 1
                ? Array.from({ length: maxChapter }, (_, i) => i + 1).map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))
                : (
                    <option value={1}>—</option>
                  )}
            </select>
            <span>/ {maxChapter >= 1 ? maxChapter : '—'}</span>
          </label>
          <button
            type="button"
            className="glass-button text-secondary"
            style={{ padding: '0.3rem 0.5rem', fontSize: '0.75rem' }}
            disabled={!selectedBook || maxChapter < 2}
            title="Abrir rejilla de capítulos"
            onClick={() => {
              setShowBookSelector(false);
              setShowChapterPicker((p) => !p);
            }}
          >
            Lista
          </button>
          <button
            type="button"
            className="glass-button"
            style={{
              borderRadius: '50%',
              padding: '0.6rem',
              borderColor: bookmarkTargetRow && bookmarkMap[bookmarkTargetRow.id] ? 'rgba(251, 191, 36, 0.5)' : undefined,
              color: bookmarkTargetRow && bookmarkMap[bookmarkTargetRow.id] ? '#fbbf24' : undefined,
            }}
            title={
              !token
                ? 'Inicia sesión para usar marcadores'
                : !bookmarkTargetRow
                  ? 'Toca un versículo en el texto (o añádelo a la selección de resaltado)'
                  : bookmarkMap[bookmarkTargetRow.id]
                    ? 'Quitar de marcadores'
                    : 'Guardar en marcadores'
            }
            disabled={!token || !bookmarkTargetRow || bookmarkBusy}
            onClick={toggleCurrentBookmark}
          >
            {bookmarkTargetRow && bookmarkMap[bookmarkTargetRow.id] ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
          </button>
        </div>
      </div>

      {token && selectedVerseRow && (
        <div
          className="bible-personal-note-bar"
          style={{
            padding: '0.65rem 1rem',
            borderBottom: '1px solid var(--panel-border)',
            background: 'rgba(251, 191, 36, 0.06)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.45rem' }}>
            <StickyNote size={16} color="var(--accent-color)" />
            <span className="text-sm font-medium" style={{ color: '#e2e8f0' }}>
              Nota personal · {selectedBook?.name} {chapter}:{selectedVerse}
            </span>
            {verseNotesMap[selectedVerseRow.id] ? (
              <span className="text-xs text-secondary">(guardada)</span>
            ) : null}
          </div>
          <textarea
            className="glass-input"
            value={personalNoteDraft}
            onChange={(e) => setPersonalNoteDraft(e.target.value)}
            placeholder="Escribe una nota solo para ti sobre este versículo…"
            rows={2}
            style={{
              width: '100%',
              fontSize: '0.88rem',
              resize: 'vertical',
              minHeight: '52px',
              marginBottom: '0.45rem',
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="glass-button primary" disabled={noteSaving} onClick={savePersonalNote} style={{ fontSize: '0.82rem', padding: '0.35rem 0.85rem' }}>
              {noteSaving ? 'Guardando…' : 'Guardar nota'}
            </button>
            <button
              type="button"
              className="glass-button"
              disabled={noteSaving || (!verseNotesMap[selectedVerseRow.id] && !personalNoteDraft.trim())}
              onClick={clearPersonalNote}
              style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
            >
              Borrar
            </button>
          </div>
        </div>
      )}

      {showChapterPicker && selectedBook && maxChapter > 0 && (
        <div
          className="bible-chapter-picker-panel"
          style={{
            position: 'absolute',
            top: '70px',
            left: 0,
            right: 0,
            zIndex: 250,
            background: 'rgba(10, 13, 20, 0.97)',
            backdropFilter: 'blur(16px)',
            borderBottom: '1px solid var(--panel-border)',
            maxHeight: 'min(320px, 42vh)',
            overflowY: 'auto',
            padding: '1rem 1.5rem 1.25rem',
          }}
        >
          <div className="text-secondary text-xs" style={{ marginBottom: '0.65rem' }}>
            Capítulos · {selectedBook.name}
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.4rem',
            }}
          >
            {Array.from({ length: maxChapter }, (_, i) => i + 1).map((ch) => (
              <button
                key={ch}
                type="button"
                className="glass-button"
                onClick={() => selectChapter(ch)}
                style={{
                  minWidth: '2.5rem',
                  padding: '0.45rem 0.55rem',
                  fontSize: '0.85rem',
                  fontWeight: ch === chapter ? 600 : 400,
                  borderColor: ch === chapter ? 'rgba(59,130,246,0.65)' : undefined,
                  background:
                    ch === chapter
                      ? 'linear-gradient(135deg, rgba(59,130,246,0.28), rgba(37,99,235,0.22))'
                      : undefined,
                  color: ch === chapter ? '#e2e8f0' : undefined,
                }}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>
      )}

      {showBookSelector && (
        <div
          style={{
            position: 'absolute',
            top: '70px',
            left: 0,
            right: 0,
            zIndex: 240,
            background: 'rgba(10, 13, 20, 0.97)',
            backdropFilter: 'blur(16px)',
            borderBottom: '1px solid var(--panel-border)',
            maxHeight: '400px',
            overflowY: 'auto',
            padding: '1.5rem',
          }}
        >
          <h4 className="font-bold mb-2" style={{ color: 'var(--text-secondary)' }}>
            Antiguo Testamento
          </h4>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
              gap: '0.5rem',
              marginBottom: '1.5rem',
            }}
          >
            {books.filter((b) => b.testament === 'O').map((book) => (
              <button
                key={book.id}
                type="button"
                className="glass-button"
                onClick={() => handleBookSelect(book)}
                style={{
                  fontSize: '0.85rem',
                  padding: '0.5rem 0.75rem',
                  background:
                    selectedBook?.id === book.id
                      ? 'linear-gradient(135deg, rgba(59,130,246,0.25), rgba(37,99,235,0.25))'
                      : undefined,
                  borderColor: selectedBook?.id === book.id ? 'rgba(59,130,246,0.6)' : undefined,
                }}
              >
                {book.name}
              </button>
            ))}
          </div>

          <h4 className="font-bold mb-2" style={{ color: 'var(--text-secondary)' }}>
            Nuevo Testamento
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '0.5rem' }}>
            {books.filter((b) => b.testament === 'N').map((book) => (
              <button
                key={book.id}
                type="button"
                className="glass-button"
                onClick={() => handleBookSelect(book)}
                style={{
                  fontSize: '0.85rem',
                  padding: '0.5rem 0.75rem',
                  background:
                    selectedBook?.id === book.id
                      ? 'linear-gradient(135deg, rgba(59,130,246,0.25), rgba(37,99,235,0.25))'
                      : undefined,
                  borderColor: selectedBook?.id === book.id ? 'rgba(59,130,246,0.6)' : undefined,
                }}
              >
                {book.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        className="bible-reader-main"
        style={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
      <div
        ref={scrollRef}
        className="bible-reader-body"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: '2rem 3rem',
          fontSize: '1.15rem',
          lineHeight: 1.8,
          fontFamily: "'Georgia', serif",
        }}
      >
        {loading ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              flexDirection: 'column',
              gap: '1rem',
              color: 'var(--text-secondary)',
            }}
          >
            <Loader2 size={32} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
            <p>Cargando versículos...</p>
          </div>
        ) : verses.length === 0 ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: 'var(--text-secondary)',
            }}
          >
            <p>No se encontraron versículos para este capítulo.</p>
          </div>
        ) : (
          verses.map((verse) => {
            const isSel = Number(selectedVerse) === Number(verse.verse);
            const hasNote = !!verseNotesMap[verse.id];
            const bookmarked = token && bookmarkMap[verse.id];
            const hl = highlightMap[verse.id];
            const rowBg = verseHighlightBackground(hl, isSel);
            const inMulti = token && highlightSelectionIds.includes(verse.id);
            const ring = inMulti ? '0 0 0 2px rgba(59, 130, 246, 0.55)' : '';
            const noteSh = hasNote && !isSel ? 'inset 0 -1px 0 rgba(251, 191, 36, 0.35)' : '';
            const boxShadow = [noteSh, ring].filter(Boolean).join(', ') || undefined;
            return (
              <p
                key={verse.id}
                id={`verse-line-${verse.id}`}
                className="bible-verse-line"
                style={{
                  marginBottom: '1rem',
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  background: rowBg,
                  borderLeft: isSel ? '3px solid var(--accent-color)' : '3px solid transparent',
                  boxShadow,
                }}
                onClick={() => onVerseRowActivate(verse)}
              >
                <sup style={{ color: 'var(--accent-color)', marginRight: '0.5rem', fontWeight: 'bold' }}>
                  {verse.verse}
                </sup>
                <span
                  style={{
                    color: isSel ? '#fff' : 'inherit',
                    textDecoration: isSel ? 'underline' : 'none',
                    textDecorationColor: isSel ? 'rgba(251, 191, 36, 0.9)' : undefined,
                    textUnderlineOffset: '0.2em',
                    textDecorationThickness: '2px',
                  }}
                >
                  {verse.text}
                </span>
                {hasNote ? (
                  <span className="text-xs text-secondary" style={{ marginLeft: '0.35rem', verticalAlign: 'middle' }} title="Tienes nota personal">
                    <StickyNote size={12} style={{ display: 'inline', opacity: 0.7 }} />
                  </span>
                ) : null}
                {bookmarked ? (
                  <span className="text-xs" style={{ marginLeft: '0.25rem', verticalAlign: 'middle' }} title="En marcadores">
                    <BookmarkCheck size={12} style={{ display: 'inline', color: '#fbbf24', opacity: 0.95 }} />
                  </span>
                ) : null}
              </p>
            );
          })
        )}
      </div>

      {token && highlightSelectionIds.length > 0 && (
        <div
          className="bible-highlight-popup-layer"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 50,
            pointerEvents: 'none',
          }}
        >
          <div
            className="bible-highlight-popup glass-card"
            role="dialog"
            aria-modal="false"
            aria-label="Resaltado de versículos"
            style={{
              pointerEvents: 'auto',
              position: 'absolute',
              bottom: '0.85rem',
              right: '0.85rem',
              left: 'auto',
              width: 'min(22rem, calc(100% - 1.7rem))',
              maxHeight: 'min(70vh, 28rem)',
              overflowY: 'auto',
              padding: '0.75rem 0.9rem 0.85rem',
              borderRadius: '14px',
              border: '1px solid var(--panel-border)',
              background: 'rgba(18, 22, 30, 0.97)',
              backdropFilter: 'blur(12px)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.04)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.55rem' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>
                  Selección ({highlightSelectionIds.length})
                </div>
                <div className="font-bold" style={{ fontSize: '0.9rem', lineHeight: 1.35 }}>
                  {selectedBook?.name} {chapter}:{selectedVersesLabel}
                </div>
                <div className="text-xs text-secondary" style={{ marginTop: '0.25rem' }}>
                  Toca versículos para añadir o quitar · El último tocado es el del debate
                </div>
              </div>
              <button type="button" className="glass-button" style={{ padding: '0.35rem', flexShrink: 0 }} aria-label="Limpiar selección" onClick={clearHighlightSelection}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
              <Highlighter size={17} color="var(--accent-color)" />
              <span className="text-sm font-medium" style={{ color: '#cbd5e1' }}>Destacar</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                {HIGHLIGHT_PALETTE.map((c) => {
                  const active = sharedHighlightColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={`${c.label} (toda la selección)`}
                      aria-label={c.label}
                      onClick={() => applyHighlightToSelection(c.id)}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '50%',
                        background: c.swatch,
                        border: active ? '3px solid #f8fafc' : '2px solid rgba(0,0,0,0.35)',
                        cursor: 'pointer',
                        flexShrink: 0,
                        boxShadow: active ? '0 0 0 2px rgba(59,130,246,0.45)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
              {anySelectedHasHighlight ? (
                <button type="button" className="glass-button" style={{ fontSize: '0.8rem' }} onClick={() => applyHighlightToSelection('')}>
                  Quitar resaltado
                </button>
              ) : null}
              <button type="button" className="glass-button" style={{ fontSize: '0.8rem' }} onClick={copySelectionFromToolbar}>
                <Copy size={14} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} />
                Copiar selección
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}

export default BibleReader;
