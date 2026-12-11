import { Bell, CalendarDays, CalendarPlus, LayoutDashboard, LogOut, Menu, Settings, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { api, errorMessage } from '../api';
import { useSession } from '../session';
import { Brand } from './Brand';

const links = [
  { path: '/', label: 'Dashboard', Icon: LayoutDashboard },
  { path: '/calendar', label: 'Calendar', Icon: CalendarDays },
  { path: '/events', label: 'Events', Icon: CalendarPlus },
  { path: '/notifications', label: 'Notifications', Icon: Bell },
  { path: '/settings', label: 'Settings', Icon: Settings },
];

export function Layout() {
  const { user, setUser } = useSession();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await api.signOut();
      setUser(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace">
    <a className="skip-link" href="#content">Skip to content</a>
    <aside id="workspace-nav" className={'sidebar' + (menuOpen ? ' open' : '')}>
      <Brand />
      <nav aria-label="Workspace">
        {links.map(({ path, label, Icon }) => <NavLink key={path} end={path === '/'} to={path} onClick={() => setMenuOpen(false)}>
          <Icon size={18} />{label}
        </NavLink>)}
      </nav>
      <div className="sidebar-footer">
        <span className="avatar" aria-hidden="true">{Array.from(user.name)[0]?.toLocaleUpperCase()}</span>
        <span className="profile"><strong>{user.name}</strong><small>{user.email}</small></span>
        <button className="icon-button" aria-label="Sign out" title="Sign out" disabled={busy} onClick={() => void signOut()}>
          <LogOut size={18} />
        </button>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-expanded={menuOpen} aria-controls="workspace-nav"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <span>{links.find((link) => link.path === pathname || pathname.startsWith(link.path + '/'))?.label ?? (pathname.startsWith('/day/') ? 'My Day' : 'LifeOS')}</span>
      </header>
      <main id="content" className="content" tabIndex={-1}>
        {error && <p className="error" role="alert">{error}</p>}
        <Outlet />
      </main>
    </div>
  </div>;
}
