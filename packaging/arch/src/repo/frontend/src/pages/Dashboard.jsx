import React, { useState, useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import BibleReader from '../components/BibleReader';
import NotesPanel from '../components/NotesPanel';
import { Search, X, BookOpen, MessageSquare } from 'lucide-react';
import { API_BASE } from '../config';
import { useMediaQuery } from '../hooks/useMediaQuery';

function Dashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const isMobileDashboard = useMediaQuery('(max-width: 639px)');
  const [mobilePane, setMobilePane] = useState('bible');
  const [selectedVerse, setSelectedVerse] = useState(null);
  const [readerNavigation, setReaderNavigation] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setShowResults(true);
    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(searchQuery)}`);
      const data = await res.json();
      setSearchResults(data || []);
    } catch (err) {
      console.error('Error en búsqueda:', err);
    }
    setSearching(false);
  };

  const clearSearch = () => {
    setSearchQuery('');
    setSearchResults([]);
    setShowResults(false);
  };

  const goToSearchResult = (r) => {
    setReaderNavigation({
      bookId: r.book_id,
      chapter: r.chapter,
      verse: r.verse,
      nonce: Date.now(),
    });
    setShowResults(false);
  };

  const clearReaderNavigation = useCallback(() => {
    setReaderNavigation(null);
  }, []);

  useEffect(() => {
    const ov = location.state?.openVerse;
    if (ov && typeof ov.bookId === 'number' && typeof ov.chapter === 'number' && typeof ov.verse === 'number') {
      setReaderNavigation({
        bookId: ov.bookId,
        chapter: ov.chapter,
        verse: ov.verse,
        nonce: Date.now(),
      });
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, location.pathname, navigate]);

  return (
    <div className="dashboard-page">
      {/* Top Banner / Search */}
      <div className="glass-card dashboard-top-banner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem 2rem' }}>
        <div className="dashboard-top-banner__titles">
          <h2 className="text-lg font-bold dashboard-top-banner__heading">
            Lectura Bíblica: <span className="text-gradient">Reina-Valera 1960</span>
          </h2>
          <p className="text-sm text-secondary dashboard-top-banner__subtitle">
            {selectedVerse
              ? `${selectedVerse.book} ${selectedVerse.chapter}:${selectedVerse.verse}`
              : 'Selecciona un versículo para anotar'}
          </p>
        </div>

        <form onSubmit={handleSearch} className="dashboard-search-form" style={{ position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
          <input
            type="text"
            placeholder="Buscar en toda la Biblia..."
            className="glass-input"
            style={{ paddingLeft: '2.5rem', paddingRight: searchQuery ? '2.5rem' : '1rem' }}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={clearSearch}
              style={{
                position: 'absolute', right: '0.8rem', top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer'
              }}
            >
              <X size={16} />
            </button>
          )}
        </form>
      </div>

      <div className="dashboard-scroll">
      {/* Resultados de búsqueda */}
      {showResults && (
        <div className="glass-card dashboard-search-results" style={{ maxHeight: '300px', overflowY: 'auto', padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 className="font-bold">
              Resultados: <span className="text-secondary text-sm">{searchResults.length} encontrados</span>
            </h3>
            <button className="glass-button" onClick={clearSearch} style={{ padding: '0.3rem 0.8rem', fontSize: '0.8rem' }}>
              Cerrar
            </button>
          </div>
          {searching ? (
            <p className="text-secondary">Buscando...</p>
          ) : searchResults.length === 0 ? (
            <p className="text-secondary">No se encontraron resultados para "{searchQuery}"</p>
          ) : (
            searchResults.map((r, i) => (
              <div
                key={`${r.book_id}-${r.chapter}-${r.verse}-${i}`}
                role="button"
                tabIndex={0}
                onClick={() => goToSearchResult(r)}
                onKeyDown={(e) => e.key === 'Enter' && goToSearchResult(r)}
                style={{
                  padding: '0.8rem 1rem',
                  borderBottom: '1px solid var(--panel-border)',
                  cursor: 'pointer',
                  transition: 'background 0.2s',
                }}
                onMouseOver={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)'; }}
                onMouseOut={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <span style={{ color: 'var(--accent-color)', fontWeight: 'bold', marginRight: '0.5rem' }}>
                  {r.book_name} {r.chapter}:{r.verse}
                </span>
                <span className="text-secondary">{r.text.substring(0, 150)}{r.text.length > 150 ? '...' : ''}</span>
              </div>
            ))
          )}
        </div>
      )}

      {isMobileDashboard && (
        <div
          className="dashboard-mobile-tabs"
          role="tablist"
          aria-label="Cambiar entre Biblia y notas"
          style={{
            display: 'flex',
            gap: '0.35rem',
            padding: '0 0.15rem',
            marginBottom: '0.35rem',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'bible'}
            className={`glass-button${mobilePane === 'bible' ? ' primary' : ''}`}
            style={{
              flex: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.65rem',
              fontSize: '0.88rem',
              fontWeight: mobilePane === 'bible' ? 600 : 500,
            }}
            onClick={() => setMobilePane('bible')}
          >
            <BookOpen size={17} />
            Biblia
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'notes'}
            className={`glass-button${mobilePane === 'notes' ? ' primary' : ''}`}
            style={{
              flex: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.65rem',
              fontSize: '0.88rem',
              fontWeight: mobilePane === 'notes' ? 600 : 500,
            }}
            onClick={() => setMobilePane('notes')}
          >
            <MessageSquare size={17} />
            Notas
          </button>
        </div>
      )}

      {/* Main Content Split */}
      <div className="dashboard-split">
        <div
          className={
            `dashboard-split-pane${
              isMobileDashboard
                ? mobilePane === 'bible'
                  ? ' dashboard-split-pane--mobile-active'
                  : ' dashboard-split-pane--mobile-hidden'
                : ''
            }`
          }
        >
          <BibleReader
            onVerseSelect={setSelectedVerse}
            navigationTarget={readerNavigation}
            onNavigationConsumed={clearReaderNavigation}
          />
        </div>
        <div
          className={
            `dashboard-split-pane${
              isMobileDashboard
                ? mobilePane === 'notes'
                  ? ' dashboard-split-pane--mobile-active'
                  : ' dashboard-split-pane--mobile-hidden'
                : ''
            }`
          }
        >
          <NotesPanel selectedVerse={selectedVerse} />
        </div>
      </div>
      </div>

    </div>
  );
}

export default Dashboard;
