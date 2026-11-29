# Campus Shuttle

A trip planner for the shuttles at NUST H‑12. Pick where you are, where you need to be and when, and it tells you which shuttle to catch, including changes, the Jummah break on Fridays and which shuttles are likely to be full.

![My trips: saved trips with the next shuttle for each one](docs/screenshots/my-trips.png)

## Features

- **Trip planner.** Choose a start, a destination, a weekday (M T W T F) and "Arrive by" or "Leave after" a time. The planner finds the latest shuttle that still gets you there, with up to two changes, and draws the ride on the map.
- **Seat warnings.** Shuttles seat 10. At 8–9 am, the 1–2 pm lunch break and 5 pm, rides going with the crowd are marked *Likely full*, and the planner suggests a safer shuttle.
- **My trips.** Sign in and save the trips you make every week, on the days you make them. Each card shows when to catch the next shuttle for that trip. Plan, edit or delete it in one tap.
- **Departures.** Big countdowns for the next six shuttles from any stop, updated every 30 seconds.
- **Routes.** Five routes and 28 stops. Search for a stop to see which routes serve it.
- Works on phones, tablets and desktops, in light and dark mode.

## Screenshots

| Planner | Planning a saved trip |
| --- | --- |
| ![The planner with day buttons and folded options](docs/screenshots/home.png) | ![A saved trip planned on the map](docs/screenshots/planner.png) |

| Server-side validation | Empty state |
| --- | --- |
| ![The server rejects a blank trip name](docs/screenshots/server-validation.png) | ![An account with no saved trips yet](docs/screenshots/empty-state.png) |

| Loading | Error |
| --- | --- |
| ![Spinner while the timetable loads](docs/screenshots/loading-state.png) | ![The timetable failed to load, with Try again](docs/screenshots/error-state.png) |

| Departures | Routes |
| --- | --- |
| ![Countdowns for the next shuttles](docs/screenshots/departures.png) | ![Route cards with folded stop lists](docs/screenshots/routes.png) |

| Phone | Dark mode |
| --- | --- |
| ![My trips on a phone](docs/screenshots/mobile.png) | ![Dark mode](docs/screenshots/dark-mode.png) |

## Run it

You need **PHP 8.5** (8.1 or newer works) with `pdo_sqlite`, which standard PHP builds include. No Composer, MySQL or Node.

| System | Install PHP |
| --- | --- |
| macOS | `brew install php` |
| Windows | <https://windows.php.net/download/> or XAMPP |
| Ubuntu | `sudo apt install php-cli php-sqlite3` |

From this folder:

```bash
php database/seed.php
php -S localhost:8000 -t public
```

Then open <http://localhost:8000>. The seed script prints `Seeded campus.sqlite: 28 stops, 5 routes, 2 service days.` Running it again resets the database, including accounts and saved trips.

Only `public/` is served. The database, PHP helpers and tests sit outside it, so they can't be downloaded through the browser.

## Tests

```bash
php tests/run_tests.php
```

The script starts its own server on a temporary database and sends real HTTP requests, with cookies and CSRF tokens, the way the browser does. Your own database is not touched.

```text
Campus Shuttle API tests
PASS  Network JSON has 28 stops, 5 routes and 2 service days  (HTTP 200)
PASS  Listing trips without signing in is refused (401)  (HTTP 401)
PASS  Registering with a blank name, bad email and short password fails (422)  (HTTP 422)
PASS  Registering a valid account signs in (201)  (HTTP 201)
PASS  Session cookie is HttpOnly and SameSite=Lax
PASS  Creating a trip without the CSRF token is refused (403)  (HTTP 403)
PASS  Creating a trip with a wrong CSRF token is refused (403)  (HTTP 403)
PASS  Creating a trip with missing fields fails with a message per field (422)  (HTTP 422, fields: label, from, to, days, mode, time)
PASS  Same start and destination, Saturday, 25:99 and 45 min early are all rejected (422)  (HTTP 422)
PASS  A trip with no days picked is rejected (422)  (HTTP 422)
PASS  A days list that is not plain text is rejected cleanly (422)  (HTTP 422)
PASS  A stop that does not exist is rejected (422)  (HTTP 422)
PASS  A body that is not JSON is refused (415)  (HTTP 415)
PASS  Creating a valid trip works and saves its days (201)  (HTTP 201, id 1)
PASS  SQL typed into a label is saved as text and the table survives
PASS  Updating my own trip works and the change is saved (200)  (HTTP 200)
PASS  Updating with an invalid time is rejected (422)  (HTTP 422)
PASS  Bob's list does not include Alice's trips
PASS  Bob cannot update Alice's trip (403)  (HTTP 403)
PASS  Bob cannot delete Alice's trip (403) and it is unchanged  (HTTP 403)
PASS  A trip id that is not a number is rejected (400)  (HTTP 400)
PASS  Deleting a trip that does not exist gives 404  (HTTP 404)
PASS  An unsupported method is refused (405)  (HTTP 405)
PASS  Deleting my own trip works, and it is gone afterwards  (HTTP 200 then 404)
PASS  After signing out, trips are private again (401)  (HTTP 401)
PASS  Signing in with the wrong password is refused (401)  (HTTP 401)
PASS  Signing in with the right password works (email is not case-sensitive)  (HTTP 200)
27 of 27 tests passed.
```

## API

All endpoints return JSON. Errors look like `{"error": "message", "fields": {"time": "Enter a time such as 08:00."}}`.

| Request | Does | Sign-in | CSRF token | Responses |
| --- | --- | --- | --- | --- |
| `GET api/network.php` | Stops, routes, service days, settings | No | No | 200 |
| `GET api/session.php` | Current user and CSRF token | No | No | 200 |
| `POST api/session.php` `{"action":"register", name, email, password}` | Create an account and sign in | No | Yes | 201, 409, 422 |
| `POST api/session.php` `{"action":"login", email, password}` | Sign in | No | Yes | 200, 401, 422, 429 |
| `POST api/session.php` `{"action":"logout"}` | Sign out | No | Yes | 200 |
| `GET api/trips.php` | List my trips | Yes | No | 200, 401 |
| `GET api/trips.php?id=7` | One of my trips | Yes | No | 200, 400, 401, 403, 404 |
| `POST api/trips.php` | Save a trip | Yes | Yes | 201, 401, 403, 409, 415, 422 |
| `PUT api/trips.php?id=7` | Update one of my trips | Yes | Yes | 200, 400, 401, 403, 404, 415, 422 |
| `DELETE api/trips.php?id=7` | Delete one of my trips | Yes | Yes | 200, 400, 401, 403, 404 |

A trip:

```json
{ "id": 7, "label": "Monday lab", "from": "hajveri", "to": "seecs", "days": ["mon", "wed"],
  "mode": "arrive", "time": "08:00", "early": 5, "allowChanges": true,
  "createdAt": "2026-11-29 09:12:44", "updatedAt": "2026-11-29 09:12:44" }
```

## Database

`database/schema.sql` creates the tables and `database/seed.php` loads `database/seed_data.php`.

| Table | Holds |
| --- | --- |
| `settings` | Change time, walking speed, form limits |
| `stops` | 28 stops with map positions and labels |
| `routes` | 5 routes: colour, loop or line, shuttles, seats |
| `route_stops` | Each route's stops in order, with minutes from the start |
| `route_path` | Points that draw each route along the roads |
| `service_days` | Mon–Thu and Friday, with first and last departures |
| `service_windows` | Peak times and the Friday Jummah break |
| `users` | Accounts, with passwords stored only as `password_hash()` output |
| `saved_trips` | Trips each user saves |
| `trip_days` | The weekdays each saved trip happens on |

```text
users 1 ──< saved_trips >── stops (from_stop, to_stop)
saved_trips 1 ──< trip_days
routes 1 ──< route_stops >── stops
routes 1 ──< route_path
service_days 1 ──< service_windows
```

Foreign keys and `CHECK` constraints back up the validation: labels of 1–60 characters, start and end not the same stop, 0–30 minutes early, days only `mon` to `fri`, and a unique email. A trip and its days are saved in one transaction.

## Security

- **Prepared statements** for every query that uses request data (`prepare()` and `execute()`, with emulated prepares off).
- **Server-side validation** in `src/validation.php` for every field, with a message per field.
- **Output encoding:** `htmlspecialchars` in PHP, JSON with `JSON_HEX_*` flags, and `textContent` in the browser, so a trip called `<img src=x onerror=alert(1)>` shows as plain text.
- **Sessions:** HttpOnly, SameSite=Lax cookie, a new session id at sign-in, and passwords checked with `password_verify`.
- **CSRF:** a random token per session, sent in the `X-CSRF-Token` header and checked with `hash_equals`.
- **Ownership:** users can only read or change their own trips (403 otherwise).
- **Also:** a one-minute lockout after five failed sign-ins in a session, JSON-only request bodies, a Content Security Policy, and no error details sent to the browser.
- **Browser storage** holds one non-sensitive preference: the last start stop (`localStorage["campusShuttle.homeStop"]`).

## Project structure

```text
├── public/                 Web root (the only folder served)
│   ├── index.php           Page shell: session, CSRF token, security headers
│   ├── api/
│   │   ├── network.php     Shuttle network as JSON
│   │   ├── session.php     Register, sign in, sign out
│   │   └── trips.php       Saved trips: create, read, update, delete
│   ├── js/
│   │   ├── api.js          fetch wrapper
│   │   ├── network.js      Loads the network
│   │   ├── planner.js      Journey search
│   │   ├── map.js          SVG route map
│   │   ├── trips.js        My trips
│   │   └── app.js          Planner, departures, routes
│   ├── css/styles.css
│   └── assets/favicon.svg
├── src/
│   ├── bootstrap.php       PDO, sessions, CSRF, JSON helpers
│   ├── validation.php      Validation rules
│   └── seeder.php          Builds the database
├── database/               schema.sql, seed.php, seed_data.php
├── tests/run_tests.php
└── docs/screenshots/
```

## How a request flows

1. You press **Save changes** on a trip.
2. `trips.js` checks the form, then `api.js` sends `PUT api/trips.php?id=7` with the JSON body and the CSRF token.
3. `trips.php` checks the session, token, id, ownership and fields, then runs a prepared `UPDATE ... WHERE id = ? AND user_id = ?`.
4. The updated trip comes back as JSON and the card updates in place, without a page reload.

## Common changes

| Change | Where |
| --- | --- |
| Allow up to 60 minutes early | `src/validation.php` (`$early > 30`), the `CHECK` in `schema.sql`, and `max` on `#trip-early` in `index.php` |
| Change the trip limit (20) | The create section of `public/api/trips.php` |
| Add a stop | `database/seed_data.php` (`stops`, then the route's `stops` and `path`), then reseed |
| Change the closing time or the Jummah break | `service` in `database/seed_data.php`, then reseed |
| Reopen the lake road | Add `['seecs', 8]` to the end of West Hostels' `stops` and `[288, 531], 'seecs'` to its `path`, then reseed |

## Credits

No third-party code, libraries, fonts or images. Stop positions are traced from the NUST H‑12 campus map; routes, shuttle numbers and timetables are sample data, not an official NUST service.
