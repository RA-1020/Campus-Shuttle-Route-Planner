import { useEffect, useRef, useState } from 'react';
import { DayPicker, Field, FormError, StopOptions, Toggle } from './ui.jsx';

export const EMPTY_TRIP = { label: '', from: '', to: '', days: [], mode: 'arrive', time: '08:00', early: 5, allowChanges: true };

// Create or edit a saved trip. Checks in the browser first; the server
// checks again and its field messages are shown in the same places.
export default function TripForm({ initial, editing, onSubmit, onCancel }) {
  const [trip, setTrip] = useState({ ...EMPTY_TRIP, ...initial });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef(null);

  useEffect(() => { setTrip({ ...EMPTY_TRIP, ...initial }); setErrors({}); setFormError(''); }, [initial]);
  useEffect(() => { if (editing || initial?.from) first.current?.focus(); }, [editing, initial]);

  const set = (key, value) => setTrip((t) => ({ ...t, [key]: value }));

  function check() {
    const e = {};
    if (!trip.label.trim()) e.label = 'Give the trip a name.';
    if (!trip.from) e.from = 'Choose where you start.';
    if (!trip.to) e.to = 'Choose where you are going.';
    else if (trip.to === trip.from) e.to = 'Start and destination must be different.';
    if (!trip.days.length) e.days = 'Pick at least one day.';
    if (!/^\d{2}:\d{2}$/.test(trip.time)) e.time = 'Enter a time like 08:30.';
    if (trip.mode === 'arrive' && !(Number.isInteger(trip.early) && trip.early >= 0 && trip.early <= 30)) e.early = 'Use a number from 0 to 30.';
    return e;
  }

  async function submit(event) {
    event.preventDefault();
    const e = check();
    setErrors(e);
    setFormError('');
    if (Object.keys(e).length) {
      if (e.early) event.currentTarget.querySelector('details')?.setAttribute('open', '');
      event.currentTarget.querySelector(`[name="${Object.keys(e)[0]}"], [aria-invalid="true"]`)?.focus();
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ ...trip, label: trip.label.trim() });
      if (!editing) setTrip({ ...EMPTY_TRIP });
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length) setErrors(err.fields);
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel side-form" noValidate onSubmit={submit} aria-labelledby="trip-form-title">
      <h2 id="trip-form-title" className="side-title">{editing ? 'Edit trip' : 'New trip'}</h2>
      <FormError message={formError} />
      <Field label="Name" error={errors.label}>
        {(p) => <input {...p} ref={first} name="label" type="text" maxLength={60} placeholder="Monday lab" value={trip.label} onChange={(e) => set('label', e.target.value)} />}
      </Field>
      <Field label="From" error={errors.from}>
        {(p) => <select {...p} name="from" value={trip.from} onChange={(e) => set('from', e.target.value)}><option value="">Choose a stop</option><StopOptions /></select>}
      </Field>
      <Field label="To" error={errors.to}>
        {(p) => <select {...p} name="to" value={trip.to} onChange={(e) => set('to', e.target.value)}><option value="">Choose a stop</option><StopOptions /></select>}
      </Field>
      <fieldset className="day-field">
        <legend>Days</legend>
        <DayPicker multiple name="days" value={trip.days} onChange={(d) => set('days', d)} invalid={Boolean(errors.days)} />
        <p className="field-error" aria-live="polite">{errors.days || ''}</p>
      </fieldset>
      <div className="pair">
        <Field label="I want to" error={errors.mode}>
          {(p) => <select {...p} name="mode" value={trip.mode} onChange={(e) => set('mode', e.target.value)}><option value="arrive">Arrive by</option><option value="depart">Leave after</option></select>}
        </Field>
        <Field label="Time" error={errors.time}>
          {(p) => <input {...p} name="time" type="time" step="60" value={trip.time} onChange={(e) => set('time', e.target.value)} />}
        </Field>
      </div>
      <details className="more-options">
        <summary><span>Options</span><span className="options-value">{[trip.mode === 'arrive' && `${trip.early} min early`, trip.allowChanges ? 'changes on' : 'direct only'].filter(Boolean).join(', ')}</span></summary>
        <div className="options-row">
          {trip.mode === 'arrive' && (
            <Field label="Minutes early" className="field-inline" error={errors.early}>
              {(p) => <input {...p} name="early" type="number" inputMode="numeric" min="0" max="30" value={trip.early} onChange={(e) => set('early', e.target.value === '' ? '' : Number(e.target.value))} />}
            </Field>
          )}
          <Toggle checked={trip.allowChanges} onChange={(v) => set('allowChanges', v)}>Allow changes</Toggle>
        </div>
      </details>
      <div className="form-buttons">
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save trip'}</button>
        {(editing || onCancel) && <button className="button button-quiet" type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
