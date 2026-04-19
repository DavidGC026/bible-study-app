import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Music2, Loader2, Disc3, Play, Pause, Search, KeyRound, Server, LogIn,
  ListMusic, HardDrive, Trash2, ChevronLeft, Users, PlusCircle, Shuffle, ListPlus,
} from 'lucide-react';
import {
  normalizeBaseUrl,
  subsonicJson,
  coverArtUrl,
  asList,
  createPlaylist,
  updatePlaylistAddSongs,
  updatePlaylistRemoveSongAtIndex,
  getRandomSongs,
} from '../lib/subsonic';
import {
  cacheTracksSequentially,
  removeTracksFromCache,
  countCachedInList,
} from '../lib/musicCache';
import { NAV_LS } from '../lib/navidromeStorage';
import { useMusicPlayer } from '../context/MusicPlayerContext';

const DEFAULT_BASE = 'https://usuario2.dvguzman.com';

function MusicPage() {
  const {
    playTrack, playTracks, currentTrack, isPlaying, shuffleMode, toggleShuffleMode, queue,
  } = useMusicPlayer();

  const [baseUrl, setBaseUrl] = useState(() => localStorage.getItem(NAV_LS.base) || DEFAULT_BASE);
  const [user, setUser] = useState(() => localStorage.getItem(NAV_LS.user) || '');
  const [password, setPassword] = useState(() => localStorage.getItem(NAV_LS.pass) || '');
  const [saving, setSaving] = useState(false);
  const [testErr, setTestErr] = useState('');
  const [connected, setConnected] = useState(false);
  /** Tras conectar, el formulario Navidrome se oculta hasta "Cambiar cuenta". */
  const [showConnectionForm, setShowConnectionForm] = useState(true);
  const [searchScope, setSearchScope] = useState('all');
  const [artistBrowse, setArtistBrowse] = useState(null);
  const [artistBrowseLoading, setArtistBrowseLoading] = useState(false);
  const [createPlOpen, setCreatePlOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [createPlBusy, setCreatePlBusy] = useState(false);
  const [createPlWithQueue, setCreatePlWithQueue] = useState(false);

  const [addToPlOpen, setAddToPlOpen] = useState(false);
  const [addToPlSongIds, setAddToPlSongIds] = useState([]);
  const [addToPlLabel, setAddToPlLabel] = useState('');
  const [addToPlSelectedId, setAddToPlSelectedId] = useState('');
  const [addToPlBusy, setAddToPlBusy] = useState(false);
  const [addToPlCollecting, setAddToPlCollecting] = useState(false);
  const [randomLoading, setRandomLoading] = useState(false);

  const [albums, setAlbums] = useState([]);
  const [albumOffset, setAlbumOffset] = useState(0);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [hasMoreAlbums, setHasMoreAlbums] = useState(true);

  const [playlists, setPlaylists] = useState([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [playlistTracks, setPlaylistTracks] = useState([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistMutating, setPlaylistMutating] = useState(false);
  /** Evita que el mismo clic que abre un álbum/playlist dispare play en la 1.ª fila (layout que aparece debajo). */
  const detailTrackClickGuardUntilRef = useRef(0);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [cacheProgress, setCacheProgress] = useState('');
  const [cacheStats, setCacheStats] = useState({ cached: 0, total: 0 });

  const [searchQ, setSearchQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState(null);

  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [albumDetailLoading, setAlbumDetailLoading] = useState(false);

  const creds = { user: user.trim(), password };

  const fetchAlbumsPage = useCallback(async (offset = 0, append = false) => {
    const b = normalizeBaseUrl(baseUrl);
    if (!b) return;
    const c = { user: user.trim(), password };
    setAlbumsLoading(true);
    try {
      const sr = await subsonicJson(
        b,
        'getAlbumList2',
        { type: 'alphabeticalByName', size: 40, offset },
        c,
      );
      const list = asList(sr.albumList2?.album);
      setHasMoreAlbums(list.length === 40);
      setAlbumOffset(offset + list.length);
      setAlbums((prev) => (append ? [...prev, ...list] : list));
    } catch (err) {
      setTestErr(err.message);
    }
    setAlbumsLoading(false);
  }, [baseUrl, user, password]);

  const loadPlaylists = useCallback(async () => {
    const b = normalizeBaseUrl(baseUrl);
    if (!b) return;
    setPlaylistsLoading(true);
    try {
      const sr = await subsonicJson(b, 'getPlaylists', {}, creds);
      setPlaylists(asList(sr.playlists?.playlist));
    } catch (err) {
      setTestErr(err.message);
    }
    setPlaylistsLoading(false);
  }, [baseUrl, user, password]);

  const openPlaylist = async (pl) => {
    const b = normalizeBaseUrl(baseUrl);
    setSelectedPlaylist(pl);
    setSelectedAlbum(null);
    setArtistBrowse(null);
    setPlaylistTracks([]);
    setPlaylistLoading(true);
    try {
      const sr = await subsonicJson(b, 'getPlaylist', { id: pl.id }, creds);
      const p = sr.playlist;
      setPlaylistTracks(asList(p?.entry));
      detailTrackClickGuardUntilRef.current = Date.now() + 450;
    } catch (err) {
      setTestErr(err.message);
    }
    setPlaylistLoading(false);
  };

  const removeSongFromPlaylist = async (index) => {
    if (!selectedPlaylist || playlistMutating) return;
    if (!window.confirm('¿Quitar esta canción de la playlist?')) return;
    const b = normalizeBaseUrl(baseUrl);
    setPlaylistMutating(true);
    setTestErr('');
    try {
      await updatePlaylistRemoveSongAtIndex(b, creds, selectedPlaylist.id, index);
      await loadPlaylists();
      await openPlaylist(selectedPlaylist);
    } catch (err) {
      setTestErr(err.message || 'No se pudo quitar la canción (¿eres el dueño de la lista?).');
    }
    setPlaylistMutating(false);
  };

  const persistAndConnect = async (e) => {
    e?.preventDefault();
    setTestErr('');
    setSaving(true);
    const b = normalizeBaseUrl(baseUrl);
    if (!b || !user.trim()) {
      setTestErr('Indica URL del servidor y usuario.');
      setSaving(false);
      return;
    }
    try {
      await subsonicJson(b, 'ping', {}, creds);
      localStorage.setItem(NAV_LS.base, b);
      localStorage.setItem(NAV_LS.user, user.trim());
      localStorage.setItem(NAV_LS.pass, password);
      setBaseUrl(b);
      setConnected(true);
      setShowConnectionForm(false);
      setAlbumOffset(0);
      setAlbums([]);
      setHasMoreAlbums(true);
      setSelectedAlbum(null);
      setSelectedPlaylist(null);
      setSearchResults(null);
      setArtistBrowse(null);
      await fetchAlbumsPage(0, false);
      await loadPlaylists();
    } catch (err) {
      setTestErr(err.message || 'No se pudo conectar. Revisa URL, usuario y contraseña. Si el navegador bloquea la petición, configura CORS en Navidrome para este sitio.');
      setConnected(false);
    }
    setSaving(false);
  };

  const openArtist = async (ar) => {
    const b = normalizeBaseUrl(baseUrl);
    setArtistBrowseLoading(true);
    setArtistBrowse(null);
    setSelectedAlbum(null);
    setSelectedPlaylist(null);
    setSearchResults(null);
    try {
      const sr = await subsonicJson(b, 'getArtist', { id: ar.id }, creds);
      const a = sr.artist;
      setArtistBrowse({
        id: a.id,
        name: a.name,
        albums: asList(a.album),
      });
    } catch (err) {
      setTestErr(err.message);
    }
    setArtistBrowseLoading(false);
  };

  const openAlbum = async (album) => {
    const b = normalizeBaseUrl(baseUrl);
    setSelectedAlbum(album);
    setSelectedPlaylist(null);
    setArtistBrowse(null);
    setTracks([]);
    setAlbumDetailLoading(true);
    try {
      const sr = await subsonicJson(b, 'getAlbum', { id: album.id }, creds);
      const al = sr.album;
      setTracks(asList(al?.song));
      detailTrackClickGuardUntilRef.current = Date.now() + 450;
    } catch (err) {
      setTestErr(err.message);
    }
    setAlbumDetailLoading(false);
  };

  const tryPlayTrackFromDetail = (song) => {
    if (Date.now() < detailTrackClickGuardUntilRef.current) return;
    playTrack(song);
  };

  const runSearch = async (e) => {
    e.preventDefault();
    const q = searchQ.trim();
    if (!q || !connected) return;
    const b = normalizeBaseUrl(baseUrl);
    setSearching(true);
    setTestErr('');
    setArtistBrowse(null);
    try {
      const params = searchScope === 'artists'
        ? { query: q, artistCount: 40, albumCount: 0, songCount: 0 }
        : { query: q, artistCount: 15, albumCount: 20, songCount: 35 };
      const sr = await subsonicJson(b, 'search3', params, creds);
      const res = sr.searchResult3 || {};
      setSearchResults({
        artists: asList(res.artist),
        albums: asList(res.album),
        songs: asList(res.song),
      });
      setSelectedAlbum(null);
      setSelectedPlaylist(null);
    } catch (err) {
      setTestErr(err.message);
    }
    setSearching(false);
  };

  const submitCreatePlaylist = async (e) => {
    e?.preventDefault();
    const name = newPlName.trim();
    if (!name || !connected) return;
    const b = normalizeBaseUrl(baseUrl);
    setCreatePlBusy(true);
    setTestErr('');
    try {
      const ids = createPlWithQueue ? queue.map((t) => t.id).filter(Boolean) : [];
      await createPlaylist(b, creds, name, ids);
      setCreatePlOpen(false);
      setNewPlName('');
      await loadPlaylists();
    } catch (err) {
      setTestErr(err.message || 'No se pudo crear la playlist.');
    }
    setCreatePlBusy(false);
  };

  const openAddToPlaylistModal = (songIds, label) => {
    const uniq = [...new Set(songIds.map(String).filter(Boolean))];
    if (!uniq.length) {
      setTestErr('No hay canciones para añadir.');
      return;
    }
    setTestErr('');
    setAddToPlSongIds(uniq);
    setAddToPlLabel(label);
    const firstId = playlists[0]?.id;
    setAddToPlSelectedId(firstId != null ? String(firstId) : '');
    setAddToPlOpen(true);
  };

  const submitAddToPlaylist = async () => {
    if (!addToPlSelectedId || !addToPlSongIds.length) return;
    const b = normalizeBaseUrl(baseUrl);
    setAddToPlBusy(true);
    setTestErr('');
    try {
      await updatePlaylistAddSongs(b, creds, addToPlSelectedId, addToPlSongIds);
      const targetId = addToPlSelectedId;
      setAddToPlOpen(false);
      setAddToPlSongIds([]);
      setAddToPlLabel('');
      await loadPlaylists();
      if (selectedPlaylist?.id === targetId) {
        await openPlaylist(selectedPlaylist);
      }
    } catch (err) {
      setTestErr(err.message || 'No se pudo actualizar la playlist.');
    }
    setAddToPlBusy(false);
  };

  const addAlbumFromSearchToPlaylist = async (album) => {
    const b = normalizeBaseUrl(baseUrl);
    setAddToPlCollecting(true);
    setTestErr('');
    try {
      const sr = await subsonicJson(b, 'getAlbum', { id: album.id }, creds);
      const ids = asList(sr.album?.song).map((s) => s.id).filter(Boolean);
      if (!ids.length) throw new Error('El álbum no tiene pistas.');
      openAddToPlaylistModal(ids, `${album.name} · ${album.artist || ''} (${ids.length} canciones)`);
    } catch (err) {
      setTestErr(err.message);
    }
    setAddToPlCollecting(false);
  };

  const addArtistDiscographyToPlaylist = async () => {
    if (!artistBrowse?.albums?.length) return;
    const b = normalizeBaseUrl(baseUrl);
    setAddToPlCollecting(true);
    setTestErr('');
    try {
      const ids = [];
      for (const al of artistBrowse.albums) {
        const sr = await subsonicJson(b, 'getAlbum', { id: al.id }, creds);
        asList(sr.album?.song).forEach((s) => {
          if (s?.id) ids.push(s.id);
        });
      }
      if (!ids.length) throw new Error('No se encontraron canciones.');
      openAddToPlaylistModal(ids, `Discografía de ${artistBrowse.name} (${ids.length} canciones)`);
    } catch (err) {
      setTestErr(err.message);
    }
    setAddToPlCollecting(false);
  };

  const playRandomLibrary = async () => {
    const b = normalizeBaseUrl(baseUrl);
    if (!b || !connected) return;
    setRandomLoading(true);
    setTestErr('');
    try {
      const songs = await getRandomSongs(b, creds, 200);
      if (!songs.length) throw new Error('No se encontraron canciones aleatorias.');
      playTracks(songs, 0, { shuffle: false });
    } catch (err) {
      setTestErr(err.message);
    }
    setRandomLoading(false);
  };

  const refreshCacheStats = useCallback(async (list) => {
    const b = normalizeBaseUrl(baseUrl);
    if (!b || !list?.length) {
      setCacheStats({ cached: 0, total: 0 });
      return;
    }
    try {
      const s = await countCachedInList(list, b, creds);
      setCacheStats(s);
    } catch {
      setCacheStats({ cached: 0, total: list.length });
    }
  }, [baseUrl, user, password]);

  const handleSaveToCache = async (list) => {
    if (!list?.length) return;
    const b = normalizeBaseUrl(baseUrl);
    setTestErr('');
    setCacheBusy(true);
    setCacheProgress('');
    try {
      await cacheTracksSequentially(list, b, creds, (cur, tot) => setCacheProgress(`${cur}/${tot}`));
      await refreshCacheStats(list);
    } catch (err) {
      setTestErr(err.message || 'No se pudo guardar en caché (¿CORS?).');
    }
    setCacheBusy(false);
    setCacheProgress('');
  };

  const handleClearCache = async (list) => {
    if (!list?.length) return;
    const b = normalizeBaseUrl(baseUrl);
    setCacheBusy(true);
    setTestErr('');
    try {
      await removeTracksFromCache(list, b, creds);
      await refreshCacheStats(list);
    } catch (err) {
      setTestErr(err.message || 'Error al limpiar caché.');
    }
    setCacheBusy(false);
  };

  const isCurrent = (song) => song?.id && currentTrack?.id === song.id;

  const activeTrackList = selectedPlaylist ? playlistTracks : selectedAlbum ? tracks : [];

  useEffect(() => {
    if (!connected || !activeTrackList.length) {
      setCacheStats({ cached: 0, total: 0 });
      return;
    }
    let cancelled = false;
    refreshCacheStats(activeTrackList).then(() => {
      if (cancelled) return;
    });
    return () => { cancelled = true; };
  }, [connected, selectedPlaylist?.id, selectedAlbum?.id, playlistTracks, tracks, refreshCacheStats]);

  useEffect(() => {
    const b = localStorage.getItem(NAV_LS.base);
    const u = localStorage.getItem(NAV_LS.user);
    const p = localStorage.getItem(NAV_LS.pass);
    if (!b || !u || !p) return;
    const nb = normalizeBaseUrl(b);
    const c = { user: u, password: p };
    subsonicJson(nb, 'ping', {}, c)
      .then(async () => {
        setConnected(true);
        setShowConnectionForm(false);
        setAlbumOffset(0);
        setAlbums([]);
        setHasMoreAlbums(true);
        setAlbumsLoading(true);
        try {
          const sr = await subsonicJson(nb, 'getAlbumList2', { type: 'alphabeticalByName', size: 40, offset: 0 }, c);
          const list = asList(sr.albumList2?.album);
          setHasMoreAlbums(list.length === 40);
          setAlbumOffset(list.length);
          setAlbums(list);
          const spr = await subsonicJson(nb, 'getPlaylists', {}, c);
          setPlaylists(asList(spr.playlists?.playlist));
        } catch {
          /* vacío */
        }
        setAlbumsLoading(false);
      })
      .catch(() => {});
  }, []);

  const detailCoverId = selectedAlbum?.coverArt
    || selectedPlaylist?.coverArt
    || (selectedPlaylist && playlistTracks[0]?.coverArt)
    || null;
  const detailCoverSrc = connected && detailCoverId
    ? coverArtUrl(normalizeBaseUrl(baseUrl), detailCoverId, creds, 300)
    : null;

  return (
    <div
      className="music-app"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        width: '100%',
        flex: 1,
        padding: '0.85rem 1.15rem 0',
        gap: '0.75rem',
        boxSizing: 'border-box',
      }}
    >
      <header className="music-hero">
        <div className="music-hero__brand">
          <div className="music-hero__icon">
            <Music2 size={26} color="#a5b4fc" strokeWidth={2} />
          </div>
          <div>
            <h1 className="music-hero__title">Música</h1>
            <p className="music-hero__sub">
              Tu biblioteca Navidrome: listas, álbumes y búsqueda. La barra inferior controla la reproducción y el caché evita descargas repetidas.
            </p>
          </div>
        </div>
        {connected && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`music-pill-shuffle ${shuffleMode ? 'is-on' : ''}`}
              onClick={toggleShuffleMode}
              title={queue.length > 1 ? 'Barajar la cola o volver al orden del álbum' : 'Aleatorio al reproducir listas o barajar la cola si hay varias canciones'}
            >
              <Shuffle size={16} strokeWidth={2} />
              {shuffleMode ? 'Aleatorio' : 'En orden'}
            </button>
            <button
              type="button"
              className="music-pill-shuffle is-on"
              onClick={playRandomLibrary}
              disabled={randomLoading}
              title="Toma 200 canciones al azar de toda tu biblioteca y las reproduce"
              style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.28), rgba(236,72,153,0.18))', borderColor: 'rgba(236,72,153,0.35)' }}
            >
              {randomLoading ? <Loader2 size={16} className="spin" /> : <Shuffle size={16} strokeWidth={2} />}
              Mix aleatorio
            </button>
          </div>
        )}
      </header>

      {showConnectionForm ? (
        <form className="glass-card music-connect-form" onSubmit={persistAndConnect} style={{ padding: '1.1rem 1.35rem', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <Server size={18} color="var(--accent-color)" />
            <span className="font-bold" style={{ fontSize: '0.95rem' }}>Conexión Navidrome</span>
          </div>
          <div style={{ display: 'grid', gap: '0.65rem', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
            <div>
              <label className="text-secondary" style={{ fontSize: '0.72rem', display: 'block', marginBottom: '0.25rem' }}>URL del servidor</label>
              <input
                className="glass-input"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={DEFAULT_BASE}
                autoComplete="url"
                style={{ width: '100%', fontSize: '0.88rem' }}
              />
            </div>
            <div>
              <label className="text-secondary" style={{ fontSize: '0.72rem', display: 'block', marginBottom: '0.25rem' }}>Usuario</label>
              <input
                className="glass-input"
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder="Usuario de Navidrome"
                autoComplete="username"
                style={{ width: '100%', fontSize: '0.88rem' }}
              />
            </div>
            <div>
              <label className="text-secondary" style={{ fontSize: '0.72rem', display: 'block', marginBottom: '0.25rem' }}>Contraseña</label>
              <input
                className="glass-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Contraseña"
                autoComplete="current-password"
                style={{ width: '100%', fontSize: '0.88rem' }}
              />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.85rem', flexWrap: 'wrap' }}>
            <button type="submit" className="glass-button primary" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              {saving ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
              Guardar y conectar
            </button>
          </div>
          {testErr && (
            <p style={{ marginTop: '0.65rem', fontSize: '0.82rem', color: '#fca5a5' }}>{testErr}</p>
          )}
        </form>
      ) : (
        <div className="music-account-strip">
          <span className="music-account-strip__text">
            <KeyRound size={14} style={{ verticalAlign: 'middle', marginRight: 6, opacity: 0.85 }} />
            Conectado a <strong>{normalizeBaseUrl(baseUrl) || 'Navidrome'}</strong>
            {user ? ` · ${user}` : ''}
          </span>
          <button type="button" className="glass-button" style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem' }} onClick={() => setShowConnectionForm(true)}>
            Cambiar cuenta
          </button>
        </div>
      )}

      {connected && (
        <>
          <div className="glass-card music-toolbar">
            <div className="music-segment" role="tablist" aria-label="Ámbito de búsqueda">
              <button
                type="button"
                role="tab"
                aria-selected={searchScope === 'all'}
                className={searchScope === 'all' ? 'is-active' : ''}
                onClick={() => setSearchScope('all')}
              >
                Todo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={searchScope === 'artists'}
                className={searchScope === 'artists' ? 'is-active' : ''}
                onClick={() => setSearchScope('artists')}
              >
                <Users size={14} strokeWidth={2} />
                Artistas
              </button>
            </div>
            <form className="music-search-row" onSubmit={runSearch}>
              <span className="music-search-icon-wrap" aria-hidden>
                <Search size={18} strokeWidth={2} />
              </span>
              <input
                className="glass-input"
                placeholder={searchScope === 'artists' ? 'Buscar por artista…' : 'Canciones, álbumes o artistas…'}
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              <button type="submit" className="glass-button primary" disabled={searching} style={{ flexShrink: 0, borderRadius: 12, padding: '0.55rem 1rem' }}>
                {searching ? <Loader2 size={18} className="spin" /> : 'Buscar'}
              </button>
            </form>
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, gap: '0.65rem', overflow: 'hidden' }}>
            {searchResults && (
              <div className="glass-card music-search-results">
                <div className="music-search-results__head">
                  <span className="font-bold" style={{ fontSize: '0.95rem', letterSpacing: '-0.02em' }}>Resultados</span>
                  <button type="button" className="glass-button" style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem', borderRadius: 10 }} onClick={() => setSearchResults(null)}>
                    Cerrar
                  </button>
                </div>
                {searchResults.artists?.length > 0 && (
                  <div style={{ marginBottom: '0.85rem' }}>
                    <div className="music-section-label">Artistas</div>
                    <div className="music-chip-grid">
                      {searchResults.artists.map((ar) => (
                        <button
                          key={ar.id}
                          type="button"
                          className="music-chip"
                          onClick={() => { setSearchResults(null); openArtist(ar); }}
                        >
                          {ar.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {searchResults.albums?.length > 0 && (
                  <div style={{ marginBottom: '0.85rem' }}>
                    <div className="music-section-label">Álbumes</div>
                    <div className="music-chip-grid">
                      {searchResults.albums.map((a) => (
                        <div key={a.id} className="music-search-album-row">
                          <button
                            type="button"
                            className="music-chip"
                            onClick={() => { setSearchResults(null); openAlbum(a); }}
                          >
                            {a.name} <span className="text-secondary" style={{ fontWeight: 400 }}>· {a.artist}</span>
                          </button>
                          <button
                            type="button"
                            className="music-track-add-btn"
                            title="Añadir álbum a una playlist"
                            disabled={addToPlCollecting || !playlists.length}
                            onClick={() => addAlbumFromSearchToPlaylist(a)}
                          >
                            {addToPlCollecting ? <Loader2 size={16} className="spin" /> : <ListPlus size={16} />}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {searchResults.songs?.length > 0 && (
                  <div>
                    <div className="music-section-label">Canciones</div>
                    {searchResults.songs.map((s) => (
                      <div key={s.id} className="music-song-hit-row">
                        <button
                          type="button"
                          className={`music-song-hit ${isCurrent(s) ? 'is-current' : ''}`}
                          onClick={() => playTrack(s)}
                        >
                          {s.title} <span className="text-secondary">— {s.artist}</span>
                        </button>
                        <button
                          type="button"
                          className="music-track-add-btn"
                          title="Añadir a playlist"
                          disabled={!playlists.length}
                          onClick={() => openAddToPlaylistModal([s.id], s.title)}
                        >
                          <ListPlus size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {artistBrowseLoading && (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', flexShrink: 0 }}>
                <Loader2 size={24} className="spin" />
              </div>
            )}

            {artistBrowse && !artistBrowseLoading && (
              <div className="glass-card music-artist-panel" style={{ flexShrink: 0 }}>
                <button
                  type="button"
                  className="glass-button"
                  style={{ fontSize: '0.78rem', marginBottom: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                  onClick={() => setArtistBrowse(null)}
                >
                  <ChevronLeft size={16} /> Volver
                </button>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
                  <h3 className="music-detail-hero__title" style={{ fontSize: '1.35rem', marginBottom: 0 }}>{artistBrowse.name}</h3>
                  <button
                    type="button"
                    className="glass-button"
                    style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                    title="Añade todas las canciones de todos los álbumes"
                    disabled={!artistBrowse.albums.length || addToPlCollecting || !playlists.length}
                    onClick={addArtistDiscographyToPlaylist}
                  >
                    {addToPlCollecting ? <Loader2 size={15} className="spin" /> : <ListPlus size={15} />}
                    Añadir discografía a lista
                  </button>
                </div>
                <div className="music-section-label" style={{ marginBottom: '0.5rem' }}>Álbumes</div>
                <div className="music-chip-grid">
                  {artistBrowse.albums.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="music-chip"
                      onClick={() => openAlbum(a)}
                    >
                      {a.name}
                      {a.year ? <span className="text-secondary" style={{ marginLeft: 6, fontWeight: 400 }}>({a.year})</span> : null}
                    </button>
                  ))}
                </div>
                {artistBrowse.albums.length === 0 && (
                  <p className="text-secondary" style={{ fontSize: '0.85rem' }}>Sin álbumes listados.</p>
                )}
              </div>
            )}

            <div
              className={`music-main-grid ${(selectedAlbum || selectedPlaylist) ? 'music-main-grid--with-detail' : ''}`}
              style={{
                gridTemplateColumns: (selectedAlbum || selectedPlaylist)
                  ? 'minmax(200px, 280px) minmax(200px, 280px) minmax(280px, 1fr)'
                  : 'minmax(200px, 280px) minmax(200px, 280px)',
              }}
            >
              <div className="glass-card music-sidebar-panel">
                <div className="music-sidebar-head">
                  <span className="music-sidebar-head__label">
                    <ListMusic size={15} color="#a5b4fc" strokeWidth={2} />
                    Playlists
                  </span>
                  <button
                    type="button"
                    className="glass-button primary"
                    style={{ padding: '0.35rem 0.5rem', borderRadius: 10 }}
                    title="Nueva playlist"
                    onClick={() => { setCreatePlOpen(true); setCreatePlWithQueue(false); setNewPlName(''); }}
                  >
                    <PlusCircle size={17} strokeWidth={2} />
                  </button>
                </div>
                {playlistsLoading && playlists.length === 0 ? (
                  <div style={{ padding: '1.5rem', textAlign: 'center' }}>
                    <Loader2 size={22} className="spin" />
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className={`music-list-btn ${selectedPlaylist?.id === pl.id ? 'is-selected' : ''}`}
                        onClick={() => openPlaylist(pl)}
                      >
                        <strong style={{ fontWeight: 600 }}>{pl.name}</strong>
                        <span className="text-secondary" style={{ display: 'block', fontSize: '0.72rem', marginTop: 2 }}>
                          {pl.songCount != null ? `${pl.songCount} temas` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {playlists.length === 0 && !playlistsLoading && (
                  <p className="text-secondary" style={{ fontSize: '0.8rem', padding: '0.5rem 0' }}>Aún no hay listas.</p>
                )}
              </div>

              <div className="glass-card music-sidebar-panel" style={{ minHeight: '200px' }}>
                <div className="music-sidebar-head">
                  <span className="music-sidebar-head__label">
                    <Disc3 size={15} color="#a5b4fc" strokeWidth={2} />
                    Álbumes
                  </span>
                </div>
                {albumsLoading && albums.length === 0 ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    <Loader2 size={26} className="spin" />
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {albums.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className={`music-album-btn ${selectedAlbum?.id === a.id ? 'is-selected' : ''}`}
                        onClick={() => openAlbum(a)}
                      >
                        {a.coverArt ? (
                          <img
                            className="music-album-btn__cover"
                            src={coverArtUrl(normalizeBaseUrl(baseUrl), a.coverArt, creds, 88)}
                            alt=""
                          />
                        ) : (
                          <div className="music-album-btn__cover music-album-btn__cover--placeholder">
                            <Disc3 size={18} color="#94a3b8" />
                          </div>
                        )}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong>{a.name}</strong>
                          <span className="text-secondary" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 400 }}>{a.artist}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {hasMoreAlbums && (
                  <button
                    type="button"
                    className="glass-button"
                    style={{ width: '100%', marginTop: '0.75rem', fontSize: '0.82rem', borderRadius: 10 }}
                    disabled={albumsLoading}
                    onClick={() => fetchAlbumsPage(albumOffset, true)}
                  >
                    {albumsLoading ? 'Cargando…' : 'Cargar más álbumes'}
                  </button>
                )}
              </div>

              {(selectedAlbum || selectedPlaylist) && (
                <div className="glass-card music-detail-panel">
                  {selectedPlaylist && (
                    <>
                      {playlistLoading ? (
                        <div style={{ padding: '2.5rem', textAlign: 'center' }}>
                          <Loader2 size={28} className="spin" />
                        </div>
                      ) : (
                        <>
                          <div className="music-detail-hero">
                            {detailCoverSrc ? (
                              <img className="music-detail-hero__cover" src={detailCoverSrc} alt="" />
                            ) : (
                              <div className="music-detail-hero__cover--ph" aria-hidden>
                                <ListMusic size={40} color="#a5b4fc" strokeWidth={1.5} />
                              </div>
                            )}
                            <div className="music-detail-hero__meta">
                              <p className="music-section-label" style={{ marginBottom: '0.35rem' }}>Playlist</p>
                              <h2 className="music-detail-hero__title">{selectedPlaylist.name}</h2>
                              <p className="music-detail-hero__artist">
                                {playlistTracks.length ? `${playlistTracks.length} canciones` : 'Lista vacía'}
                              </p>
                              <div className="music-detail-actions">
                                <button
                                  type="button"
                                  className="glass-button primary"
                                  style={{ fontSize: '0.82rem', borderRadius: 10, padding: '0.45rem 0.95rem' }}
                                  disabled={!playlistTracks.length}
                                  onClick={() => playTracks(playlistTracks, 0, { shuffle: shuffleMode })}
                                >
                                  <Play size={15} style={{ marginRight: 4 }} />
                                  Reproducir
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{
                                    fontSize: '0.82rem',
                                    borderRadius: 10,
                                    padding: '0.45rem 0.95rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    borderColor: 'rgba(129, 140, 248, 0.35)',
                                    color: '#c7d2fe',
                                  }}
                                  disabled={playlistTracks.length < 2}
                                  title="Baraja toda la lista y empieza en orden aleatorio desde la primera pista reproducida"
                                  onClick={() => playTracks(playlistTracks, 0, { shuffle: true })}
                                >
                                  <Shuffle size={15} strokeWidth={2} />
                                  Aleatorio
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                                  disabled={!playlistTracks.length || !playlists.length}
                                  onClick={() => openAddToPlaylistModal(
                                    playlistTracks.map((t) => t.id),
                                    `${selectedPlaylist.name} (${playlistTracks.length} canciones)`,
                                  )}
                                  title="Copiar todas las canciones al final de otra playlist"
                                >
                                  <ListPlus size={15} />
                                  Añadir a lista
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                                  disabled={!playlistTracks.length || cacheBusy}
                                  onClick={() => handleSaveToCache(playlistTracks)}
                                  title="Guardar en caché del navegador"
                                >
                                  {cacheBusy ? <Loader2 size={14} className="spin" /> : <HardDrive size={14} />}
                                  Dispositivo
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#fca5a5', borderRadius: 10 }}
                                  disabled={!playlistTracks.length || cacheBusy || cacheStats.cached === 0}
                                  onClick={() => handleClearCache(playlistTracks)}
                                >
                                  <Trash2 size={14} />
                                  Quitar caché
                                </button>
                              </div>
                            </div>
                          </div>
                          {cacheStats.total > 0 && (
                            <p className="music-cache-line">
                              En caché: {cacheStats.cached}/{cacheStats.total}
                              {cacheStats.cached === cacheStats.total && cacheStats.total > 0 && (
                                <span className="ok"> · listo sin conexión</span>
                              )}
                            </p>
                          )}
                          {cacheProgress && cacheBusy && (
                            <p className="music-cache-line">Guardando {cacheProgress}…</p>
                          )}
                          <div className="music-section-label" style={{ margin: '0.25rem 0 0.5rem' }}>Canciones</div>
                          <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                            {playlistTracks.map((s, i) => (
                              <li key={s.id || i} className="music-track-li">
                                <button
                                  type="button"
                                  className={`music-track-row ${isCurrent(s) ? 'is-current' : ''}`}
                                  onClick={() => tryPlayTrackFromDetail(s)}
                                >
                                  <span className="music-track-row__idx">{i + 1}</span>
                                  <span className="music-track-row__main">{s.title}</span>
                                  <span className="music-track-row__meta" style={{ maxWidth: '38%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {s.artist}
                                  </span>
                                  <span style={{ flexShrink: 0, opacity: 0.85 }}>
                                    {isCurrent(s) ? (isPlaying ? <Pause size={17} /> : <Play size={17} />) : <Play size={17} style={{ opacity: 0.45 }} />}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="music-track-add-btn"
                                  title="Añadir esta canción a una playlist"
                                  disabled={!playlists.length || playlistMutating}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAddToPlaylistModal([s.id], s.title);
                                  }}
                                >
                                  <ListPlus size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="music-track-add-btn music-track-remove-from-pl-btn"
                                  title="Quitar de esta playlist"
                                  disabled={playlistMutating}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeSongFromPlaylist(i);
                                  }}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                    </>
                  )}

                  {selectedAlbum && (
                    <>
                      {albumDetailLoading ? (
                        <div style={{ padding: '2.5rem', textAlign: 'center' }}>
                          <Loader2 size={28} className="spin" />
                        </div>
                      ) : (
                        <>
                          <div className="music-detail-hero">
                            {detailCoverSrc ? (
                              <img className="music-detail-hero__cover" src={detailCoverSrc} alt="" />
                            ) : (
                              <div className="music-detail-hero__cover--ph" aria-hidden>
                                <Disc3 size={40} color="#a5b4fc" strokeWidth={1.5} />
                              </div>
                            )}
                            <div className="music-detail-hero__meta">
                              <p className="music-section-label" style={{ marginBottom: '0.35rem' }}>Álbum</p>
                              <h2 className="music-detail-hero__title">{selectedAlbum.name}</h2>
                              <p className="music-detail-hero__artist">{selectedAlbum.artist}</p>
                              <div className="music-detail-actions">
                                <button
                                  type="button"
                                  className="glass-button primary"
                                  style={{ fontSize: '0.82rem', borderRadius: 10, padding: '0.45rem 0.95rem' }}
                                  disabled={!tracks.length}
                                  onClick={() => playTracks(tracks, 0, { shuffle: shuffleMode })}
                                >
                                  <Play size={15} style={{ marginRight: 4 }} />
                                  Reproducir
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{
                                    fontSize: '0.82rem',
                                    borderRadius: 10,
                                    padding: '0.45rem 0.95rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    borderColor: 'rgba(129, 140, 248, 0.35)',
                                    color: '#c7d2fe',
                                  }}
                                  disabled={tracks.length < 2}
                                  title="Baraja el álbum y empieza en orden aleatorio"
                                  onClick={() => playTracks(tracks, 0, { shuffle: true })}
                                >
                                  <Shuffle size={15} strokeWidth={2} />
                                  Aleatorio
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                                  disabled={!tracks.length || !playlists.length}
                                  onClick={() => openAddToPlaylistModal(
                                    tracks.map((t) => t.id),
                                    `${selectedAlbum.name} (${tracks.length} canciones)`,
                                  )}
                                  title="Añadir todas las pistas del álbum a una playlist"
                                >
                                  <ListPlus size={15} />
                                  Añadir a lista
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: 10 }}
                                  disabled={!tracks.length || cacheBusy}
                                  onClick={() => handleSaveToCache(tracks)}
                                >
                                  {cacheBusy ? <Loader2 size={14} className="spin" /> : <HardDrive size={14} />}
                                  Dispositivo
                                </button>
                                <button
                                  type="button"
                                  className="glass-button"
                                  style={{ fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#fca5a5', borderRadius: 10 }}
                                  disabled={!tracks.length || cacheBusy || cacheStats.cached === 0}
                                  onClick={() => handleClearCache(tracks)}
                                >
                                  <Trash2 size={14} />
                                  Quitar caché
                                </button>
                              </div>
                            </div>
                          </div>
                          {selectedAlbum && cacheStats.total > 0 && (
                            <p className="music-cache-line">
                              En caché: {cacheStats.cached}/{cacheStats.total}
                              {cacheStats.cached === cacheStats.total && cacheStats.total > 0 && (
                                <span className="ok"> · listo sin conexión</span>
                              )}
                            </p>
                          )}
                          <div className="music-section-label" style={{ margin: '0.25rem 0 0.5rem' }}>Pistas</div>
                          <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                            {tracks.map((s, i) => (
                              <li key={s.id || i} className="music-track-li">
                                <button
                                  type="button"
                                  className={`music-track-row ${isCurrent(s) ? 'is-current' : ''}`}
                                  onClick={() => tryPlayTrackFromDetail(s)}
                                >
                                  <span className="music-track-row__idx">{s.track || i + 1}</span>
                                  <span className="music-track-row__main">{s.title}</span>
                                  <span className="music-track-row__meta">
                                    {s.duration != null ? `${Math.floor(s.duration / 60)}:${String(Math.floor(s.duration % 60)).padStart(2, '0')}` : ''}
                                  </span>
                                  <span style={{ flexShrink: 0, opacity: 0.85 }}>
                                    {isCurrent(s) ? (isPlaying ? <Pause size={17} /> : <Play size={17} />) : <Play size={17} style={{ opacity: 0.45 }} />}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="music-track-add-btn"
                                  title="Añadir a playlist"
                                  disabled={!playlists.length}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAddToPlaylistModal([s.id], s.title);
                                  }}
                                >
                                  <ListPlus size={16} />
                                </button>
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {createPlOpen && (
            <div
              role="presentation"
              className="music-modal-overlay"
              onClick={() => { if (!createPlBusy) setCreatePlOpen(false); }}
            >
              <div
                className="glass-card music-modal-card"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="font-bold" style={{ marginBottom: '0.85rem', fontSize: '1.1rem', letterSpacing: '-0.02em' }}>Nueva playlist</h3>
                <form onSubmit={submitCreatePlaylist}>
                  <input
                    className="glass-input"
                    placeholder="Nombre de la lista"
                    value={newPlName}
                    onChange={(e) => setNewPlName(e.target.value)}
                    style={{ width: '100%', marginBottom: '0.75rem', fontSize: '0.9rem', borderRadius: 12 }}
                    autoFocus
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', marginBottom: '1rem', cursor: 'pointer', opacity: queue.length ? 1 : 0.5 }}>
                    <input
                      type="checkbox"
                      checked={createPlWithQueue}
                      onChange={(e) => setCreatePlWithQueue(e.target.checked)}
                      disabled={!queue.length}
                    />
                    Incluir la cola actual ({queue.length} temas)
                  </label>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <button type="button" className="glass-button" style={{ borderRadius: 10 }} onClick={() => setCreatePlOpen(false)} disabled={createPlBusy}>
                      Cancelar
                    </button>
                    <button type="submit" className="glass-button primary" style={{ borderRadius: 10, minWidth: '5.5rem' }} disabled={createPlBusy || !newPlName.trim()}>
                      {createPlBusy ? <Loader2 size={16} className="spin" /> : 'Crear'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {addToPlOpen && (
            <div
              role="presentation"
              className="music-modal-overlay"
              onClick={() => { if (!addToPlBusy) setAddToPlOpen(false); }}
            >
              <div className="glass-card music-modal-card" onClick={(e) => e.stopPropagation()}>
                <h3 className="font-bold" style={{ marginBottom: '0.45rem', fontSize: '1.1rem', letterSpacing: '-0.02em' }}>Añadir a playlist</h3>
                <p style={{ fontSize: '0.88rem', marginBottom: '0.35rem', color: 'var(--text-secondary)' }}>{addToPlLabel}</p>
                <p style={{ fontSize: '0.82rem', marginBottom: '0.85rem', color: 'var(--text-secondary)' }}>
                  Se añadirán <strong style={{ color: '#e2e8f0' }}>{addToPlSongIds.length}</strong> canción(es) al final de la lista elegida.
                </p>
                {playlists.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: '#fca5a5', marginBottom: '1rem' }}>
                    Crea una playlist antes (botón + junto a Playlists).
                  </p>
                ) : (
                  <>
                    <label className="text-secondary" style={{ fontSize: '0.72rem', display: 'block', marginBottom: '0.35rem' }}>Playlist de destino</label>
                    <select
                      className="glass-input"
                      style={{ width: '100%', marginBottom: '1rem', borderRadius: 12, cursor: 'pointer' }}
                      value={addToPlSelectedId}
                      onChange={(e) => setAddToPlSelectedId(e.target.value)}
                    >
                      {playlists.map((pl) => (
                        <option key={pl.id} value={String(pl.id)}>{pl.name}</option>
                      ))}
                    </select>
                  </>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button type="button" className="glass-button" style={{ borderRadius: 10 }} onClick={() => { if (!addToPlBusy) setAddToPlOpen(false); }} disabled={addToPlBusy}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="glass-button primary"
                    style={{ borderRadius: 10, minWidth: '5.5rem' }}
                    disabled={addToPlBusy || !addToPlSelectedId || !playlists.length}
                    onClick={submitAddToPlaylist}
                  >
                    {addToPlBusy ? <Loader2 size={16} className="spin" /> : 'Añadir'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {!showConnectionForm && testErr && (
        <p style={{ color: '#fca5a5', fontSize: '0.82rem', padding: '0 0.25rem' }}>{testErr}</p>
      )}
    </div>
  );
}

export default MusicPage;
