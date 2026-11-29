-- Campus Shuttle: database schema (SQLite)

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS trip_days;
DROP TABLE IF EXISTS saved_trips;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS service_windows;
DROP TABLE IF EXISTS service_days;
DROP TABLE IF EXISTS route_path;
DROP TABLE IF EXISTS route_stops;
DROP TABLE IF EXISTS routes;
DROP TABLE IF EXISTS stops;
DROP TABLE IF EXISTS settings;

-- Planner settings (minimum change time, walking speed, form limits...)
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Pickup points. x and y are positions on the map (viewBox 0 0 1000 820).
CREATE TABLE stops (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL CHECK (kind IN ('hostel', 'academic', 'facility', 'gate')),
  x           INTEGER NOT NULL,
  y           INTEGER NOT NULL,
  label_side  TEXT NOT NULL,
  map_name    TEXT,            -- shorter name for the map ("|" = new line)
  extra_label TEXT,            -- second name on the other side of the road
  extra_side  TEXT
);

-- Shuttle routes. Loops run both ways round the ring.
CREATE TABLE routes (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  color       TEXT NOT NULL CHECK (color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
  is_loop     INTEGER NOT NULL DEFAULT 0 CHECK (is_loop IN (0, 1)),
  lap_minutes INTEGER,
  shuttles       INTEGER NOT NULL CHECK (shuttles > 0),
  peak_shuttles  INTEGER NOT NULL CHECK (peak_shuttles >= shuttles),
  seats       INTEGER NOT NULL CHECK (seats > 0),
  sort_order  INTEGER NOT NULL
);

-- The stops a route serves, in order, with minutes from the first stop.
CREATE TABLE route_stops (
  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  seq      INTEGER NOT NULL,
  stop_id  TEXT NOT NULL REFERENCES stops(id),
  minutes  INTEGER NOT NULL CHECK (minutes >= 0),
  PRIMARY KEY (route_id, seq)
);

-- Points used to draw a route along the roads: a stop or an [x, y] bend.
CREATE TABLE route_path (
  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  seq      INTEGER NOT NULL,
  stop_id  TEXT REFERENCES stops(id),
  x        INTEGER,
  y        INTEGER,
  PRIMARY KEY (route_id, seq),
  CHECK ((stop_id IS NOT NULL) OR (x IS NOT NULL AND y IS NOT NULL))
);

-- Days with shuttles. Days that are missing (the weekend) have no service.
CREATE TABLE service_days (
  day             TEXT PRIMARY KEY CHECK (day IN ('weekday', 'friday')),
  label           TEXT NOT NULL,
  first_departure TEXT NOT NULL,
  last_departure  TEXT NOT NULL
);

-- Peak windows (with the way most riders travel) and pauses with no shuttles.
CREATE TABLE service_windows (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  day    TEXT NOT NULL REFERENCES service_days(day) ON DELETE CASCADE,
  kind   TEXT NOT NULL CHECK (kind IN ('peak', 'pause')),
  starts TEXT NOT NULL,
  ends   TEXT NOT NULL,
  flow   TEXT CHECK (flow IN ('class', 'hostel')),
  CHECK (starts < ends)
);

-- Accounts. Passwords are stored only as password_hash() output.
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Trips a user saves. Each belongs to one user.
CREATE TABLE saved_trips (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  from_stop     TEXT NOT NULL REFERENCES stops(id),
  to_stop       TEXT NOT NULL REFERENCES stops(id),
  mode          TEXT NOT NULL CHECK (mode IN ('arrive', 'depart')),
  trip_time     TEXT NOT NULL,
  early_minutes INTEGER NOT NULL DEFAULT 5 CHECK (early_minutes BETWEEN 0 AND 30),
  allow_changes INTEGER NOT NULL DEFAULT 1 CHECK (allow_changes IN (0, 1)),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (from_stop <> to_stop)
);

-- The weekdays each saved trip happens on.
CREATE TABLE trip_days (
  trip_id INTEGER NOT NULL REFERENCES saved_trips(id) ON DELETE CASCADE,
  day     TEXT NOT NULL CHECK (day IN ('mon', 'tue', 'wed', 'thu', 'fri')),
  PRIMARY KEY (trip_id, day)
);

CREATE INDEX idx_saved_trips_user ON saved_trips(user_id);
CREATE INDEX idx_route_stops_stop ON route_stops(stop_id);
