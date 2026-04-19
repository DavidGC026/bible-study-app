import { normalizeBaseUrl } from './subsonic';

export const NAV_LS = {
  base: 'temploos_navidrome_url',
  user: 'temploos_navidrome_user',
  pass: 'temploos_navidrome_pass',
};

/** Sesión Navidrome guardada en localStorage (solo navegador del usuario). */
export function getNavidromeSession() {
  const b = localStorage.getItem(NAV_LS.base);
  const u = localStorage.getItem(NAV_LS.user);
  const p = localStorage.getItem(NAV_LS.pass);
  if (!b || !u || !p) return null;
  return {
    baseUrl: normalizeBaseUrl(b),
    creds: { user: u.trim(), password: p },
  };
}
