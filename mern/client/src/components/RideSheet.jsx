// The panel over the full-screen map while a phone rides along with a shuttle.
// Closed it shows the seats and the next stop; pulled up it lists the stops ahead.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BenchSeats } from './Seats.jsx';
import { RouteBadge, Tag } from './ui.jsx';
import { stopName, stopsAhead } from '../lib/journey.js';

const SWIPE = 48; // pixels before a drag counts

export default function RideSheet({ v, id, direction, connection, paused, onRecentre, onClose, onHeight }) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(0);
  const box = useRef(null);
  const start = useRef(null);

  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  // Tell the map how much of it is covered, so the shuttle stays in the visible part.
  useEffect(() => {
    // On its side a phone shows the sheet in a corner, which covers nothing worth moving for.
    const report = () => { const el = box.current; onHeight(el && el.offsetWidth > window.innerWidth * 0.6 ? el.offsetHeight : 0); };
    const size = new ResizeObserver(report);
    size.observe(box.current);
    return () => size.disconnect();
  }, [onHeight]);

  const down = (e) => {
    if (e.target.closest('.ride-close, a')) return;
    start.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => { if (start.current !== null) setDrag(Math.max(open ? 0 : -40, e.clientY - start.current)); };
  const up = (e) => {
    if (start.current === null) return;
    const by = e.clientY - start.current;
    start.current = null;
    setDrag(0);
    if (by < -SWIPE) setOpen(true);
    else if (by > SWIPE) { if (open) setOpen(false); else onClose(); }
    else if (Math.abs(by) < 6) setOpen(!open);
  };
  const cancel = () => { start.current = null; setDrag(0); };

  const free = v ? v.seats - v.occupied : 0;
  const ahead = v && direction ? stopsAhead(v, direction) : [];
  const next = ahead[0];
  const here = v && direction && !v.moving ? direction.stops[v.stopIndex] : null;

  return (
    <div
      ref={box}
      className={`ride-sheet${open ? ' is-open' : ''}${drag ? ' is-dragging' : ''}`}
      style={{ '--route': direction?.route.color, transform: drag ? `translateY(${drag}px)` : undefined }}
      role="dialog"
      aria-label={`Riding along with ${id}`}
      tabIndex={-1}
    >
      {paused && v && <button type="button" className="ride-recentre" onClick={onRecentre}>Re-centre on {id}</button>}
      <div className="ride-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
        <span className="ride-grip" aria-hidden="true" />
        <div className="ride-title">
          <strong className="vehicle-id">{id}</strong>
          {direction && <RouteBadge route={direction.route} />}
          <button type="button" className="ride-close" aria-label="Close and go back to the list" onClick={onClose}>×</button>
        </div>
        {!v && <p className="ride-next">Finding this shuttle…</p>}
        {v && (
          <>
            <div className="ride-seats">
              <p className="vehicle-free"><strong>{free}</strong> of {v.seats} seats free</p>
              <BenchSeats benches={v.benches} zones={v.zones} compact />
            </div>
            <p className="ride-next">
              {here ? <>At <strong>{stopName(here)}</strong></> : next ? <>Next: <strong>{stopName(next.stop)}</strong> · {next.minutes < 1 ? 'arriving' : `about ${next.minutes} min`}</> : direction?.short}
            </p>
            {(v.stale || v.delay >= 3 || connection !== 'live') && (
              <p className="vehicle-tags">
                {connection !== 'live' && <Tag>Reconnecting…</Tag>}
                {v.stale && <Tag tone="closure">No signal</Tag>}
                {!v.stale && v.delay >= 3 && <Tag tone="delay">{v.delay} min late</Tag>}
              </p>
            )}
          </>
        )}
      </div>
      {ahead.length > 0 && (
        <>
          <button type="button" className="ride-more" aria-expanded={open} aria-controls="ride-stops" onClick={() => setOpen(!open)}>
            {open ? 'Hide stops' : `Stops ahead (${ahead.length})`}
          </button>
          {open && (
            <ol className="ride-stops" id="ride-stops">
              {ahead.map((s) => (
                <li key={s.index}>
                  <Link to={`/departures?stop=${s.stop}`}>
                    <span>{stopName(s.stop)}</span>
                    <span className="ride-eta">{s.minutes < 1 ? 'Now' : `${s.minutes} min`}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
