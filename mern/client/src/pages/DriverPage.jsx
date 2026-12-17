import { useMemo, useState } from 'react';
import { BenchSeats } from '../components/Seats.jsx';
import { Field, FormError, LoadError, RouteBadge, Segmented, StatusPanel } from '../components/ui.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { del, post } from '../api.js';
import { useApi, useDocumentTitle } from '../hooks.js';
import { buildDirections, getRoutes } from '../lib/planner.js';
import { stopName } from '../lib/journey.js';
import { vehicleWhere } from './LivePage.jsx';

const STATES = [
  { value: 'ok', label: 'All good' },
  { value: 'delayed', label: 'Running late' },
  { value: 'breakdown', label: 'Broken down' },
  { value: 'out-of-service', label: 'Out of service' },
];

function PickVehicle({ onStarted }) {
  const vehicles = useApi('/driver/vehicles');
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const routes = getRoutes();

  async function start(id) {
    setBusy(id);
    try {
      await post('/driver/shift', { vehicle: id });
      toast(`Shift started on ${id}.`);
      onStarted();
    } catch (err) {
      toast(err.message);
      vehicles.reload({ quiet: true });
    } finally {
      setBusy('');
    }
  }

  if (vehicles.error) return <LoadError error={vehicles.error} onRetry={vehicles.reload} what="the fleet" />;
  if (!vehicles.data) return <StatusPanel kind="loading" title="Loading the fleet…" />;
  return (
    <div className="panel driver-pick">
      <h2 className="side-title">Which shuttle are you driving?</h2>
      <ul className="pick-grid">
        {vehicles.data.vehicles.map((v) => {
          const route = routes.find((r) => r.id === v.route);
          const taken = v.driver && !v.mine;
          return (
            <li key={v.id}>
              <button type="button" className="pick-button" disabled={Boolean(taken) || busy !== ''} onClick={() => start(v.id)}>
                <span className="pick-id">{v.id}</span>
                {route && <RouteBadge route={route} />}
                <span className="pick-note">{taken ? `${v.driver} is driving` : busy === v.id ? 'Starting…' : 'Available'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProposalForm({ route }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', severity: 'closure', stops: [], message: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  if (!open) return <button type="button" className="button button-quiet driver-wide" onClick={() => setOpen(true)}>Report a road problem</button>;

  async function submit(e) {
    e.preventDefault();
    setErrors({});
    setFormError('');
    if (!form.title.trim()) { setErrors({ title: 'Say what the problem is.' }); return; }
    setBusy(true);
    try {
      await post('/driver/proposals', { ...form, title: form.title.trim(), routes: form.stops.length ? [] : [route.id] });
      toast('Sent to the shuttle office. Riders see it once they approve it.');
      setForm({ title: '', severity: 'closure', stops: [], message: '' });
      setOpen(false);
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="driver-proposal" noValidate onSubmit={submit}>
      <h3>Report a road problem</h3>
      <p className="side-text">The shuttle office checks it before riders see it.</p>
      <FormError message={formError} />
      <Field label="What's wrong" error={errors.title}>
        {(p) => <input {...p} type="text" maxLength={80} placeholder="Road blocked by IESE" value={form.title} onChange={(e) => set('title', e.target.value)} />}
      </Field>
      <fieldset className="day-field">
        <legend>Effect</legend>
        <Segmented label="Effect" value={form.severity} onChange={(v) => set('severity', v)} options={[{ value: 'closure', label: 'Closed' }, { value: 'delay', label: 'Slow' }, { value: 'info', label: 'Notice' }]} />
      </fieldset>
      <Field label="Stops affected (none means the whole route)" error={errors.stops || errors.routes}>
        {(p) => (
          <select {...p} multiple size={4} value={form.stops} onChange={(e) => set('stops', Array.from(e.target.selectedOptions, (o) => o.value))}>
            {route.stops.map(([id]) => <option key={id} value={id}>{stopName(id)}</option>)}
          </select>
        )}
      </Field>
      <div className="form-buttons">
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send to office'}</button>
        <button className="button button-quiet" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

function Cab({ me, onEnded }) {
  const live = useLive();
  const net = useNetwork();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const directions = useMemo(() => buildDirections(), [net.version]);
  const id = me.shift.vehicle;
  const vehicle = me.vehicle;
  const route = getRoutes().find((r) => r.id === vehicle.route);
  const v = live.vehicle(id);
  const status = v?.status || vehicle.status;
  const moving = Boolean(v?.moving);
  const where = v ? vehicleWhere(v, directions) : null;

  async function setStatus(state) {
    setBusy(state);
    try {
      await post('/driver/status', { state, note: state === 'ok' ? '' : note.trim() });
      toast(state === 'ok' ? 'Status cleared.' : 'Riders can see this now. It clears itself in 45 minutes.');
      setNote('');
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="cab">
      <div className="cab-screen">
        <div className="cab-top">
          <span className="cab-id">{id}</span>
          {route && <RouteBadge route={route} />}
          <span className={`live-pill is-${live.status}`}><span className="live-dot" aria-hidden="true" />{v && !v.stale ? 'Sensors live' : 'No sensor signal'}</span>
        </div>
        {v ? (
          <>
            <p className="cab-heading">{where.heading}</p>
            <p className="cab-where">{where.where}</p>
            <div className="cab-seats">
              <p className="cab-free"><strong>{v.seats - v.occupied}</strong><span>seats free</span></p>
              <BenchSeats benches={v.benches} zones={v.zones} />
            </div>
            {v.delay >= 3 && <p className="cab-delay">{v.delay} min behind the timetable</p>}
          </>
        ) : (
          <p className="cab-where">Waiting for this shuttle's sensor box. It starts reporting when the shuttle starts its first run.</p>
        )}
      </div>

      <div className={`cab-controls${moving ? ' is-locked' : ''}`} aria-disabled={moving}>
        {moving && <p className="cab-lock" role="status">Screen locked while moving. Stop the shuttle to use it.</p>}
        <p className="cab-status">Status: <strong>{STATES.find((s) => s.value === status?.state)?.label || 'All good'}</strong>{status?.note ? `, ${status.note}` : ''}</p>
        <div className="field">
          <label htmlFor="status-note">Note for riders (optional)</label>
          <input id="status-note" type="text" maxLength={140} placeholder="Flat tyre, replacement on the way" value={note} disabled={moving} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="cab-buttons">
          {STATES.map((s) => (
            <button key={s.value} type="button" className={`cab-button is-${s.value}`} disabled={moving || busy !== ''} onClick={() => setStatus(s.value)}>
              {busy === s.value ? '…' : s.label}
            </button>
          ))}
        </div>
        {route && !moving && <ProposalForm route={route} />}
        <button
          type="button"
          className="button button-quiet driver-wide"
          disabled={moving}
          onClick={async () => { try { await del('/driver/shift'); toast('Shift ended.'); onEnded(); } catch (err) { toast(err.message); } }}
        >
          End shift
        </button>
      </div>
    </div>
  );
}

export default function DriverPage() {
  useDocumentTitle('Driver');
  const net = useNetwork();
  const me = useApi('/driver/me');

  return (
    <section className="section driver page" aria-labelledby="driver-title">
      <div className="container">
        <header className="section-head">
          <h1 id="driver-title">Driver</h1>
          <p>Seats fill in by themselves from the bench sensors. You only report what the sensors can't see.</p>
        </header>
        {(me.loading && !me.data) || net.status !== 'ready' ? <StatusPanel kind="loading" title="Loading your shift…" /> : null}
        {me.error && <LoadError error={me.error} onRetry={me.reload} what="your shift" />}
        {me.data && net.status === 'ready' && (me.data.shift
          ? <Cab me={me.data} onEnded={() => me.reload()} />
          : <PickVehicle onStarted={() => me.reload()} />)}
      </div>
    </section>
  );
}
