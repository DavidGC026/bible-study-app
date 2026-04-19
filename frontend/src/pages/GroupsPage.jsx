import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Users, Plus, LogIn, Loader2, Copy, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../config';

async function api(token, path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function GroupsPage() {
  const { token } = useAuth();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null);

  const load = useCallback(async () => {
    setErr('');
    setLoading(true);
    try {
      const data = await api(token, '/api/groups');
      setGroups(Array.isArray(data) ? data : []);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const createGroup = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api(token, '/api/groups', { method: 'POST', body: JSON.stringify({ name: name.trim() }) });
      setName('');
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const joinGroup = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api(token, '/api/groups/join', { method: 'POST', body: JSON.stringify({ invite_code: code.trim() }) });
      setCode('');
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const copyCode = async (id, invite) => {
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setErr('No se pudo copiar al portapapeles');
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem' }}>
        <div style={{ background: 'var(--accent-glow)', padding: '0.75rem', borderRadius: '12px' }}>
          <Users size={28} color="var(--accent-color)" />
        </div>
        <div>
          <h2 className="text-xl font-bold">Grupos de estudio</h2>
          <p className="text-secondary text-sm">Crea una comunidad o únete con un código de invitación.</p>
        </div>
      </div>

      {err && (
        <div style={{
          marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '8px',
          background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', fontSize: '0.9rem'
        }}>
          {err}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
        <form className="glass-card" onSubmit={createGroup} style={{ padding: '1.5rem' }}>
          <h3 className="font-bold mb-3" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Plus size={18} /> Nuevo grupo
          </h3>
          <input
            className="glass-input"
            placeholder="Nombre del grupo"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            style={{ width: '100%', marginBottom: '1rem' }}
          />
          <button type="submit" className="glass-button primary" disabled={busy || !name.trim()} style={{ width: '100%' }}>
            {busy ? <Loader2 className="spin" size={18} /> : 'Crear comunidad'}
          </button>
        </form>

        <form className="glass-card" onSubmit={joinGroup} style={{ padding: '1.5rem' }}>
          <h3 className="font-bold mb-3" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <LogIn size={18} /> Unirse con código
          </h3>
          <input
            className="glass-input"
            placeholder="Código (ej. A1B2C3D4)"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            style={{ width: '100%', marginBottom: '1rem', letterSpacing: '0.05em' }}
          />
          <button type="submit" className="glass-button" disabled={busy || !code.trim()} style={{ width: '100%' }}>
            {busy ? <Loader2 className="spin" size={18} /> : 'Entrar al grupo'}
          </button>
        </form>
      </div>

      <h3 className="font-bold mb-4">Tus grupos</h3>
      {loading ? (
        <p className="text-secondary"><Loader2 size={20} className="spin" style={{ display: 'inline', verticalAlign: 'middle' }} /> Cargando…</p>
      ) : groups.length === 0 ? (
        <p className="text-secondary">Aún no estás en ningún grupo. Crea uno o pide un código a un amigo.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {groups.map((g) => (
            <div
              key={g.id}
              className="glass-card"
              style={{ padding: '1.25rem 1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}
            >
              <div>
                <Link to={`/groups/${g.id}`} style={{ fontWeight: 600, color: '#fff', textDecoration: 'none', fontSize: '1.05rem' }}>
                  {g.name}
                </Link>
                <p className="text-secondary text-sm" style={{ marginTop: '0.35rem' }}>
                  {g.member_count} miembro{g.member_count !== 1 ? 's' : ''} · {g.role === 'admin' ? 'Administrador' : 'Miembro'}
                </p>
                {g.invite_code && (
                  <p className="text-secondary text-xs" style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span>Código: <code style={{ color: 'var(--accent-color)' }}>{g.invite_code}</code></span>
                    <button
                      type="button"
                      className="glass-button"
                      style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                      onClick={() => copyCode(g.id, g.invite_code)}
                    >
                      {copied === g.id ? <Check size={14} /> : <Copy size={14} />}
                      {copied === g.id ? ' Copiado' : ' Copiar'}
                    </button>
                  </p>
                )}
              </div>
              <Link to={`/groups/${g.id}`} className="glass-button primary" style={{ textDecoration: 'none', padding: '0.5rem 1rem' }}>
                Abrir
              </Link>
            </div>
          ))}
        </div>
      )}
      <style>{`
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

export default GroupsPage;
