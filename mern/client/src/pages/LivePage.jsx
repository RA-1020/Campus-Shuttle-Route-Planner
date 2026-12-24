import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import RideSheet from '../components/RideSheet.jsx';
import ShuttleMap from '../components/ShuttleMap.jsx';
import useMapFlip from '../components/MapFlip.jsx';
import { hasGeo } from '../lib/geo.js';
import { BenchSeats } from '../components/Seats.jsx';
import { LoadError, RouteBadge, StatusPanel, Swatch, Tag } from '../components/ui.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { useNetwork } from '../context/NetworkContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { PHONE, useDocumentTitle, useMedia } from '../hooks.js';
import { buildDirections, dayCodeFor, formatTime, getRoutes, getService, nextServiceDay, serviceKeyFor, toMinutes } from '../lib/planner.js';
import { stopName } from '../lib/journey.js';

const STATUS_WORDS = { delayed: 'Running late', breakdown: 'Broken down', 'out-of-service': 'Out of service' };

// "today at 7:30 am", "tomorrow at 7:30 am" or "on Monday at 7:30 am".
function nextStart(now = new Date()) {
  const code = dayCodeFor(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (code) {
    const first = toMinutes(getService()[serviceKeyFor(code)].first);
    if (minutes < first) return `today at ${formatTime(first)}`;
  }
  const next = nextServiceDay(now);
  return `${next.words} at ${formatTime(toMinutes(getService()[next.key].first))}`;
}

export function vehicleWhere(v, directions) {
  const dir = directions.filter((d) => d.route.id === v.route)[v.dir];
  if (!dir) return { heading: '', where: '' };
  const here = dir.stops[v.stopIndex];
  const next = dir.stops[Math.min(v.stopIndex + 1, dir.stops.length - 1)];
  return { heading: dir.short, where: v.moving ? `Next: ${stopName(next)}` : `At ${stopName(here)}` };
}

function VehicleCard({ v, directions, selected, onSelect }) {
  const route = getRoutes().find((r) => r.id === v.route);
  const { heading, where } = vehicleWhere(v, directions);
  const free = v.seats - v.occupied;
  return (
    <li>
      <button type="button" className={`vehicle-card${selected ? ' is-selected' : ''}${v.stale ? ' is-stale' : ''}`} aria-pressed={selected} onClick={() => onSelect(selected ? null : v.id)} style={{ '--route': route?.color }}>
        <span className="vehicle-top">
          <span className="vehicle-id">{v.id}</span>
          {route && <RouteBadge route={route} />}
        </span>
        <span className="vehicle-heading">{heading}</span>
        <span className="vehicle-where">{where}</span>
        <span className="vehicle-seats">
          <span className="vehicle-free"><strong>{free}</strong> of {v.seats} free</span>
          <BenchSeats benches={v.benches} zones={v.zones} compact />
        </span>
        <span className="vehicle-tags">
          {v.stale && <Tag tone="closure">No signal</Tag>}
          {!v.stale && v.delay >= 3 && <Tag tone="delay">{v.delay} min late</Tag>}
          {v.status?.state && v.status.state !== 'ok' && <Tag tone="closure">{STATUS_WORDS[v.status.state]}</Tag>}
          {v.check && <Tag>Check seats</Tag>}
        </span>
      </button>
    </li>
  );
}

export default function LivePage() {
  useDocumentTitle('Live');
  const net = useNetwork();
  const live = useLive();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const phone = useMedia(PHONE);
  const [route, setRoute] = useState('all');
  const [picked, setPicked] = useState(null);
  const [paused, setPaused] = useState(false);
  const [sheet, setSheet] = useState(0);
  const slot = useRef(null);

  // The shuttle being followed lives in the address (/live?follow=LR-1), so a phone's
  // back button closes the ride view and the link can be shared.
  const [params, setParams] = useSearchParams();
  const following = params.get('follow');
  const flip = useMapFlip({ available: net.status === 'ready' && hasGeo(net.network), force: phone && Boolean(following) });
  const riding = phone && Boolean(following) && flip.canMap;
  const selected = following || picked;
  const directions = useMemo(() => (net.status === 'ready' ? buildDirections() : []), [net.status, net.version]);

  const follow = useCallback((id) => {
    setPicked(id);
    setPaused(false);
    // Hold the map's place in the page, so closing the ride returns to the same spot.
    if (phone && !following && slot.current) slot.current.style.minHeight = `${slot.current.offsetHeight}px`;
    setParams({ follow: id }, phone && !following ? { state: { ride: true } } : { replace: true, state: location.state });
  }, [phone, following, setParams, location.state]);

  const stopFollowing = useCallback(() => {
    setPaused(false);
    if (phone) setPicked(null);
    if (location.state?.ride) navigate(-1);
    else setParams({}, { replace: true });
  }, [phone, location.state, navigate, setParams]);

  // Lock the page behind the ride view.
  useEffect(() => {
    document.documentElement.classList.toggle('is-riding', riding);
    if (!riding) { setSheet(0); setPaused(false); }
    return () => document.documentElement.classList.remove('is-riding');
  }, [riding]);
  useEffect(() => { if (!following && slot.current) slot.current.style.minHeight = ''; }, [following]);

  // A shuttle that finishes for the day leaves the feed: let go of it after a moment.
  const missing = Boolean(following && live.snapshot && !live.vehicles.some((v) => v.id === following));
  useEffect(() => {
    if (!missing) return undefined;
    const timer = setTimeout(() => { toast(`${following} is not on the road right now.`); stopFollowing(); }, 6000);
    return () => clearTimeout(timer);
  }, [missing, following, stopFollowing, toast]);

  // Stable lists, so the map only redraws its routes when they really change.
  const chosenRoute = live.vehicles.find((v) => v.id === selected)?.route;
  const focusRoutes = useMemo(() => (chosenRoute ? [chosenRoute] : route === 'all' ? [] : [route]), [chosenRoute, route]);
  const closures = useMemo(() => net.activeAlerts.filter((a) => a.severity === 'closure'), [net.activeAlerts]);
  const closedRoutes = useMemo(() => closures.flatMap((a) => a.routes), [closures]);
  const closedStops = useMemo(() => closures.flatMap((a) => a.stops), [closures]);

  if (net.status === 'loading') return <section className="section"><div className="container"><StatusPanel kind="loading" title="Loading…" /></div></section>;
  if (net.status === 'error') return <section className="section"><div className="container"><LoadError error={net.error} onRetry={net.reload} what="the map" /></div></section>;

  const vehicles = live.vehicles.filter((v) => route === 'all' || v.route === route || v.id === following).sort((a, b) => a.route.localeCompare(b.route) || a.id.localeCompare(b.id));
  const chosen = live.vehicles.find((v) => v.id === selected);
  const chosenDirection = chosen && directions.filter((d) => d.route.id === chosen.route)[chosen.dir];
  // On a phone every shuttle opens the ride view; on a computer the map follows in place.
  const pick = (id) => {
    if (id && (flip.showingMap || (phone && flip.canMap))) follow(id);
    else {
      setPicked(id);
      if (following) stopFollowing();
    }
  };
  const clock = live.snapshot?.clock;
  const totalFree = vehicles.filter((v) => !v.stale).reduce((a, v) => a + v.seats - v.occupied, 0);

  return (
    <section className="section live page" aria-labelledby="live-title">
      <div className="container">
        <header className="section-head live-head">
          <div>
            <h1 id="live-title">Live</h1>
            <p>Every shuttle on the road, with free seats straight from the bench sensors.</p>
          </div>
          <p className={`live-pill is-${live.status}`} role="status">
            <span className="live-dot" aria-hidden="true" />
            {live.status === 'live' ? 'Live' : live.status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
            {clock?.demo && <span className="live-demo"> · Demo clock {formatTime(clock.minutes)}</span>}
          </p>
        </header>

        <div className="chip-row live-filter" role="group" aria-label="Show route">
          {[{ id: 'all', name: 'All routes' }, ...getRoutes()].map((r) => (
            <button key={r.id} type="button" className="chip" aria-pressed={route === r.id} onClick={() => { setRoute(r.id); pick(null); }}>
              {r.color && <Swatch color={r.color} />}{r.name}
            </button>
          ))}
        </div>

        <div className="live-layout">
          <div className="live-map-slot" ref={slot}>
            <figure className={`map-panel panel live-map${riding ? ' is-riding' : ''}`} style={riding ? { '--sheet': `${sheet}px` } : undefined}>
              <div className="map-toolbar">
                {flip.switcher}
                {flip.showingMap && following && chosen ? (
                  <span className="follow-pill">
                    {paused ? <button type="button" className="follow-again" onClick={() => setPaused(false)}>Re-centre on {chosen.id}</button> : `Following ${chosen.id}`}
                    <button type="button" className="follow-stop" aria-label="Stop following" onClick={() => { setPicked(null); stopFollowing(); }}>×</button>
                  </span>
                ) : (
                  <span className="map-hint">{flip.showingMap || phone ? 'Tap a shuttle to ride along.' : 'Numbers are free seats. Tap a shuttle for details.'}</span>
                )}
              </div>
              {flip.render(
                <ShuttleMap
                  vehicles={vehicles}
                  focusRoutes={focusRoutes}
                  selectedVehicle={selected}
                  onVehicleClick={(id) => pick(selected === id ? null : id)}
                />,
                {
                  vehicles,
                  focusRoutes,
                  closedRoutes,
                  closedStops,
                  selectedVehicle: selected,
                  follow: Boolean(following && chosen),
                  paused,
                  onFollowPause: () => setPaused(true),
                  fullScreen: riding,
                  bottomInset: riding ? Math.min(sheet, window.innerHeight * 0.45) : 0,
                  onVehicleClick: follow,
                  label: 'Street map of the campus with live shuttles',
                },
              )}
              {riding && (
                <RideSheet
                  key={following}
                  v={chosen}
                  id={following}
                  direction={chosenDirection}
                  connection={live.status}
                  paused={paused}
                  onRecentre={() => setPaused(false)}
                  onClose={stopFollowing}
                  onHeight={setSheet}
                />
              )}
            </figure>
          </div>

          <div className="live-side">
            {!live.snapshot && live.status !== 'unsupported' && <StatusPanel kind="loading" title="Connecting to the shuttles…" />}
            {live.status === 'unsupported' && <StatusPanel kind="error" title="Your browser cannot show live updates." />}
            {live.snapshot && vehicles.length === 0 && (
              <StatusPanel
                kind="empty"
                title="No shuttles on the road right now."
                text={`Shuttles run Monday to Friday until 5 pm. The first one leaves ${nextStart()}. Departures and the planner still show every timetable.`}
              />
            )}
            {vehicles.length > 0 && (
              <>
                <p className="live-summary"><strong>{vehicles.filter((v) => !v.stale).length}</strong> on the road · <strong>{totalFree}</strong> free seats</p>
                <ul className="vehicle-list">
                  {vehicles.map((v) => <VehicleCard key={v.id} v={v} directions={directions} selected={selected === v.id} onSelect={pick} />)}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
