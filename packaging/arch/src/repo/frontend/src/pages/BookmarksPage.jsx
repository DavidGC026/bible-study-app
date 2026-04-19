import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Loader2, BookOpen, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../config';

async function api(token, path, options = {}) {
  const headers = { Authorization: `Bearer ${token}`, ...options.headers };
  if (options.body != null && typeof options.body === 'string') {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (res.status === 204 || res.status === 205) return null;
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    if (!res.ok) throw new Error(res.statusText || `Error ${res.status}`);
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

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
      const data = await api(token, '/api/my-verse-bookmarks/all?limit=500');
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
      await api(token, '/api/my-verse-bookmarks', {
        method: 'PUT',
        body: JSON.stringify({ verse_id: verseId, saved: false }),
      });
      setRows((prev) => prev.filter((x) => x.verse_id !== verseId));
    } catch (e2) {
      setErr(e2.message);
    }
    setRemoving(null);
  };

  if (!token) {
    return (
      <div className="glass-card" style={{ padding: '2rem', textAlign: 'center' }}>
        <p className="text-secondary">Inicia sesión para ver tus marcadores.</p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '720px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
        <Bookmark size={28} color="var(--accent-color)" />
        <div>
          <h2 className="text-xl font-bold">Mis marcadores</h2>
          <p className="text-sm text-secondary">Versículos que guardaste desde la lectura (atajo en la cabecera del lector).</p>
        </div>
      </div>

      {err && (
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            background: 'rgba(239,68,68,0.1)',
            border: '1px solid rgba(239,68,68,0.3)',
            color: '#fca5a5',
            fontSize: '0.9rem',
          }}
        >
          {err}
        </div>
      )}

      {loading ? (
        <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Loader2 size={32} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
          <p style={{ marginTop: '1rem' }}>Cargando…</p>
          <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-card" style={{ padding: '2rem', textAlign: 'center' }}>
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
