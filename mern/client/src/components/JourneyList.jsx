import { Link } from 'react-router-dom';
import { formatDuration, formatTime } from '../lib/planner.js';
import { journeyCrowding, stopName } from '../lib/journey.js';
import { FOLLOW_AHEAD, canFollow, journeyLink } from '../lib/ride.js';
import { useNetwork } from '../context/NetworkContext.jsx';
import { RouteChain, Tag } from './ui.jsx';
import { SeatChance } from './Seats.jsx';

function Legs({ journey, id }) {
  return (
    <ol className="legs" id={id}>
      {journey.legs.map((leg, i) => (
        <li key={i} className="leg-group">
          {i > 0 && <p className="leg-change">Change at {stopName(leg.from)}, wait {leg.board - journey.legs[i - 1].arrive} min</p>}
          <div className="leg" style={{ '--route': leg.route.color }}>
            <p className="leg-stop"><time>{formatTime(leg.board)}</time>{stopName(leg.from)}</p>
            <p className="leg-ride"><strong>{leg.route.name}</strong>{leg.route.loop ? ', ' : ' '}{leg.direction.heading}</p>
            <p className="leg-count">{leg.stopCount} {leg.stopCount === 1 ? 'stop' : 'stops'}, {leg.arrive - leg.board} min</p>
            <p className="leg-stop"><time>{formatTime(leg.arrive)}</time>{stopName(leg.to)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

// "Follow live" on the chosen journey, or when it will be offered for a trip later today.
function FollowLive({ journey, dayCode, clock, arrival }) {
  if (arrival?.cancelled) return <p className="follow-later">{arrival.vehicle} is not running. Pick another departure.</p>;
  if (canFollow(journey, dayCode, clock)) {
    return (
      <Link className="button button-primary follow-live" to={journeyLink(journey)} state={{ ride: true }}>
        Follow live
        <span className="follow-live-eta">{arrival ? (arrival.eta < 1 ? 'arriving now' : `${arrival.eta} min away`) : `leaves ${formatTime(journey.board)}`}</span>
      </Link>
    );
  }
  const today = clock && canFollow({ board: clock.minutes }, dayCode, clock);
  return today && journey.board > clock.minutes
    ? <p className="follow-later">You can follow this shuttle live from {formatTime(journey.board - FOLLOW_AHEAD)}.</p> : null;
}

// The live arrival that matches a journey's first shuttle, if any.
function matchArrival(journey, arrivals) {
  const leg = journey.legs[0];
  return arrivals.find((a) => a.route === leg.route.id && a.heading === leg.direction.heading && Math.abs(a.scheduled - leg.board) <= 2);
}

// Planner options. Each shows timetable crowding and live delays; trips leaving
// within the hour also show the chance of a seat from the sensors and seat model.
export default function JourneyList({ journeys, day, dayCode, clock, selected, onSelect, arrivals = [] }) {
  const net = useNetwork();
  return (
    <ol className="journey-list">
      {journeys.map((journey, index) => {
        const isSelected = index === selected;
        const level = journeyCrowding(journey, day);
        const delays = journey.legs.flatMap((leg) => net.alertsForRoute(leg.route.id).filter((a) => a.severity === 'delay'));
        const arrival = matchArrival(journey, arrivals);
        const legsId = `legs-${index}`;
        return (
          <li key={index} className={`journey${isSelected ? ' is-selected' : ''}`}>
            <button type="button" className="journey-select" aria-expanded={isSelected} aria-controls={legsId} onClick={() => onSelect(index)}>
              <span className="journey-head">
                <span className="journey-board">{formatTime(journey.board)}</span>
                <span className="journey-summary">Arrive {formatTime(journey.arrive)}, {formatDuration(journey.duration)}</span>
              </span>
              <span className="journey-routes"><RouteChain routes={journey.legs.map((l) => l.route)} /></span>
              <span className="journey-tags">
                {!arrival && level === 'full' && <Tag>Usually full</Tag>}
                {!arrival && level === 'busy' && <Tag>Busy</Tag>}
                {arrival?.delay >= 3 && <Tag tone="delay">{arrival.delay} min late</Tag>}
                {!arrival && delays.slice(0, 1).map((a) => <Tag key={a.id} tone="delay">Delays reported</Tag>)}
              </span>
              {arrival && !arrival.cancelled && (
                <span className="journey-seat"><SeatChance chance={arrival.chance} expectedFree={arrival.expectedFree} live={arrival.live} compact /></span>
              )}
            </button>
            {isSelected && <FollowLive journey={journey} dayCode={dayCode} clock={clock} arrival={arrival} />}
            {isSelected && <Legs journey={journey} id={legsId} />}
          </li>
        );
      })}
    </ol>
  );
}
