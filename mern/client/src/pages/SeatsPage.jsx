import { useMemo, useState } from 'react';

// A card that opens and closes. `always` stays visible when it is closed.
function Disclosure({ title, teaser, always, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className="panel disclosure" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="disclosure-title">{title}</span>
        {teaser && <span className="disclosure-teaser">{teaser}</span>}
        {always && <span className="disclosure-always">{always}</span>}
      </summary>
      {children}
    </details>
  );
}
import { LoadError, RouteBadge, Segmented, Skeleton, StatusPanel, Swatch } from '../components/ui.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { PHONE, useApi, useDocumentTitle, useMedia } from '../hooks.js';
import { getRoutes } from '../lib/planner.js';

const HOURS = Array.from({ length: 11 }, (_, i) => i + 7); // 7 am to 5 pm
const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'a' : 'p'}`;
const pct = (x) => `${Math.round(x * 100)}%`;
const loadWord = (load, full) => (full >= 0.4 ? 'Often full' : load >= 0.6 ? 'Busy' : 'Room to sit');

function Heatmap({ hours, routes }) {
  const cell = (routeId, hour) => hours.find((h) => h.route === routeId && h.hour === hour);
  return (
    <div className="heatmap-scroll">
      <table className="heatmap">
        <caption className="visually-hidden">How full shuttles leave stops, by route and hour. Darker means fuller.</caption>
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">Route</span></th>
            {HOURS.map((h) => <th key={h} scope="col">{hourLabel(h)}</th>)}
          </tr>
        </thead>
        <tbody>
          {routes.map((r) => (
            <tr key={r.id}>
              <th scope="row"><Swatch color={r.color} />{r.name}</th>
              {HOURS.map((h) => {
                const c = cell(r.id, h);
                const level = !c ? 'none' : c.fullShare >= 0.4 ? 'full' : c.load >= 0.6 ? 'busy' : 'calm';
                return (
                  <td key={h} className={`heat heat-${level}`} style={c ? { '--heat': c.load } : undefined}
                    title={c ? `${r.name}, ${hourLabel(h)}: ${pct(c.load)} of seats taken, ${pct(c.fullShare)} leave full` : 'No shuttles'}>
                    <span className="visually-hidden">{c ? `${pct(c.load)} taken, ${pct(c.fullShare)} full` : 'No shuttles'}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="heat-legend" aria-hidden="true">
        <span><i className="heat heat-calm" style={{ '--heat': 0.3 }} />Room to sit</span>
        <span><i className="heat heat-busy" style={{ '--heat': 0.7 }} />Busy</span>
        <span><i className="heat heat-full" style={{ '--heat': 1 }} />Often full</span>
      </p>
    </div>
  );
}

export default function SeatsPage() {
  useDocumentTitle('Seats');
  const net = useNetwork();
  const phone = useMedia(PHONE);
  const [days, setDays] = useState('7');
  const summary = useApi(`/seats/summary?days=${days}`);
  const model = useApi('/live/model', { interval: 60000 });
  const routes = net.status === 'ready' ? getRoutes() : [];

  const ranked = useMemo(() => {
    if (!summary.data) return [];
    return routes.map((r) => ({ departures: 0, load: 0, fullShare: 0, riders: 0, ...summary.data.routes.find((x) => x.route === r.id), route: r }))
      .sort((a, b) => b.fullShare - a.fullShare);
  }, [summary.data, routes]);

  if (net.status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Loading…" /></div></section>;
  if (net.status === 'error') return <section className="section"><div className="container"><LoadError error={net.error} onRetry={net.reload} what="routes" /></div></section>;

  const peak = summary.data?.hours.filter((h) => h.departures >= 5).sort((a, b) => b.fullShare - a.fullShare)[0];
  const m = model.data?.model;

  return (
    <section className="section seats page" aria-labelledby="seats-title">
      <div className="container">
        <header className="section-head">
          <h1 id="seats-title">Seats</h1>
          <p>Measured by sensors in every bench, not by guesswork.</p>
        </header>

        <div className="trips-layout seats-layout">
          <div className="trips-side seats-side">
            <Disclosure title="How it works" teaser="Bench sensors, live readings, a model that learns" defaultOpen={!phone}>
              <ol className="explain-steps">
                <li><strong>Bench sensors.</strong> Each bench has a pressure strip split into seat-width zones, with a cushion added on plastic benches. A zone counts as taken after a few seconds of steady weight, so bumps do not count.</li>
                <li><strong>Live readings.</strong> A small box on each shuttle sends the zones and its position every few seconds. Load cells catch bags left on a seat.</li>
                <li><strong>The seat model.</strong> From every stop it learns how many riders usually get off and on, and estimates the seats left when a shuttle reaches you.</li>
              </ol>
              <p className="side-text">Riders cannot edit any of this, so nobody can mark a shuttle full as a joke.</p>
            </Disclosure>

            <Disclosure
              title="Model accuracy"
              teaser={m && m.n > 0 ? `Forecasting three stops ahead, last ${m.n} forecasts` : model.error ? 'Not available right now' : 'Loading…'}
              always={m && m.n > 0 && (
                <ul className="model-stats">
                  <li><span className="stat-value">±{m.mae.toFixed(1)}</span><span className="stat-label">seats off with the model</span></li>
                  <li><span className="stat-value">±{m.baselineMae.toFixed(1)}</span><span className="stat-label">with the timetable alone</span></li>
                </ul>
              )}
            >
              {model.error && <LoadError error={model.error} onRetry={model.reload} what="the model" />}
              {m && m.n === 0 && <p className="status-text">Still learning. Accuracy appears after the first few runs.</p>}
              <h3 className="explain-heading">How the estimate is made</h3>
              <ol className="explain-steps">
                <li><strong>It learns two numbers per stop</strong>, for each direction, day type and half hour: the share of riders who get off there, and how many get on.</li>
                <li><strong>It rolls the shuttle forward.</strong> Say a shuttle has 8 riders and the next stop usually sees a quarter get off and 3 get on: about 8 × 0.75 + 3 = 9 riders leave it. Repeat for each stop up to yours.</li>
                <li><strong>At your stop, riders get off first.</strong> If 40% usually get off there, 9 × 0.6 ≈ 5.4 stay, so about 4.6 seats are free when the doors open.</li>
                <li><strong>It carries the uncertainty too</strong>, and turns it into the chance that at least one seat is free.</li>
              </ol>
              <p className="side-text">Every forecast is checked against what the sensors saw when the shuttle arrived, before the model learns from it.</p>
            </Disclosure>
          </div>

          <div className="trips-main">
            <div className="summary-head">
              <h2 className="side-title">When shuttles fill up</h2>
              <Segmented label="Period" value={days} onChange={setDays} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
            </div>
            {summary.loading && !summary.data && <Skeleton rows={2} height={180} />}
            {summary.error && <LoadError error={summary.error} onRetry={summary.reload} what="seat history" />}
            {summary.data && summary.data.routes.length === 0 && (
              <StatusPanel kind="empty" title="No sensor data for this period." text="Try a longer period." />
            )}
            {summary.data && summary.data.routes.length > 0 && (
              <>
                {peak && (
                  <p className="insight">
                    Fullest: <strong>{routes.find((r) => r.id === peak.route)?.name}</strong> around <strong>{hourLabel(peak.hour).replace('a', ' am').replace('p', ' pm')}</strong>, when {pct(peak.fullShare)} of shuttles leave a stop full. Check the chance of a seat on Departures before you walk out.
                  </p>
                )}
                <div className="panel summary-panel">
                  <Heatmap hours={summary.data.hours} routes={routes} />
                </div>
                <ul className="route-scores">
                  {ranked.map(({ route, departures, load, fullShare, riders }) => (
                    <li key={route.id} className="route-score">
                      <div className="route-score-head">
                        <RouteBadge route={route} />
                        <span className="route-score-word">{departures ? loadWord(load, fullShare) : 'No data'}</span>
                      </div>
                      <div className="meter" role="img" aria-label={`${route.name}: ${pct(load)} of seats taken on average`}>
                        <span style={{ width: `${Math.max(3, load * 100)}%`, background: route.color }} />
                      </div>
                      <p className="report-meta">{pct(load)} of seats taken · {pct(fullShare)} leave full · {riders.toLocaleString()} riders</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
