import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { MAIN_NAV_ITEMS, MAIN_NAV_SETTINGS } from '../config/mainNav';

function Sidebar({
  mobileOpen,
  collapsed,
  desktopHidden,
  isNarrow,
  desktopMode,
  onToggleDesktop,
  onCloseMobile
}) {
  const handleNav = () => {
    onCloseMobile?.();
  };

  if (desktopHidden) {
    return null;
  }

  const { Icon: SettingsIcon, label: settingsLabel, path: settingsPath } = MAIN_NAV_SETTINGS;

  return (
    <>
      {mobileOpen && (
        <div className="sidebar-backdrop" role="presentation" onClick={onCloseMobile} />
      )}
      <aside
        className={`glass-panel app-sidebar${mobileOpen ? ' app-sidebar--open' : ''}${collapsed ? ' app-sidebar--collapsed' : ''}`}
        style={{
          width: collapsed ? '78px' : 'var(--nav-width)',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          padding: collapsed ? '1.35rem 0.65rem' : '2rem 1rem',
        }}
      >
      <div style={{ padding: collapsed ? '0 0.2rem' : '0 1rem', marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '0.75rem', justifyContent: !isNarrow ? 'space-between' : (collapsed ? 'center' : 'flex-start') }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '0.75rem', minWidth: 0 }}>
        <img
          src="/icon.PNG?v=5"
          alt=""
          width={44}
          height={44}
          decoding="async"
          style={{
            borderRadius: '12px',
            objectFit: 'cover',
            flexShrink: 0,
            boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
          }}
        />
        {!collapsed && <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, letterSpacing: '1px', margin: 0 }}>
            Templo<span style={{ color: 'var(--accent-color)' }}>OS</span>
          </h2>
          <p className="text-secondary" style={{ fontSize: '0.85rem', marginTop: '0.2rem', marginBottom: 0 }}>
            Estudio Colaborativo
          </p>
        </div>}
        </div>
        {!isNarrow && (
          <button
            type="button"
            className="glass-button sidebar-brand-toggle"
            aria-label={
              desktopMode === 'expanded'
                ? 'Contraer menú lateral'
                : desktopMode === 'collapsed'
                  ? 'Ocultar menú lateral'
                  : 'Mostrar menú lateral'
            }
            title={
              desktopMode === 'expanded'
                ? 'Contraer menú lateral'
                : desktopMode === 'collapsed'
                  ? 'Ocultar menú lateral'
                  : 'Mostrar menú lateral'
            }
            onClick={onToggleDesktop}
          >
            {desktopMode === 'expanded' ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        )}
      </div>

      <nav style={{ flex: 1 }}>
        <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {MAIN_NAV_ITEMS.map(({ Icon, label, path }) => (
            <li key={path}>
              <NavLink
                to={path}
                end={path === '/'}
                onClick={handleNav}
                style={({ isActive }) => ({
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: collapsed ? 'center' : 'flex-start',
                  gap: collapsed ? 0 : '1rem',
                  padding: collapsed ? '0.75rem' : '1rem',
                  borderRadius: '12px',
                  color: isActive ? '#fff' : 'var(--text-secondary)',
                  background: isActive ? 'linear-gradient(90deg, rgba(59, 130, 246, 0.15), transparent)' : 'transparent',
                  borderLeft: isActive ? '3px solid var(--accent-color)' : '3px solid transparent',
                  transition: 'all 0.3s ease',
                  fontWeight: isActive ? 600 : 500,
                  textDecoration: 'none'
                })}
              >
                <Icon size={20} style={{ color: 'inherit' }} />
                {!collapsed && label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div style={{ marginTop: 'auto', borderTop: '1px solid var(--panel-border)', paddingTop: '1.5rem' }}>
        <NavLink
          to={settingsPath}
          onClick={handleNav}
          style={({ isActive }) => ({
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: collapsed ? 0 : '1rem',
            color: isActive ? '#fff' : 'var(--text-secondary)',
            padding: collapsed ? '0.75rem' : '1rem',
            width: '100%',
            textAlign: 'left',
            borderRadius: '12px',
            transition: 'all 0.2s ease',
            textDecoration: 'none',
            background: isActive ? 'rgba(255,255,255,0.06)' : 'transparent',
            borderLeft: isActive ? '3px solid var(--accent-color)' : '3px solid transparent',
            fontWeight: isActive ? 600 : 500,
          })}
        >
          <SettingsIcon size={20} style={{ color: 'inherit' }} />
          {!collapsed && <span>{settingsLabel}</span>}
        </NavLink>
      </div>
    </aside>
    </>
  );
}

export default Sidebar;
