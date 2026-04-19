import React, {
  createContext, useContext, useRef, useEffect, useState, useCallback,
} from 'react';
import { Play, Pause, SkipForward, Music2, X, Shuffle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { streamUrl, coverArtUrl } from '../lib/subsonic';
import { getPlayableUrl } from '../lib/musicCache';
import { getNavidromeSession } from '../lib/navidromeStorage';

const MusicPlayerContext = createContext(null);

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function useMusicPlayer() {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) throw new Error('useMusicPlayer debe usarse dentro de MusicPlayerProvider');
  return ctx;
}

export function MusicPlayerProvider({ children }) {
  const audioRef = useRef(null);
  const queueRef = useRef([]);
  const indexRef = useRef(0);
  const blobSrcRef = useRef(null);
  /** Orden original de la cola (p. ej. álbum) para poder volver a orden secuencial al desactivar aleatorio. */
  const originalQueueRef = useRef([]);

  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [session, setSession] = useState(null);
  const [shuffleMode, setShuffleMode] = useState(false);

  const currentTrack = queue[currentIndex] ?? null;
  const isBarVisible = queue.length > 0 && session?.baseUrl && session?.creds;

  const syncRefs = () => {
    queueRef.current = queue;
    indexRef.current = currentIndex;
  };
  syncRefs();

  const resolveSession = useCallback(() => {
    const s = getNavidromeSession();
    setSession(s);
    return s;
  }, []);

  const playTracks = useCallback((tracks, startIndex = 0, opts = {}) => {
    const useShuffle = opts.shuffle === true;
    let list = Array.isArray(tracks) ? tracks.filter((t) => t?.id) : [];
    if (!list.length) return;
    const s = getNavidromeSession();
    if (!s) return;
    setSession(s);
    originalQueueRef.current = [...list];
    if (opts.shuffle !== undefined) {
      setShuffleMode(!!opts.shuffle);
    } else if (list.length === 1) {
      setShuffleMode(false);
    }
    let idx = Math.min(Math.max(0, startIndex), list.length - 1);
    if (useShuffle && list.length > 1) {
      list = shuffleArray(list);
      idx = 0;
    }
    setQueue(list);
    setCurrentIndex(idx);
    setIsPlaying(true);
  }, []);

  const playTrack = useCallback((song) => {
    if (!song?.id) return;
    playTracks([song], 0);
  }, [playTracks]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const resume = useCallback(() => {
    audioRef.current?.play().catch(() => setIsPlaying(false));
  }, []);

  const togglePlay = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) resume();
    else pause();
  }, [pause, resume]);

  const nextTrack = useCallback(() => {
    setCurrentIndex((i) => {
      if (i + 1 < queueRef.current.length) return i + 1;
      return i;
    });
  }, []);

  const stopAndClear = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.src = '';
    }
    if (blobSrcRef.current) {
      URL.revokeObjectURL(blobSrcRef.current);
      blobSrcRef.current = null;
    }
    originalQueueRef.current = [];
    setQueue([]);
    setCurrentIndex(0);
    setIsPlaying(false);
    setShuffleMode(false);
  }, []);

  /**
   * Con 2+ temas en cola: baraja manteniendo el que suena (o restaura orden de álbum/lista).
   * Con 0–1 temas: solo cambia el modo (preferencia para el próximo «Reproducir todo»).
   */
  const toggleShuffleMode = useCallback(() => {
    const q = queueRef.current;
    const i = indexRef.current;
    setShuffleMode((prev) => {
      const next = !prev;
      if (q.length <= 1) return next;

      if (next) {
        const curId = q[i]?.id;
        const shuffled = shuffleArray([...q]);
        const ni = shuffled.findIndex((t) => t.id === curId);
        setQueue(shuffled);
        setCurrentIndex(ni >= 0 ? ni : 0);
      } else {
        const orig = originalQueueRef.current;
        if (orig?.length) {
          const curId = q[i]?.id;
          const ni = orig.findIndex((t) => t.id === curId);
          setQueue([...orig]);
          setCurrentIndex(ni >= 0 ? ni : 0);
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      const i = indexRef.current;
      const q = queueRef.current;
      if (i + 1 < q.length) {
        setCurrentIndex(i + 1);
      } else {
        setIsPlaying(false);
      }
    };
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onEnded);
    return () => {
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onEnded);
    };
  }, []);

  useEffect(() => {
    if (!currentTrack?.id || !session?.baseUrl || !session?.creds) return;
    const a = audioRef.current;
    if (!a) return;
    const netUrl = streamUrl(session.baseUrl, currentTrack.id, session.creds);
    let cancelled = false;

    (async () => {
      if (blobSrcRef.current) {
        URL.revokeObjectURL(blobSrcRef.current);
        blobSrcRef.current = null;
      }
      const { href, isBlob } = await getPlayableUrl(netUrl);
      if (cancelled) {
        if (isBlob) URL.revokeObjectURL(href);
        return;
      }
      if (isBlob) blobSrcRef.current = href;
      a.src = href;
      const p = a.play();
      if (p) p.catch(() => setIsPlaying(false));
    })();

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, session?.baseUrl, session?.creds]);

  const value = {
    currentTrack,
    queue,
    currentIndex,
    isPlaying,
    isBarVisible,
    playTrack,
    playTracks,
    pause,
    resume,
    togglePlay,
    nextTrack,
    stopAndClear,
    resolveSession,
    shuffleMode,
    setShuffleMode,
    toggleShuffleMode,
  };

  return (
    <MusicPlayerContext.Provider value={value}>
      <audio ref={audioRef} preload="metadata" style={{ display: 'none' }} />
      {children}
      <GlobalMusicBar />
    </MusicPlayerContext.Provider>
  );
}

function GlobalMusicBar() {
  const {
    isBarVisible, currentTrack, isPlaying, togglePlay, nextTrack, stopAndClear, queue, currentIndex,
    shuffleMode, toggleShuffleMode,
  } = useMusicPlayer();

  if (!isBarVisible) return null;

  const session = getNavidromeSession();
  const coverSrc = session && currentTrack?.coverArt
    ? coverArtUrl(session.baseUrl, currentTrack.coverArt, session.creds, 96)
    : null;

  return (
    <div
      className="global-music-bar"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 'var(--nav-width)',
        right: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        boxShadow: '0 -8px 32px rgba(0,0,0,0.4)',
      }}
    >
      {coverSrc ? (
        <img className="global-music-bar__art" src={coverSrc} alt="" aria-hidden />
      ) : (
        <div className="global-music-bar__art global-music-bar__art--placeholder" aria-hidden>
          <Music2 size={22} color="#a5b4fc" />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {currentTrack?.title || '—'}
        </div>
        <div className="text-secondary" style={{ fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {currentTrack?.artist || '—'}
          {queue.length > 1 && (
            <span style={{ marginLeft: '0.5rem', opacity: 0.85 }}>
              ({currentIndex + 1}/{queue.length})
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        className="glass-button"
        onClick={toggleShuffleMode}
        style={{
          padding: '0.5rem',
          color: shuffleMode ? '#a5b4fc' : 'var(--text-secondary)',
          borderColor: shuffleMode ? 'rgba(129,140,248,0.45)' : undefined,
        }}
        title={queue.length <= 1
          ? (shuffleMode ? 'Próximas listas en aleatorio' : 'Próximas listas en orden')
          : (shuffleMode ? 'Volver al orden del álbum/lista' : 'Barajar el orden de la cola')}
      >
        <Shuffle size={18} />
      </button>
      <button
        type="button"
        className="glass-button primary global-music-bar__play"
        onClick={togglePlay}
        title={isPlaying ? 'Pausar' : 'Reproducir'}
      >
        {isPlaying ? <Pause size={20} /> : <Play size={20} style={{ marginLeft: 2 }} />}
      </button>
      {queue.length > 1 && (
        <button
          type="button"
          className="glass-button"
          onClick={nextTrack}
          style={{ padding: '0.5rem' }}
          title="Siguiente"
        >
          <SkipForward size={18} />
        </button>
      )}
      <Link to="/music" className="glass-button" style={{ fontSize: '0.78rem', padding: '0.45rem 0.75rem', textDecoration: 'none', color: 'inherit' }}>
        Música
      </Link>
      <button
        type="button"
        className="glass-button"
        onClick={stopAndClear}
        style={{ padding: '0.45rem', color: 'var(--text-secondary)' }}
        title="Detener y cerrar reproductor"
      >
        <X size={18} />
      </button>
    </div>
  );
}
