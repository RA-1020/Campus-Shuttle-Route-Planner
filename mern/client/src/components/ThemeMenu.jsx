import { useEffect, useRef, useState } from 'react';

const KEY = 'campusShuttle.theme';
const OPTIONS = [
  { value: 'auto', label: 'Auto', hint: 'Match this device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function readTheme() {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

// Sets data-theme on <html> (none means follow the system) and the browser's bar colour.
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    if (!meta.dataset.original) meta.dataset.original = meta.content;
    meta.content = theme === 'auto' ? meta.dataset.original : theme === 'dark' ? '#000000' : '#ffffff';
  });
  try {
    if (theme === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch { /* storage blocked: the choice lasts until reload */ }
}

function Icon({ theme }) {
  if (theme === 'light') {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10 2.2v2M10 15.8v2M2.2 10h2M15.8 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M4.5 15.5l1.4-1.4M14.1 5.9l1.4-1.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === 'dark') {
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M15.5 12.6A6.5 6.5 0 0 1 7.4 4.5a6.5 6.5 0 1 0 8.1 8.1z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 3.4a6.6 6.6 0 0 1 0 13.2z" fill="currentColor" />
    </svg>
  );
}

export default function ThemeMenu() {
  const [theme, setTheme] = useState(readTheme);
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => { applyTheme(theme); }, [theme]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const current = OPTIONS.find((o) => o.value === theme);
  return (
    <div className="theme-menu" ref={box}>
      <button type="button" className="icon-button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)} title={`Appearance: ${current.label}`}>
        <Icon theme={theme} />
        <span className="visually-hidden">Appearance: {current.label}</span>
      </button>
      {open && (
        <div className="account-popover theme-popover" role="radiogroup" aria-label="Appearance">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={theme === o.value}
              className="theme-option"
              onClick={() => { setTheme(o.value); setOpen(false); }}
            >
              <Icon theme={o.value} />
              <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
              {theme === o.value && <span className="theme-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
