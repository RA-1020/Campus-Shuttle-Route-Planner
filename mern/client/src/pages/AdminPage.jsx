import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmButton, LoadError, RouteBadge, Skeleton, StatusPanel, Tag, formatDate } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import NetworkEditor from '../components/NetworkEditor.jsx';
import { patch, post } from '../api.js';
import { useApi, useDebounced, useDocumentTitle } from '../hooks.js';
import { WEEK, getRoutes, headway } from '../lib/planner.js';
import { SEVERITY_LABELS, alertScope, stopName } from '../lib/journey.js';

function Stat({ label, value, to }) {
  const body = <><span className="stat-value">{value}</span><span className="stat-label">{label}</span></>;
  return <li className="stat">{to ? <Link to={to}>{body}</Link> : body}</li>;
}

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="bar-value">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

function FleetRow({ route, onSaved }) {
  const [shuttles, setShuttles] = useState(route.shuttles);
  const [peak, setPeak] = useState(route.peakShuttles);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const changed = shuttles !== route.shuttles || peak !== route.peakShuttles;

  async function save() {
    setError('');
    if (peak < shuttles) { setError('Rush-hour shuttles cannot be fewer than normal.'); return; }
    setBusy(true);
    try {
      await patch(`/routes/${route.id}`, { shuttles, peakShuttles: peak });
      toast(`${route.name} updated. Timetables now use ${shuttles} shuttles.`);
      onSaved();
    } catch (err) {
      setError(Object.values(err.fields || {})[0] || err.message);
    } finally {
      setBusy(false);
    }
  }

  const stepper = (value, set, label) => (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} onClick={() => set(Math.max(1, value - 1))}>−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} onClick={() => set(Math.min(30, value + 1))}>+</button>
    </span>
  );

  return (
    <tr>
      <th scope="row"><RouteBadge route={route} /></th>
      <td>{stepper(shuttles, setShuttles, 'Normal shuttles')}</td>
      <td>{stepper(peak, setPeak, 'Rush-hour shuttles')}</td>
      <td className="muted">every {headway({ ...route, shuttles }, 'weekday', false)} min</td>
      <td>
        <button type="button" className="button button-quiet button-small" disabled={!changed || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        {error && <p className="field-error" role="alert">{error}</p>}
      </td>
    </tr>
  );
}

function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const users = useApi(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`);

  async function setRole(u, role) {
    try {
      const { user } = await patch(`/admin/users/${u.id}`, { role });
      users.setData((d) => ({ users: d.users.map((x) => (x.id === user.id ? { ...x, role: user.role } : x)) }));
      toast(`${user.name} is now ${role === 'admin' ? 'an admin' : 'a student'}.`);
    } catch (err) {
      toast(err.message);
    }
  }

  return (
    <div className="panel admin-panel">
      <div className="summary-head">
        <h2 className="side-title">People</h2>
        <div className="field search-field compact">
          <label htmlFor="user-search" className="visually-hidden">Search people</label>
          <input id="user-search" type="search" placeholder="Name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      {users.loading && !users.data && <Skeleton rows={4} height={44} />}
      {users.error && <LoadError error={users.error} onRetry={users.reload} what="people" />}
      {users.data?.users.length === 0 && <p className="status-text">Nobody matches “{query}”.</p>}
      {users.data?.users.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Trips</th><th scope="col">Joined</th><th scope="col">Role</th></tr></thead>
            <tbody>
              {users.data.users.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong><span className="cell-sub">{u.email}</span></td>
                  <td>{u.trips}</td>
                  <td className="muted">{formatDate(u.createdAt, false)}</td>
                  <td>
                    {u.id === me.id
                      ? <span className="role-pill">You · admin</span>
                      : (
                        <select aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => setRole(u, e.target.value)}>
                          <option value="student">Student</option>
                          <option value="driver">Driver</option>
                          <option value="admin">Admin</option>
                        </select>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Approvals({ onChange }) {
  const queue = useApi('/admin/approvals', { interval: 30000 });
  const net = useNetwork();
  const toast = useToast();

  async function decide(alert, action) {
    try {
      await post(`/alerts/${alert.id}/${action}`);
      queue.setData((d) => ({ alerts: d.alerts.filter((a) => a.id !== alert.id) }));
      toast(action === 'approve' ? 'Published. Riders can see it now.' : 'Rejected.');
      net.reload({ quiet: true });
      onChange();
    } catch (err) {
      toast(err.message);
      queue.reload({ quiet: true });
    }
  }

  return (
    <div className="panel admin-panel">
      <h2 className="side-title">Waiting for approval</h2>
      {queue.loading && !queue.data && <Skeleton rows={1} height={80} />}
      {queue.error && <LoadError error={queue.error} onRetry={queue.reload} what="the queue" />}
      {queue.data?.alerts.length === 0 && <p className="status-text">Nothing to review. Drivers' road reports show up here.</p>}
      {queue.data?.alerts.length > 0 && (
        <ul className="approval-list">
          {queue.data.alerts.map((a) => (
            <li key={a.id} className={`approval is-${a.severity}`}>
              <div>
                <p className="approval-meta"><span className={`severity is-${a.severity}`}>{SEVERITY_LABELS[a.severity]}</span> · {a.proposedBy || 'A driver'} on {a.vehicle} · {formatDate(a.createdAt)}</p>
                <h3>{a.title}</h3>
                {a.message && <p className="alert-message">{a.message}</p>}
                <p className="alert-scope">{alertScope(a)}</p>
              </div>
              <div className="approval-actions">
                <button type="button" className="button button-primary button-small" onClick={() => decide(a, 'approve')}>Approve</button>
                <ConfirmButton label={`Reject ${a.title}`} confirmText="Reject" onConfirm={() => decide(a, 'reject')}>Reject</ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Vehicles() {
  const fleet = useApi('/admin/vehicles', { interval: 15000 });
  const toast = useToast();
  const [issued, setIssued] = useState(null);

  async function issue(v) {
    try {
      const res = await post(`/admin/vehicles/${v.id}/key`);
      setIssued(res);
      fleet.reload({ quiet: true });
    } catch (err) {
      toast(err.message);
    }
  }

  async function toggle(v) {
    try {
      await patch(`/admin/vehicles/${v.id}`, { active: !v.active });
      toast(v.active ? `${v.id} taken out of the fleet.` : `${v.id} back in the fleet.`);
      fleet.reload({ quiet: true });
    } catch (err) {
      toast(err.message);
    }
  }

  const routes = getRoutes();
  return (
    <div className="panel admin-panel">
      <h2 className="side-title">Shuttles and sensors</h2>
      <p className="side-text">Each shuttle's sensor box signs its readings with its own device key. A new key stops the old one working.</p>
      {issued && (
        <div className="key-box" role="status">
          <p>New key for <strong>{issued.vehicle}</strong>. Copy it into the sensor box now. It will not be shown again.</p>
          <code>{issued.key}</code>
          <div className="form-buttons">
            <button type="button" className="button button-quiet button-small" onClick={() => { navigator.clipboard?.writeText(issued.key); toast('Key copied.'); }}>Copy</button>
            <button type="button" className="button button-quiet button-small" onClick={() => setIssued(null)}>Done</button>
          </div>
        </div>
      )}
      {fleet.loading && !fleet.data && <Skeleton rows={4} height={44} />}
      {fleet.error && <LoadError error={fleet.error} onRetry={fleet.reload} what="the fleet" />}
      {fleet.data && (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th scope="col">Shuttle</th><th scope="col">Sensors</th><th scope="col">Seats</th><th scope="col">Driver</th><th scope="col">Key</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {fleet.data.vehicles.map((v) => {
                const route = routes.find((r) => r.id === v.route);
                return (
                  <tr key={v.id} className={v.active ? '' : 'is-off'}>
                    <th scope="row"><strong>{v.id}</strong> {route && <RouteBadge route={route} />}</th>
                    <td>
                      {!v.active ? <span className="muted">Off</span> : v.online ? <Tag tone="calm">Online</Tag> : <span className="muted">Idle</span>}
                      {v.status.state !== 'ok' && <> <Tag tone="closure">{v.status.state.replace(/-/g, ' ')}</Tag></>}
                      {v.delay >= 3 && <> <Tag tone="delay">{v.delay} min late</Tag></>}
                    </td>
                    <td>{v.occupied === null ? <span className="muted">–</span> : `${v.occupied}/${v.seats}`}</td>
                    <td>{v.driver || <span className="muted">None</span>}</td>
                    <td className="muted">{v.keyHint ? `…${v.keyHint}` : 'None'}</td>
                    <td className="row-actions">
                      <button type="button" className="trip-action" onClick={() => issue(v)}>New key</button>
                      <button type="button" className="trip-action" onClick={() => toggle(v)}>{v.active ? 'Switch off' : 'Switch on'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  useDocumentTitle('Dashboard');
  const net = useNetwork();
  const overview = useApi('/admin/overview');

  if (net.status !== 'ready') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Loading…" /></div></section>;
  const o = overview.data;

  return (
    <section className="section admin page" aria-labelledby="admin-title">
      <div className="container">
        <header className="section-head">
          <h1 id="admin-title">Dashboard</h1>
          <p>For the shuttle office: what riders plan, how many shuttles run, and who can post alerts.</p>
        </header>

        {overview.error && <LoadError error={overview.error} onRetry={overview.reload} what="the dashboard" />}
        {!o && overview.loading && <Skeleton rows={1} height={110} />}
        {o && (
          <>
            <ul className="stats">
              <Stat label="Shuttles on the road" value={o.onTheRoad} to="/live" />
              <Stat label="Waiting for approval" value={o.pending} />
              <Stat label="Stops served today" value={o.stopsToday.toLocaleString()} to="/seats" />
              <Stat label="Seat model error" value={o.model.n ? `±${o.model.mae.toFixed(1)}` : '–'} to="/seats" />
            </ul>
            <div className="admin-grid">
              <div className="panel admin-panel">
                <h2 className="side-title">Where riders start</h2>
                {o.topOrigins.length ? <Bars rows={o.topOrigins.map((x) => ({ label: stopName(x.stop), value: x.trips }))} /> : <p className="status-text">No saved trips yet.</p>}
              </div>
              <div className="panel admin-panel">
                <h2 className="side-title">Where they are going</h2>
                {o.topDestinations.length ? <Bars rows={o.topDestinations.map((x) => ({ label: stopName(x.stop), value: x.trips }))} /> : <p className="status-text">No saved trips yet.</p>}
              </div>
              <div className="panel admin-panel">
                <h2 className="side-title">Trips by day</h2>
                <Bars rows={WEEK.map((d) => ({ label: d.short, value: o.tripsByDay[d.code] }))} />
              </div>
            </div>
          </>
        )}

        <Approvals onChange={() => overview.reload({ quiet: true })} />
        <Vehicles />

        <div className="panel admin-panel">
          <h2 className="side-title">Timetable</h2>
          <p className="side-text">Shuttles per route. Changes update every timetable, the duty schedule and the live system straight away.</p>
          <div className="table-scroll">
            <table className="data-table fleet-table">
              <thead><tr><th scope="col">Route</th><th scope="col">Normal</th><th scope="col">Rush hour</th><th scope="col">Frequency</th><th scope="col"><span className="visually-hidden">Save</span></th></tr></thead>
              <tbody>
                {getRoutes().map((r) => <FleetRow key={`${r.id}-${r.shuttles}-${r.peakShuttles}`} route={r} onSaved={() => net.reload({ quiet: true })} />)}
              </tbody>
            </table>
          </div>
        </div>

        <NetworkEditor />

        <Users />
      </div>
    </section>
  );
}
