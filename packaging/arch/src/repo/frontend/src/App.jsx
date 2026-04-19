import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import HeaderNavDropdown from './components/HeaderNavDropdown';
import { useMediaQuery } from './hooks/useMediaQuery';
import Dashboard from './pages/Dashboard';
import ProgressPage from './pages/ProgressPage';
import GroupsPage from './pages/GroupsPage';
import GroupDetailPage from './pages/GroupDetailPage';
import NotesPage from './pages/NotesPage';
import HighlightsPage from './pages/HighlightsPage';
import BookmarksPage from './pages/BookmarksPage';
import MusicPage from './pages/MusicPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import { LogOut, Loader2, Menu } from 'lucide-react';
import { MusicPlayerProvider, useMusicPlayer } from './context/MusicPlayerContext';

function MainScroll({ children, isNarrow }) {
  const location = useLocation();
  const { isBarVisible } = useMusicPlayer();
  const isMusic = location.pathname === '/music';
  let paddingBottom = '2rem';
  if (isMusic) {
    paddingBottom = isBarVisible ? '4.75rem' : '0';
  } else if (isBarVisible) {
    paddingBottom = '5.75rem';
  }
  const padX = isNarrow ? '1rem' : '2rem';
  const padY = isNarrow ? '1rem' : '2rem';
  /** Solo el dashboard (/) usa columna fija + overflow interno; el resto necesita scroll en el main. */
  const mainFill = !isMusic && !isNarrow && location.pathname === '/';

  return (
    <main
      className={`app-main-scroll${isMusic ? ' app-main-scroll--music' : ''}${mainFill ? ' app-main-scroll--fill' : ''}`}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: isMusic ? 'hidden' : mainFill ? 'hidden' : 'auto',
        display: isMusic || mainFill ? 'flex' : 'block',
        flexDirection: 'column',
        paddingTop: isMusic ? 0 : padY,
        paddingLeft: isMusic ? 0 : padX,
        paddingRight: isMusic ? 0 : padX,
        paddingBottom,
      }}
    >
      {children}
    </main>
  );
}

function ProtectedLayout() {
  const { user, logout, loading } = useAuth();
  const location = useLocation();
  const hideAppHeader = location.pathname === '/music';
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  /** Escritorio: barra lateral completa, solo iconos, u oculta (máximo ancho útil). */
  const [desktopSidebarMode, setDesktopSidebarMode] = useState('expanded');

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (isNarrow) setDesktopSidebarMode('expanded');
  }, [isNarrow]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  useEffect(() => {
    if (mobileNavOpen) document.body.classList.add('app-nav-open');
    else document.body.classList.remove('app-nav-open');
    return () => document.body.classList.remove('app-nav-open');
  }, [mobileNavOpen]);

  if (loading) {
    return (
      <div style={{
        height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg-color)', flexDirection: 'column', gap: '1rem'
      }}>
        <Loader2 size={36} color="var(--accent-color)" style={{ animation: 'spin 1s linear infinite' }} />
        <p className="text-secondary">Cargando sesión...</p>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const desktopSidebarHidden = !isNarrow && desktopSidebarMode === 'hidden';
  const desktopSidebarCollapsed = !isNarrow && desktopSidebarMode === 'collapsed';

  const sidebarMenuTitle = isNarrow
    ? 'Abrir menú de navegación'
    : desktopSidebarMode === 'expanded'
      ? 'Colapsar menú (solo iconos)'
      : desktopSidebarMode === 'collapsed'
        ? 'Ocultar barra lateral (más espacio)'
        : 'Mostrar barra lateral';

  return (
    <MusicPlayerProvider>
      <div className="app-container">
        <Sidebar
          mobileOpen={isNarrow && mobileNavOpen}
          collapsed={desktopSidebarCollapsed}
          desktopHidden={desktopSidebarHidden}
          isNarrow={isNarrow}
          desktopMode={desktopSidebarMode}
          onToggleDesktop={() => {
            setDesktopSidebarMode((m) => {
              if (m === 'expanded') return 'collapsed';
              if (m === 'collapsed') return 'hidden';
              return 'expanded';
            });
          }}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <div className="app-shell" style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {!hideAppHeader && (
            <header className="app-header">
              <button
                type="button"
                className="app-menu-btn glass-button"
                aria-label={sidebarMenuTitle}
                title={sidebarMenuTitle}
                onClick={() => {
                  if (isNarrow) setMobileNavOpen(true);
                  else {
                    setDesktopSidebarMode((m) => {
                      if (m === 'expanded') return 'collapsed';
                      if (m === 'collapsed') return 'hidden';
                      return 'expanded';
                    });
                  }
                }}
              >
                <Menu size={22} />
              </button>
              <HeaderNavDropdown onNavigate={() => setMobileNavOpen(false)} />
              <h1 className="text-xl font-bold app-header__title">
                <span className="text-gradient">Estudio</span>Bíblico
              </h1>
              <div className="app-header__actions">
                <span className="text-secondary text-sm app-header__greet">
                  Hola, <strong style={{ color: '#fff' }}>{user.username}</strong>
                </span>
                <div
                  className="app-header__avatar"
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    background: 'var(--gradient-gold)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                    fontWeight: 'bold',
                    fontSize: '0.9rem',
                  }}
                >
                  {user.username.substring(0, 2).toUpperCase()}
                </div>
                <button
                  type="button"
                  className="glass-button app-header__logout"
                  onClick={logout}
                  style={{ padding: '0.5rem 0.8rem', fontSize: '0.85rem' }}
                >
                  <LogOut size={16} />
                  <span className="app-header__logout-text">Salir</span>
                </button>
              </div>
            </header>
          )}
          {hideAppHeader && isNarrow && (
            <div className="app-music-mobile-bar">
              <button
                type="button"
                className="app-menu-btn glass-button"
                aria-label="Abrir menú de navegación"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu size={22} />
              </button>
              <span className="text-secondary text-sm">Música</span>
            </div>
          )}
          <MainScroll isNarrow={isNarrow}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/groups" element={<GroupsPage />} />
              <Route path="/groups/:groupId" element={<GroupDetailPage />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/highlights" element={<HighlightsPage />} />
              <Route path="/bookmarks" element={<BookmarksPage />} />
              <Route path="/progress" element={<ProgressPage />} />
              <Route path="/music" element={<MusicPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </MainScroll>
        </div>
      </div>
    </MusicPlayerProvider>
  );
}

function App() {
  return (
    <Router>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/*" element={<ProtectedLayout />} />
        </Routes>
      </AuthProvider>
    </Router>
  );
}

export default App;
