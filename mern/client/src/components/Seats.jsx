// The seat display, as the bench sensors see it: one dot per seat-width zone.
export function BenchSeats({ benches, zones, compact = false, label }) {
  let i = 0;
  const occupied = zones.reduce((a, z) => a + z, 0);
  return (
    <div className={`benches${compact ? ' is-compact' : ''}`} role="img" aria-label={label || `${zones.length - occupied} of ${zones.length} seats free`}>
      {benches.map((bench) => (
        <div key={bench.label} className="bench">
          {!compact && <span className="bench-label">{bench.label}</span>}
          <span className="bench-zones">
            {Array.from({ length: bench.zones }, () => {
              const taken = zones[i++] === 1;
              return <span key={i} className={`zone${taken ? ' is-taken' : ''}`} />;
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

const chanceWord = (c) => (c >= 0.8 ? 'Likely a seat' : c >= 0.45 ? 'Maybe a seat' : 'Probably full');
const chanceTone = (c) => (c >= 0.8 ? 'good' : c >= 0.45 ? 'maybe' : 'poor');

// "Likely a seat · 82%". Free seats are an estimate from the seat model.
export function SeatChance({ chance, expectedFree, live, compact = false }) {
  const pct = Math.round(chance * 100);
  return (
    <span className={`seat-chance is-${chanceTone(chance)}${compact ? ' is-compact' : ''}`} title={`About ${expectedFree} seats free when it gets here (${live ? 'from live sensors' : 'from past days'})`}>
      <span className="seat-chance-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
      <span className="seat-chance-text">{chanceWord(chance)}<span className="seat-chance-pct"> · {pct}%</span></span>
    </span>
  );
}

export { chanceWord };
