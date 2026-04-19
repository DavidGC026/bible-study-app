import React, { useState, useEffect, useCallback } from 'react';
import { Activity, Loader2, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../config';

async function api(token, path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function ProgressBar({ value, label, sub }) {
  const pct = Math.min(100, Math.max(0, value));
  return (
    <div style={{ width: '100%' }}>
      {(label || sub) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.35rem', gap: '0.75rem' }}>
          {label && <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#e8eaef' }}>{label}</span>}
          {sub && <span className="text-secondary" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{sub}</span>}
        </div>
      )}
      <div
        style={{
          height: '8px',
          borderRadius: '999px',
          background: 'rgba(255,255,255,0.08)',
          overflow: 'hidden',
          border: '1px solid var(--panel-border)',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            borderRadius: '999px',
            background: 'linear-gradient(90deg, rgba(59,130,246,0.85), rgba(34,211,238,0.75))',
            transition: 'width 0.35s ease',
          }}
        />
      </div>
    </div>
  );
}

function ProgressPage() {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setErr('');
    setLoading(true);
    try {
      const d = await api(token, '/api/reading-progress');
      setData(d);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const ot = data?.books?.filter((b) => b.testament === 'O') || [];
  const nt = data?.books?.filter((b) => b.testament === 'N') || [];

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4rem', gap: '1rem', color: 'var(--text-secondary)' }}>
        <Loader2 size={32} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
        <p>Cargando progreso…</p>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '960px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <Activity size={28} color="var(--accent-color)" />
        <div>
          <h2 className="text-xl font-bold">Progreso de lectura</h2>
          <p className="text-secondary text-sm">Capítulos marcados como leídos en el lector bíblico (Lectura).</p>
        </div>
      </div>

      {err && (
        <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', fontSize: '0.9rem' }}>
          {err}
        </div>
      )}

      <div className="glass-card" style={{ padding: '1.25rem 1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <BookOpen size={20} color="var(--accent-color)" />
          <h3 className="font-bold" style={{ fontSize: '1.05rem' }}>Biblia completa</h3>
        </div>
        <ProgressBar
          value={data?.bible?.percent ?? 0}
          sub={`${data?.bible?.chapters_read ?? 0} / ${data?.bible?.chapters_total ?? 0} capítulos · ${(data?.bible?.percent ?? 0).toFixed(1)}%`}
        />
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
        <h4 className="font-bold text-sm" style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem', letterSpacing: '0.04em' }}>
          Antiguo Testamento
        </h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {ot.map((b) => (
            <ProgressBar
              key={b.id}
              label={b.name}
              sub={`${b.chapters_read} / ${b.chapters_total}`}
              value={b.chapters_total ? (b.chapters_read / b.chapters_total) * 100 : 0}
            />
          ))}
        </div>
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
        <h4 className="font-bold text-sm" style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem', letterSpacing: '0.04em' }}>
          Nuevo Testamento
        </h4>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {nt.map((b) => (
            <ProgressBar
              key={b.id}
              label={b.name}
              sub={`${b.chapters_read} / ${b.chapters_total}`}
              value={b.chapters_total ? (b.chapters_read / b.chapters_total) * 100 : 0}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default ProgressPage;
