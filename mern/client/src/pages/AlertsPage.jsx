import { useState } from 'react';
import { ConfirmButton, Field, FormError, LoadError, Segmented, Skeleton, StatusPanel, Swatch, formatDate } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { del, post, put } from '../api.js';
import { useApi, useDocumentTitle } from '../hooks.js';
import { getRoutes, getStops } from '../lib/planner.js';
import { SEVERITY_LABELS, alertScope } from '../lib/journey.js';

const EMPTY = { title: '', message: '', severity: 'delay', routes: [], stops: [], startsAt: '', endsAt: '' };

// <input type="datetime-local"> wants local time without a zone.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function AlertForm({ initial, onSaved, onCancel }) {
  const [alert, setAlert] = useState(() => (initial
    ? { ...initial, startsAt: toLocalInput(initial.startsAt), endsAt: toLocalInput(initial.endsAt) }
    : EMPTY));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setAlert((a) => ({ ...a, [k]: v }));
  const toggleIn = (k, id) => set(k, alert[k].includes(id) ? alert[k].filter((x) => x !== id) : [...alert[k], id]);

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (!alert.title.trim()) errs.title = 'Give the alert a short title.';
    if (!alert.routes.length && !alert.stops.length) errs.routes = 'Pick at least one route or stop.';
    if (alert.endsAt && alert.startsAt && new Date(alert.endsAt) <= new Date(alert.startsAt)) errs.endsAt = 'The end must be after the start.';
    setErrors(errs);
    setFormError('');
    if (Object.keys(errs).length) return;
    const body = {
      title: alert.title.trim(), message: alert.message.trim(), severity: alert.severity,
      routes: alert.routes, stops: alert.stops,
      ...(alert.startsAt ? { startsAt: new Date(alert.startsAt).toISOString() } : {}),
      endsAt: alert.endsAt ? new Date(alert.endsAt).toISOString() : null,
    };
    setBusy(true);
    try {
      const data = initial ? await put(`/alerts/${initial.id}`, body) : await post('/alerts', body);
      onSaved(data.alert, Boolean(initial));
      if (!initial) setAlert(EMPTY);
    } catch (err) {
      setErrors(err.fields || {});
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel side-form" noValidate onSubmit={submit} aria-labelledby="alert-form-title">
      <h2 id="alert-form-title" className="side-title">{initial ? 'Edit alert' : 'Post an alert'}</h2>
      <FormError message={formError} />
      <Field label="Title" error={errors.title}>
        {(p) => <input {...p} type="text" maxLength={80} placeholder="Scholars Avenue running late" value={alert.title} onChange={(e) => set('title', e.target.value)} />}
      </Field>
      <Field label="Details (optional)" error={errors.message}>
        {(p) => <textarea {...p} rows={3} maxLength={400} placeholder="What riders should know or do." value={alert.message} onChange={(e) => set('message', e.target.value)} />}
      </Field>
      <fieldset className="day-field">
        <legend>Type</legend>
        <Segmented label="Type" value={alert.severity} onChange={(v) => set('severity', v)} options={Object.entries(SEVERITY_LABELS).map(([value, label]) => ({ value, label }))} />
        <p className="field-hint">{alert.severity === 'closure' ? 'The planner will route around closed routes and stops.' : alert.severity === 'delay' ? 'Trips on these routes are flagged as delayed.' : 'Shown to riders, no effect on planning.'}</p>
      </fieldset>
      <fieldset className="day-field">
        <legend>Routes</legend>
        <div className="chip-row">
          {getRoutes().map((r) => (
            <button key={r.id} type="button" className="chip" aria-pressed={alert.routes.includes(r.id)} onClick={() => toggleIn('routes', r.id)}>
              <Swatch color={r.color} />{r.name}
            </button>
          ))}
        </div>
        <p className="field-error">{errors.routes || ''}</p>
      </fieldset>
      <Field label="Stops" error={errors.stops} hint="Hold Ctrl or ⌘ to pick several.">
        {(p) => (
          <select {...p} multiple size={5} value={alert.stops} onChange={(e) => set('stops', Array.from(e.target.selectedOptions, (o) => o.value))}>
            {getStops().slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </Field>
      <div className="pair">
        <Field label="Starts" error={errors.startsAt} hint="Empty means now.">
          {(p) => <input {...p} type="datetime-local" value={alert.startsAt} onChange={(e) => set('startsAt', e.target.value)} />}
        </Field>
        <Field label="Ends" error={errors.endsAt} hint="Empty means until removed.">
          {(p) => <input {...p} type="datetime-local" value={alert.endsAt || ''} onChange={(e) => set('endsAt', e.target.value)} />}
        </Field>
      </div>
      <div className="form-buttons">
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Post alert'}</button>
        {onCancel && <button className="button button-quiet" type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

export default function AlertsPage() {
  useDocumentTitle('Service alerts');
  const { isAdmin } = useAuth();
  const net = useNetwork();
  const toast = useToast();
  const [status, setStatus] = useState('active');
  const [editing, setEditing] = useState(null);
  const alerts = useApi(`/alerts?status=${status}`);

  if (net.status !== 'ready') {
    return <section className="section"><div className="container">{net.status === 'error' ? <LoadError error={net.error} onRetry={net.reload} what="alerts" /> : <StatusPanel kind="loading" title="Loading alerts…" />}</div></section>;
  }

  function saved(alert, wasEdit) {
    toast(wasEdit ? 'Alert updated.' : 'Alert posted.');
    setEditing(null);
    alerts.reload({ quiet: true });
    net.reload({ quiet: true });
  }

  async function remove(alert) {
    try {
      await del(`/alerts/${alert.id}`);
      toast('Alert removed.');
      alerts.setData((d) => ({ alerts: d.alerts.filter((a) => a.id !== alert.id) }));
      net.reload({ quiet: true });
    } catch (err) {
      toast(err.message);
    }
  }

  const list = alerts.data?.alerts || [];
  const empty = { active: 'All shuttles are running normally.', upcoming: 'Nothing planned.', ended: 'No past alerts.', all: 'No alerts yet.' }[status];

  return (
    <section className="section alerts page" aria-labelledby="alerts-title">
      <div className="container">
        <header className="section-head">
          <h1 id="alerts-title">Service alerts</h1>
          <p>Delays, closures and notices from the shuttle office. The planner uses them automatically.</p>
        </header>
        <div className={isAdmin ? 'trips-layout' : 'narrow'}>
          {isAdmin && (
            <div className="trips-side">
              <AlertForm key={editing?.id || 'new'} initial={editing} onSaved={saved} onCancel={editing ? () => setEditing(null) : undefined} />
            </div>
          )}
          <div className="trips-main">
            <Segmented label="Show" value={status} onChange={setStatus} options={[
              { value: 'active', label: 'Now' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'ended', label: 'Past' }, { value: 'all', label: 'All' },
            ]} />
            <div className="alert-feed" aria-live="polite">
              {alerts.loading && !alerts.data && <Skeleton rows={3} height={96} />}
              {alerts.error && <LoadError error={alerts.error} onRetry={alerts.reload} what="alerts" />}
              {alerts.data && list.length === 0 && <StatusPanel kind="empty" title={empty} text={status === 'active' ? 'Check back here if a shuttle seems late.' : undefined} />}
              {list.length > 0 && (
                <ul className="alert-list">
                  {list.map((a) => (
                    <li key={a.id} className={`alert-card is-${a.severity}${editing?.id === a.id ? ' is-editing' : ''}`}>
                      <div className="alert-card-head">
                        <span className={`severity is-${a.severity}`}>{SEVERITY_LABELS[a.severity]}</span>
                        <span className={`alert-status is-${a.status}`}>{a.status === 'active' ? 'Now' : a.status === 'upcoming' ? 'Upcoming' : 'Ended'}</span>
                      </div>
                      <h3>{a.title}</h3>
                      {a.message && <p className="alert-message">{a.message}</p>}
                      <p className="alert-scope">{alertScope(a)}</p>
                      <p className="report-meta">
                        {a.status === 'upcoming' ? 'From ' : 'Since '}{formatDate(a.startsAt)}
                        {a.endsAt ? ` until ${formatDate(a.endsAt)}` : ', until further notice'}
                      </p>
                      {isAdmin && (
                        <div className="trip-actions">
                          <button type="button" className="trip-action" onClick={() => { setEditing(a); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                          <ConfirmButton label={`Remove ${a.title}`} confirmText="Remove" onConfirm={() => remove(a)}>Remove</ConfirmButton>
                        </div>
                      )}
                    </li>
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
