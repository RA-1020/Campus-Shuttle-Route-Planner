# Design decisions

The choices that shaped Campus Shuttle, what else we considered, and what each one costs. The look and feel is
covered in [UI-DESIGN.md](UI-DESIGN.md).

| # | Decision |
|---|---|
| 1 | [One service instead of separate front end and back end](#1-one-service-instead-of-separate-front-end-and-back-end) |
| 2 | [Plan trips in the browser, with one planner for both sides](#2-plan-trips-in-the-browser-with-one-planner-for-both-sides) |
| 3 | [Work out the timetable instead of storing it](#3-work-out-the-timetable-instead-of-storing-it) |
| 4 | [MongoDB with lists stored inside their record](#4-mongodb-with-lists-stored-inside-their-record) |
| 5 | [Server-sent events for live updates](#5-server-sent-events-for-live-updates) |
| 6 | [Seats from bench sensors, never from people](#6-seats-from-bench-sensors-never-from-people) |
| 7 | [Simulate the sensors through the real path](#7-simulate-the-sensors-through-the-real-path) |
| 8 | [A small statistical seat model](#8-a-small-statistical-seat-model) |
| 9 | [Sessions in cookies, with a CSRF token](#9-sessions-in-cookies-with-a-csrf-token) |
| 10 | [Driver reports need approval, status does not](#10-driver-reports-need-approval-status-does-not) |
| 11 | [Two maps instead of one](#11-two-maps-instead-of-one) |
| 12 | [Stops and routes tied to real roads](#12-stops-and-routes-tied-to-real-roads) |
| 13 | [Keep page state in the address](#13-keep-page-state-in-the-address) |
| 14 | [Real campus time by default](#14-real-campus-time-by-default) |
| 15 | [A hand-written service worker](#15-a-hand-written-service-worker) |
| 16 | [No state library and no component library](#16-no-state-library-and-no-component-library) |

## 1. One service instead of separate front end and back end

**Choice.** Express serves both the API and the built React app from one address.

**Instead of.** A static host for React and a separate API.

**Why.** The session cookie stays first-party, so no cross-origin rules are needed. There is one thing to deploy and
one free plan to use.

**Cost.** The page and the API sleep, start and fail together.

## 2. Plan trips in the browser, with one planner for both sides

**Choice.** `shared/planner.js` runs in the browser for planning and on the server for the live system.

**Instead of.** A planning endpoint, or two versions of the rules.

**Why.** The whole network is small: 24 stops and 5 routes. A search takes well under a millisecond, results change as
the rider edits the form, and it works offline. One file means the plan and the live shuttle never disagree about a
departure.

**Cost.** Every browser downloads the network, and the approach would need rethinking for a whole city.

## 3. Work out the timetable instead of storing it

**Choice.** Departures are calculated from the number of shuttles, lap or round-trip time, and service hours.

**Instead of.** A table with every departure.

**Why.** The office thinks in shuttles, not in hundreds of times. When an admin adds one, every departure follows, with
no chance of a timetable that the fleet cannot run.

**Cost.** One irregular departure cannot be added by hand.

## 4. MongoDB with lists stored inside their record

**Choice.** A route's stops and paths, a trip's days and a shuttle's benches are stored inside their parent. Stop events
are separate.

**Instead of.** One collection per list, as in the earlier SQLite version, where reading a route needed three joined
tables.

**Why.** The lists are short and always read with their parent. Stop events are different: there are thousands each day,
and they expire.

**Cost.** MongoDB does not check references, so the API does. Changes across collections, such as deleting a route, are
not one atomic step.

## 5. Server-sent events for live updates

**Choice.** One event stream per page sends every shuttle every 5 seconds.

**Instead of.** WebSockets, or asking for updates repeatedly.

**Why.** Data flows only from server to rider. SSE is plain HTTP, needs no library, and the browser reconnects by itself.
Polling would send more requests for the same information.

**Cost.** Each snapshot contains every shuttle, which is fine for 22 but not for thousands.

## 6. Seats from bench sensors, never from people

**Choice.** Pressure strips in the benches count occupied seat-width zones.

**Instead of.** Rider reports, which we tried in an earlier version, a camera, or door counters.

**Why.** Anyone could mark a shuttle full as a joke, and riders rarely report when it matters. Cameras raise privacy
concerns. Door counters need doors, and these shuttles are open-sided.

**Cost.** Each shuttle would need hardware, which has been designed but not built. See [HARDWARE.md](HARDWARE.md).

## 7. Simulate the sensors through the real path

**Choice.** The simulator sends the same readings through the same function as a real box. A second simulator sends them
over HTTP with device keys.

**Instead of.** Made-up numbers in the interface.

**Why.** Everything after the reading is real: matching runs, delays, storage, learning and display. Adding hardware later
changes a setting, not the code.

**Cost.** Accuracy figures describe simulated riders. The documents say so wherever a figure appears.

## 8. A small statistical seat model

**Choice.** Running averages for each stop, direction, day type and half hour, rolled forward with their uncertainty.

**Instead of.** A neural network or an outside prediction service.

**Why.** It learns one event at a time inside the web server, starts from a sensible guess, and can be explained to a rider
in two sentences. It also checks itself: every forecast is scored before the model learns the answer, against a baseline
that uses only the timetable.

**Cost.** It knows nothing about weather, exams or events. Formulas are in [MODEL.md](MODEL.md).

## 9. Sessions in cookies, with a CSRF token

**Choice.** A signed token in an HttpOnly cookie, and a separate token that must be sent back on every change.

**Instead of.** A token in `localStorage`, or sessions stored on the server.

**Why.** Scripts cannot read an HttpOnly cookie, so a script injection could not steal a session. Cookies are sent
automatically, which is what makes CSRF possible, so changes need the second token.

**Cost.** A session cannot be cancelled before it expires. The user is still read from the database on each request, so a
role change applies at once.

## 10. Driver reports need approval, status does not

**Choice.** A driver's own shuttle status is public at once and ends by itself after 45 minutes. An alert about a road or
stop waits for an admin.

**Instead of.** One rule for both.

**Why.** A breakdown affects one shuttle and riders need to know now. A closure changes everyone's plans, so one mistaken
tap should not cause it. The time limit is there because people forget to clear a status.

**Cost.** A real closure reaches riders only when someone in the office is watching.

Status buttons lock while the shuttle is moving, on the screen and again on the server, so that the app never asks a driver
to use a phone while driving.

## 11. Two maps instead of one

**Choice.** A simple route diagram and a real street map, with a page turn between them.

**Instead of.** Only one of the two.

**Why.** They answer different questions. The diagram shows how routes connect and loads with the page. The street map shows
where to stand. Planning starts on the diagram and turns to the street map when a trip is found, unless the rider has
turned it back.

**Cost.** Two drawings to keep in step. Both take the same inputs, which keeps this manageable.

**MapLibre with OpenFreeMap** was chosen over Google Maps and Mapbox because it needs no key, account or payment. It is the
largest part of the app, so it loads separately.

## 12. Stops and routes tied to real roads

**Choice.** Stops sit at real drop-offs, routes follow OpenStreetMap roads, and minutes come from road distances. New stops
and routes are fitted to the same roads.

**Instead of.** Straight lines between buildings.

**Why.** Shuttles that glide across a lawn make the whole map hard to believe. Roads that shuttles may not use are left out of
the road network, so an admin cannot draw a route along them by accident.

**Cost.** If campus roads change, the road file must be rebuilt with the
[geodata tools](../server/seed/geo-tools/README.md).

## 13. Keep page state in the address

**Choice.** The plan, the followed trip and the chosen stop are part of the URL.

**Instead of.** Keeping them only in memory.

**Why.** A plan can be sent to a friend, a refresh loses nothing, and a phone's back button closes the ride view as people
expect.

**Cost.** Old links must be checked. If the timetable has changed, the app says so and asks the rider to plan again.

## 14. Real campus time by default

**Choice.** The live system follows the clock in `Asia/Karachi`. A demo clock can be switched on.

**Instead of.** Always showing moving shuttles.

**Why.** An app that shows shuttles at midnight cannot be trusted at noon.

**Cost.** The Live page is empty outside service hours. It says when the next shuttle leaves.

## 15. A hand-written service worker

**Choice.** About 100 lines that keep the page, its files and the timetable, and nothing personal.

**Instead of.** A library such as Workbox.

**Why.** The rules are few, and it matters that anyone can read exactly what is kept. It also had to recognise the hosting
provider's "waking up" page, so that it is never saved in place of the app.

**Cost.** We maintain and test it ourselves.

## 16. No state library and no component library

**Choice.** React context and hooks, and our own CSS with a small set of design tokens.

**Instead of.** Redux, Tailwind or a ready-made component set.

**Why.** Four pieces of shared state do not need a library. Writing the controls ourselves keeps the first load small and the
design consistent.

**Cost.** Details that libraries handle, such as focus and keyboard behaviour, are our job.
