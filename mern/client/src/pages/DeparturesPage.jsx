import { Link, useSearchParams } from 'react-router-dom';
import { SeatChance } from '../components/Seats.jsx';
import { Field, LoadError, RouteBadge, Skeleton, StatusPanel, StopOptions, Tag } from '../components/ui.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useApi, useDocumentTitle } from '../hooks.js';
import { tripLink } from '../lib/ride.js';
import { dayCodeFor, firstDeparture, formatTime, getRoutes, getService, getStop, getStops, nextServiceDay, serviceKeyFor, toMinutes } from '../lib/planner.js';

const HOME_KEY = 'campusShuttle.homeStop';
const STATUS_WORDS = { delayed: 'Running late', breakdown: 'Broken down', 'out-of-service': 'Out of service' };

function homeStop() {
  try { return localStorage.getItem(HOME_KEY); } catch { return null; }
}

export default function DeparturesPage() {
  useDocumentTitle('Departures');
  const net = useNetwork();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('stop') || homeStop() || 'seecs';
  const ready = net.status === 'ready';
  const stop = ready && getStop(wanted) ? wanted : (ready && getStops()[0]?.id) || 'seecs';
  const board = useApi(ready ? `/live/stops/${stop}?limit=8` : null, { enabled: ready, interval: 15000 });

  if (net.status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Loading departures…" /></div></section>;
  if (net.status === 'error') return <section className="section"><div className="container"><LoadError error={net.error} onRetry={net.reload} what="departures" /></div></section>;

  const routes = getRoutes();
  const arrivals = board.data?.arrivals || [];
  const clock = board.data?.clock;
  const closed = net.alertsForStop(stop).find((a) => a.severity === 'closure');

  let empty = null;
  if (board.data && !arrivals.length) {
    const now = new Date();
    const today = dayCodeFor(now);
    const beforeFirst = today && now.getHours() * 60 + now.getMinutes() < toMinutes(getService()[serviceKeyFor(today)].first);
    const next = beforeFirst ? { key: serviceKeyFor(today), words: 'today' } : nextServiceDay(now);
    const first = firstDeparture(stop, next.key);
    empty = (
      <div className="board-empty">
        <p className="board-empty-title">{closed ? 'This stop is closed.' : clock && clock.minutes >= 17 * 60 ? 'Done for today.' : 'No shuttles in the next hour.'}</p>
        <p>{closed ? closed.title : first !== null ? `First shuttle ${next.words}: ${formatTime(first)}.` : ''}</p>
      </div>
    );
  }

  return (
    <section className="section departures page" aria-labelledby="departures-title">
      <div className="container">
        <header className="section-head">
          <h1 id="departures-title">Departures</h1>
          <p>The next shuttles at your stop, and your chance of getting a seat.</p>
        </header>
        <div className="board-layout">
          <form className="board-controls" onSubmit={(e) => e.preventDefault()}>
            <Field label="Stop">
              {(p) => (
                <select {...p} value={stop} onChange={(e) => { setParams({ stop: e.target.value }); try { localStorage.setItem(HOME_KEY, e.target.value); } catch { /* ignore */ } }}>
                  <StopOptions />
                </select>
              )}
            </Field>
            <p className="board-explain">
              <strong>How the chance is worked out.</strong> Bench sensors count who is on each shuttle now.
              The seat model, trained on past days, estimates who gets off and on before it reaches you.
            </p>
          </form>

          <div className="board" aria-live="polite">
            <p className="board-caption is-live">{clock?.demo ? `Demo clock · ${formatTime(clock.minutes)}` : 'Live'}</p>
            {board.loading && !board.data && <Skeleton rows={4} height={64} />}
            {board.error && <LoadError error={board.error} onRetry={board.reload} what="live departures" />}
            {empty}
            {arrivals.length > 0 && (
              <ol className="board-list">
                {arrivals.map((a) => {
                  const route = routes.find((r) => r.id === a.route);
                  return (
                    <li key={`${a.vehicle}-${a.scheduled}`} className={`board-row${a.cancelled ? ' is-cancelled' : ''}`} style={{ '--route': route?.color }}>
                      <div className="board-where">
                        <p className="board-heading">{a.short}</p>
                        <p className="board-badges">
                          {route && <RouteBadge route={route} />}
                          <span className="board-vehicle">{a.vehicle}</span>
                          {a.cancelled && <Tag tone="closure">{STATUS_WORDS[a.status.state]}</Tag>}
                          {!a.cancelled && a.delay >= 3 && <Tag tone="delay">{a.delay} min late</Tag>}
                          {a.stale && <Tag>No signal</Tag>}
                        </p>
                        {!a.cancelled && <SeatChance chance={a.chance} expectedFree={a.expectedFree} live={a.live} />}
                      </div>
                      <p className="board-when">
                        <span className="board-count">{a.eta <= 0 ? 'Now' : <>{a.eta}<small> min</small></>}</span>
                        <time className="board-clock">{a.live ? `${a.onboard}/${a.seats} on board` : `due ${formatTime(a.scheduled + a.delay)}`}</time>
                        {!a.cancelled && a.run && <Link className="board-follow" to={tripLink([{ run: a.run, from: stop }])} state={{ ride: true }} aria-label={`Follow ${a.vehicle} live`}>Follow live</Link>}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
