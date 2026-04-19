import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import HeaderNavDropdown from './components/HeaderNavDropdown';
import SyncIndicator from './components/SyncIndicator';
import { initSync, stopSync } from './lib/syncEngine';
import { useMediaQuery } from './hooks/useMediaQuery';
import Dashboard from './pages/Dashboard';
import ProgressPage from './pages/ProgressPage';
import GroupsPage from './pages/GroupsPage';
import GroupDetailPage from './pages/GroupDetailPage';
import NotesPage from './pages/NotesPage';
import HighlightsPage from './pages/HighlightsPage';
import BookmarksPage from './pages/BookmarksPage';
import MusicPage from './pages/MusicPage';
import ComingSoon from './pages/ComingSoon';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import { LogOut, Loader2 } from 'lucide-react';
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

  useEffect(() => {
    if (!user) return undefined;
    initSync({ intervalMs: 30000 });
    return () => {
      stopSync();
    };
  }, [user]);

  if (loading) {
    return (
      <div className="ui-state-card ui-state-card--centered">
        <Loader2 size={36} color="var(--accent-color)" className="spin" />
        <p className="text-secondary">Cargando sesión...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <MusicPlayerProvider>
      <div className="app-container app-container--no-sidebar">
        <div className="app-shell app-shell-layout">
          {!hideAppHeader && (
            <header className="app-header">
              <HeaderNavDropdown />
              <h1 className="text-xl font-bold app-header__title">
                <span className="text-gradient">Estudio</span>Bíblico
              </h1>
              <div className="app-header__actions">
                <SyncIndicator compact={isNarrow} />
                <span className="text-secondary text-sm app-header__greet">
                  Hola, <strong style={{ color: '#fff' }}>{user.username}</strong>
                </span>
                <div className="app-header__avatar">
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
          {hideAppHeader && (
            <div className="app-music-mobile-bar">
              <HeaderNavDropdown />
              <span className="text-secondary text-sm app-music-mobile-bar__label">Música</span>
              <SyncIndicator compact />
              <button
                type="button"
                className="glass-button app-header__logout app-music-mobile-bar__logout"
                onClick={logout}
                style={{ padding: '0.4rem 0.7rem', fontSize: '0.8rem' }}
                aria-label="Salir"
                title="Salir"
              >
                <LogOut size={16} />
              </button>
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
              <Route
                path="/calendar"
                element={
                  <ComingSoon
                    title="Calendario en construcción"
                    description="Estamos preparando una experiencia de calendario enfocada en planificación de estudio y seguimiento semanal."
                  />
                }
              />
              <Route
                path="/settings"
                element={
                  <ComingSoon
                    title="Configuración en construcción"
                    description="Pronto podrás personalizar tema, preferencias de lectura y ajustes de tu cuenta desde esta sección."
                  />
                }
              />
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
