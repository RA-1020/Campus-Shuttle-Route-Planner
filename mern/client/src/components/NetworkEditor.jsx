// Admin panels to add, edit and delete stops and routes.
import { useState } from 'react';
import { del, post, put } from '../api.js';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { getRoutes, getStops } from '../lib/planner.js';
import { stopName } from '../lib/journey.js';
import { ConfirmButton, Field, FormError, RouteBadge, StopOptions, Toggle } from './ui.jsx';

const KINDS = [['hostel', 'Hostel'], ['academic', 'School'], ['facility', 'Around campus'], ['gate', 'Gate']];

// Empty inputs stay out of the request, so the server can say what is missing.
const toNumber = (value) => (String(value).trim() === '' ? undefined : Number(value));

// Shared by both forms: send, show the server's messages, reload the network.
function useSave(onDone) {
  const net = useNetwork();
  const toast = useToast();
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(request, message) {
    setErrors({});
    setFormError('');
    setBusy(true);
    try {
      await request();
      await net.reload({ quiet: true });
      toast(message);
      onDone();
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return { save, errors, formError, busy };
}

function useRemove() {
  const net = useNetwork();
  const toast = useToast();
  return async (path, message) => {
    try {
      await del(path);
      await net.reload({ quiet: true });
      toast(message);
    } catch (err) {
      toast(err.message);
    }
  };
}

function StopForm({ stop, onDone }) {
  const [form, setForm] = useState(() => ({
    name: stop?.name || '', kind: stop?.kind || 'academic',
    x: stop?.x ?? '', y: stop?.y ?? '', lng: stop?.lng ?? '', lat: stop?.lat ?? '',
  }));
  const { save, errors, formError, busy } = useSave(onDone);
  const input = (key, label, hint) => (
    <Field label={label} error={errors[key]} hint={hint}>
      {(p) => <input {...p} type="text" inputMode={key === 'name' ? 'text' : 'decimal'} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}
    </Field>
  );

  function submit(e) {
    e.preventDefault();
    const body = {
      name: form.name, kind: form.kind, x: toNumber(form.x), y: toNumber(form.y),
      lng: toNumber(form.lng), lat: toNumber(form.lat),
    };
    save(() => (stop ? put(`/stops/${stop.id}`, body) : post('/stops', body)), stop ? 'Stop saved.' : 'Stop added.');
  }

  return (
    <form className="side-form network-form" noValidate onSubmit={submit}>
      <h3>{stop ? `Edit ${stop.name}` : 'New stop'}</h3>
      <FormError message={formError} />
      {input('name', 'Name')}
      <Field label="Kind" error={errors.kind}>
        {(p) => (
          <select {...p} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        )}
      </Field>
      <div className="pair">
        {input('x', 'Diagram x', '0 (left) to 1000')}
        {input('y', 'Diagram y', '0 (top) to 820')}
      </div>
      <div className="pair">
        {input('lng', 'Longitude (optional)', stop ? 'Moves to the nearest road' : 'Estimated if empty')}
        {input('lat', 'Latitude (optional)', stop ? 'Its routes are redrawn too' : 'Estimated if empty')}
      </div>
      <div className="form-buttons">
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : stop ? 'Save stop' : 'Add stop'}</button>
        <button className="button button-quiet" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function RouteForm({ route, onDone }) {
  const [form, setForm] = useState(() => ({
    name: route?.name || '', color: route?.color || '#1a7f5a', loop: route?.loop || false,
    lapMinutes: route?.lapMinutes ?? '', shuttles: route?.shuttles ?? 2, peakShuttles: route?.peakShuttles ?? 3,
    seats: route?.seats ?? 10,
    stops: route ? route.stops.map(([stop, minutes]) => ({ stop, minutes })) : [{ stop: '', minutes: 0 }, { stop: '', minutes: 3 }],
  }));
  const { save, errors, formError, busy } = useSave(onDone);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setStop = (index, key, value) => set('stops', form.stops.map((s, i) => (i === index ? { ...s, [key]: value } : s)));

  // Moving a stop keeps the minutes in place, so they still go up down the list.
  function moveUp(index) {
    const next = form.stops.map((s) => ({ ...s }));
    [next[index - 1].stop, next[index].stop] = [next[index].stop, next[index - 1].stop];
    set('stops', next);
  }

  const number = (key, label) => (
    <Field label={label} error={errors[key]}>
      {(p) => <input {...p} type="text" inputMode="numeric" value={form[key]} onChange={(e) => set(key, e.target.value)} />}
    </Field>
  );

  function submit(e) {
    e.preventDefault();
    const body = {
      name: form.name, color: form.color, loop: form.loop,
      ...(form.loop && { lapMinutes: toNumber(form.lapMinutes) }),
      shuttles: toNumber(form.shuttles), peakShuttles: toNumber(form.peakShuttles), seats: toNumber(form.seats),
      stops: form.stops.map((s) => ({ stop: s.stop, minutes: toNumber(s.minutes) })),
    };
    save(() => (route ? put(`/routes/${route.id}`, body) : post('/routes', body)), route ? 'Route saved.' : 'Route added.');
  }

  return (
    <form className="side-form network-form" noValidate onSubmit={submit}>
      <h3>{route ? `Edit ${route.name}` : 'New route'}</h3>
      <FormError message={formError} />
      <div className="pair">
        <Field label="Name" error={errors.name}>
          {(p) => <input {...p} type="text" maxLength={40} value={form.name} onChange={(e) => set('name', e.target.value)} />}
        </Field>
        <Field label="Colour" error={errors.color}>
          {(p) => <input {...p} type="color" value={form.color} onChange={(e) => set('color', e.target.value)} />}
        </Field>
      </div>
      <Toggle checked={form.loop} onChange={(v) => set('loop', v)}>Loop (shuttles go round both ways)</Toggle>
      {form.loop && number('lapMinutes', 'Minutes for a full lap')}
      <div className="pair">
        {number('shuttles', 'Shuttles')}
        {number('peakShuttles', 'Rush-hour shuttles')}
      </div>
      {number('seats', 'Seats per shuttle')}
      <fieldset className="day-field">
        <legend>Stops in order, with minutes from the first</legend>
        <ol className="network-stops">
          {form.stops.map((s, i) => (
            <li key={i}>
              <select aria-label={`Stop ${i + 1}`} value={s.stop} onChange={(e) => setStop(i, 'stop', e.target.value)}>
                <option value="">Choose a stop</option>
                <StopOptions />
              </select>
              <input aria-label={`Minutes to stop ${i + 1}`} type="text" inputMode="numeric" value={s.minutes} onChange={(e) => setStop(i, 'minutes', e.target.value)} />
              <button type="button" className="trip-action" disabled={i === 0} onClick={() => moveUp(i)} aria-label={`Move stop ${i + 1} up`}>↑</button>
              <button type="button" className="trip-action trip-action-danger" disabled={form.stops.length <= 2} onClick={() => set('stops', form.stops.filter((_, k) => k !== i))} aria-label={`Remove stop ${i + 1}`}>Remove</button>
            </li>
          ))}
        </ol>
        <p className="field-error" role="alert">{errors.stops || ''}</p>
        <button type="button" className="button button-quiet button-small" onClick={() => set('stops', [...form.stops, { stop: '', minutes: (Number(form.stops.at(-1).minutes) || 0) + 2 }])}>Add a stop to the route</button>
      </fieldset>
      <div className="form-buttons">
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : route ? 'Save route' : 'Add route'}</button>
        <button className="button button-quiet" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

export default function NetworkEditor() {
  // `null` = closed, 'new' = adding, otherwise the id being edited.
  const [route, setRoute] = useState(null);
  const [stop, setStop] = useState(null);
  const remove = useRemove();
  const routes = getRoutes();
  const stops = getStops().slice().sort((a, b) => a.name.localeCompare(b.name));
  const served = (id) => routes.filter((r) => r.stops.some(([s]) => s === id));

  return (
    <>
      <div className="panel admin-panel">
        <div className="summary-head">
          <h2 className="side-title">Routes</h2>
          <button type="button" className="button button-quiet button-small" onClick={() => setRoute('new')}>Add route</button>
        </div>
        {(route === 'new' || routes.some((r) => r.id === route)) && <RouteForm key={route} route={routes.find((r) => r.id === route)} onDone={() => setRoute(null)} />}
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Route</th><th scope="col">Runs</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {routes.map((r) => (
                <tr key={r.id}>
                  <th scope="row"><RouteBadge route={r} /></th>
                  <td>{r.loop ? 'Loop' : `${stopName(r.stops[0][0])} to ${stopName(r.stops.at(-1)[0])}`}<span className="cell-sub">{r.stops.length} stops</span></td>
                  <td className="row-actions">
                    <button type="button" className="trip-action" onClick={() => setRoute(r.id)}>Edit</button>
                    <ConfirmButton label={`Delete ${r.name}`} confirmText="Delete route and its shuttles" onConfirm={() => remove(`/routes/${r.id}`, `${r.name} deleted.`)}>Delete</ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel admin-panel">
        <div className="summary-head">
          <h2 className="side-title">Stops</h2>
          <button type="button" className="button button-quiet button-small" onClick={() => setStop('new')}>Add stop</button>
        </div>
        {(stop === 'new' || stops.some((s) => s.id === stop)) && <StopForm key={stop} stop={stops.find((s) => s.id === stop)} onDone={() => setStop(null)} />}
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Stop</th><th scope="col">Routes</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {stops.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.name}</th>
                  <td>{served(s.id).map((r) => r.name).join(', ') || <span className="muted">None</span>}</td>
                  <td className="row-actions">
                    <button type="button" className="trip-action" onClick={() => setStop(s.id)}>Edit</button>
                    <ConfirmButton label={`Delete ${s.name}`} onConfirm={() => remove(`/stops/${s.id}`, `${s.name} deleted.`)}>Delete</ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
