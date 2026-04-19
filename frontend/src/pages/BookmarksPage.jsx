import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Loader2, BookOpen, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { bookmarks } from '../lib/api';

function BookmarksPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [removing, setRemoving] = useState(null);

  const load = useCallback(async () => {
    if (!token) {
      setRows([]);
      setLoading(false);
      return;
    }
    setErr('');
    setLoading(true);
    try {
      const data = await bookmarks.listAll(500);
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const goToVerse = (r) => {
    navigate('/', {
      state: {
        openVerse: { bookId: r.book_id, chapter: r.chapter, verse: r.verse },
      },
    });
  };

  const removeBookmark = async (verseId, e) => {
    e.stopPropagation();
    if (!token) return;
    setRemoving(verseId);
    try {
      await bookmarks.set(verseId, false);
      setRows((prev) => prev.filter((x) => x.verse_id !== verseId));
    } catch (e2) {
      setErr(e2.message);
    }
    setRemoving(null);
  };

  if (!token) {
    return (
      <div className="ui-page">
        <div className="glass-card ui-state-card ui-state-card--centered">
          <p className="text-secondary">Inicia sesión para ver tus marcadores.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page" style={{ maxWidth: '720px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
        <Bookmark size={28} color="var(--accent-color)" />
        <div>
          <h2 className="text-xl font-bold">Mis marcadores</h2>
          <p className="text-sm text-secondary">Versículos que guardaste desde la lectura (atajo en la cabecera del lector).</p>
        </div>
      </div>

      {err && (
        <div className="ui-status-error">
          {err}
        </div>
      )}

      {loading ? (
        <div className="glass-card ui-state-card ui-state-card--centered" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 size={32} className="spin" />
          <p style={{ marginTop: '1rem' }}>Cargando…</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-card ui-state-card ui-state-card--centered">
          <BookOpen size={40} style={{ opacity: 0.35, marginBottom: '0.75rem' }} />
          <p className="text-secondary">
            Aún no tienes marcadores. En la lectura, toca un versículo y pulsa el icono de marcador arriba a la derecha.
          </p>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {rows.map((r) => (
            <li key={`${r.verse_id}-${r.created_at}`}>
              <button
                type="button"
                className="glass-card highlights-list-item"
                onClick={() => goToVerse(r)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '1rem 1.15rem',
                  cursor: 'pointer',
                  border: '1px solid var(--panel-border)',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  display: 'flex',
                  gap: '0.85rem',
                  alignItems: 'flex-start',
                }}
              >
                <Bookmark size={16} style={{ flexShrink: 0, marginTop: '0.2rem', color: '#fbbf24', opacity: 0.95 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="font-bold" style={{ fontSize: '0.95rem', marginBottom: '0.35rem', color: '#e2e8f0' }}>
                    {r.book_name} {r.chapter}:{r.verse}
                  </div>
                  <p className="text-secondary" style={{ fontSize: '0.88rem', lineHeight: 1.5, fontFamily: 'Georgia, serif' }}>
                    {(r.text || '').slice(0, 220)}
                    {(r.text || '').length > 220 ? '…' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="glass-button"
                  title="Quitar marcador"
                  disabled={removing === r.verse_id}
                  onClick={(e) => removeBookmark(r.verse_id, e)}
                  style={{ padding: '0.45rem', flexShrink: 0, color: '#fca5a5' }}
                >
                  <Trash2 size={16} />
                </button>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default BookmarksPage;
