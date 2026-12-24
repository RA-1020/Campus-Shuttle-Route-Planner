import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import TripForm from '../components/TripForm.jsx';
import { ConfirmButton, LoadError, RouteChain, Segmented, Skeleton, StatusPanel, Tag } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { del, post, put } from '../api.js';
import { useApi, useDebounced, useDocumentTitle } from '../hooks.js';
import { WEEK, dayCodeFor, formatTime, planTrip, serviceKeyFor, toMinutes } from '../lib/planner.js';
import { canFollow, journeyLink } from '../lib/ride.js';
import { daysText, journeyCrowding, stopName } from '../lib/journey.js';

// Today if it is one of the trip's days, otherwise its next day.
function nextTripDay(days) {
  const today = dayCodeFor(new Date());
  const start = today ? WEEK.findIndex((d) => d.code === today) : 0;
  for (let i = 0; i < 5; i++) {
    const day = WEEK[(start + i) % 5];
    if (days.includes(day.code)) {
      let when = day.short;
      if (today && i === 0) when = 'Today';
      else if (today && i === 1 && start + 1 < 5) when = 'Tomorrow';
      return { code: day.code, when };
    }
  }
  return { code: 'mon', when: 'Mon' };
}

function nextShuttle(trip) {
  const next = nextTripDay(trip.days);
  const day = serviceKeyFor(next.code);
  const result = planTrip({
    from: trip.from, to: trip.to, day, mode: trip.mode, time: toMinutes(trip.time),
    early: trip.mode === 'arrive' ? trip.early : 0, transfer: trip.allowChanges,
  });
  const best = result.journeys[0];
  if (result.status === 'ok') {
    const crowd = journeyCrowding(best, day);
    return { ...next, best, time: formatTime(best.board), note: `arrives ${formatTime(best.arrive)}`, routes: best.legs.map((l) => l.route), tag: crowd === 'full' ? 'Likely full' : crowd === 'busy' ? 'Busy' : '' };
  }
  return { ...next, time: 'Walk', note: `about ${result.walk} min`, routes: [], tag: '' };
}

function TripCard({ trip, editing, onEdit, onDelete }) {
  const navigate = useNavigate();
  const net = useNetwork();
  const { snapshot } = useLive();
  const next = net.status === 'ready' ? nextShuttle(trip) : null;
  const follow = next?.best && canFollow(next.best, next.code, snapshot?.clock);
  const plan = () => {
    const params = new URLSearchParams({ from: trip.from, to: trip.to, day: next?.code || 'mon', mode: trip.mode, time: trip.time });
    if (trip.mode === 'arrive' && trip.early !== 5) params.set('early', trip.early);
    if (!trip.allowChanges) params.set('changes', 'off');
    navigate(`/?${params}`);
  };
  return (
    <li className={`trip-card${editing ? ' is-editing' : ''}`}>
      <div className="trip-main">
        <h3 className="trip-name">{trip.label}</h3>
        <p className="trip-route">{stopName(trip.from)} → {stopName(trip.to)}</p>
        <p className="trip-when">{daysText(trip.days)}, {trip.mode === 'arrive' ? 'arrive by ' : 'leave after '}{formatTime(toMinutes(trip.time))}</p>
        {next?.routes.length > 0 && <p className="trip-badges"><RouteChain routes={next.routes} /></p>}
      </div>
      {next && (
        <div className="trip-catch">
          <span className="trip-catch-when">{next.when}</span>
          <span className="trip-catch-time">{next.time}</span>
          <span className="trip-catch-note">{next.note}</span>
          {next.tag && <Tag>{next.tag}</Tag>}
        </div>
      )}
      <div className="trip-actions">
        {follow && <Link className="trip-action trip-action-primary" to={journeyLink(next.best)} state={{ ride: true }}>Follow live</Link>}
        <button type="button" className={`trip-action${follow ? '' : ' trip-action-primary'}`} onClick={plan}>Plan</button>
        <button type="button" className="trip-action" aria-label={`Edit ${trip.label}`} onClick={() => onEdit(trip)}>Edit</button>
        <ConfirmButton label={`Delete ${trip.label}`} onConfirm={() => onDelete(trip)}>Delete</ConfirmButton>
      </div>
    </li>
  );
}

export default function TripsPage() {
  useDocumentTitle('My trips');
  const { user, status } = useAuth();
  const net = useNetwork();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const form = useRef(null);
  const [query, setQuery] = useState('');
  const [day, setDay] = useState('');
  const [editing, setEditing] = useState(null);
  const [prefill, setPrefill] = useState(location.state?.prefill || null);
  const q = useDebounced(query.trim());
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (day) params.set('day', day);
  const trips = useApi(`/trips${params.toString() ? `?${params}` : ''}`, { enabled: Boolean(user) });

  // A trip passed from "Save this trip" on the planner fills the form once.
  useEffect(() => {
    if (location.state?.prefill) {
      setPrefill(location.state.prefill);
      requestAnimationFrame(() => form.current?.scrollIntoView({ block: 'start' }));
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  if (status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Checking your account…" /></div></section>;

  if (!user) {
    return (
      <section className="section trips page">
        <div className="container narrow">
          <header className="section-head">
            <h1>My trips</h1>
            <p>Your regular trips, one tap away.</p>
          </header>
          <StatusPanel
            kind="empty"
            title="Sign in to save trips."
            text="Save the trips you take every week and see the shuttle to catch next, on any device."
            action={(
              <div className="form-buttons">
                <Link className="button button-primary" to="/signin" state={{ from: '/trips', prefill }}>Sign in</Link>
                <Link className="button button-quiet" to="/register" state={{ from: '/trips', prefill }}>Create an account</Link>
              </div>
            )}
          />
        </div>
      </section>
    );
  }

  const list = trips.data?.trips || [];
  const filtering = Boolean(q || day);

  async function create(trip) {
    const { trip: saved } = await post('/trips', trip);
    setPrefill(null);
    trips.setData((d) => ({ trips: [...(d?.trips || []), saved].sort((a, b) => a.time.localeCompare(b.time)) }));
    toast(`Saved “${saved.label}”.`);
  }

  async function update(trip) {
    const { trip: saved } = await put(`/trips/${editing.id}`, trip);
    trips.setData((d) => ({ trips: d.trips.map((t) => (t.id === saved.id ? saved : t)) }));
    setEditing(null);
    toast('Trip updated.');
  }

  async function remove(trip) {
    try {
      await del(`/trips/${trip.id}`);
      trips.setData((d) => ({ trips: d.trips.filter((t) => t.id !== trip.id) }));
      if (editing?.id === trip.id) setEditing(null);
      toast(`Deleted “${trip.label}”.`);
    } catch (err) {
      toast(err.message);
      if (err.status === 404) trips.reload();
    }
  }

  return (
    <section className="section trips page" aria-labelledby="trips-title">
      <div className="container">
        <header className="section-head">
          <h1 id="trips-title">My trips</h1>
          <p>Your regular trips, one tap away. Hi, {user.name}.</p>
          {list.length > 0 && <button type="button" className="link-button trips-jump" onClick={() => form.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>Add a trip</button>}
        </header>
        <div className="trips-layout saved-trips">
          <div className="trips-side" ref={form}>
            {net.status === 'ready' ? (
              <TripForm
                initial={editing || prefill || undefined}
                editing={Boolean(editing)}
                onSubmit={editing ? update : create}
                onCancel={editing ? () => setEditing(null) : prefill ? () => setPrefill(null) : undefined}
              />
            ) : <StatusPanel kind="loading" title="Loading stops…" />}
          </div>
          <div className="trips-main">
            <div className="list-tools">
              <div className="field search-field">
                <label htmlFor="trip-search">Search trips</label>
                <input id="trip-search" type="search" placeholder="Name or stop" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <Segmented
                label="Filter by day"
                value={day}
                onChange={setDay}
                options={[{ value: '', label: 'All' }, ...WEEK.map((d) => ({ value: d.code, label: d.short }))]}
              />
            </div>
            <div aria-live="polite">
              {trips.loading && !trips.data && <Skeleton rows={3} height={112} />}
              {trips.error && <LoadError error={trips.error} onRetry={trips.reload} what="your trips" />}
              {trips.data && list.length === 0 && (
                filtering
                  ? <StatusPanel kind="empty" title="No trips match." text="Try another name or day." action={<button type="button" className="button button-quiet" onClick={() => { setQuery(''); setDay(''); }}>Clear filters</button>} />
                  : <StatusPanel kind="empty" title="No saved trips yet." text="Add one with the form, or press “Save this trip” after planning." />
              )}
              {list.length > 0 && (
                <ul className="trip-list">
                  {list.map((trip) => (
                    <TripCard key={trip.id} trip={trip} editing={editing?.id === trip.id} onEdit={(t) => { setEditing(t); form.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }} onDelete={remove} />
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
