import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ShuttleMap from '../components/ShuttleMap.jsx';
import { LoadError, StatusPanel, Swatch, Tag } from '../components/ui.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useDocumentTitle } from '../hooks.js';
import { dayKeyFor, departuresFor, formatTime, frequencyText, getRoutes, getStops } from '../lib/planner.js';
import { SEVERITY_LABELS, stopName } from '../lib/journey.js';

const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function Timetable({ route, day }) {
  const times = departuresFor(route, day);
  const first = route.stops[0][0];
  const last = route.stops[route.stops.length - 1][0];
  const ends = route.loop ? [first] : [first, last];
  return (
    <div className="timetable">
      {ends.map((end) => (
        <div key={end} className="timetable-column">
          <h4>{route.loop ? `From ${stopName(end)}, both ways` : `From ${stopName(end)}`} ({day === 'friday' ? 'Fri' : 'Mon–Thu'})</h4>
          <ul className="time-grid">{times.map((t) => <li key={t}><time>{formatTime(t)}</time></li>)}</ul>
        </div>
      ))}
    </div>
  );
}

export default function RoutesPage() {
  useDocumentTitle('Routes');
  const net = useNetwork();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const routes = net.status === 'ready' ? getRoutes() : [];
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => routes.filter((r) =>
    (filter === 'all' || filter === r.id) && (!q || r.stops.some(([id]) => stopName(id).toLowerCase().includes(q)))), [routes, filter, q]);

  if (net.status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Loading routes…" /></div></section>;
  if (net.status === 'error') return <section className="section"><div className="container"><LoadError error={net.error} onRetry={net.reload} what="routes" /></div></section>;

  const day = dayKeyFor(new Date()) === 'friday' ? 'friday' : 'weekday';
  const matches = (id) => q && stopName(id).toLowerCase().includes(q);
  const atStop = (id) => routes.filter((r) => r.stops.some(([s]) => s === id));
  const stopMatches = q ? getStops().filter((s) => s.name.toLowerCase().includes(q)).length : 0;
  const count = words[routes.length] || String(routes.length);

  return (
    <section className="section routes page" aria-labelledby="routes-title">
      <div className="container">
        <header className="section-head">
          <h1 id="routes-title">Routes</h1>
          <p>{count[0].toUpperCase() + count.slice(1)} routes, {getStops().length} stops, {routes[0]?.seats}-seat shuttles.</p>
        </header>

        <div className="routes-layout">
          <div>
            <div className="route-tools">
              <div className="field search-field">
                <label htmlFor="stop-search">Find a stop</label>
                <input id="stop-search" type="search" placeholder="SEECS, Razi, Library…" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="chip-row" role="group" aria-label="Show route">
                {[{ id: 'all', name: 'All routes' }, ...routes].map((r) => (
                  <button key={r.id} type="button" className="chip" aria-pressed={filter === r.id} onClick={() => setFilter(r.id)}>
                    {r.color && <Swatch color={r.color} />}{r.name}
                  </button>
                ))}
              </div>
            </div>
            <p className="route-status" aria-live="polite">
              {!visible.length
                ? (q ? `No stop called “${query.trim()}”. Try SEECS or Razi.` : 'No routes to show.')
                : q ? `${visible.length} ${visible.length === 1 ? 'route serves' : 'routes serve'} ${stopMatches === 1 ? 'this stop' : `these ${stopMatches} stops`}.` : ''}
            </p>
            {!visible.length && q && <StatusPanel kind="empty" compact action={<button type="button" className="button button-quiet" onClick={() => setQuery('')}>Clear search</button>} />}

            <ul className="route-list">
              {visible.map((route) => {
                const alerts = net.alertsForRoute(route.id);
                return (
                  <li key={route.id} className="route-item" style={{ '--route': route.color }}>
                    <div className="route-head">
                      <h3 className="route-name">{route.name}</h3>
                      <p className="route-ends">{route.loop ? 'Loop, both ways' : `${stopName(route.stops[0][0])} to ${stopName(route.stops[route.stops.length - 1][0])}`}</p>
                      <p className="route-freq">{frequencyText(route, day)}</p>
                      {alerts.length > 0 && (
                        <p className="route-alerts">
                          {alerts.map((a) => <Link key={a.id} to="/alerts"><Tag tone={a.severity === 'info' ? 'calm' : a.severity}>{SEVERITY_LABELS[a.severity]}: {a.title}</Tag></Link>)}
                        </p>
                      )}
                    </div>
                    <details className="route-details" open={Boolean(q)}>
                      <summary>{route.stops.length} stops</summary>
                      <ol className="stop-strip">
                        {route.stops.map(([id, minutes]) => {
                          const others = atStop(id).filter((r) => r.id !== route.id);
                          return (
                            <li key={id} className="strip-stop">
                              {matches(id) ? <mark>{stopName(id)}</mark> : <span>{stopName(id)}</span>}
                              <span className="strip-minutes">{minutes === 0 ? 'Start' : `+${minutes} min`}</span>
                              {others.length > 0 && (
                                <span className="strip-change">
                                  {others.map((r) => <Swatch key={r.id} color={r.color} />)}
                                  <span className="visually-hidden">Change for {others.map((r) => r.name).join(' and ')}</span>
                                </span>
                              )}
                            </li>
                          );
                        })}
                        {route.loop && (
                          <li className="strip-stop"><span>{stopName(route.stops[0][0])}</span><span className="strip-minutes">+{route.lapMinutes} min, lap complete</span></li>
                        )}
                      </ol>
                    </details>
                    <details className="route-details">
                      <summary>Timetable</summary>
                      <Timetable route={route} day={day} />
                    </details>
                  </li>
                );
              })}
            </ul>
          </div>
          <figure className="map-panel panel routes-map">
            <ShuttleMap
              focusRoutes={filter === 'all' ? (q ? visible.map((r) => r.id) : []) : [filter]}
              closedRoutes={net.activeAlerts.filter((a) => a.severity === 'closure').flatMap((a) => a.routes)}
              closedStops={net.activeAlerts.filter((a) => a.severity === 'closure').flatMap((a) => a.stops)}
            />
          </figure>
        </div>
      </div>
    </section>
  );
}
