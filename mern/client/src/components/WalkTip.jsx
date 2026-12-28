// Shown above the departures when a short walk gets you there sooner, or lets you leave later.
import { formatTime } from '../lib/planner.js';
import { stopName } from '../lib/journey.js';

const least = (n) => `${n} min`;

export default function WalkTip({ tip, mode, onPlan }) {
  const gain = mode === 'arrive' ? `leave ${least(tip.saves)} later` : `arrive ${least(tip.saves)} sooner`;
  if (tip.kind === 'walk') {
    return (
      <aside className="walk-tip" aria-label="Walking tip">
        <p className="walk-tip-title">Walking is faster.</p>
        <p>It takes about {least(tip.minutes)}, so you {gain}.</p>
      </aside>
    );
  }
  const { journey, walkFrom, walkTo } = tip;
  return (
    <aside className="walk-tip" aria-label="Walking tip">
      <p className="walk-tip-title">A short walk helps you {gain}.</p>
      <p>
        {walkFrom > 0 && <>Walk {least(walkFrom)} to <strong>{stopName(tip.from)}</strong>. </>}
        Take the {formatTime(journey.board)} shuttle{walkTo > 0 ? <> to <strong>{stopName(tip.to)}</strong>, then walk {least(walkTo)}</> : ''}.
      </p>
      <button type="button" className="link-button" onClick={() => onPlan(tip.query)}>Plan it this way</button>
    </aside>
  );
}
