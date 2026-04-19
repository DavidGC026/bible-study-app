import React, { createContext, useContext, useState, useEffect } from 'react';
import { API_BASE } from '../config';

const AuthContext = createContext(null);

const TOKEN_KEY = 'token';
const USER_KEY = 'auth_user';

function readCachedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw);
    if (u && typeof u === 'object' && u.id) return u;
  } catch {
    /* ignore */
  }
  return null;
}

function persistUser(u) {
  try {
    if (u) localStorage.setItem(USER_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Decodifica el payload de un JWT (sin verificar la firma).
 * Lo usamos solo para rehidratar la sesión offline a partir del token —
 * la validación criptográfica la sigue haciendo el servidor en cada request.
 */
function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join(''),
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function userFromToken(token) {
  const p = decodeJwtPayload(token);
  if (!p || !p.sub) return null;
  if (p.exp && Date.now() / 1000 > p.exp) return null;
  return {
    id: p.sub,
    username: p.username || p.email || 'Usuario',
    email: p.email || '',
  };
}

function tokenExpired(token) {
  const p = decodeJwtPayload(token);
  if (!p || !p.exp) return false;
  return Date.now() / 1000 > p.exp;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => {
    const t = localStorage.getItem(TOKEN_KEY);
    if (t && tokenExpired(t)) {
      localStorage.removeItem(TOKEN_KEY);
      persistUser(null);
      return null;
    }
    return t;
  });
  /**
   * Inicializamos `user` con (en este orden):
   *   1. el user_cacheado en localStorage (versiones >= 1.0.5)
   *   2. los claims del propio JWT (rehidratación offline incluso para usuarios viejos)
   *   3. null
   */
  const [user, setUser] = useState(() => {
    const cached = readCachedUser();
    if (cached) return cached;
    const t = localStorage.getItem(TOKEN_KEY);
    if (t) {
      const fromTok = userFromToken(t);
      if (fromTok) {
        persistUser(fromTok);
        return fromTok;
      }
    }
    return null;
  });
  // No bloqueamos la app esperando /me; siempre arrancamos con lo que sepamos en local.
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) {
      setUser(null);
      persistUser(null);
      return undefined;
    }

    let cancelled = false;
    fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          localStorage.removeItem(TOKEN_KEY);
          persistUser(null);
          setToken(null);
          setUser(null);
          return;
        }
        if (!res.ok) return; // 5xx u otros: mantenemos sesión local
        const data = await res.json();
        if (cancelled) return;
        setUser(data);
        persistUser(data);
      })
      .catch(() => {
        // Sin red: nos quedamos con la sesión local. No hacemos nada.
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const login = async (email, password) => {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al iniciar sesión');

    localStorage.setItem(TOKEN_KEY, data.token);
    persistUser(data.user);
    setToken(data.token);
    setUser(data.user);
    return data;
  };

  const register = async (username, email, password) => {
    const res = await fetch(`${API_BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al registrarse');

    localStorage.setItem(TOKEN_KEY, data.token);
    persistUser(data.user);
    setToken(data.token);
    setUser(data.user);
    return data;
  };

  const logout = async () => {
    try {
      const { clearAllUserData } = await import('../lib/db');
      await clearAllUserData();
    } catch {
      /* ignore */
    }
    localStorage.removeItem(TOKEN_KEY);
    persistUser(null);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
