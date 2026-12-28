# Test plan

What is tested, how, and which requirement each check covers. Requirement ids are from the [SRS](SRS.md).

## Approach

| Level | Tools | What it covers |
|---|---|---|
| Unit | `node:test`, Vitest | Planner, campus clock, duty schedule, walking tips, road routing, map checks, following a trip |
| API | `node:test`, Supertest | Every area of the API over HTTP, against a real temporary MongoDB |
| Screen | Vitest, Testing Library | Main pages as a rider uses them, with a stand-in server |
| Manual | Chrome, in desktop and phone sizes | Maps, gestures, offline use, layout |

The API tests start from the same seed as a new installation, so they also test the seed.

## Running the tests

```bash
cd mern
npm install
npm test               # server: 97 tests
npm run test:client    # screens: 38 tests, needs Node.js 22.12 or newer
npm run build
npm audit
```

GitHub runs all of these except the audit on every pull request and on `main`, using `.github/workflows/tests.yml`.

The first server run downloads a temporary MongoDB. To use another one, set `TEST_MONGODB_URI`. **The tests delete that database.**

## Latest result

28 December 2026, on Linux:

| Check | Result |
|---|---|
| Server tests | 97 of 97 pass |
| Screen tests | 38 of 38 pass |
| Production build | Succeeds |
| `npm audit` | No known vulnerabilities |

## Requirements and their checks

**A** is automated, **M** is a manual check described [below](#manual-checks), and **R** means confirmed by reading the code only.

### Functional

| Requirement | Check | Where |
|---|---|---|
| FR-PLAN-1 | A | `planner.test.js`: finds a direct shuttle when one route serves both stops |
| FR-PLAN-2 | A | `PlanPage.test.jsx`: shows journeys for a shared link |
| FR-PLAN-3 | A | `planner.test.js`: changes shuttles when no single route serves both stops; finds no route for that trip when changes are turned off |
| FR-PLAN-4 | A | `api.test.js`: creating a trip. `planner.test.js`: every search uses the setting |
| FR-PLAN-5 | A | `planner.test.js`: reports the earliest option as late when nothing can arrive in time |
| FR-PLAN-6 | A | `planner.test.js`: says there is no service at the weekend; runs no shuttles during the Friday prayer break. `schedule.test.js`: starts no runs during the Friday prayer break or at the weekend |
| FR-PLAN-7 | A | `planner.test.js`: plans around a closed route; cannot reach a closed stop |
| FR-PLAN-8 | M | M-1 |
| FR-PLAN-9 | A | `planner.test.js`: only suggests a walk that really helps, for every pair of stops. `walk.test.jsx` |
| FR-PLAN-10 | A | `PlanPage.test.jsx`: shows journeys for a shared link |
| FR-PLAN-11 | M | M-1 |
| FR-LIVE-1 | A | `api.test.js`: a good reading is accepted (202) and shows on the live view |
| FR-LIVE-2 | M | M-2 |
| FR-LIVE-3 | M | M-3 |
| FR-LIVE-4 | A | `geo.test.js`: the real campus geodata passes the checks. `live.test.js`: shuttles glide instead of jumping |
| FR-LIVE-5 | R | `hub.js`, `STALE_SECONDS` |
| FR-LIVE-6 | M | M-2 |
| FR-LIVE-7 | M | M-4 |
| FR-LIVE-8 | M | M-3 |
| FR-FOLLOW-1 | A | `ride.test.jsx`: can only be followed today and within the hour; offers to follow a departure |
| FR-FOLLOW-2 | A | `manage.test.js`: names the shuttle for each arrival, the same one the live map shows |
| FR-FOLLOW-3 | A | `ride.test.jsx`: tells the story in order; carries on past the end of a loop when the shuttle starts its next lap |
| FR-FOLLOW-4 | A | `ride.test.jsx`: keeps every ride of a journey through the link; refuses a link that no longer matches the timetable |
| FR-FOLLOW-5 | R | `TripStatus.jsx` |
| FR-SEAT-1 | A | `DeparturesPage.test.jsx`: lists the next shuttle at the stop |
| FR-SEAT-2 | A | `api.test.js`: arrivals at a stop come with a chance of a seat between 0 and 1 |
| FR-SEAT-3 | A | `api.test.js`: readings without a key, or with a wrong key, are refused (401) |
| FR-SEAT-4 | A | `api.test.js`: the seeded history trained the model, and it beats the timetable guess |
| FR-SEAT-5 | A, M | `api.test.js`: seat history summarises the sensor stop events. M-5 |
| FR-SEAT-6 | M | M-6 |
| FR-ACC-1 | A | `api.test.js`: register signs in, ignores a requested admin role, and stores only a hash; invalid registration returns 422; a password over 72 bytes is refused, because bcrypt would ignore the rest |
| FR-ACC-2 | A | `api.test.js`: wrong password returns 401; the right one signs in. `AuthPage.test.jsx` |
| FR-ACC-3 | A | `api.test.js`: creating, updating and deleting my own trip. The limit of 20 is **R** |
| FR-ACC-4 | A | `api.test.js`: another student cannot see, update or delete it (403), and it is unchanged |
| FR-ACC-5 | A | `api.test.js`: search and day filter narrow the list |
| FR-ACC-6 | A, M | `trips.test.js`: is today's before it leaves; moves to the trip's next day once today's has left. M-5 |
| FR-ALERT-1 | A | `api.test.js`: anyone can read current alerts |
| FR-ALERT-2 | A | `api.test.js`: admins can create (201), update (200) and delete (204) alerts; invalid alerts return 422 |
| FR-ALERT-3 | A | `api.test.js`: a proposal stays hidden until an admin approves it; a rejected proposal never goes public; a proposal whose end has passed cannot be approved (409), only rejected |
| FR-ALERT-4 | M | M-6 |
| FR-DRV-1 | A | `api.test.js`: a driver cannot take another driver's shuttle (409) but can take a free one; ending the shift frees the shuttle. `shifts.test.js`: switching a shuttle off ends its driver's shift; losing the driver role ends the shift and frees the shuttle |
| FR-DRV-2 | A | `api.test.js`: a status ends by itself, without anything else changing |
| FR-DRV-3 | A | `api.test.js`: the screen is locked while the shuttle moves (409) |
| FR-DRV-4 | A | `api.test.js`: nothing can be posted before starting a shift |
| FR-ADM-1 | A | `api.test.js`: the overview is admin-only |
| FR-ADM-2 | A | `manage.test.js`: adds a stop, adds a route with its shuttles, edits a route and a stop, deletes a route and then its stop |
| FR-ADM-3 | A | `manage.test.js`: refuses a map position far from the campus roads (422); redraws a route when one of its stops moves on the street map; draws every seeded route the same length as its checked path |
| FR-ADM-4 | A | `manage.test.js`: will not delete a stop that is in use (409); will not delete a route a driver is on (409) |
| FR-ADM-5 | A | `api.test.js`: changing the fleet is admin-only and validated; a switched-off shuttle is refused. `shifts.test.js`: a switched-off shuttle leaves the live map at once |
| FR-ADM-6 | A | `api.test.js`: only admins can issue device keys; a new key replaces the old one |
| FR-ADM-7 | A | `api.test.js`: promoting a student lets them post alerts; admins cannot change their own role. People search is **M**, M-6 |
| FR-SENS-1 | A | `api.test.js`: a shuttle's key cannot report for another shuttle (403) |
| FR-SENS-2 | A | `api.test.js`: readings that do not fit the shuttle are rejected (422) |
| FR-SENS-3 | A | `api.test.js`: load cells overrule seat zones pressed by bags |
| FR-SENS-4 | R | `hub.js`, insert only if the id is new |
| FR-SENS-5 | A | `manage.test.js`: the same shuttle the live map shows, using the simulator |
| FR-OFF-1 | M | M-7 |
| FR-OFF-2 | A, M | `walk.test.jsx`: the offline note. M-7 |
| FR-OFF-3 | M | M-7 |

### Quality

| Requirement | Check | Where |
|---|---|---|
| NFR-PERF-1 | M | Timed 1,104 searches |
| NFR-PERF-2 | M | Output of `npm run build` |
| NFR-PERF-3 | R | `hub.js`, 5-second timer |
| NFR-SEC-1 | A | `api.test.js`: stores only a hash |
| NFR-SEC-2 | A | `api.test.js`: changes without the CSRF token are refused with 403; a CSRF token with accented letters is refused with 403, not a server error |
| NFR-SEC-3 | A | 401 and 403 tests in every area |
| NFR-SEC-4 | R | `auth.js`, `telemetry.js` |
| NFR-SEC-5 | A | 415, 400 and 422 tests. The size limit is **R** |
| NFR-SEC-6 | A | `geo.test.js`: the security policy allows only the map host beyond this site |
| NFR-SEC-7 | R | `.gitignore`, `config.js` |
| NFR-REL-1 | A, M | `DeparturesPage.test.jsx`: offers to try again when the server fails. M-2 |
| NFR-REL-2 | R | `hub.js`, `model.js` |
| NFR-REL-3 | A | `geo.test.js`: bad geodata is refused at startup and what was stored stays as it was |
| NFR-USE-1 | M | M-8 |
| NFR-USE-2 | M | M-8 |
| NFR-USE-3 | A | `AuthPage.test.jsx`, `PlanPage.test.jsx`, `journey.test.js` |
| NFR-ACC-1 | M | M-9. Not tested with a screen reader |
| NFR-ACC-2 | M | Ratios worked out from the colour tokens, in [UI-DESIGN.md](UI-DESIGN.md#contrast) |
| NFR-ACC-3 | R | Styles and components |
| NFR-MNT-1 | R | `shared/planner.js` is the only copy |
| NFR-MNT-2 | A | Both test suites |
| NFR-PORT-1 | M | Runs locally and on Render |

## Manual checks

Use `DEMO_CLOCK=on` to have shuttles on the road at any hour.

| Id | Steps | Expected |
|---|---|---|
| M-1 | On Plan, tap two stops on the map. Then search Hajveri to SEECS, arriving by 9:00 am | Both stops fill in and a search starts. Peak journeys are marked **Usually full** or as busy |
| M-2 | Open Live and watch for 30 seconds. Stop the server, then start it again | Shuttles move and late ones are tagged. "Reconnecting…" appears, then goes away by itself |
| M-3 | Switch between Diagram and Map, then reload. Block `tiles.openfreemap.org` and try again | The choice is remembered. With tiles blocked, the diagram stays and a message explains |
| M-4 | On a phone, follow a shuttle, drag and pinch the map, press Re-centre, swipe the sheet, press back | The map obeys the finger, then returns. The sheet opens and closes. Back leaves the ride view |
| M-5 | Open Seats for each period, then My trips with a saved trip | The heat map and accuracy appear. The trip shows its next shuttle |
| M-6 | As a driver, stop and set "Broken down". As an admin, approve a closure and search for a person | Departures shows the shuttle crossed out. A banner appears on every page. The list narrows |
| M-7 | Visit once, go offline and reload. Plan a trip, then look at Application → Cache storage | The app opens, says it is offline and plans. No account, trip or live data is stored |
| M-8 | View every page at 320, 360 and 390 px wide | Nothing scrolls sideways. Main controls are at least 40 px tall |
| M-9 | Use Plan and Departures with only Tab, Enter and the arrow keys | Everything can be reached, and the focus ring is always visible |

M-1, M-2, M-3, M-5, M-6, M-8 and M-9 passed on 28 December 2026, in desktop and emulated phone sizes in Chromium. M-4 and M-7 passed when
those features were built. For M-9, the focus ring was missing on one part of the time field. None of these have been run on a real iPhone or in Safari.

## Gaps

These have no automated test, in the order we would add them:

1. the event stream and the 90-second "no signal" rule;
2. rate limits and the 20-trip limit;
3. a repeated stop event being stored once;
4. the service worker;
5. the street map and touch gestures, which need a real browser;
6. a load test.

## Reporting a problem

Open an issue on GitHub with what you did, what you expected, what happened, the browser and device, and a screenshot. Say which role you were signed in with.
Never include passwords or device keys. A fix should come with a test that fails without it.
