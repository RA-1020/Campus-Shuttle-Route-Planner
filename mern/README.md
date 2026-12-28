# Campus Shuttle

**Live:** https://campus-shuttle-snud.onrender.com (free hosting: the first visit after a quiet spell takes up to a minute to wake up)

A real-time trip planner for the shuttles at NUST H-12, built with React, Express and MongoDB.
Riders see which shuttle to catch, where every shuttle is right now, and their **chance of
getting a seat** when it reaches their stop. Seat counts come from pressure sensors in the
shuttle benches, not from what people type in, and a model trained on past days estimates
how many seats will be left further along the route.

**Assigned idea:** 02, Campus Shuttle Route Planner. No additional rule was assigned.

![Live view](docs/screenshots/live.png)

## What's new since the PHP version

- **React front end** with client-side routing: Plan, Live, Departures, Routes, Seats, Alerts, My trips, a driver screen and an admin dashboard.
- **Express REST API** with MongoDB (Mongoose) in place of PHP + SQLite. See [docs/API.md](docs/API.md).
- **Live seats from bench sensors** (new feature). Every shuttle reports its seat zones and position every 5 seconds with its own device key. Riders cannot edit seat data, so nobody can mark a shuttle full as a joke. The hardware design is in [docs/HARDWARE.md](docs/HARDWARE.md). The sensors are **simulated** for this project, through the same API real sensor boxes would use.
- **A seat model that learns** (new feature). From every stop it learns how many riders get off and on, by direction, day and half hour, and works out the chance of a seat at any stop ahead. It scores itself on every forecast: off by about 1.3–1.8 seats on average, against about 2.8–3.0 using the timetable alone. See [docs/MODEL.md](docs/MODEL.md).
- **Three roles.**
  - *Students* plan and save trips.
  - *Drivers* start a shift on a shuttle and set its status (late, broken down, out of service). The driver screen locks while the shuttle is moving. Drivers can also propose alerts.
  - *Admins* approve or reject driver proposals, post alerts, manage the fleet and device keys, and change roles.
- **Delays are detected automatically** by comparing each shuttle's position with its timetable run. Closures from approved alerts are applied to planning straight away.
- **A real street map** next to the route diagram on the Live and Plan pages. A page-turn switches between the two, and each device remembers its choice. Shuttles move along the actual campus roads (the outer roads only, as on campus), with stops at the real drop-offs and timetable minutes worked out from the road distances; a planned journey is drawn on the streets, and tapping a shuttle follows it with a tilted 3D view: drag the map to look around, then re-centre. The map loads only when someone opens it, so the rest of the app stays fast, and the diagram takes over if the browser cannot draw it. Road data comes from OpenStreetMap through OpenFreeMap (free, no key). How the stops were placed on the streets is in [server/seed/geo-tools/README.md](server/seed/geo-tools/README.md).
- **Light, dark or automatic theme**, remembered on each device.
- **Built for one hand on a phone.** The everyday pages sit in a bar along the bottom. Tapping a shuttle opens a full-screen ride view with its free seats, next stop and the stops ahead in a sheet that swipes up and away, and the phone's back button closes it. Inside a page one finger scrolls and two move the map, so the map never traps the page.
- **From plan to ride.** Pick a departure and the page turns to the street map. "Follow live" then finds the exact shuttle that will drive that trip and keeps it and your stop in view while it comes, counts down the stops, says when to get on, off or change, and moves on to the next shuttle. It also starts from Departures and My trips, for trips within the next hour. The trip is in the address, so it can be shared.
- **Knows when to walk.** Walking times come from the real map. When walking the whole way, or a few minutes to a nearby stop, gets you there at least 5 minutes sooner, the plan says so and one tap plans it that way.
- **Installs like an app and works offline.** Add it to a home screen and it opens without a connection, or while a free server is waking up, with the last timetable. Accounts, saved trips and live positions are never stored for offline use.
- **Live updates** through server-sent events. The planner form also lives in the URL, so any plan can be shared as a link.

The trip-planning algorithm (up to two changes, headways from shuttle counts, the Friday Jummah
break) is carried over from Assignments 1 and 2 unchanged. It now lives in `shared/` and is used by
both the browser and the server.

## Documentation

| Document | What it covers |
|---|---|
| [Requirements (SRS)](docs/SRS.md) | What the system must do, for whom, and how well |
| [Design (SDS)](docs/SDS.md) | Architecture, modules, flows, security |
| [Design decisions](docs/DESIGN-DECISIONS.md) | Why it is built this way, and what else was considered |
| [UI design](docs/UI-DESIGN.md) | Colour, type, layout, accessibility, wording |
| [Database](docs/DATABASE.md) | Every collection, field and index |
| [API reference](docs/API.md) | Every endpoint |
| [Test plan](docs/TEST-PLAN.md) | Each requirement and the test that covers it |
| [Deployment](docs/DEPLOYMENT.md) | Setting up, updating, backups, problems |
| [User guide](docs/USER-GUIDE.md) | For riders, drivers and the shuttle office |
| [Hardware](docs/HARDWARE.md) and [seat model](docs/MODEL.md) | The sensor box and how seats are estimated |

## Screenshots

| | |
|---|---|
| ![Departures with chance of a seat](docs/screenshots/departures.png) | ![Seat history and model accuracy](docs/screenshots/seats.png) |
| ![Driver screen](docs/screenshots/driver.png) | ![Dashboard: approvals and sensors](docs/screenshots/admin.png) |
| ![Planner](docs/screenshots/plan.png) | ![My trips](docs/screenshots/trips.png) |
| ![Riding along with a shuttle on a phone](docs/screenshots/ride-mobile.png) | ![Live on a phone, dark mode](docs/screenshots/live-mobile-dark.png) |
| ![Driver screen on a phone](docs/screenshots/driver-mobile-dark.png) | |

## Run it locally

You need **Node.js 20 or newer** and a MongoDB database: either MongoDB Community running
locally, or a free MongoDB Atlas cluster.

```bash
cd mern
npm install
cp server/.env.example server/.env     # then edit MONGODB_URI and JWT_SECRET
npm run seed                           # loads the network and demo data
npm run dev                            # API on :4000, React on http://localhost:5173
```

To run it the way it is deployed (one server, built React app):

```bash
npm run build
npm start                              # http://localhost:4000
```

On first start the server also seeds an empty database by itself, so `npm run seed` is
only needed to reset the demo data.

To send sensor readings over HTTP with device keys, the way real hardware would, instead of the
built-in simulator:

```bash
SIMULATOR=off npm run dev      # terminal 1
cd server && npm run devices   # terminal 2
```

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin (shuttle office) | `admin@campus.test` | `admin-demo-2026` |
| Driver | `driver@campus.test` | `driver-demo-2026` |
| Student | `student@campus.test` | `student-demo-2026` |

The passwords come from `SEED_ADMIN_PASSWORD`, `SEED_DRIVER_PASSWORD` and `SEED_STUDENT_PASSWORD`.
Set your own in `.env` for any public deployment. The seed also loads 22 shuttles (one per rush-hour
slot on each route), a second driver already on shift on SA-1, a driver proposal waiting for approval,
and eight past service days of sensor history to train the seat model.

Shuttles run Monday to Friday, 7:30 am to 5 pm, and the live system follows real campus time,
so the Live page is empty outside those hours (it says when the next shuttle leaves). To demo it at
night or at the weekend, set `DEMO_CLOCK=on`: a demo clock then replays a weekday, and the Live
page shows that it is doing so.

### Environment variables (`server/.env`)

| Name | Purpose |
|---|---|
| `MONGODB_URI` | Connection string for MongoDB or Atlas |
| `JWT_SECRET` | Signs session cookies. At least 32 random characters in production (the server refuses to start otherwise) |
| `PORT` | Defaults to 4000 |
| `NODE_ENV` | `production` turns on secure cookies |
| `SEED_ADMIN_PASSWORD`, `SEED_STUDENT_PASSWORD` | Demo account passwords |
| `SEED_DRIVER_PASSWORD` | Demo driver password |
| `TIMEZONE` | Campus time for schedules and the demo clock. Defaults to `Asia/Karachi` |
| `SIMULATOR` | `on` (default) runs the built-in sensor simulator; `off` when real boxes or `npm run devices` send readings |
| `DEMO_CLOCK` | `off` (default) follows real time; `on` replays a weekday outside service hours |

`.env` is in `.gitignore`. Only `.env.example`, with placeholder values, is committed.

## Tests

```bash
npm test
```

The tests use `node:test` and `supertest` against a throwaway in-memory MongoDB
(`mongodb-memory-server`, downloaded on first run). They start from the seeded demo data and
cover normal and refused operations:

- **auth:** register, sign in, wrong password (401), duplicate email (409), invalid fields (422), passwords stored as bcrypt hashes, a requested `admin` role is ignored;
- **HTTP:** missing or wrong CSRF token (403), non-JSON body (415), malformed JSON (400), unknown route (404), security headers;
- **saved trips:** create (201 + `Location`), search and day filter, update, delete (204), invalid id (400), missing (404); another student reading, editing or deleting a trip is refused (403) and the trip is unchanged;
- **alerts:** public read, student (403) and signed-out (401) refused, admin create, update and delete, invalid alerts (422);
- **sensor telemetry:**
  - no key or a wrong key (401), a key reporting for another shuttle (403);
  - readings that do not fit the shuttle (422);
  - a good reading accepted (202) and shown live;
  - load cells overruling bags;
  - a planned run names the same shuttle the live map shows, and an unknown one is refused (404);
  - a new key replaces the old one, and a switched-off shuttle is refused;
- **seat model:** the trained model beats the timetable guess, seat chances stay between 0 and 1, seat history summary;
- **drivers and approvals:**
  - driver pages are for drivers only;
  - nothing can be posted before a shift starts;
  - a driver cannot take another driver's shuttle (409);
  - the screen is locked while moving (409);
  - proposals stay hidden until approved, and only admins can approve;
  - a proposal cannot be approved twice (409), and rejected ones never go public;
- **admin:** dashboard and timetable edits are admin-only, fleet validation, promoting a user, an admin cannot demote themself.
- **street map:** the campus geodata passes its checks (every stop placed, stops in diagram order, every leg between 2 and 45 km/h), bad geodata is refused at startup without touching what was stored, an older database is moved to the new stop layout once with riders' trips and alerts carried over, and the security policy allows only the map host;
- **stop and route editor:** admin-only, new stops land on a road, new routes follow the roads, moving a stop redraws its routes, a stop in use cannot be deleted (409), and the road router redraws all five seeded routes to the same length as their checked paths.

To run against a real throwaway database instead, set `TEST_MONGODB_URI`. The tests drop that database.

The React screens have their own tests (Vitest and Testing Library, against a pretend server). These need Node.js 22.12 or newer:

```bash
npm run test:client
```

GitHub runs both, and the production build, on every pull request (`.github/workflows/tests.yml`).

## Deploy

`render.yaml` describes one Render web service. Express serves both the API and the built
React app from the same origin, so the session cookie stays first-party and no CORS is needed.

1. Create a free MongoDB Atlas cluster, add a database user, allow access from anywhere (`0.0.0.0/0`), and copy the connection string.
2. On Render choose **New → Blueprint**, point it at this repository, and fill in `MONGODB_URI` and the three seed passwords. `JWT_SECRET` is generated for you.
3. The first start seeds the database.

## From PHP + SQLite to MongoDB

| Assignment 2 (SQLite) | Assignment 3 (MongoDB collection) | Change |
|---|---|---|
| `stops` | `stops` | Same fields. The stop id (`seecs`) is the `_id` |
| `routes` + `route_stops` + `route_path` | `routes` | Stops and drawing path are embedded arrays, read in one query instead of three joins |
| `service_days` + `service_windows` | `servicedays` | Peak and pause windows embedded |
| `settings` (key/value rows) | `settings` | One document, `_id: "planner"`, with typed fields |
| `users` | `users` | Adds `role` (`student`, `driver` or `admin`). `passwordHash` (bcrypt) is never returned by queries |
| `saved_trips` + `trip_days` | `trips` | `days` is an array on the trip; `user` references `users` and is indexed |
| | `alerts` | New: notices, delays and closures. `review` (published, pending, rejected) and `source` (office or driver) for the approval flow |
| | `vehicles` | New: each shuttle, its benches and sensor zones, the hash of its device key, driver and status |
| | `shifts` | New: which driver drove which shuttle, and when |
| | `stopevents` | New: what the sensors saw at each stop (on board, off, on). Training data for the model; TTL index removes them after 30 days |
| | `stopstats` | New: the seat model's learned statistics per stop, direction, day type and half hour |

The SQL `CHECK` constraints became Mongoose validators (and the API validates again with zod
before saving), so a bad value is caught with a clear message rather than a database error.

## Security

- Passwords hashed with bcrypt (cost 12). Sign-in failures give the same message for a wrong email or password, and sign-in is rate-limited.
- Sessions are signed JWTs in an HttpOnly, SameSite=Lax cookie, `Secure` in production.
- Double-submit CSRF token on every request that changes data.
- Ownership checks on trips. Role checks for drivers, approvals, alerts, fleet and users. All on the server.
- Sensor boxes use per-shuttle device keys, stored only as hashes. A key cannot report for another shuttle, and telemetry is rate-limited and checked against the shuttle's seats and route.
- Every request body is validated on the server. Search input is escaped before it is used in a regular expression.
- Helmet sets a strict Content Security Policy and other headers. Bodies over 20 KB are refused.
- Secrets only come from environment variables.
- The only outside host the browser may contact is `tiles.openfreemap.org`, for map tiles.

## Project layout

```
mern/
  shared/            the trip planner (from Assignment 2), used by browser and server
  client/            React + Vite (MapLibre GL for the street map)
    src/lib/         diagram and street geometry, wording
    src/components/  layout, map, journey list, trip form, shared UI
    src/pages/       one file per page
  server/            Express + Mongoose
    src/models/      schemas and validation
    src/routes/      REST endpoints
    src/middleware/  sessions, CSRF, roles, errors
    src/live/        duty schedule, sensor simulator, seat model, live hub
    seed/            network data, street geodata, demo data and sensor history
    seed/geo-tools/  scripts that built the street geodata from OpenStreetMap
    sim/             device simulator that sends readings over HTTP
    tests/           API tests
  docs/              requirements, design, API, database, tests, deployment, user guide
```

## Repository history

All three stages are kept in this repository:

| Stage | Where | Tag |
|---|---|---|
| Assignment 1: static HTML, CSS and JS | repository root at tag `v1-static` | `v1-static` |
| Assignment 2: PHP, PDO, SQLite | `server/` | `v2-php` |
| Assignment 3: React, Express, MongoDB | `mern/` | `v3-mern` |

Sample data, not an official NUST service.

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Map tiles from [OpenFreeMap](https://openfreemap.org).
