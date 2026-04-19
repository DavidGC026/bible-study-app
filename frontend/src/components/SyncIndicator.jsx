import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Cloud, CloudOff, RefreshCw, AlertTriangle, CheckCircle2, BookOpen,
  NotebookPen, Highlighter, Bookmark, MessageSquare, ListChecks, Inbox,
  Download,
} from 'lucide-react';
import { subscribeSync, runSyncCycle, ensureBibleLoaded } from '../lib/syncEngine';
import { getCacheStats } from '../lib/db';

function timeAgo(iso) {
  if (!iso) return 'nunca';
  const sec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 5) return 'ahora';
  if (sec < 60) return `hace ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} d`;
}

function StatRow({ icon, label, value, hint }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.6rem',
        padding: '0.4rem 0',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
      }}
    >
      <span style={{ color: 'var(--accent-color, #60a5fa)', display: 'inline-flex' }}>{icon}</span>
      <span style={{ flex: 1, color: 'var(--text-primary, #e2e8f0)', fontSize: '0.78rem' }}>{label}</span>
      <span style={{ color: 'var(--text-secondary, #94a3b8)', fontSize: '0.78rem', fontWeight: 600 }}>
        {value}
      </span>
      {hint && (
        <span style={{ color: 'var(--text-secondary, #64748b)', fontSize: '0.65rem' }}>({hint})</span>
      )}
    </div>
  );
}

export default function SyncIndicator({ compact = false }) {
  const [s, setS] = useState({ online: true, syncing: false, pending: 0, lastSync: null, error: null, bibleReady: false });
  const [, force] = useState(0);
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState(null);
  const [downloadingBible, setDownloadingBible] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => subscribeSync(setS), []);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);

  const loadStats = useCallback(async () => {
    try {
      setStats(await getCacheStats());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadStats();
      const t = setInterval(loadStats, 3000);
      return () => clearInterval(t);
    }
    return undefined;
  }, [open, loadStats, s.lastSync, s.bibleReady, s.pending]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  let icon;
  let label;
  let tone;
  if (!s.online) {
    icon = <CloudOff size={14} />;
    label = 'Sin conexión';
    tone = '#fb923c';
  } else if (s.syncing) {
    icon = <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />;
    label = 'Sincronizando…';
    tone = '#60a5fa';
  } else if (s.error) {
    icon = <AlertTriangle size={14} />;
    label = compact ? 'Error' : `Error · ${s.error}`;
    tone = '#fca5a5';
  } else {
    icon = <Cloud size={14} />;
    label = compact ? 'En línea' : `Sincronizado · ${timeAgo(s.lastSync)}`;
    tone = '#86efac';
  }

  const pendingBadge = s.pending > 0 ? (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '1.1rem',
        height: '1.1rem',
        borderRadius: '999px',
        background: 'rgba(251, 191, 36, 0.18)',
        color: '#fbbf24',
        fontSize: '0.65rem',
        fontWeight: 700,
        padding: '0 0.35rem',
        border: '1px solid rgba(251, 191, 36, 0.4)',
        marginLeft: '0.35rem',
      }}
    >
      {s.pending}
    </span>
  ) : null;

  const downloadBibleNow = async () => {
    setDownloadingBible(true);
    try {
      await ensureBibleLoaded({ force: true });
      await loadStats();
    } finally {
      setDownloadingBible(false);
    }
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        className="glass-button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Estado de sincronización"
        aria-expanded={open}
        title="Datos disponibles offline y sincronización"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: compact ? '0.3rem 0.45rem' : '0.35rem 0.65rem',
          fontSize: '0.75rem',
          color: tone,
          borderColor: 'rgba(255,255,255,0.1)',
          background: 'rgba(255,255,255,0.03)',
          whiteSpace: 'nowrap',
        }}
      >
        {icon}
        {!compact && <span style={{ fontWeight: 500 }}>{label}</span>}
        {pendingBadge}
      </button>

      {open && (
        <div
          role="dialog"
          style={{
            position: 'absolute',
            top: 'calc(100% + 0.5rem)',
            right: 0,
            width: 'min(320px, calc(100vw - 2rem))',
            background: 'rgba(15, 23, 42, 0.98)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '12px',
            boxShadow: '0 20px 50px -10px rgba(0,0,0,0.5)',
            padding: '0.85rem 1rem',
            color: 'var(--text-primary, #e2e8f0)',
            zIndex: 1000,
            fontSize: '0.8rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <span style={{ color: tone, display: 'inline-flex' }}>{icon}</span>
            <strong style={{ flex: 1 }}>{label}</strong>
          </div>

          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary, #94a3b8)', marginBottom: '0.65rem' }}>
            Última sincronización: {timeAgo(s.lastSync)}
            {s.error && <div style={{ color: '#fca5a5', marginTop: '0.2rem' }}>{s.error}</div>}
          </div>

          <div style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.06)',
            borderRadius: '8px',
            padding: '0.4rem 0.7rem',
            marginBottom: '0.7rem',
          }}>
            <StatRow
              icon={stats?.bible.loaded ? <CheckCircle2 size={14} color="#86efac" /> : <BookOpen size={14} />}
              label="Biblia descargada"
              value={stats?.bible.loaded ? `${(stats.bible.verses || 0).toLocaleString('es')} versículos` : 'No'}
            />
            <StatRow icon={<NotebookPen size={14} />} label="Cuadernos" value={stats?.notebooks ?? 0} />
            <StatRow icon={<NotebookPen size={14} />} label="Notas personales" value={stats?.personal_notes ?? 0} />
            <StatRow icon={<MessageSquare size={14} />} label="Notas por versículo" value={stats?.verse_notes ?? 0} />
            <StatRow icon={<Highlighter size={14} />} label="Resaltados" value={stats?.highlights ?? 0} />
            <StatRow icon={<Bookmark size={14} />} label="Marcadores" value={stats?.bookmarks ?? 0} />
            <StatRow icon={<ListChecks size={14} />} label="Capítulos leídos" value={stats?.read_chapters ?? 0} />
            <StatRow
              icon={<Inbox size={14} color={stats?.outbox ? '#fbbf24' : undefined} />}
              label="Cambios pendientes"
              value={stats?.outbox ?? 0}
              hint={stats?.outbox ? 'se enviarán al volver la red' : null}
            />
          </div>

          {!stats?.bible.loaded && (
            <button
              type="button"
              className="glass-button"
              onClick={downloadBibleNow}
              disabled={!s.online || downloadingBible}
              style={{
                width: '100%',
                marginBottom: '0.4rem',
                padding: '0.5rem',
                fontSize: '0.78rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                color: '#fff',
                background: 'rgba(96,165,250,0.18)',
                borderColor: 'rgba(96,165,250,0.4)',
              }}
            >
              <Download size={14} />
              {downloadingBible ? 'Descargando…' : 'Descargar Biblia ahora'}
            </button>
          )}

          <button
            type="button"
            className="glass-button"
            onClick={() => { runSyncCycle(); }}
            disabled={!s.online || s.syncing}
            style={{
              width: '100%',
              padding: '0.5rem',
              fontSize: '0.78rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
            }}
          >
            <RefreshCw size={14} style={s.syncing ? { animation: 'spin 1s linear infinite' } : undefined} />
            {s.syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </div>
      )}
    </div>
  );
}
