// Open-sided shuttles: a front bench beside the driver and long benches behind,
// each split into seat-width sensor zones.
export function benchesFor(seats) {
  const benches = [{ label: 'Front', zones: Math.min(2, seats) }];
  let left = seats - benches[0].zones;
  const names = ['Middle', 'Rear', 'Back'];
  for (let i = 0; left > 0; i++) {
    const zones = Math.min(4, left);
    benches.push({ label: names[i] || `Bench ${i + 2}`, zones });
    left -= zones;
  }
  return benches;
}
