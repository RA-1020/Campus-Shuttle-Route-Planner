// The story of a planned trip while it happens: the shuttle coming to your stop, the ride, and
// where to change. Shown in the phone's ride sheet and beside the map on larger screens.
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { SeatChance } from './Seats.jsx';
import { Tag } from './ui.jsx';
import { stopName } from '../lib/journey.js';
import { formatTime } from '../lib/planner.js';

const mins = (n) => (n < 1 ? 'Less than a minute' : `${n} min`);
const stopsAway = (n) => (n === 1 ? 'Your stop is next' : `${n} stops away`);

function words({ leg, progress, vehicle, cancelled, next }) {
  const at = stopName(leg.from);
  const to = leg.to && stopName(leg.to);
  if (cancelled) return { title: 'This shuttle is not running.', text: `${vehicle} was due at ${at} at ${formatTime(leg.board)}.` };
  switch (progress.phase) {
    case 'waiting': return { title: `${mins(progress.minutes)} to go`, text: `Due at ${at} at ${formatTime(leg.board)}. ${vehicle || 'Your shuttle'} has not started this trip yet.` };
    case 'approaching': return { title: `${mins(progress.minutes)} away`, text: `${stopsAway(progress.stops)}. Get on at ${at}.` };
    case 'here': return { title: 'Your shuttle is here.', text: to ? `Get on at ${at}, off at ${to}.` : `It is standing at ${at}.` };
    case 'riding': return progress.stops === 1
      ? { title: 'Get off at the next stop.', text: `${to}, ${progress.minutes < 1 ? 'any moment now' : `about ${progress.minutes} min`}.` }
      : { title: `${mins(progress.minutes)} to ${to}`, text: progress.stops ? `${progress.stops} stops to go.` : 'On the way.' };
    default:
      if (!to) return { title: 'It has left your stop.', text: 'Departures shows the next one.' };
      return next
        ? { title: `Change at ${to}.`, text: `${next.route.name} ${next.direction.heading}, ${formatTime(next.board)}.` }
        : { title: `You're at ${to}.`, text: 'End of your trip.' };
  }
}

export default function TripStatus({ leg, next, progress, info, vehicle, stale, onNext }) {
  const cancelled = Boolean(info?.run.cancelled) && progress.phase !== 'arrived';
  const { title, text } = words({ leg, progress, vehicle, cancelled, next });
  const beforeBoarding = ['waiting', 'approaching'].includes(progress.phase);
  const arrival = beforeBoarding && !cancelled ? info?.arrival : null;

  // A short buzz when it is time to act, on phones that allow it.
  const cue = progress.phase === 'here' ? 'on' : progress.phase === 'riding' && progress.stops === 1 ? 'off' : '';
  const last = useRef(cue);
  useEffect(() => {
    if (cue && cue !== last.current) navigator.vibrate?.(200);
    last.current = cue;
  }, [cue]);

  return (
    <div className="trip-status">
      <p className="trip-status-title" aria-live="polite">{title}</p>
      <p className="ride-next">{text}</p>
      {arrival && <SeatChance chance={arrival.chance} expectedFree={arrival.expectedFree} live={arrival.live} />}
      {!cancelled && (stale || arrival?.delay >= 3) && (
        <p className="vehicle-tags">
          {stale ? <Tag tone="closure">No signal</Tag> : <Tag tone="delay">{arrival.delay} min late</Tag>}
        </p>
      )}
      {progress.phase === 'arrived' && next && <button type="button" className="button button-primary" onClick={onNext}>Follow the {next.route.name} shuttle</button>}
      {(cancelled || (progress.phase === 'arrived' && !leg.to)) && <Link className="button button-primary" to={`/departures?stop=${leg.from}`}>See the next shuttles</Link>}
    </div>
  );
}
