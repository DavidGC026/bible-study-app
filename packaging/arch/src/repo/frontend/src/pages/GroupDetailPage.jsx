import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Users, Share2, Loader2, Send, MessageCircle, CalendarRange,
  ImagePlus, X, Plus, Trash2, BookOpen, Paperclip, FileText,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../config';

function mediaUrl(path) {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  return `${API_BASE}${path}`;
}

async function api(token, path, options = {}) {
  const { headers: optHeaders, ...rest } = options;
  const headers = { Authorization: `Bearer ${token}`, ...optHeaders };
  if (rest.body != null && typeof rest.body === 'string') {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, { ...rest, headers });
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

async function apiForm(token, path, formData) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

const emptyPlanItem = () => ({
  step_kind: 'passage',
  label: '',
  book_id: 43,
  chapter: 1,
  verse_start: 1,
  verse_end: 1,
  notes: '',
});

function GroupDetailPage() {
  const { groupId } = useParams();
  const { token } = useAuth();
  const [activeTab, setActiveTab] = useState('verses');

  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [notes, setNotes] = useState([]);
  const [books, setBooks] = useState([]);
  const [bookId, setBookId] = useState(43);
  const [chapter, setChapter] = useState(1);
  const [maxChapter, setMaxChapter] = useState(1);
  const [verses, setVerses] = useState([]);
  const [verseNum, setVerseNum] = useState(1);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatFile, setChatFile] = useState(null);
  const [chatPreview, setChatPreview] = useState(null);
  const [chatSending, setChatSending] = useState(false);
  const chatEndRef = useRef(null);

  const [plans, setPlans] = useState([]);
  const [planDetail, setPlanDetail] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planForm, setPlanForm] = useState({
    title: '',
    description: '',
    items: [],
  });
  const [planFiles, setPlanFiles] = useState([]);
  const [planSaving, setPlanSaving] = useState(false);
  const [planUploading, setPlanUploading] = useState(false);

  const loadGroup = useCallback(async () => {
    setErr('');
    try {
      const [g, m, n] = await Promise.all([
        api(token, `/api/groups/${groupId}`),
        api(token, `/api/groups/${groupId}/members`),
        api(token, `/api/groups/${groupId}/notes`),
      ]);
      setGroup(g);
      setMembers(Array.isArray(m) ? m : []);
      setNotes(Array.isArray(n) ? n : []);
    } catch (e) {
      setErr(e.message);
    }
    setLoading(false);
  }, [token, groupId]);

  const loadChat = useCallback(async () => {
    try {
      const data = await api(token, `/api/groups/${groupId}/chat`);
      setChatMessages(Array.isArray(data) ? data : []);
    } catch (e) {
      setErr(e.message);
    }
  }, [token, groupId]);

  const loadPlans = useCallback(async () => {
    if (!token) return;
    setPlanLoading(true);
    try {
      const data = await api(token, `/api/groups/${groupId}/study-plans`);
      setPlans(Array.isArray(data) ? data : []);
    } catch (e) {
      setErr(e.message);
    }
    setPlanLoading(false);
  }, [token, groupId]);

  useEffect(() => {
    setLoading(true);
    loadGroup();
  }, [loadGroup]);

  useEffect(() => {
    fetch(`${API_BASE}/api/books`)
      .then((r) => r.json())
      .then((data) => {
        setBooks(Array.isArray(data) ? data : []);
        if (data?.length && !data.find((b) => b.id === bookId)) {
          const juan = data.find((b) => b.id === 43) || data[0];
          if (juan) setBookId(juan.id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!bookId) return;
    fetch(`${API_BASE}/api/books/${bookId}/chapter-count`)
      .then((r) => r.json())
      .then((d) => {
        const mc = d.chapters || 1;
        setMaxChapter(mc);
        if (chapter > mc) setChapter(1);
      })
      .catch(() => {});
  }, [bookId, chapter]);

  useEffect(() => {
    if (!bookId) return;
    fetch(`${API_BASE}/api/books/${bookId}/chapters/${chapter}`)
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setVerses(list);
        if (list.length) {
          setVerseNum((prev) => (list.some((v) => v.verse === prev) ? prev : list[0].verse));
        }
      })
      .catch(() => setVerses([]));
  }, [bookId, chapter]);

  useEffect(() => {
    if (activeTab !== 'chat') return undefined;
    loadChat();
    const id = setInterval(loadChat, 10000);
    return () => clearInterval(id);
  }, [activeTab, loadChat]);

  useEffect(() => {
    if (activeTab === 'plans') loadPlans();
  }, [activeTab, loadPlans]);

  useEffect(() => {
    if (activeTab === 'chat' && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeTab]);

  const shareVerse = async (e) => {
    e.preventDefault();
    const text = content.trim();
    if (!text || !bookId) return;
    setSending(true);
    setErr('');
    try {
      await api(token, `/api/groups/${groupId}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          book_id: bookId,
          chapter,
          verse: verseNum,
          content: text,
        }),
      });
      setContent('');
      await loadGroup();
    } catch (e) {
      setErr(e.message);
    }
    setSending(false);
  };

  const sendChat = async (e) => {
    e.preventDefault();
    const t = chatText.trim();
    if (!t && !chatFile) return;
    setChatSending(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('body', t);
      if (chatFile) fd.append('image', chatFile);
      await apiForm(token, `/api/groups/${groupId}/chat`, fd);
      setChatText('');
      setChatFile(null);
      setChatPreview(null);
      await loadChat();
    } catch (e) {
      setErr(e.message);
    }
    setChatSending(false);
  };

  const onPickImage = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setChatFile(f);
    setChatPreview(URL.createObjectURL(f));
  };

  const clearImage = () => {
    setChatFile(null);
    if (chatPreview) URL.revokeObjectURL(chatPreview);
    setChatPreview(null);
  };

  const openPlan = async (id) => {
    setErr('');
    try {
      const d = await api(token, `/api/groups/${groupId}/study-plans/${id}`);
      setPlanDetail(d);
    } catch (e) {
      setErr(e.message);
    }
  };

  const createPlan = async (e) => {
    e.preventDefault();
    if (!planForm.title.trim()) return;
    const rawItems = planForm.items.filter((it) => it.label.trim());
    if (rawItems.length === 0 && planFiles.length === 0) {
      setErr('Añade al menos un paso (con etiqueta) o uno o más archivos .md, .txt o .pdf.');
      return;
    }
    setErr('');
    setPlanSaving(true);
    try {
      const items = rawItems.map((it) => ({
        step_kind: it.step_kind === 'free' ? 'free' : 'passage',
        label: it.label.trim(),
        book_id: it.step_kind === 'free' ? 0 : Number(it.book_id),
        chapter: it.step_kind === 'free' ? 0 : Number(it.chapter),
        verse_start: it.step_kind === 'free' ? 0 : Number(it.verse_start),
        verse_end: it.step_kind === 'free' ? 0 : Number(it.verse_end),
        notes: it.notes.trim(),
      }));
      const data = await api(token, `/api/groups/${groupId}/study-plans`, {
        method: 'POST',
        body: JSON.stringify({
          title: planForm.title.trim(),
          description: planForm.description.trim(),
          items,
        }),
      });
      const newId = data?.id;
      if (newId && planFiles.length) {
        for (const f of planFiles) {
          const fd = new FormData();
          fd.append('file', f);
          await apiForm(token, `/api/groups/${groupId}/study-plans/${newId}/attachments`, fd);
        }
      }
      setPlanForm({ title: '', description: '', items: [] });
      setPlanFiles([]);
      await loadPlans();
    } catch (err) {
      setErr(err.message);
    } finally {
      setPlanSaving(false);
    }
  };

  const onPickPlanFiles = (e) => {
    const picked = [...(e.target.files || [])];
    if (!picked.length) return;
    setPlanFiles((prev) => [...prev, ...picked]);
    e.target.value = '';
  };

  const removePlanFile = (idx) => {
    setPlanFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const uploadMoreToPlan = async (e) => {
    const picked = [...(e.target.files || [])];
    e.target.value = '';
    if (!picked.length || !planDetail?.id) return;
    setPlanUploading(true);
    setErr('');
    try {
      for (const f of picked) {
        const fd = new FormData();
        fd.append('file', f);
        await apiForm(token, `/api/groups/${groupId}/study-plans/${planDetail.id}/attachments`, fd);
      }
      await openPlan(planDetail.id);
    } catch (err) {
      setErr(err.message);
    } finally {
      setPlanUploading(false);
    }
  };

  const tabStyle = (id) => ({
    padding: '0.65rem 1.1rem',
    borderRadius: '10px',
    border: '1px solid var(--panel-border)',
    background: activeTab === id ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
    color: activeTab === id ? '#fff' : 'var(--text-secondary)',
    cursor: 'pointer',
    fontWeight: activeTab === id ? 600 : 500,
    display: 'flex',
    alignItems: 'center',
    gap: '0.45rem',
    fontSize: '0.9rem',
  });

  if (loading && !group) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <Loader2 size={32} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
        <p style={{ marginTop: '1rem' }}>Cargando grupo…</p>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (err && !group) {
    return (
      <div style={{ maxWidth: '560px' }}>
        <Link to="/groups" className="glass-button" style={{ marginBottom: '1rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', textDecoration: 'none' }}>
          <ArrowLeft size={18} /> Volver
        </Link>
        <p style={{ color: '#fca5a5' }}>{err}</p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '920px', margin: '0 auto' }}>
      <Link to="/groups" className="text-secondary text-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginBottom: '1.25rem', textDecoration: 'none' }}>
        <ArrowLeft size={16} /> Todos los grupos
      </Link>

      <div className="glass-card" style={{ padding: '1.5rem 2rem', marginBottom: '1rem' }}>
        <h2 className="text-xl font-bold">{group?.name}</h2>
        <p className="text-secondary text-sm" style={{ marginTop: '0.5rem' }}>
          Código de invitación:{' '}
          <code style={{ color: 'var(--accent-color)', letterSpacing: '0.06em' }}>{group?.invite_code}</code>
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <button type="button" style={tabStyle('verses')} onClick={() => setActiveTab('verses')}>
          <BookOpen size={18} /> Versículos
        </button>
        <button type="button" style={tabStyle('chat')} onClick={() => setActiveTab('chat')}>
          <MessageCircle size={18} /> Chat
        </button>
        <button type="button" style={tabStyle('plans')} onClick={() => setActiveTab('plans')}>
          <CalendarRange size={18} /> Plan de estudio
        </button>
      </div>

      {err && (
        <div style={{ marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', fontSize: '0.9rem' }}>
          {err}
        </div>
      )}

      {activeTab === 'verses' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
            <div className="glass-card" style={{ padding: '1.25rem' }}>
              <h3 className="font-bold mb-3" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Users size={18} /> Miembros ({members.length})
              </h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {members.map((m) => (
                  <li key={m.user_id} style={{ padding: '0.4rem 0', borderBottom: '1px solid var(--panel-border)', fontSize: '0.95rem' }}>
                    <strong style={{ color: '#fff' }}>{m.username}</strong>
                    <span className="text-secondary text-xs" style={{ marginLeft: '0.5rem' }}>
                      {m.role === 'admin' ? 'Admin' : 'Miembro'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <form className="glass-card" onSubmit={shareVerse} style={{ padding: '1.25rem' }}>
              <h3 className="font-bold mb-3" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Share2 size={18} /> Compartir versículo
              </h3>
              <div style={{ display: 'grid', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <label className="text-secondary text-xs">Libro</label>
                <select className="glass-input" value={bookId} onChange={(e) => setBookId(Number(e.target.value))} style={{ width: '100%' }}>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="text-secondary text-xs">Capítulo</label>
                    <input
                      type="number"
                      className="glass-input"
                      min={1}
                      max={maxChapter}
                      value={chapter}
                      onChange={(e) => setChapter(Math.max(1, Math.min(maxChapter, Number(e.target.value) || 1)))}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label className="text-secondary text-xs">Versículo</label>
                    {verses.length === 0 ? (
                      <p className="text-secondary text-xs" style={{ padding: '0.5rem 0' }}>Cargando…</p>
                    ) : (
                      <select className="glass-input" value={verseNum} onChange={(e) => setVerseNum(Number(e.target.value))} style={{ width: '100%' }}>
                        {verses.map((v) => (
                          <option key={v.id} value={v.verse}>{v.verse}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
                <textarea
                  className="glass-input"
                  placeholder="Reflexión o comentario para el grupo…"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={4}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
              <button type="submit" className="glass-button primary" disabled={sending || !content.trim()} style={{ width: '100%' }}>
                {sending ? <Loader2 size={18} className="spin" /> : <><Send size={16} style={{ marginRight: '0.35rem', verticalAlign: 'middle' }} /> Compartir con el grupo</>}
              </button>
            </form>
          </div>

          <h3 className="font-bold mb-3">Compartido en el grupo</h3>
          {notes.length === 0 ? (
            <p className="text-secondary">Aún no hay versículos compartidos.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {notes.map((n) => (
                <div key={n.id} className="glass-card" style={{ padding: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <span style={{ color: 'var(--accent-color)', fontWeight: 600 }}>
                      {n.book_name} {n.chapter}:{n.verse}
                    </span>
                    <span className="text-secondary text-sm">{formatTime(n.created_at)}</span>
                  </div>
                  <p className="text-secondary text-sm" style={{ marginBottom: '0.75rem', fontStyle: 'italic', lineHeight: 1.5 }}>
                    {n.verse_text && `«${n.verse_text.length > 220 ? `${n.verse_text.slice(0, 220)}…` : n.verse_text}»`}
                  </p>
                  <p style={{ marginBottom: '0.5rem', lineHeight: 1.6 }}>{n.content}</p>
                  <p className="text-secondary text-xs">— {n.author}</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'chat' && (
        <div className="glass-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', minHeight: '420px' }}>
          <div style={{ flex: 1, overflowY: 'auto', maxHeight: '55vh', display: 'flex', flexDirection: 'column', gap: '0.85rem', marginBottom: '1rem' }}>
            {chatMessages.length === 0 ? (
              <p className="text-secondary text-sm">No hay mensajes aún. Saluda al grupo.</p>
            ) : (
              chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: 'flex-start',
                    maxWidth: '92%',
                    background: 'rgba(255,255,255,0.05)',
                    borderRadius: '12px',
                    padding: '0.75rem 1rem',
                    border: '1px solid var(--panel-border)',
                  }}
                >
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                    <strong style={{ color: '#fff' }}>{msg.author}</strong>
                    {' · '}
                    {formatTime(msg.created_at)}
                  </div>
                  {msg.image_url && (
                    <img
                      src={mediaUrl(msg.image_url)}
                      alt=""
                      style={{ maxWidth: '100%', maxHeight: '280px', borderRadius: '8px', marginBottom: msg.body ? '0.5rem' : 0, display: 'block' }}
                    />
                  )}
                  {msg.body && <p style={{ margin: 0, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{msg.body}</p>}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>
          {chatPreview && (
            <div style={{ position: 'relative', marginBottom: '0.75rem' }}>
              <img src={chatPreview} alt="" style={{ maxHeight: '120px', borderRadius: '8px' }} />
              <button type="button" onClick={clearImage} style={{ position: 'absolute', top: 4, right: 4, background: 'rgba(0,0,0,0.5)', border: 'none', borderRadius: '6px', padding: '4px', cursor: 'pointer', color: '#fff' }}>
                <X size={16} />
              </button>
            </div>
          )}
          <form onSubmit={sendChat} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <textarea
              className="glass-input"
              placeholder="Escribe un mensaje…"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              rows={2}
              style={{ width: '100%', resize: 'none' }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
              <label className="glass-button" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', margin: 0 }}>
                <ImagePlus size={18} />
                Imagen
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" style={{ display: 'none' }} onChange={onPickImage} />
              </label>
              <button type="submit" className="glass-button primary" disabled={chatSending || (!chatText.trim() && !chatFile)}>
                {chatSending ? <Loader2 size={18} className="spin" /> : <><Send size={16} /> Enviar</>}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'plans' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {planDetail ? (
            <div className="glass-card" style={{ padding: '1.5rem' }}>
              <button type="button" className="glass-button" style={{ marginBottom: '1rem' }} onClick={() => setPlanDetail(null)}>
                ← Volver a la lista
              </button>
              <h3 className="text-lg font-bold">{planDetail.title}</h3>
              {planDetail.description && <p className="text-secondary" style={{ marginTop: '0.5rem' }}>{planDetail.description}</p>}
              <p className="text-secondary text-xs" style={{ marginTop: '0.5rem' }}>
                Creado por {planDetail.created_by || '—'} · {formatTime(planDetail.created_at)}
              </p>
              {planDetail.attachments?.length > 0 ? (
                <div style={{ marginTop: '1rem' }}>
                  <p className="text-sm font-medium" style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Paperclip size={16} /> Material adjunto
                  </p>
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {planDetail.attachments.map((a) => (
                      <li key={a.id}>
                        <a
                          href={mediaUrl(a.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-secondary"
                          style={{ color: 'var(--accent-color)', textDecoration: 'none', fontSize: '0.9rem' }}
                        >
                          <FileText size={14} style={{ verticalAlign: 'middle', marginRight: '0.35rem' }} />
                          {a.filename}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div style={{ marginTop: '1rem', marginBottom: '0.5rem' }}>
                <label className="glass-button" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}>
                  <Paperclip size={16} />
                  {planUploading ? 'Subiendo…' : 'Añadir archivos al plan'}
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
                    style={{ display: 'none' }}
                    disabled={planUploading}
                    onChange={uploadMoreToPlan}
                  />
                </label>
              </div>
              {planDetail.items?.length > 0 ? (
                <ol style={{ marginTop: '1rem', paddingLeft: '1.25rem', lineHeight: 1.7 }}>
                  {planDetail.items.map((it) => (
                    <li key={it.id} style={{ marginBottom: '1rem' }}>
                      <strong>{it.label}</strong>
                      {it.step_kind === 'free' ? (
                        it.notes ? <p className="text-secondary text-sm" style={{ marginTop: '0.35rem', whiteSpace: 'pre-wrap' }}>{it.notes}</p> : null
                      ) : (
                        <>
                          {' — '}
                          <span style={{ color: 'var(--accent-color)' }}>
                            {it.book_name} {it.chapter}:{it.verse_start}{it.verse_end !== it.verse_start ? `–${it.verse_end}` : ''}
                          </span>
                          {it.notes ? <p className="text-secondary text-sm" style={{ marginTop: '0.35rem' }}>{it.notes}</p> : null}
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-secondary text-sm" style={{ marginTop: '1rem' }}>Este plan no tiene pasos numerados; revisa los archivos adjuntos o la descripción.</p>
              )}
            </div>
          ) : (
            <>
              <div className="glass-card" style={{ padding: '1.5rem' }}>
                <h3 className="font-bold mb-3">Planes del grupo</h3>
                {planLoading ? (
                  <Loader2 className="spin" size={22} />
                ) : plans.length === 0 ? (
                  <p className="text-secondary">No hay planes aún. Crea el primero abajo.</p>
                ) : (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                    {plans.map((p) => (
                      <li key={p.id} style={{ borderBottom: '1px solid var(--panel-border)', padding: '0.75rem 0' }}>
                        <button
                          type="button"
                          onClick={() => openPlan(p.id)}
                          style={{ background: 'none', border: 'none', color: 'var(--accent-color)', cursor: 'pointer', fontWeight: 600, textAlign: 'left', fontSize: '1rem' }}
                        >
                          {p.title}
                        </button>
                        <p className="text-secondary text-sm">
                          {p.item_count} paso{p.item_count !== 1 ? 's' : ''}
                          {(p.attachment_count ?? 0) > 0 ? ` · ${p.attachment_count} archivo${p.attachment_count !== 1 ? 's' : ''}` : ''}
                          {' · '}
                          {formatTime(p.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <form className="glass-card" style={{ padding: '1.5rem' }} onSubmit={createPlan}>
                <h3 className="font-bold mb-3" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Plus size={20} /> Nuevo plan de estudio
                </h3>
                <p className="text-secondary text-sm" style={{ marginBottom: '0.85rem' }}>
                  Combina como quieras: solo pasos bíblicos, solo texto/actividades, solo archivos (.md, .txt, .pdf), o mezcla.
                </p>
                <input
                  className="glass-input"
                  placeholder="Título del plan"
                  value={planForm.title}
                  onChange={(e) => setPlanForm((f) => ({ ...f, title: e.target.value }))}
                  style={{ width: '100%', marginBottom: '0.75rem' }}
                  maxLength={200}
                />
                <textarea
                  className="glass-input"
                  placeholder="Descripción (opcional)"
                  value={planForm.description}
                  onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))}
                  rows={2}
                  style={{ width: '100%', marginBottom: '0.85rem' }}
                />
                <p className="text-sm font-medium mb-2" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Paperclip size={16} /> Archivos de apoyo (opcional)
                </p>
                <label className="glass-button" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.65rem', fontSize: '0.85rem' }}>
                  Elegir archivos
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
                    style={{ display: 'none' }}
                    onChange={onPickPlanFiles}
                  />
                </label>
                {planFiles.length > 0 ? (
                  <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {planFiles.map((f, i) => (
                      <li key={`${f.name}-${i}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0.25rem 0' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</span>
                        <button type="button" className="glass-button" style={{ padding: '0.2rem' }} aria-label="Quitar" onClick={() => removePlanFile(i)}>
                          <X size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-secondary text-sm mb-2">Pasos (opcional si ya subes archivos)</p>
                {planForm.items.map((it, idx) => (
                  <div key={idx} style={{ border: '1px solid var(--panel-border)', borderRadius: '10px', padding: '1rem', marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <span className="text-sm text-secondary">Paso {idx + 1}</span>
                      <button
                        type="button"
                        className="glass-button"
                        style={{ padding: '0.25rem' }}
                        onClick={() => setPlanForm((f) => ({ ...f, items: f.items.filter((_, j) => j !== idx) }))}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <label className="text-xs text-secondary" style={{ display: 'block', marginBottom: '0.25rem' }}>Tipo de paso</label>
                    <select
                      className="glass-input"
                      value={it.step_kind}
                      onChange={(e) => {
                        const items = [...planForm.items];
                        const sk = e.target.value;
                        items[idx] = { ...items[idx], step_kind: sk };
                        setPlanForm((f) => ({ ...f, items }));
                      }}
                      style={{ width: '100%', marginBottom: '0.5rem' }}
                    >
                      <option value="passage">Pasaje bíblico</option>
                      <option value="free">Texto, actividad o tema (sin referencia)</option>
                    </select>
                    <input
                      className="glass-input"
                      placeholder="Etiqueta (ej. Semana 1, Discusión, Lectura en casa)"
                      value={it.label}
                      onChange={(e) => {
                        const items = [...planForm.items];
                        items[idx] = { ...items[idx], label: e.target.value };
                        setPlanForm((f) => ({ ...f, items }));
                      }}
                      style={{ width: '100%', marginBottom: '0.5rem' }}
                    />
                    {it.step_kind === 'free' ? (
                      <textarea
                        className="glass-input"
                        placeholder="Instrucciones, preguntas para el grupo, enlaces, etc."
                        value={it.notes}
                        onChange={(e) => {
                          const items = [...planForm.items];
                          items[idx] = { ...items[idx], notes: e.target.value };
                          setPlanForm((f) => ({ ...f, items }));
                        }}
                        rows={4}
                        style={{ width: '100%' }}
                      />
                    ) : (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
                          <select
                            className="glass-input"
                            value={it.book_id}
                            onChange={(e) => {
                              const items = [...planForm.items];
                              items[idx] = { ...items[idx], book_id: Number(e.target.value) };
                              setPlanForm((f) => ({ ...f, items }));
                            }}
                          >
                            {books.map((b) => (
                              <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            className="glass-input"
                            min={1}
                            placeholder="Cap."
                            value={it.chapter}
                            onChange={(e) => {
                              const items = [...planForm.items];
                              items[idx] = { ...items[idx], chapter: Number(e.target.value) || 1 };
                              setPlanForm((f) => ({ ...f, items }));
                            }}
                          />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
                          <input
                            type="number"
                            className="glass-input"
                            min={1}
                            placeholder="Vers. inicio"
                            value={it.verse_start}
                            onChange={(e) => {
                              const items = [...planForm.items];
                              items[idx] = { ...items[idx], verse_start: Number(e.target.value) || 1 };
                              setPlanForm((f) => ({ ...f, items }));
                            }}
                          />
                          <input
                            type="number"
                            className="glass-input"
                            min={1}
                            placeholder="Vers. fin"
                            value={it.verse_end}
                            onChange={(e) => {
                              const items = [...planForm.items];
                              items[idx] = { ...items[idx], verse_end: Number(e.target.value) || 1 };
                              setPlanForm((f) => ({ ...f, items }));
                            }}
                          />
                        </div>
                        <input
                          className="glass-input"
                          placeholder="Notas del paso (opcional)"
                          value={it.notes}
                          onChange={(e) => {
                            const items = [...planForm.items];
                            items[idx] = { ...items[idx], notes: e.target.value };
                            setPlanForm((f) => ({ ...f, items }));
                          }}
                          style={{ width: '100%' }}
                        />
                      </>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  className="glass-button"
                  style={{ width: '100%', marginBottom: '1rem' }}
                  onClick={() => setPlanForm((f) => ({ ...f, items: [...f.items, emptyPlanItem()] }))}
                >
                  + Añadir paso
                </button>
                <button type="submit" className="glass-button primary" style={{ width: '100%' }} disabled={planSaving}>
                  {planSaving ? <Loader2 size={18} className="spin" /> : 'Guardar plan'}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      <style>{`.spin { animation: spin 1s linear infinite; } @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export default GroupDetailPage;
