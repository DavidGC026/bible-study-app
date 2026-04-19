import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MessageSquarePlus, Maximize2, X, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getDebateWebSocketURL } from '../config';

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function NotesPanel({ selectedVerse }) {
  const { token } = useAuth();
  const [noteInput, setNoteInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [wsStatus, setWsStatus] = useState('idle');
  const [compactMode, setCompactMode] = useState(false);
  const wsRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    setMessages([]);
  }, [selectedVerse?.id, selectedVerse?.bookId, selectedVerse?.chapter, selectedVerse?.verse]);

  useEffect(() => {
    if (!token || !selectedVerse?.bookId || !selectedVerse?.chapter || !selectedVerse?.verse) {
      setWsStatus('no-auth');
      return;
    }

    const url = getDebateWebSocketURL(
      token,
      selectedVerse.bookId,
      selectedVerse.chapter,
      selectedVerse.verse
    );

    setWsStatus('connecting');
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => setWsStatus('open');
    ws.onclose = () => {
      setWsStatus((s) => (s === 'open' ? 'closed' : s));
      if (wsRef.current === ws) wsRef.current = null;
    };
    ws.onerror = () => setWsStatus('error');
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'chat' && data.username && data.text) {
          setMessages((prev) => [
            ...prev,
            {
              id: `${data.time}-${data.username}-${prev.length}`,
              author: data.username,
              text: data.text,
              time: formatTime(data.time),
              iso: data.time,
            },
          ]);
        }
      } catch {
        /* ignore */
      }
    };

    return () => {
      wsRef.current = null;
      ws.close();
    };
  }, [token, selectedVerse?.bookId, selectedVerse?.chapter, selectedVerse?.verse]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const sendMessage = useCallback(() => {
    const text = noteInput.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'chat', text }));
    setNoteInput('');
  }, [noteInput]);

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const statusLabel =
    wsStatus === 'open'
      ? 'En vivo'
      : wsStatus === 'connecting'
        ? 'Conectando…'
        : wsStatus === 'error'
          ? 'Error de conexión'
          : wsStatus === 'closed'
            ? 'Desconectado'
            : !token
              ? 'Inicia sesión'
              : '—';

  return (
    <div className={`glass-card notes-debate-panel${compactMode ? ' notes-debate-panel--compact' : ''}`} style={{
      display: 'flex',
      flexDirection: 'column',
      padding: '0',
      overflow: 'hidden'
    }}>
      <div style={{
        padding: '1.2rem',
        borderBottom: '1px solid var(--panel-border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: 'rgba(37, 99, 235, 0.05)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
          <div style={{ background: 'var(--accent-glow)', padding: '0.5rem', borderRadius: '8px' }}>
            <MessageSquarePlus size={18} color="var(--accent-color)" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 className="font-bold text-lg">Debate en Vivo</h3>
              <span className={`ui-badge ${wsStatus === 'open' ? 'ui-badge--success' : ''}`}>
                {statusLabel}
              </span>
            </div>
            {selectedVerse && (
              <p className="text-sm text-secondary">
                {selectedVerse.book} {selectedVerse.chapter}:{selectedVerse.verse}
              </p>
            )}
          </div>
        </div>
        <div className="notes-debate-panel__controls">
          <button
            type="button"
            className="glass-button"
            title={compactMode ? 'Expandir panel' : 'Compactar panel'}
            onClick={() => setCompactMode((prev) => !prev)}
          >
            <Maximize2 size={16} />
          </button>
          <button
            type="button"
            className="glass-button"
            title="Limpiar mensajes locales"
            onClick={() => setMessages([])}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {selectedVerse && (
        <div style={{
          padding: '1rem 1.5rem',
          background: 'rgba(59, 130, 246, 0.08)',
          borderBottom: '1px solid var(--panel-border)',
          fontStyle: 'italic',
          fontFamily: "'Georgia', serif",
          fontSize: '0.95rem',
          lineHeight: 1.6
        }}>
          <sup style={{ color: 'var(--accent-color)', fontWeight: 'bold', marginRight: '0.3rem' }}>
            {selectedVerse.verse}
          </sup>
          {selectedVerse.text}
        </div>
      )}

      <div
        ref={listRef}
        className="notes-debate-panel__messages"
        style={{ flex: 1, overflowY: 'auto', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
      >
        {!token && (
          <p className="text-secondary" role="status" style={{ fontSize: '0.9rem' }}>
            Inicia sesión para enviar y recibir mensajes del debate sobre este versículo.
          </p>
        )}
        {token && selectedVerse && messages.length === 0 && wsStatus === 'open' && (
          <p className="text-secondary" role="status" style={{ fontSize: '0.9rem' }}>
            Nadie ha escrito aún en esta sala. Sé el primero.
          </p>
        )}
        {messages.map((note) => (
          <div key={note.id} style={{ display: 'flex', gap: '1rem' }}>
            <div style={{
              width: '2.2rem',
              height: '2.2rem',
              borderRadius: '50%',
              background: 'rgba(59, 130, 246, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.95rem',
              fontWeight: 'bold',
              color: 'var(--accent-color)',
              flexShrink: 0
            }}>
              {(note.author && note.author[0]) ? note.author[0].toUpperCase() : '?'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem', gap: '0.5rem' }}>
                <span className="font-bold" style={{ color: '#fff' }}>{note.author}</span>
                <span className="text-sm text-secondary">{note.time}</span>
              </div>
              <div style={{
                background: 'rgba(255, 255, 255, 0.05)',
                padding: '1rem',
                borderRadius: '0 12px 12px 12px',
                border: '1px solid var(--panel-border)',
                lineHeight: 1.5,
                wordBreak: 'break-word'
              }}>
                {note.text}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{
        padding: '1.2rem',
        borderTop: '1px solid var(--panel-border)',
        background: 'rgba(0,0,0,0.2)'
      }}>
        <div style={{ position: 'relative' }}>
          <textarea
            className="glass-input notes-debate-panel__input"
            placeholder={
              !token
                ? 'Inicia sesión para participar…'
                : selectedVerse
                  ? `Tu mensaje sobre ${selectedVerse.book} ${selectedVerse.chapter}:${selectedVerse.verse}…`
                  : 'Selecciona un versículo para debatir…'
            }
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            onKeyDown={onKeyDown}
            disabled={!token || !selectedVerse || wsStatus !== 'open'}
            style={{
              width: '100%',
              minHeight: '80px',
              resize: 'none',
              paddingRight: '3rem',
              borderRadius: '12px',
              opacity: (!token || !selectedVerse || wsStatus !== 'open') ? 0.6 : 1
            }}
          />
          <button
            type="button"
            className="glass-button primary"
            onClick={sendMessage}
            disabled={!token || !selectedVerse || wsStatus !== 'open' || !noteInput.trim()}
            style={{
              position: 'absolute',
              right: '0.8rem',
              bottom: '1rem',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              padding: 0
            }}
          >
            <Send size={16} style={{ marginLeft: '-2px' }} />
          </button>
        </div>
        <p className="text-secondary" style={{ fontSize: '0.75rem', marginTop: '0.5rem', textAlign: 'right' }}>
          Enter envía · Shift+Enter nueva línea
        </p>
      </div>

    </div>
  );
}

export default NotesPanel;
