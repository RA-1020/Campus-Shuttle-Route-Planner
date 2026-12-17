// Small building blocks shared by every page.
import { useId, useState } from 'react';
import { WEEK, dayCodeFor, getStops } from '../lib/planner.js';

export function RouteBadge({ route }) {
  return <span className="route-badge" style={{ '--route': route.color }}>{route.name}</span>;
}

export function Swatch({ color }) {
  return <span className="swatch" style={{ '--route': color }} aria-hidden="true" />;
}

export function RouteChain({ routes }) {
  return routes.map((route, i) => (
    <span key={`${route.id}-${i}`} className="route-chain-item">
      {i > 0 && <span className="route-sep" aria-hidden="true">›</span>}
      <RouteBadge route={route} />
    </span>
  ));
}

export function Tag({ tone = 'busy', children }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function Spinner({ label = 'Loading' }) {
  return <span className="spinner" role="img" aria-label={label} />;
}

// One component for the loading, empty and error states.
export function StatusPanel({ kind = 'empty', title, text, action, children, compact = false }) {
  return (
    <div className={`status-panel status-${kind}${compact ? ' is-compact' : ''}`} role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'loading' && <Spinner />}
      {title && <p className="status-title">{title}</p>}
      {text && <p className="status-text">{text}</p>}
      {children}
      {action}
    </div>
  );
}

export function LoadError({ error, onRetry, what = 'this page' }) {
  return (
    <StatusPanel
      kind="error"
      title={`Could not load ${what}.`}
      text={error?.message}
      action={onRetry && <button type="button" className="button button-quiet" onClick={() => onRetry()}>Try again</button>}
    />
  );
}

// Skeleton rows while lists load, so the layout does not jump.
export function Skeleton({ rows = 3, height = 72 }) {
  return (
    <ul className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <li key={i} className="skeleton" style={{ height }} />)}
    </ul>
  );
}

export function Field({ label, error, hint, children, className = '', id }) {
  const auto = useId();
  const fieldId = id || auto;
  const errorId = `${fieldId}-error`;
  const child = typeof children === 'function'
    ? children({ id: fieldId, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': error ? errorId : undefined })
    : children;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={fieldId}>{label}</label>
      {child}
      {hint && !error && <p className="field-hint">{hint}</p>}
      <p className="field-error" id={errorId} aria-live="polite">{error || ''}</p>
    </div>
  );
}

export function FormError({ message }) {
  return <p className="form-error" role="alert">{message || ''}</p>;
}

const KIND_GROUPS = [
  { kind: 'hostel', label: 'Hostels' },
  { kind: 'academic', label: 'Schools' },
  { kind: 'facility', label: 'Around campus' },
  { kind: 'gate', label: 'Gates' },
];

export function StopOptions({ only }) {
  const stops = getStops().filter((s) => !only || only.includes(s.id));
  return KIND_GROUPS.map((group) => {
    const list = stops.filter((s) => s.kind === group.kind).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return null;
    return (
      <optgroup key={group.kind} label={group.label}>
        {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </optgroup>
    );
  });
}

// M T W T F: radios (one day) or checkboxes (several).
export function DayPicker({ multiple = false, value, onChange, name, invalid }) {
  const today = dayCodeFor(new Date());
  const prefix = useId();
  const selected = multiple ? value : [value];
  const toggle = (code) => {
    if (!multiple) return onChange(code);
    onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  };
  return (
    <div className="day-picker" aria-invalid={invalid ? 'true' : undefined}>
      {WEEK.map((day) => {
        const id = `${prefix}-${day.code}`;
        const isToday = day.code === today;
        return (
          <span key={day.code} className="day-option">
            <input
              type={multiple ? 'checkbox' : 'radio'}
              id={id}
              name={name}
              value={day.code}
              checked={selected.includes(day.code)}
              onChange={() => toggle(day.code)}
            />
            <label htmlFor={id} className={isToday ? 'is-today' : ''} title={day.long + (isToday ? ' (today)' : '')}>
              <span aria-hidden="true">{day.letter}</span>
              <span className="visually-hidden">{day.long}{isToday ? ', today' : ''}</span>
            </label>
          </span>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, children }) {
  const id = useId();
  return (
    <label className="toggle" htmlFor={id}>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{children}</span>
    </label>
  );
}

// Segmented control, e.g. Current / Upcoming / Ended.
export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className="segment"
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="segment-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// A button that asks "Are you sure?" inline, no browser dialog.
export function ConfirmButton({ onConfirm, children, confirmText = 'Delete', label, className = '' }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={`trip-action trip-action-danger ${className}`} aria-label={label} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="confirm-row" role="group" aria-label="Confirm">
      <button
        type="button"
        className="trip-action trip-action-danger is-strong"
        disabled={busy}
        autoFocus
        onClick={async () => {
          setBusy(true);
          try { await onConfirm(); } finally { setBusy(false); setAsking(false); }
        }}
      >
        {busy ? 'Removing…' : confirmText}
      </button>
      <button type="button" className="trip-action" onClick={() => setAsking(false)}>Keep</button>
    </span>
  );
}

export function PageHead({ title, lede, children }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </header>
  );
}

export function timeAgo(date) {
  const minutes = Math.round((Date.now() - new Date(date)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function formatDate(date, withTime = true) {
  return new Date(date).toLocaleString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
    ...(withTime ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
  });
}
