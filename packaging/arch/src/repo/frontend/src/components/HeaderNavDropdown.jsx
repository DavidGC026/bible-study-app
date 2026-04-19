import React, { useState, useRef, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { MAIN_NAV_ITEMS, MAIN_NAV_SETTINGS } from '../config/mainNav';

function HeaderNavDropdown({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const afterNav = () => {
    setOpen(false);
    onNavigate?.();
  };

  const linkStyle = ({ isActive }) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    padding: '0.65rem 0.75rem',
    borderRadius: '10px',
    color: isActive ? '#fff' : 'var(--text-secondary)',
    background: isActive ? 'linear-gradient(90deg, rgba(59, 130, 246, 0.18), transparent)' : 'transparent',
    borderLeft: isActive ? '3px solid var(--accent-color)' : '3px solid transparent',
    fontWeight: isActive ? 600 : 500,
    textDecoration: 'none',
    fontSize: '0.9rem',
    transition: 'background 0.2s ease',
  });

  const { Icon: SettingsIcon, label: settingsLabel, path: settingsPath } = MAIN_NAV_SETTINGS;

  return (
    <div className="app-header-nav-root" ref={rootRef}>
      <button
        type="button"
        className="app-header-nav-trigger glass-button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="app-header-nav-menu"
        id="app-header-nav-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        <img
          src="/icon.PNG?v=5"
          alt=""
          width={32}
          height={32}
          decoding="async"
          className="app-header-nav-trigger-icon"
        />
        <span className="app-header-nav-brand">
          Templo<span className="app-header-nav-brand-accent">OS</span>
        </span>
        <ChevronDown
          size={18}
          className={`app-header-nav-chevron${open ? ' app-header-nav-chevron--open' : ''}`}
          aria-hidden
        />
      </button>
      {open && (
        <div
          className="app-header-nav-panel glass-panel"
          id="app-header-nav-menu"
          role="menu"
          aria-labelledby="app-header-nav-trigger"
        >
          <p className="app-header-nav-tagline text-secondary">Estudio Colaborativo</p>
          <ul className="app-header-nav-list">
            {MAIN_NAV_ITEMS.map(({ Icon, label, path }) => (
              <li key={path} role="none">
                <NavLink
                  to={path}
                  end={path === '/'}
                  role="menuitem"
                  onClick={afterNav}
                  style={linkStyle}
                >
                  <Icon size={20} style={{ color: 'inherit', flexShrink: 0 }} />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="app-header-nav-footer">
            <NavLink to={settingsPath} role="menuitem" onClick={afterNav} style={linkStyle}>
              <SettingsIcon size={20} style={{ color: 'inherit', flexShrink: 0 }} />
              {settingsLabel}
            </NavLink>
          </div>
        </div>
      )}
    </div>
  );
}

export default HeaderNavDropdown;
