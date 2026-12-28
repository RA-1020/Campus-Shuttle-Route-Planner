# Software Design Specification

**Project:** Campus Shuttle Route Planner (idea 02)
**Team:** Rohaan Ahmad, Muhammad Hashim Mughal, Muhammad Saad Bilal
**Version:** 1.0, 28 December 2026

This document explains how the application in `mern/` is built. What it must do is in the
[requirements](SRS.md). Why it is built this way is in [Design decisions](DESIGN-DECISIONS.md).

## Contents

1. [Architecture](#1-architecture)
2. [Server](#2-server)
3. [Client](#3-client)
4. [Shared planner](#4-shared-planner)
5. [Live system](#5-live-system)
6. [Key flows](#6-key-flows)
7. [Data design](#7-data-design)
8. [Security design](#8-security-design)
9. [Errors and failures](#9-errors-and-failures)
10. [Performance](#10-performance)
11. [Known limits](#11-known-limits)

## 1. Architecture

![System architecture](diagrams/architecture.png)

The whole application is one Node.js process. Express serves the built React app, the REST API and the
live stream from the same address, and MongoDB holds everything that must survive a restart. Dashed
boxes in the diagram are ideas for later, not built.

| Layer | Technology | Job |
|---|---|---|
| Client | React 18, React Router 7, Vite 6, MapLibre GL 5 | Pages, trip planning, both maps |
| Shared | Plain JavaScript | The timetable and trip planner, used by both sides |
| Server | Node.js, Express 4, Zod 4 | API, permissions, live hub, seat model |
| Data | MongoDB with Mongoose 9 | 11 collections |
| Hosting | Render and MongoDB Atlas | One web service, one database |

### Folder structure

```text
mern/
  shared/planner.js      timetables, trip search, walking tips
  client/src/
    pages/               one file per page
    components/          layout, maps, forms, journey list, shared controls
    context/             signed-in user, network and alerts, live feed, messages
    lib/                 geometry, wording, saved trips, following a trip
    styles/              design tokens and styles
  client/public/         service worker, manifest, icons
  server/src/
    routes/              one file per API area
    models/              Mongoose schemas
    middleware/          sessions, CSRF, roles, errors
    live/                clock, duty schedule, simulator, hub, seat model
    lib/                 validation, errors, benches, road routing
  server/seed/           network data, road data, demo data
  server/sim/            stand-in for sensor boxes, over HTTP
  server/tests/, client/tests/
```

## 2. Server

### 2.1 Path of a request

```mermaid
%%{init: {"theme": "neutral"}}%%
flowchart TD
  req["Request"] --> helmet["Security headers"]
  helmet --> body["JSON body, 20 KB limit"]
  body --> cookies["Cookies"]
  cookies --> q{"POST /api/telemetry?"}
  q -- yes --> key["Device key check"] --> hub["Live hub"]
  q -- no --> user["Load user from session"]
  user --> json["JSON only"] --> csrf["CSRF token on changes"]
  csrf --> role["Role or owner check"]
  role --> zod["Zod validation"]
  zod --> handler["Handler"] --> db[("MongoDB")]
  handler -. any error .-> err["Error handler: one JSON shape"]
```

Telemetry is matched first because sensor boxes have a key instead of a session, so cookies and CSRF do
not apply to them.

### 2.2 Modules

| Module | Responsibility |
|---|---|
| `src/index.js` | Starts up and shuts down. See [2.3](#23-startup-and-shutdown) |
| `src/app.js` | Builds the Express app. The tests use it without opening a port |
| `src/config.js` | Reads every environment variable. Refuses to start in production with a weak session secret |
| `src/routes/auth.js` | Register, sign in, sign out, who am I |
| `src/routes/network.js` | The network for the planner, and shuttle counts |
| `src/routes/manage.js` | Add, edit and delete stops and routes |
| `src/routes/trips.js` | Saved trips, for their owner only |
| `src/routes/alerts.js` | Alerts and their review |
| `src/routes/live.js` | Live positions, arrivals, runs, seat history |
| `src/routes/driver.js` | Shifts, status, proposals |
| `src/routes/admin.js` | Dashboard, people, shuttles, device keys |
| `src/routes/telemetry.js` | Sensor readings |
| `src/live/` | See [section 5](#5-live-system) |
| `src/lib/roads.js` | Puts stops on roads and draws routes along them |

The API has 45 endpoints, including a health check. They are listed in [API.md](API.md).

### 2.3 Startup and shutdown

1. Connect to MongoDB, giving up after 8 seconds.
2. If there are no stops, load the network and demo data, replay eight past service days and train the seat model on them.
3. If the network file is a newer edition than the database, move the database to it once. Accounts, trips and alerts are kept, and trips that used a merged stop are pointed at its replacement.
4. Check the street-map data. If anything is wrong, keep what is stored.
5. Load the network, shuttles and seat model into memory, start the timers, then accept requests.

When the host asks the process to stop, as Render does before each deploy, it saves the seat model, ends the live streams,
finishes open requests and disconnects from the database. If that takes longer than 10 seconds, it stops anyway.

### 2.4 Stops and routes on real roads

When an admin saves a stop, its position is moved to the nearest road that shuttles stop on. A stop
without coordinates gets an estimate first: a flat mapping from diagram to map is fitted through the
known stops, then corrected by how far off it is for the nearest ones. Hiding each of the 24 stops in
turn, the test requires every estimate to land within 200 m and most within 100 m.

A route is drawn with Dijkstra's algorithm over the campus road network. Back lanes cost more than main
roads. Scholar Avenue and the lanes inside Indus Loop are not in the network at all, so no route can use
them. The road data comes from OpenStreetMap, as described in the
[geodata notes](../server/seed/geo-tools/README.md).

## 3. Client

### 3.1 State

```mermaid
%%{init: {"theme": "neutral"}}%%
flowchart TD
  toast["ToastProvider: short messages"] --> auth["AuthProvider: user, CSRF token"]
  auth --> net["NetworkProvider: stops, routes, alerts; refreshed every 60 s"]
  net --> live["LiveProvider: one event stream for the whole app"]
  live --> layout["Layout: header, banner, tab bar"]
  layout --> pages["Pages"]
```

There is no state library. Each kind of state has one home:

| State | Where it lives | Why |
|---|---|---|
| Plan form, followed trip, chosen stop | The page address | Links can be shared, and the back button works |
| User, network, live feed | React context | Many pages need the same copy |
| Form drafts, open panels | The component | Nobody else needs them |
| Theme, map choice, home stop | `localStorage` | Belongs to one device. The app still works if storage is blocked |

### 3.2 Pages

| Page | Main parts |
|---|---|
| `PlanPage` | Form, `JourneyList`, `WalkTip`, both maps |
| `LivePage` | Shuttle cards, both maps, `RideSheet` on phones, `TripStatus` when following a trip |
| `DeparturesPage` | Next shuttles at one stop, refreshed every 15 seconds |
| `RoutesPage` | Stop search, stops and timetables |
| `SeatsPage` | How it works, model accuracy, heat map by hour |
| `AlertsPage` | Alert list, plus a form for admins |
| `TripsPage` | Saved trips, form, search and day filter |
| `DriverPage` | Shuttle picker, status buttons, proposal form |
| `AdminPage` | Numbers, approvals, shuttles, timetable, `NetworkEditor`, people |

`App.jsx` shows a sign-in page or a refusal for `/driver` and `/admin`. That is for convenience only.
The server makes the real decision.

### 3.3 Two maps

`ShuttleMap` draws the route diagram as SVG. `GeoMap` draws the street map with MapLibre GL. They take the
same inputs, and `MapFlip` turns between them. The street map's code is fetched while the browser is idle,
the map is created only when first asked for, and the page turns only once it has drawn. If it fails, the
diagram stays and a message says why.

On the street map, each marker glides to its newest position along the road line rather than jumping. While
a finger is on the map the camera waits, then offers **Re-centre**.

![From a reading to a moving marker](diagrams/motion.png)

### 3.4 Offline

The service worker treats each kind of request differently:

| Request | Rule |
|---|---|
| The page itself | Network first. After 4 seconds, or with no connection, the kept copy |
| `/api/network` and current alerts | The same |
| Built scripts and styles | Kept copy first. Their names change with their content, so they are never out of date |
| Theme script, icon, manifest | Kept copy at once, refreshed in the background |
| Everything else, including accounts, trips and live data | Never touched or kept |

## 4. Shared planner

`shared/planner.js` holds the timetable and search rules. The browser uses it to plan without a request.
The server uses it to assign shuttles to runs, detect delays and estimate seats. Because it is one file,
both sides always agree.

### 4.1 Timetable

There is no stored list of departures. They are worked out from the shuttles on each route:

```text
gap between shuttles = round trip or lap ÷ shuttles, rounded up
round trip           = 2 × (minutes end to end + 2 minutes at the end)
on a loop            = half the shuttles go each way
```

Departures start at the first time, step by the peak or normal gap, jump over the Friday break, and always
include one at closing time. Results are kept for each route and day until the network changes.

### 4.2 Search

1. **Patterns.** Find every way to ride from start to destination with up to three legs, ignoring times. Stops that cannot reach the destination in the legs left are skipped.
2. **Times.** For each pattern, try each first shuttle in the time window. For later legs, a binary search finds the first shuttle at least 2 minutes after arrival. Waits over 20 minutes are dropped.
3. **Filter.** Remove any journey that another one beats or equals on boarding time, arrival and changes, and beats on at least one.
4. **Order.** For "arrive by", latest boarding first. For "leave after", earliest arrival first. Keep three.

The result has a status: `ok`, `late`, `none`, `no-route` or `no-service`. Each has its own wording.

### 4.3 Walking

A walk is the straight-line distance between two stops, plus 30%, at 80 metres a minute. After a search, the
planner compares the best journey with walking all the way, and with walking up to 6 minutes to a nearby
stop at either end. It speaks up only when that saves at least 5 minutes over the whole trip, waiting
included.

## 5. Live system

### 5.1 Parts

| File | Job |
|---|---|
| `clock.js` | Campus time in `Asia/Karachi`, and the optional demo clock |
| `schedule.js` | Assigns a shuttle to every run of the day |
| `sim.js` | Plays out riders and sensors for each run. The same day always plays out the same way |
| `hub.js` | Takes readings, keeps the latest position of each shuttle, answers arrival questions, sends snapshots |
| `model.js` | Learns from stop events and estimates seats |
| `network.js` | Keeps the planner in step with the database and with closures |

The simulator and real boxes go through the same function, `ingest()`. Replacing one with the other needs a
setting, not a code change.

### 5.2 Timers

| Every | What happens |
|---|---|
| 5 s | The simulator moves shuttles, if it is on. Every open page gets a snapshot |
| 20 s | A keep-alive comment on each stream |
| 30 s | Changed seat statistics are saved |
| 60 s | The network and closures are read again, so a closure starts and ends on time |

### 5.3 Delay

A run has an id made of route, direction and departure minute, such as `ring.0.480`. For each reading the hub
looks at the runs assigned to that shuttle in that direction and works out how far each is from where the
shuttle should be. Differences from 3 minutes early to 40 late are considered, and the closest wins. That
difference is the delay riders see.

### 5.4 Chance of a seat

For each stop, direction, day type and half hour, the model keeps the average share of riders who get off and
the average number who get on, with their spread. To answer "will there be a seat at my stop?", it starts from
the riders on board now and applies those averages stop by stop, carrying the uncertainty along. [MODEL.md](MODEL.md)
has the formulas and how accuracy is measured.

## 6. Key flows

### 6.1 Following a planned trip

![From plan to ride](diagrams/follow.png)

```mermaid
%%{init: {"theme": "neutral"}}%%
sequenceDiagram
  actor Rider
  participant App as React app
  participant API as Express API
  participant Hub as Live hub

  Rider->>App: Choose a journey, press Follow live
  App->>App: Put the trip in the address, /live?trip=...
  App->>API: GET /api/live/runs/ring.0.480?stop=seecs
  API->>Hub: Which shuttle drives this run?
  Hub-->>API: RR-2, its delay and the chance of a seat
  API-->>App: Run and arrival
  loop Every 5 seconds
    Hub-->>App: Snapshot of every shuttle (SSE)
    App->>App: Work out the phase and move the camera
  end
  App-->>Rider: Get on, stops left, get off, change here
```

The app works out one of five phases from the shuttle's position: waiting, approaching, here, riding, arrived.

### 6.2 A sensor reading

```mermaid
%%{init: {"theme": "neutral"}}%%
sequenceDiagram
  participant Sensor as Sensor box
  participant API as POST /api/telemetry
  participant Hub as Live hub
  participant DB as MongoDB
  participant Pages as Open pages

  Sensor->>API: Device key, position, zones, stop event
  API->>API: Rate limit, key hash, shape, route, seats, sums
  alt Something does not fit
    API-->>Sensor: 401, 403, 422 or 429
  else Accepted
    API->>Hub: ingest()
    Hub->>Hub: Match the run, work out the delay
    opt The shuttle has just left a stop
      Hub->>DB: Store the stop event once
      Hub->>Hub: Score the old forecast, then learn
    end
    API-->>Sensor: 202 Accepted
    Hub-->>Pages: Next 5-second snapshot
  end
```

### 6.3 Life of an alert

```mermaid
%%{init: {"theme": "neutral"}}%%
stateDiagram-v2
  [*] --> Pending: driver proposes
  [*] --> Published: admin posts
  Pending --> Published: admin approves
  Pending --> Rejected: admin rejects
  Published --> [*]: admin removes
  state Published {
    [*] --> Upcoming
    Upcoming --> Active: start time
    Active --> Ended: end time
  }
```

Upcoming, active and ended are worked out from the times, not stored. A closure affects planning only while it
is published and active.

### 6.4 Signing in and saving a trip

```mermaid
%%{init: {"theme": "neutral"}}%%
sequenceDiagram
  actor Student
  participant App as React app
  participant API as Express API
  participant DB as MongoDB

  App->>API: GET /api/auth/me
  API-->>App: No user, plus a CSRF token
  Student->>App: Email and password
  App->>API: POST /api/auth/login with X-CSRF-Token
  API->>DB: Find the user, compare the bcrypt hash
  API-->>App: Session cookie and a new CSRF token
  Student->>App: Save this trip
  App->>API: POST /api/trips
  API->>API: Signed in? Token? Valid? Under 20 trips?
  API->>DB: Insert with this user's id
  API-->>App: 201 Created
```

## 7. Data design

![MongoDB schema](diagrams/database.png)

Lists that are always read with their parent, such as a route's stops, are stored inside it. Records that grow
without limit, such as stop events, have their own collection. Stops, routes and shuttles use readable ids like
`seecs`, `ring` and `RR-1`. Every field, index and rule is in [DATABASE.md](DATABASE.md).

## 8. Security design

| Threat | Protection |
|---|---|
| Stolen passwords | bcrypt with cost 12. The hash is left out of queries unless asked for |
| Guessing passwords | 20 attempts per 15 minutes per address, and one message for every failed sign-in |
| Session theft | Signed token in an HttpOnly, SameSite=Lax cookie, `Secure` in production, for 7 days |
| Forged requests | A random token in a cookie must match the `X-CSRF-Token` header on every change |
| Acting beyond a role | The user is read from the database on every request, so a role change applies at once |
| Reading someone's trips | The owner is checked before any trip is returned or changed |
| Injection | Zod accepts only expected shapes. Search text is escaped before it becomes a pattern |
| Script injection | React escapes text. The Content Security Policy allows only the app's own scripts |
| Fake seat data | No page or role can edit seats. A device key works for one shuttle only and is stored as a hash |
| Flooding | Limits on sign-in, telemetry and body size |
| Leaked secrets | Only environment variables. Real `.env` and device key files are ignored by Git |

Permissions by role:

| Action | Rider | Student | Driver | Admin | Sensor box |
|---|---|---|---|---|---|
| Plan, live, departures, seats, read alerts | Yes | Yes | Yes | Yes | |
| Own saved trips | | Yes | Yes | Yes | |
| Start a shift, set status, propose alerts | | | Yes | | |
| Post, edit and review alerts | | | | Yes | |
| Edit stops, routes, shuttles, roles, keys | | | | Yes | |
| Send readings | | | | | Its own shuttle |

## 9. Errors and failures

Every API error has the same shape: `{ "error": "Message", "fields": { "name": "Message" } }`, with `fields`
only when a form needs them. Unexpected errors are logged on the server, and the browser gets a general message.

| Failure | What the rider sees |
|---|---|
| Server unreachable or slower than 12 seconds | A plain message and **Try again** |
| Stream drops | "Reconnecting…", then it resumes by itself |
| No connection at all | An offline note. Planning still works from the last timetable |
| A sensor goes quiet for 90 seconds | **No signal**, and seat estimates fall back to past days |
| Shuttle breaks down | Its departures are shown as cancelled |
| Street map cannot load | The diagram, with a short explanation |
| Free server is asleep | On a second visit the kept app opens after 4 seconds. A first visit waits up to a minute |

## 10. Performance

| Measure | Result |
|---|---|
| Main script and styles, compressed | 119 KB |
| Street map, compressed, loaded separately | 301 KB |
| One trip search, average of 1,104 | 0.2 ms, down from 13.2 ms before timetables were kept |
| One walking tip, median and worst of 3,312 | 2.3 ms and 13.5 ms |

The times were measured on a development machine, not a phone. What keeps the app quick:

- planning needs no request;
- one stream feeds every page, instead of each page asking repeatedly;
- built files are kept for a year, and their names change when their content does;
- maps redraw only when their data changes;
- indexes cover trips by user, alerts by status and time, and stop events by route and time.

## 11. Known limits

- **One process.** Live positions are in memory and streams are held by one server. Running several copies would need a shared store such as Redis, and one place to run the simulator.
- **Simulated data.** Seat accuracy is measured against simulated riders. It shows the method works, not how it would do on campus.
- **No load test.** The number of simultaneous users it can serve is unknown.
- **Sessions cannot be cancelled early.** Signing out clears the cookie, but a copied token would work until it expires.
- **Demo accounts.** The seed creates accounts whose default passwords are in the public repository. Fine for a demo, not for real use.
- **Health check.** `/api/health` says the server is answering. It does not check the database.
