import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ShuttleMap from '../components/ShuttleMap.jsx';
import useMapFlip from '../components/MapFlip.jsx';
import { hasGeo } from '../lib/geo.js';
import JourneyList from '../components/JourneyList.jsx';
import { DayPicker, Field, StatusPanel, StopOptions, Swatch, Toggle, LoadError } from '../components/ui.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useApi, useDocumentTitle } from '../hooks.js';
import { dayCodeFor, getConfig, getRoutes, planTrip, serviceKeyFor, toInputTime, toMinutes, walkingTip } from '../lib/planner.js';
import WalkTip from '../components/WalkTip.jsx';
import { canFollow, journeyLink, runOf } from '../lib/ride.js';
import { pauseText, summaryFor, walkText } from '../lib/journey.js';

const EXAMPLES = [
  { from: 'hajveri', to: 'nbs', mode: 'arrive', time: '09:00', label: 'Ghazali & Beruni to NBS & S3H by 9:00 am' },
  { from: 'fatima', to: 'smme', mode: 'arrive', time: '14:00', label: 'Fatima Hostel to SMME & SNS by 2:00 pm' },
  { from: 'seecs', to: 'zakaria', mode: 'depart', time: '13:00', label: 'SEECS to Razi & Rehmat after 1:00 pm' },
];
const HOME_KEY = 'campusShuttle.homeStop';
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];

function defaultTime() {
  const now = new Date();
  const minutes = Math.ceil((now.getHours() * 60 + now.getMinutes() + 30) / 5) * 5;
  return toInputTime(minutes < 7 * 60 + 30 || minutes > 17 * 60 ? 480 : minutes);
}

function readStored() {
  try { return localStorage.getItem(HOME_KEY) || ''; } catch { return ''; }
}

// The form lives in the URL, so any plan can be shared as a link.
function formFromParams(params) {
  const today = dayCodeFor(new Date());
  const day = params.get('day');
  return {
    from: params.get('from') || readStored(),
    to: params.get('to') || '',
    day: DAYS.includes(day) ? day : today || 'mon',
    mode: params.get('mode') === 'depart' ? 'depart' : 'arrive',
    time: /^\d{2}:\d{2}$/.test(params.get('time') || '') ? params.get('time') : defaultTime(),
    early: params.has('early') ? Math.min(30, Math.max(0, Number(params.get('early')) || 0)) : 5,
    transfer: params.get('changes') !== 'off',
  };
}

export default function PlanPage() {
  useDocumentTitle('Plan a trip');
  const net = useNetwork();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(() => formFromParams(params));
  const [errors, setErrors] = useState({});
  const [selected, setSelected] = useState(0);
  const [legendRoute, setLegendRoute] = useState(null);
  const results = useRef(null);
  const mapPanel = useRef(null);
  const [searches, setSearches] = useState(0);
  const searched = params.has('from') && params.has('to');
  const ready = net.status === 'ready';
  const flip = useMapFlip({ available: ready && hasGeo(net.network) });

  const marked = useMemo(() => ({ ...(form.from ? { [form.from]: 'from' } : {}), ...(form.to ? { [form.to]: 'to' } : {}) }), [form.from, form.to]);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  // Re-plan when the URL, the network, or the alerts change.
  const result = useMemo(() => {
    if (!ready || !searched) return null;
    const f = formFromParams(params);
    if (!f.from || !f.to || f.from === f.to) return null;
    return planTrip({
      from: f.from, to: f.to, day: serviceKeyFor(f.day), dayCode: f.day,
      mode: f.mode, time: toMinutes(f.time), early: f.mode === 'arrive' ? f.early : 0, transfer: f.transfer,
    });
  }, [ready, searched, params, net.version]);

  useEffect(() => { setForm(formFromParams(params)); setSelected(0); }, [params]);

  // After a search, bring its answer into view once the page has rearranged around it.
  // On a phone the map sits above the departures, so start there.
  useEffect(() => {
    if (!searches) return;
    const phone = window.matchMedia?.('(max-width: 719px)').matches;
    const target = phone && result?.status === 'ok' ? mapPanel.current : results.current;
    if (target && (phone || target.getBoundingClientRect().top > window.innerHeight * 0.6)) target.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [searches]);

  function validate(f) {
    const e = {};
    if (!f.from) e.from = 'Choose where you start.';
    if (!f.to) e.to = 'Choose where you are going.';
    else if (f.from === f.to) e.to = 'Start and destination are the same stop.';
    const cfg = getConfig();
    const t = toMinutes(f.time);
    if (!f.time || Number.isNaN(t)) e.time = 'Enter a time, for example 08:00.';
    else if (t < toMinutes(cfg.serviceStart) || t > toMinutes(cfg.serviceEnd)) e.time = 'Pick a time between 6:00 am and 11:00 pm.';
    if (f.mode === 'arrive' && !(f.early >= 0 && f.early <= 30)) e.early = 'Use a number from 0 to 30.';
    return e;
  }

  function search(f = form) {
    const e = validate(f);
    setErrors(e);
    if (Object.keys(e).length) {
      if (e.early) document.querySelector('.plan-form details')?.setAttribute('open', '');
      return;
    }
    try { localStorage.setItem(HOME_KEY, f.from); } catch { /* storage blocked */ }
    const next = { from: f.from, to: f.to, day: f.day, mode: f.mode, time: f.time };
    if (f.mode === 'arrive' && f.early !== 5) next.early = String(f.early);
    if (!f.transfer) next.changes = 'off';
    setParams(next);
    setLegendRoute(null);
    flip.openMap(); // the page turns to the streets to show the trip
    setSearches((n) => n + 1);
  }

  // Live re-plan when the day or "Allow changes" changes after a search.
  function setAndRefresh(key, value) {
    const next = { ...form, [key]: value };
    setForm(next);
    if (searched) search(next);
  }

  function onStopClick(id) {
    if (!form.from || (form.from && form.to)) {
      setForm((f) => ({ ...f, from: id, to: f.from && f.to ? '' : f.to }));
      toast('Start set. Now pick where you are going.');
    } else if (id !== form.from) {
      const next = { ...form, to: id };
      setForm(next);
      search(next);
    }
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: 'Shuttle plan', url });
      else { await navigator.clipboard.writeText(url); toast('Link copied.'); }
    } catch { /* cancelled */ }
  }

  function pickJourney(index) {
    setSelected(index);
    setLegendRoute(null);
    flip.openMap();
  }

  const tip = useMemo(() => (result ? walkingTip(result) : null), [result]);
  const planTip = (q) => search({ ...form, from: q.from, to: q.to, time: toInputTime(q.time) });

  // Within the next hour today, ask the live system for seat chances at the start stop.
  const { snapshot, vehicles = [] } = useLive();
  const clock = snapshot?.clock;
  const soon = Boolean(result?.journeys[0] && canFollow(result.journeys[0], result.query.dayCode, clock));
  const live = useApi(soon ? `/live/stops/${result.query.from}?limit=12` : null, { enabled: soon, interval: 20000 });

  const shown = result ? (result.status === 'late' && result.late ? [result.late] : result.journeys) : [];
  const journey = shown[Math.min(selected, shown.length - 1)];

  // A plan opened from a link, or come back to, turns to the map as well.
  const { openMap, canMap } = flip;
  const hasTrip = shown.length > 0;
  useEffect(() => { if (hasTrip && canMap) openMap(); }, [hasTrip, canMap]);

  // Stable lists, so the maps only redraw when something really changes.
  const closures = useMemo(() => net.activeAlerts.filter((a) => a.severity === 'closure'), [net.activeAlerts]);
  const closedRoutes = useMemo(() => closures.flatMap((a) => a.routes), [closures]);
  const closedStops = useMemo(() => closures.flatMap((a) => a.stops), [closures]);
  const legend = useMemo(() => (legendRoute ? [legendRoute] : []), [legendRoute]);
  // The chosen trip's own shuttle, once it is on the road.
  const firstRun = journey && result && canFollow(journey, result.query.dayCode, clock) ? runOf(journey.legs[0]) : null;
  const coming = useMemo(() => (firstRun ? vehicles.filter((v) => v.run === firstRun) : []), [firstRun, vehicles]);
  const followTrip = () => navigate(journeyLink(journey), { state: { ride: true } });
  const today = dayCodeFor(new Date());

  return (
    <section className="section plan" aria-labelledby="plan-title">
      <div className="container">
        <div className="intro">
          <h1 id="plan-title">Get to class on time.</h1>
          <p className="lede">Shuttle times across NUST H‑12, with live seats from the shuttles and alerts from the shuttle office.</p>
        </div>

        <div className={`plan-grid${shown.length ? ' has-trip' : ''}`}>
          <form className="panel plan-form" noValidate onSubmit={(e) => { e.preventDefault(); search(); }} aria-busy={!ready}>
            <fieldset className="trip-fields">
              <legend className="visually-hidden">Trip</legend>
              <Field label="From" error={errors.from}>
                {(p) => (
                  <select {...p} value={form.from} onChange={(e) => set('from', e.target.value)} disabled={!ready}>
                    <option value="">Choose a stop</option>
                    {ready && <StopOptions />}
                  </select>
                )}
              </Field>
              <button
                className="swap-button"
                type="button"
                aria-label="Swap start and destination"
                onClick={() => { const next = { ...form, from: form.to, to: form.from }; setForm(next); if (searched && next.from && next.to) search(next); }}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M6 3v13M6 16l-3-3M6 16l3-3M14 17V4M14 4l-3 3M14 4l3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <Field label="To" error={errors.to}>
                {(p) => (
                  <select {...p} value={form.to} onChange={(e) => set('to', e.target.value)} disabled={!ready}>
                    <option value="">Choose a stop</option>
                    {ready && <StopOptions />}
                  </select>
                )}
              </Field>
            </fieldset>

            <fieldset className="day-field">
              <legend>Day</legend>
              <DayPicker name="day" value={form.day} onChange={(d) => setAndRefresh('day', d)} />
              {!today && <p className="day-note">No shuttles at the weekend. Showing Monday.</p>}
            </fieldset>

            <fieldset className="when-fields">
              <legend className="visually-hidden">Time</legend>
              <Field label="I want to">
                {(p) => (
                  <select {...p} value={form.mode} onChange={(e) => set('mode', e.target.value)}>
                    <option value="arrive">Arrive by</option>
                    <option value="depart">Leave after</option>
                  </select>
                )}
              </Field>
              <Field label="Time" error={errors.time}>
                {(p) => <input {...p} type="time" step="60" value={form.time} onChange={(e) => set('time', e.target.value)} />}
              </Field>
            </fieldset>

            <details className="more-options">
              <summary>
                <span>Options</span>
                <span className="options-value">{[form.mode === 'arrive' && `${form.early} min early`, form.transfer ? 'changes on' : 'direct only'].filter(Boolean).join(', ')}</span>
              </summary>
              <div className="options-row">
                {form.mode === 'arrive' && (
                  <Field label="Minutes early" className="field-inline" error={errors.early}>
                    {(p) => <input {...p} type="number" inputMode="numeric" min="0" max="30" value={form.early} onChange={(e) => set('early', e.target.value === '' ? '' : Number(e.target.value))} />}
                  </Field>
                )}
                <Toggle checked={form.transfer} onChange={(v) => setAndRefresh('transfer', v)}>Allow changes</Toggle>
              </div>
            </details>

            <button className="button button-primary" type="submit" disabled={!ready}>Find shuttles</button>
            <p className="form-hint">Mon–Fri, 7:30 am to 5 pm. Jummah break on Fridays. Tip: tap two stops on the map.</p>
          </form>

          <section className="results" ref={results} aria-labelledby="results-title" aria-live="polite">
            <h2 id="results-title" className="visually-hidden">Results</h2>
            {!ready && net.status === 'loading' && <StatusPanel kind="loading" title="Loading the timetable…" />}
            {net.status === 'error' && <LoadError error={net.error} onRetry={net.reload} what="the timetable" />}
            {ready && !result && (
              <div className="results-empty">
                <h3 className="results-heading">Where are you headed?</h3>
                <p className="results-text">Or try one of these.</p>
                <ul className="example-list">
                  {EXAMPLES.map((ex) => (
                    <li key={ex.label}>
                      <button type="button" className="example-button" onClick={() => search({ ...form, ...ex, early: 5 })}>{ex.label}</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {ready && result && (
              <>
                <div className="results-summary">
                  <h3 className="results-heading">{summaryFor(result).heading}</h3>
                  <p className="results-text">{summaryFor(result).text}</p>
                </div>
                {tip && <WalkTip tip={tip} mode={result.query.mode} onPlan={planTip} />}
                {shown.length > 0 && (
                  <JourneyList journeys={shown} day={result.query.day} dayCode={result.query.dayCode} clock={clock} selected={selected} onSelect={pickJourney} arrivals={soon ? live.data?.arrivals || [] : []} />
                )}
                {tip?.kind !== 'walk' && <p className="walk-note">{walkText(result)}</p>}
                {pauseText(result.query) && <p className="walk-note">{pauseText(result.query)}</p>}
                {closures.length > 0 && <p className="walk-note">Planned around {closures.length === 1 ? 'a closure' : `${closures.length} closures`}. <a href="/alerts" onClick={(e) => { e.preventDefault(); navigate('/alerts'); }}>See alerts</a>.</p>}
                <div className="result-actions">
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => navigate('/trips', {
                      state: {
                        prefill: {
                          from: result.query.from, to: result.query.to, days: [result.query.dayCode],
                          mode: result.query.mode, time: toInputTime(result.query.time),
                          early: result.query.mode === 'arrive' ? result.query.early : 5, allowChanges: result.query.transfer,
                        },
                      },
                    })}
                  >
                    Save this trip
                  </button>
                  <button type="button" className="button button-quiet" onClick={share}>Share</button>
                </div>
              </>
            )}
          </section>

          <figure className="map-panel panel" ref={mapPanel}>
            {ready ? (
              <>
                <div className="map-toolbar">
                  {flip.switcher}
                  <span className="map-hint">{coming.length ? 'Your shuttle is on the way. Tap it to follow.' : 'Tap two stops to plan.'}</span>
                </div>
                {flip.render(
                  <ShuttleMap
                    journey={legendRoute ? null : journey}
                    focusRoutes={legend}
                    vehicles={coming}
                    onVehicleClick={followTrip}
                    closedRoutes={closedRoutes}
                    closedStops={closedStops}
                    marked={marked}
                    onStopClick={onStopClick}
                  />,
                  {
                    journey: legendRoute ? null : journey,
                    focusRoutes: legend,
                    vehicles: coming,
                    onVehicleClick: followTrip,
                    closedRoutes,
                    closedStops,
                    marked,
                    onStopClick,
                    label: 'Street map of the campus shuttle routes',
                  },
                )}
                <figcaption className="map-legend">
                  <ul className="legend-list">
                    {getRoutes().map((route) => (
                      <li key={route.id}>
                        <button
                          type="button"
                          className="legend-button"
                          aria-pressed={legendRoute === route.id}
                          onClick={() => setLegendRoute(legendRoute === route.id ? null : route.id)}
                        >
                          <Swatch color={route.color} />
                          {route.name}
                          {closedRoutes.includes(route.id) && <span className="legend-closed">closed</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </figcaption>
              </>
            ) : (
              <div className="map-placeholder">
                {net.status === 'error' ? <LoadError error={net.error} onRetry={net.reload} what="the map" /> : <StatusPanel kind="loading" title="Drawing the map…" />}
              </div>
            )}
          </figure>
        </div>
      </div>
    </section>
  );
}
