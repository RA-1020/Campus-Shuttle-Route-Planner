# The seat model

Shuttles are usually full, so "there are 3 seats free right now" is not much use to someone
four stops further on. The question riders care about is: **will there be a seat when it gets
to my stop?** The seat model answers that, and it learns from the bench sensors as shuttles run.

## What it learns

For every **stop × direction × day type (Mon–Thu or Friday) × half hour** it keeps two running
statistics, updated from each stop event the sensors record:

- **share getting off**: riders who got off ÷ riders on board when it arrived;
- **riders getting on**: a count.

Each is a running mean and variance (Welford's method). Updates are capped at a window of
about 60 observations, so recent weeks count more than last term and the model follows changes
such as a new timetable.

**When a shuttle is full**, the riders left behind at the stop are invisible to the sensors.
A full departure only shows that demand was *at least* what boarded, so it is only allowed
to raise the estimate, never lower it.

**Before it has data**, each slot starts from a deliberately vague guess based on the
timetable (busy at hostel stops in the morning rush, at schools at lunch and 5 pm). The guess
counts as 4 observations, so real data takes over quickly.

## How it estimates seats at your stop

Start from what the shuttle's sensors see now (or an empty shuttle at its first stop, for a run
that has not started), then for each stop in between:

```
on board after stop = on board × (1 − share getting off) + riders getting on    (capped at the seat count)
```

The uncertainty is carried along too: variance from who gets off, from the spread in the share,
and from the spread in who gets on. At your stop, riders get off first, so:

```
expected free seats = seats − on board × (1 − share getting off at your stop)
chance of a seat    = P(free seats ≥ 1), using a normal approximation
```

Riders see this as **Likely a seat** (80% or more), **Maybe a seat** (45–80%) or **Probably full**.

## How we know it works

Every time a shuttle leaves a stop, the model checks the forecast it *could have made three
stops earlier* against what the sensors saw on arrival, before learning from the new
event. So each forecast is scored on data the model had not seen. It reports:

| Measure | Meaning |
|---|---|
| Mean absolute error | Seats off on average, three stops ahead |
| Baseline error | The same, using only the timetable guess, for comparison |
| Brier score | How well the chance of a seat is calibrated (0 is perfect) |

On the seeded history (eight simulated service days, about 41,000 stop events), the model is off
by about **1.3–1.8 seats**, against about **2.8–2.9 seats** for the timetable guess alone. The exact
figure depends on which days the seed replays. It is shown on the
Seats page and the dashboard, and keeps updating live.

## Limits

- It cannot see how many people are waiting at a stop, so it estimates seats when the doors
  open, not your place in the queue.
- Standing riders are not measured by bench sensors. Open-sided shuttles have little standing room,
  so this matters less than on a bus.
- The accuracy figures here come from simulated riders. Real sensor data would need its own check
  after a few weeks of running.

Code: `server/src/live/model.js`.
