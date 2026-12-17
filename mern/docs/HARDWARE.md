# Sensor hardware design

The app is built to take readings from real sensor boxes on each shuttle. For this
project the boxes are **simulated** (see [Simulation](#simulation)), but the API they use,
`POST /api/telemetry`, is the one a real box would call.

## What the shuttles are like

The campus shuttles are golf-cart style: a front bench beside the driver and long
benches behind, about 10 riders. Some benches are cushioned, others are bare moulded plastic.
There are no individual seats, so "is seat 4 free?" is the wrong question. The useful one
is "how much bench space is free?".

## Sensors chosen

| Part | Where | Why |
|---|---|---|
| Thin-film pressure strip (force-sensing resistor array) split into seat-width zones, about 45 cm each | Inside the seat cushion of each bench, or under the backrest | Measures each sitting position directly. Cheap, flat, no cameras. The same idea cars use for seat-belt reminders |
| Retrofit cushion with the strip sewn in | Plastic benches | Plastic seats have nowhere to hide a strip; a thin cushion gives one and is more comfortable anyway |
| Load cells under each bench (optional) | Bench mounts | A cross-check: if zones are pressed but there is too little weight for that many people, it is a bag, not a rider |
| GPS module | Roof or dashboard | Where the shuttle is, so the server can tell how late it is and which stop is next |
| Microcontroller with Wi-Fi or a SIM (for example an ESP32) | Under the dashboard | Reads the zones, debounces them, and sends readings |
| Small screen or the driver's phone | Dashboard | The driver screen |

### Options considered and rejected

- **Ceiling camera with person detection.** Counts standing riders too, but raises privacy concerns, struggles in changing light, and needs much more processing on the shuttle.
- **Door counters (3D depth sensors).** Standard on city buses, but they count people passing through a door. Golf-cart shuttles have open sides and no doors, and the units are expensive.
- **Riders reporting crowding.** Tried in an earlier version. Anyone could mark a shuttle full as a joke, and nobody reports at the moment it matters.

## How the box reads the benches

1. A zone counts as **taken** after about 3 seconds of steady pressure above a threshold, and **free** after 3 seconds below it. Bumps and someone shifting along the bench do not flip it.
2. Changes in zones at a stop give **who got off** (taken → free) and **who got on** (free → taken). This is what the seat model learns from.
3. If load cells are fitted and the weight per taken zone is implausibly low (under about 30 kg), the box still sends the zones but the server counts riders from the weight and flags the shuttle with **Check seats**.

## What the box sends

Every 5 seconds, and once more when it leaves a stop:

```json
POST /api/telemetry
Authorization: Device dev_...

{
  "vehicle": "RR-3",
  "route": "ring",
  "dir": 0,
  "stopIndex": 6,
  "progress": 0.4,
  "moving": true,
  "zones": [1, 1, 0, 1, 1, 0, 0, 1, 1, 1],
  "loadKg": 410,
  "event": { "stopIndex": 6, "arrived": 8, "alighted": 3, "boarded": 2, "departed": 7 }
}
```

`stopIndex` and `progress` are the GPS position snapped onto the route (the box knows its
route, so snapping is a simple nearest-segment search). `event` is only sent when leaving a stop.

## Security

- Each box has its own **device key**. The server stores only a SHA-256 hash of it.
- A key can only report for its own shuttle. Posting for another shuttle is refused (403).
- Admins issue a new key from the dashboard if a box is replaced or a key leaks. The old key stops working at once.
- Switching a shuttle off in the fleet stops its box from reporting.
- Readings are rate-limited and validated: the zone count must match the shuttle's benches, the stop must exist on the route, and the numbers at a stop must add up.

## Failure handling

- If a box goes quiet for 90 seconds, riders see **No signal** and seat estimates fall back to what the model expects from the timetable and past days.
- Drivers can mark the shuttle **broken down** or **out of service**. Departures then show it crossed out. These statuses end by themselves after 45 minutes so a forgotten one does not linger.

## Simulation

Without real boxes, the server runs a simulator (on by default, `SIMULATOR=on`):

- The **duty schedule** assigns every timetable run to a shuttle, so simulated shuttles match the departures the planner shows.
- Riders get on and off with realistic patterns: towards class in the morning rush, back to the hostels at lunch and at 5 pm, quieter in between. Some runs start a few minutes late, more often at rush hour.
- It is seeded by date and run, so restarting the server replays the same day.
- Outside service hours a **demo clock** replays a weekday, so the live view is never empty. Set `DEMO_CLOCK=off` to turn that off.

To exercise the real path end to end, turn the built-in simulator off and run the device
simulator. It sends HTTP requests signed with each shuttle's device key, exactly as the boxes would:

```bash
# terminal 1
SIMULATOR=off npm start          # or npm run dev
# terminal 2 (in server/)
npm run devices
```
