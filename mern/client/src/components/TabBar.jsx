// The bar along the bottom on phones: the everyday pages within reach of a thumb,
// everything else one tap away under More.
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const ICONS = {
  plan: <><circle cx="6" cy="18" r="2.4" /><circle cx="18" cy="6" r="2.4" /><path d="M8.4 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.6" /></>,
  live: <><rect x="4.5" y="4.5" width="15" height="12.5" rx="3" /><path d="M4.5 11.5h15M8 17v2.5M16 17v2.5" /></>,
  departures: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  trips: <path d="M7 4.5h10a1 1 0 0 1 1 1v14l-6-4-6 4v-14a1 1 0 0 1 1-1z" />,
  driver: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.2" /><path d="M4.3 10.5l5.6 1M19.7 10.5l-5.6 1M12 14.2V20" /></>,
  admin: <path d="M5 19.5v-6M12 19.5v-15M19 19.5v-9.5" />,
  more: <><path d="M4.5 8h15M4.5 16h15" /></>,
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name]}
    </svg>
  );
}

export default function TabBar({ links, role, alerts }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const { pathname } = useLocation();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc); };
  }, [open]);

  const own = role === 'admin' ? { to: '/admin', icon: 'admin' } : role === 'driver' ? { to: '/driver', icon: 'driver' } : { to: '/trips', icon: 'trips' };
  const tabs = [{ to: '/', icon: 'plan' }, { to: '/live', icon: 'live' }, { to: '/departures', icon: 'departures' }, own]
    .map((t) => ({ ...t, ...links.find((l) => l.to === t.to) }));
  const rest = links.filter((l) => !tabs.some((t) => t.to === l.to));
  const inRest = rest.some((l) => l.to === pathname);

  return (
    <nav className="tab-bar" aria-label="Main" ref={box}>
      {open && (
        <ul className="tab-more" id="tab-more">
          {rest.map((l) => (
            <li key={l.to}>
              <NavLink to={l.to} onClick={() => setOpen(false)}>
                {l.label}
                {l.to === '/alerts' && alerts > 0 && <span className="nav-count" aria-label={`${alerts} active`}>{alerts}</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
      <ul className="tab-list">
        {tabs.map((t) => (
          <li key={t.to}><NavLink className="tab" to={t.to} end={t.end}><Icon name={t.icon} /><span>{t.label}</span></NavLink></li>
        ))}
        <li>
          <button type="button" className={`tab${inRest || open ? ' active' : ''}`} aria-expanded={open} aria-controls="tab-more" onClick={() => setOpen(!open)}>
            <Icon name="more" /><span>More</span>
            {alerts > 0 && <span className="tab-dot"><span className="visually-hidden">{alerts} active alerts</span></span>}
          </button>
        </li>
      </ul>
    </nav>
  );
}
