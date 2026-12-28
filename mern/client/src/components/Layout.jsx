import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { alertScope } from '../lib/journey.js';
import { InstallButton, OfflineNote } from './AppStatus.jsx';
import TabBar from './TabBar.jsx';
import ThemeMenu from './ThemeMenu.jsx';

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 18 L10 12 L20 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="4" cy="18" r="2.6" fill="var(--bg)" stroke="currentColor" strokeWidth="2" />
      <circle cx="20" cy="12" r="2.6" fill="var(--bg)" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function AccountMenu() {
  const { user, isAdmin, signOut } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!user) return <Link className="header-signin" to="/signin">Sign in</Link>;

  return (
    <div className="account-menu" ref={box}>
      <button type="button" className="avatar-button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>
        <span className="visually-hidden">Account menu for {user.name}</span>
      </button>
      {open && (
        <div className="account-popover">
          <p className="account-who"><strong>{user.name}</strong><span>{user.email}</span>{user.role !== 'student' && <span className="role-pill">{user.role === 'admin' ? 'Admin' : 'Driver'}</span>}</p>
          <Link to="/trips" onClick={() => setOpen(false)}>My trips</Link>
          {isAdmin && <Link to="/admin" onClick={() => setOpen(false)}>Dashboard</Link>}
          {user.role === 'driver' && <Link to="/driver" onClick={() => setOpen(false)}>Driver screen</Link>}
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              try { await signOut(); toast('Signed out.'); navigate('/'); } catch (e) { toast(e.message); }
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function AlertBanner() {
  const { activeAlerts } = useNetwork();
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem('shuttle.bannerHidden') || ''; } catch { return ''; }
  });
  const serious = activeAlerts.filter((a) => a.severity !== 'info');
  const key = serious.map((a) => a.id).join(',');
  if (!serious.length || hidden === key) return null;
  const first = serious[0];
  return (
    <div className={`alert-banner is-${first.severity}`} role="status">
      <div className="container alert-banner-inner">
        <p>
          <strong>{first.title}</strong>
          <span className="alert-banner-scope"> · {alertScope(first)}</span>
          {serious.length > 1 && <span className="alert-banner-more"> and {serious.length - 1} more</span>}
        </p>
        <Link to="/alerts">Details</Link>
        <button
          type="button"
          className="banner-close"
          aria-label="Hide alerts banner"
          onClick={() => { setHidden(key); try { sessionStorage.setItem('shuttle.bannerHidden', key); } catch { /* ignore */ } }}
        >
          ×
        </button>
      </div>
    </div>
  );
}

const LINKS = [
  { to: '/', label: 'Plan', end: true },
  { to: '/live', label: 'Live' },
  { to: '/departures', label: 'Departures' },
  { to: '/routes', label: 'Routes' },
  { to: '/seats', label: 'Seats' },
  { to: '/alerts', label: 'Alerts' },
  { to: '/trips', label: 'My trips' },
];

export default function Layout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { isAdmin, user } = useAuth();
  const { activeAlerts } = useNetwork();
  const location = useLocation();
  const main = useRef(null);

  // Close the mobile menu and move focus to the page after navigation. A new page starts at the
  // top; going back returns to where the reader was.
  const cameBack = useNavigationType() === 'POP';
  const places = useRef({});
  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: (cameBack && places.current[location.pathname]) || 0, behavior: 'instant' });
    main.current?.focus({ preventScroll: true });
    const remember = () => { places.current[location.pathname] = window.scrollY; };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [location.pathname]);

  const links = isAdmin ? [...LINKS, { to: '/admin', label: 'Dashboard' }]
    : user?.role === 'driver' ? [...LINKS.filter((l) => l.to !== '/trips'), { to: '/driver', label: 'Driver' }] : LINKS;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="Campus Shuttle home">
            <BrandMark />
            <span>Campus Shuttle</span>
          </Link>
          <nav id="site-nav" className={`site-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main">
            <ul>
              {links.map((l) => (
                <li key={l.to}>
                  <NavLink to={l.to} end={l.end}>
                    {l.label}
                    {l.to === '/alerts' && activeAlerts.length > 0 && <span className="nav-count" aria-label={`${activeAlerts.length} active`}>{activeAlerts.length}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="header-end">
            <ThemeMenu />
            <AccountMenu />
            <button className="menu-button" type="button" aria-expanded={menuOpen} aria-controls="site-nav" onClick={() => setMenuOpen(!menuOpen)}>
              <span className="visually-hidden">Menu</span>
              <span className="menu-icon" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <OfflineNote />
      <AlertBanner />
      <main id="main" ref={main} tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <p>Campus Shuttle</p>
          <InstallButton />
          <p>Sample data, not an official NUST service.</p>
        </div>
      </footer>
      <TabBar links={links} role={user?.role} alerts={activeAlerts.length} />
    </>
  );
}
