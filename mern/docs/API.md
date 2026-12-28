# REST API

Base path: `/api`. Requests and responses are JSON. Errors always look like
`{ "error": "Message", "fields": { "field": "Message" } }` (`fields` only on 422).

**Sessions.** Signing in sets an HttpOnly, SameSite=Lax cookie (`shuttle_session`, a signed JWT,
7 days, `Secure` in production). Every request that changes data (POST, PUT, PATCH, DELETE) must
also send the `X-CSRF-Token` header with the token from `GET /api/auth/me`, login or register.

**Roles.** `student` (everyone who registers), `driver` (shuttle drivers) and `admin` (the shuttle
office). Only an admin can change someone's role.

**Devices.** Sensor boxes do not use sessions. They send `Authorization: Device <key>` to
`POST /api/telemetry`, which sits outside the cookie and CSRF checks. See [HARDWARE.md](HARDWARE.md).

| Status | Meaning here |
|---|---|
| 200 / 201 / 202 / 204 | OK / created (with a `Location` header) / reading accepted / deleted |
| 400 | Malformed JSON, bad id, or bad query parameter |
| 401 | Not signed in, or wrong email or password |
| 403 | Signed in but not allowed (not your trip, not an admin), or missing CSRF token |
| 404 | No such record or route |
| 409 | Email already registered, trip limit (20) reached, shuttle taken by another driver, driver screen used while moving, or alert already reviewed |
| 413 / 415 | Body over 20 KB / body not JSON |
| 422 | Validation failed, see `fields` |
| 429 | Too many sign-in attempts, or a device sending more than two readings a second |
| 500 | Unexpected error (details are logged, never sent) |

## Auth

| Method | Path | Who | Body | Result |
|---|---|---|---|---|
| GET | `/auth/me` | anyone | | `{ user \| null, csrfToken }` |
| POST | `/auth/register` | anyone | `{ name, email, password }` (8–72 chars, at most 72 bytes) | 201 `{ user, csrfToken }` |
| POST | `/auth/login` | anyone | `{ email, password }` | `{ user, csrfToken }` or 401 |
| POST | `/auth/logout` | anyone | | `{ user: null, csrfToken }` |

## Network

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/network` | anyone | Stops, routes, service days and planner settings (same shape as Assignment 2). Each stop also has `lng` and `lat`, and each route a `geoPath`: its stop ids in order with `[lng, lat]` road points between them, for the street map |
| PATCH | `/routes/:id` | admin | `{ shuttles?, peakShuttles?, seats? }`. Rush-hour count may not be below normal |
| POST | `/stops` | admin | `{ name, kind, x, y, lng?, lat? }`. 201. The stop is put on the nearest campus road; a missing map position is estimated from `x, y` first. 422 if the position is over 250 m from a campus road, 409 if the name is taken |
| PUT | `/stops/:id` | admin | Same body. A new map position redraws the routes that use the stop |
| DELETE | `/stops/:id` | admin | 204, or 409 while a route, saved trip or current alert uses the stop |
| POST | `/routes` | admin | `{ name, color, loop, lapMinutes?, shuttles, peakShuttles, seats, stops: [{ stop, minutes }] }`. 201, and its shuttles are created |
| PUT | `/routes/:id` | admin | Same body. A new stop order is drawn along the campus roads on the street map, and as straight lines on the diagram |
| DELETE | `/routes/:id` | admin | 204. Removes its shuttles. 409 for the last route or while a driver is on it |

## Saved trips (owner only)

| Method | Path | Notes |
|---|---|---|
| GET | `/trips?q=&day=` | Your trips. `q` searches the name and stop names, `day` is `mon`–`fri` |
| GET | `/trips/:id` | 403 if it belongs to someone else |
| POST | `/trips` | `{ label, from, to, days[], mode: arrive\|depart, time: "HH:MM", early: 0–30, allowChanges }` → 201 |
| PUT | `/trips/:id` | Same body. Owner only |
| DELETE | `/trips/:id` | Owner only → 204 |

## Service alerts

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/alerts?status=` | anyone | Published alerts only. `current` (default), `active`, `upcoming`, `ended`, `all`. Closures first |
| GET | `/alerts/:id` | anyone | |
| POST | `/alerts` | admin | `{ title, message?, severity: info\|delay\|closure, routes[], stops[], startsAt?, endsAt? }` |
| PUT | `/alerts/:id` | admin | Same body |
| DELETE | `/alerts/:id` | admin | 204 |

An active `closure` removes its routes or stops from trip planning. A `delay` flags trips on its routes.

## Sensors and live data

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/telemetry` | device key | A reading: `{ vehicle, route, dir, stopIndex, progress, moving, zones[], loadKg?, event? }` → 202. A key can only report for its own shuttle (403) |
| GET | `/live` | anyone | Every shuttle on the road: position, seat zones, riders, delay, driver status, `stale` if silent for 90 s |
| GET | `/live/stream` | anyone | The same, pushed every 5 seconds as server-sent events |
| GET | `/live/stops/:id?limit=` | anyone | Next shuttles at a stop: `run`, ETA, delay, live or scheduled, `expectedFree`, `chance` of a seat |
| GET | `/live/runs/:id?stop=` | anyone | The shuttle driving one timetable run today (`route.direction.minutes`, as in an arrival's `run`) and its arrival at a stop. 404 if there is no such run today |
| GET | `/live/model` | anyone | Seat model accuracy: `mae`, `baselineMae`, `brier`, number of forecasts scored |
| GET | `/seats/summary?days=&route=` | anyone | How full shuttles leave stops, by route and by hour (MongoDB aggregation on sensor stop events) |

Stop events expire after 30 days (TTL index).

## Drivers

| Method | Path | Notes |
|---|---|---|
| GET | `/driver/vehicles` | The fleet and who is driving what |
| GET | `/driver/me` | Your shift, your shuttle and its live reading |
| POST | `/driver/shift` | `{ vehicle }`. 409 if another driver is on it |
| DELETE | `/driver/shift` | End your shift → 204 |
| POST | `/driver/status` | `{ state: ok\|delayed\|breakdown\|out-of-service, note? }`. Shown to riders at once, ends by itself after 45 minutes. 409 while the shuttle is moving |
| POST | `/driver/proposals` | Same body as an alert. Saved as `pending` and not public until an admin approves it |

## Admin

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/overview` | Shuttles on the road, approvals waiting, stops served today, model accuracy, busiest origins and destinations, trips by day |
| GET | `/admin/users?q=` | Accounts with their number of saved trips |
| PATCH | `/admin/users/:id` | `{ role: student\|driver\|admin }`. You cannot change your own role. Losing the driver role ends the shift |
| GET | `/admin/approvals` | Driver proposals waiting for review |
| POST | `/alerts/:id/approve` | Publish a proposal (admin). 409 if already reviewed or its end has passed |
| POST | `/alerts/:id/reject` | Reject a proposal (admin) |
| GET | `/admin/vehicles` | Shuttles with sensor status, riders, delay, driver and key hint |
| PATCH | `/admin/vehicles/:id` | `{ active }`. A switched-off shuttle's box is refused and its driver's shift ends |
| POST | `/admin/vehicles/:id/key` | Issue a new device key. Returned once; the old key stops working |

## Example

```bash
# Get a CSRF token and a cookie jar, then sign in and save a trip.
TOKEN=$(curl -s -c jar -b jar localhost:4000/api/auth/me | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrfToken')
curl -s -c jar -b jar -H "X-CSRF-Token: $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"student@campus.test","password":"student-demo-2026"}' localhost:4000/api/auth/login
TOKEN=$(curl -s -c jar -b jar localhost:4000/api/auth/me | node -pe 'JSON.parse(require("fs").readFileSync(0)).csrfToken')
curl -s -b jar -H "X-CSRF-Token: $TOKEN" -H 'Content-Type: application/json' \
  -d '{"label":"Lab","from":"hajveri","to":"seecs","days":["mon"],"mode":"arrive","time":"08:00","early":5,"allowChanges":true}' \
  localhost:4000/api/trips
```
