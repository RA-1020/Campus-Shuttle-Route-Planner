// Trip planning, first written for Assignments 1 and 2.
// Pure functions over the network loaded from GET /api/network.

let CONFIG = {};
let STOPS = [];
let ROUTES = [];      // routes the planner may use (closures removed)
let ALL_ROUTES = [];  // every route, for the map and route list
let SERVICE = {};
let DIRECTIONS = [];
// Each route's departures by day, worked out once per network: one search asks for them
// thousands of times.
let TIMETABLES = new WeakMap();

// Loads the network. Closure alerts remove routes, or stops from routes.
export function setNetwork(data, { closedRoutes = [], closedStops = [] } = {}) {
  CONFIG = data.settings;
  STOPS = data.stops;
  SERVICE = data.service;
  ALL_ROUTES = data.routes;
  ROUTES = data.routes
    .filter((r) => !closedRoutes.includes(r.id))
    .map((r) => ({ ...r, stops: r.stops.filter(([id]) => !closedStops.includes(id)) }))
    .filter((r) => r.stops.length >= 2);
  DIRECTIONS = buildDirections();
  TIMETABLES = new WeakMap();
}

export const getConfig = () => CONFIG;
export const getStops = () => STOPS;
export const getRoutes = () => ALL_ROUTES;
export const getService = () => SERVICE;


/* ---------- time helpers ---------- */

// "07:30" -> 450 (minutes after midnight). Returns NaN for bad input.
export function toMinutes(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!match) return NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return NaN;
  return hours * 60 + minutes;
}

// 450 -> "7:30 am"
export function formatTime(total) {
  const minutesInDay = ((total % 1440) + 1440) % 1440;
  const hours = Math.floor(minutesInDay / 60);
  const minutes = minutesInDay % 60;
  const suffix = hours < 12 ? "am" : "pm";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return hour12 + ":" + String(minutes).padStart(2, "0") + " " + suffix;
}

// 450 -> "07:30" (value for <input type="time">)
export function toInputTime(total) {
  const hours = Math.floor(total / 60) % 24;
  return String(hours).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
}

// 75 -> "1 hr 15 min"
export function formatDuration(minutes) {
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours + " hr" + (rest ? " " + rest + " min" : "");
}

/* ---------- days ---------- */

// Mon–Thu share a timetable; Friday has its own (Jummah break). No weekend service.
export const WEEK = [
  { code: "mon", letter: "M", short: "Mon", long: "Monday" },
  { code: "tue", letter: "T", short: "Tue", long: "Tuesday" },
  { code: "wed", letter: "W", short: "Wed", long: "Wednesday" },
  { code: "thu", letter: "T", short: "Thu", long: "Thursday" },
  { code: "fri", letter: "F", short: "Fri", long: "Friday" }
];

export function weekDay(code) {
  return WEEK.find(function (d) { return d.code === code; });
}

// "fri" -> "friday", any other weekday -> "weekday"
export function serviceKeyFor(code) {
  return code === "fri" ? "friday" : "weekday";
}

// JavaScript Date -> "mon".."fri", or null at the weekend
export function dayCodeFor(date) {
  const day = date.getDay(); // 0 Sunday ... 6 Saturday
  return day === 0 || day === 6 ? null : WEEK[day - 1].code;
}

// JavaScript Date -> timetable key
export function dayKeyFor(date) {
  const code = dayCodeFor(date);
  return code ? serviceKeyFor(code) : "weekend";
}

// The next day with shuttles after `date`, and how to say it.
export function nextServiceDay(date) {
  const code = dayCodeFor(date);
  if (code && code !== "fri") {
    const next = WEEK[WEEK.findIndex(function (d) { return d.code === code; }) + 1];
    return { code: next.code, key: serviceKeyFor(next.code), words: "tomorrow" };
  }
  return { code: "mon", key: "weekday", words: "on Monday" };
}

/* ---------- lookups ---------- */

export function getStop(id) {
  return STOPS.find(function (stop) { return stop.id === id; });
}

export function getRoute(id) {
  return ALL_ROUTES.find(function (route) { return route.id === id; });
}

/* ---------- timetables ---------- */

export function windowAt(list, minutes) {
  return list.find(function (w) {
    return minutes >= toMinutes(w[0]) && minutes < toMinutes(w[1]);
  });
}

// Minutes for one shuttle to get back to where it started.
export function cycleMinutes(route) {
  if (route.loop) return route.lapMinutes;
  const oneWay = route.stops[route.stops.length - 1][1];
  return 2 * (oneWay + CONFIG.layoverMinutes);
}

// Minutes between shuttles at a stop, in one direction.
// On a loop, half the shuttles go each way.
export function headway(route, dayKey, peak) {
  const shuttles = Math.max(route.loop ? 2 : 1, peak ? route.peakShuttles : route.shuttles);
  return Math.ceil(cycleMinutes(route) / (route.loop ? shuttles / 2 : shuttles));
}

// Departure times (minutes) from the start of a route on a given day.
export function departuresFor(route, dayKey) {
  if (!SERVICE[dayKey]) return []; // weekend: no service
  if (!TIMETABLES.has(route)) TIMETABLES.set(route, {});
  const days = TIMETABLES.get(route);
  if (!days[dayKey]) days[dayKey] = Object.freeze(timetable(route, dayKey));
  return days[dayKey];
}

function timetable(route, dayKey) {
  const service = SERVICE[dayKey];
  const last = toMinutes(service.last);
  const times = [];
  let current = toMinutes(service.first);

  while (current <= last) {
    const pause = windowAt(service.pause, current);
    if (pause) {
      current = toMinutes(pause[1]);
      continue;
    }
    times.push(current);
    current += headway(route, dayKey, Boolean(windowAt(service.peaks, current)));
  }
  // Make sure the last shuttle leaves exactly at closing time.
  const previous = times[times.length - 1];
  if (previous !== last && !windowAt(service.pause, last)) {
    if (last - previous < headway(route, dayKey, false) / 2) times[times.length - 1] = last;
    else times.push(last);
  }
  return times;
}

// Peak window at a time, or undefined. Its third value is the main flow.
export function peakAt(dayKey, minutes) {
  const service = SERVICE[dayKey];
  return service ? windowAt(service.peaks, minutes) : undefined;
}

export function isPeak(dayKey, minutes) {
  return Boolean(peakAt(dayKey, minutes));
}

// "full" when riding with the peak crowd, "busy" for other peak rides, "" otherwise.
export function crowding(leg, dayKey) {
  const peak = peakAt(dayKey, leg.board);
  if (!peak) return "";
  const from = getStop(leg.from).kind;
  const to = getStop(leg.to).kind;
  const withCrowd = peak[2] === "class"
    ? from === "hostel" && to !== "hostel"
    : from !== "hostel" && to === "hostel";
  return withCrowd ? "full" : "busy";
}

// Each route runs both ways. Loops list two laps so a ride can pass the start.
export function buildDirections() {
  const list = [];
  ROUTES.forEach(function (route) {
    const ids = route.stops.map(function (s) { return s[0]; });
    const mins = route.stops.map(function (s) { return s[1]; });

    if (route.loop) {
      const lap = route.lapMinutes;
      const reverseIds = [ids[0]].concat(ids.slice(1).reverse());
      const reverseMins = [0].concat(mins.slice(1).reverse().map(function (m) { return lap - m; }));
      [[ids, mins, "Clockwise"], [reverseIds, reverseMins, "Anticlockwise"]].forEach(function (d) {
        list.push({
          route: route,
          stops: d[0].concat(d[0], [d[0][0]]),
          minutes: d[1].concat(d[1].map(function (m) { return m + lap; }), [2 * lap]),
          heading: d[2].toLowerCase(),
          short: d[2] + " loop"
        });
      });
      return;
    }

    const total = mins[mins.length - 1];
    list.push({ route: route, stops: ids, minutes: mins });
    list.push({
      route: route,
      stops: ids.slice().reverse(),
      minutes: mins.slice().reverse().map(function (m) { return total - m; })
    });
  });

  list.forEach(function (dir) {
    if (!dir.heading) {
      const end = getStop(dir.stops[dir.stops.length - 1]).name;
      dir.heading = "towards " + end;
      dir.short = "To " + end;
    }
  });
  return list;
}



// Where a rider boards a direction (first lap for loops), or -1.
export function boardIndex(dir, stopId) {
  return dir.stops.indexOf(stopId);
}

/* ---------- walking ---------- */

// Walking pace, and how much longer a real path is than a straight line.
const WALK_METRES_PER_MINUTE = 80;
const PATH_DETOUR = 1.3;

function metresBetween(a, b) {
  const east = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(east, (b.lat - a.lat) * 110574);
}

// About how long it takes to walk between two stops. Uses their real positions; the diagram,
// which is not to scale, is only the fallback for a stop with no map position.
export function walkMinutes(fromId, toId) {
  const a = getStop(fromId);
  const b = getStop(toId);
  if ([a.lng, a.lat, b.lng, b.lat].every(Number.isFinite)) {
    return Math.max(1, Math.round((metresBetween(a, b) * PATH_DETOUR) / WALK_METRES_PER_MINUTE));
  }
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  return Math.max(1, Math.round(distance * CONFIG.walkMinutesPerUnit));
}

/* ---------- journey search ---------- */

export function makeLeg(dir, fromIndex, toIndex, departure) {
  return {
    direction: dir,
    route: dir.route,
    from: dir.stops[fromIndex],
    to: dir.stops[toIndex],
    fromIndex: fromIndex,
    toIndex: toIndex,
    stopCount: toIndex - fromIndex,
    board: departure + dir.minutes[fromIndex],
    arrive: departure + dir.minutes[toIndex],
    departure: departure
  };
}

// First departure in a sorted list that reaches a stop (offset) by `ready`.
export function firstDepartureAfter(deps, offset, ready) {
  let low = 0;
  let high = deps.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (deps[mid] + offset >= ready) high = mid; else low = mid + 1;
  }
  return low < deps.length ? deps[low] : undefined;
}

// Stops from which one ride reaches `toId`, then stops from which two rides do.
export function reachSets(toId) {
  const one = new Set();
  DIRECTIONS.forEach(function (dir) {
    const j = dir.stops.lastIndexOf(toId); // loops list the start stop again later
    if (j > 0) dir.stops.slice(0, j).forEach(function (id) { one.add(id); });
  });
  const two = new Set(one);
  DIRECTIONS.forEach(function (dir) {
    dir.stops.forEach(function (id, k) {
      if (one.has(id)) dir.stops.slice(0, k).forEach(function (earlier) { two.add(earlier); });
    });
  });
  return [one, two];
}

// Every way to ride from one stop to another, ignoring times.
// maxLegs: 1 = direct only, 3 = up to two changes.
export function ridePatterns(fromId, toId, maxLegs) {
  const reach = reachSets(toId);
  const patterns = [];

  function explore(stopId, legsLeft, sofar, visited) {
    DIRECTIONS.forEach(function (dir) {
      if (sofar.length && sofar[sofar.length - 1].dir.route === dir.route) return;
      const i = boardIndex(dir, stopId);
      if (i === -1) return;

      for (let k = i + 1; k < dir.stops.length; k++) {
        const stop = dir.stops[k];
        if (stop === toId) {
          patterns.push(sofar.concat([{ dir: dir, i: i, k: k }]));
          return;
        }
        if (stop === stopId) return; // a full lap: nothing new after this
        const target = legsLeft === 3 ? reach[1] : reach[0];
        if (legsLeft > 1 && target.has(stop) && !visited.has(stop)) {
          const nextVisited = new Set(visited);
          nextVisited.add(stop);
          explore(stop, legsLeft - 1, sofar.concat([{ dir: dir, i: i, k: k }]), nextVisited);
        }
      }
    });
  }

  explore(fromId, maxLegs, [], new Set([fromId]));
  return patterns;
}

// Give a pattern real times, starting with a shuttle that leaves at `dep`.
export function timedJourney(pattern, dayKey, dep) {
  const legs = [];
  let departure = dep;
  for (let n = 0; n < pattern.length; n++) {
    const p = pattern[n];
    if (n > 0) {
      const ready = legs[n - 1].arrive + CONFIG.transferMinutes;
      departure = firstDepartureAfter(departuresFor(p.dir.route, dayKey), p.dir.minutes[p.i], ready);
      if (departure === undefined) return null;
      if (departure + p.dir.minutes[p.i] - ready > CONFIG.maxWaitMinutes) return null;
    }
    legs.push(makeLeg(p.dir, p.i, p.k, departure));
  }
  return {
    legs: legs,
    board: legs[0].board,
    arrive: legs[legs.length - 1].arrive,
    duration: legs[legs.length - 1].arrive - legs[0].board,
    transfers: legs.length - 1
  };
}

// Every journey whose first shuttle is boarded between `earliest` and `latest`.
export function journeysBetween(patterns, dayKey, earliest, latest) {
  const journeys = [];
  patterns.forEach(function (pattern) {
    const first = pattern[0];
    departuresFor(first.dir.route, dayKey).forEach(function (dep) {
      const board = dep + first.dir.minutes[first.i];
      if (board < earliest || board > latest) return;
      const journey = timedJourney(pattern, dayKey, dep);
      if (journey) journeys.push(journey);
    });
  });
  return journeys;
}

// Drop journeys that are strictly worse than another one.
export function removeWorse(journeys) {
  return journeys.filter(function (j) {
    return !journeys.some(function (other) {
      if (other === j) return false;
      const notWorse = other.board >= j.board && other.arrive <= j.arrive && other.transfers <= j.transfers;
      const better = other.board > j.board || other.arrive < j.arrive || other.transfers < j.transfers;
      return notWorse && better;
    });
  });
}

// Keep one journey per boarding and arrival time, preferring fewer changes.
export function uniqueJourneys(journeys) {
  const seen = new Set();
  journeys = journeys.slice().sort(function (a, b) { return a.transfers - b.transfers; });
  return journeys.filter(function (j) {
    const key = j.board + "-" + j.arrive;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/*
 * query:  { from, to, day, mode: "arrive" | "depart", time, early, transfer }
 * status: "ok", "late", "none", "no-route" or "no-service"
 */
export function planTrip(query) {
  const walk = walkMinutes(query.from, query.to);
  const result = { query: query, walk: walk, journeys: [] };

  if (!SERVICE[query.day]) {
    result.status = "no-service";
    return result;
  }

  const patterns = ridePatterns(query.from, query.to, query.transfer ? 3 : 1);
  if (patterns.length === 0) {
    result.status = "no-route";
    return result;
  }

  if (query.mode === "arrive") {
    const target = query.time - query.early;
    result.target = target;
    const candidates = uniqueJourneys(journeysBetween(patterns, query.day, target - CONFIG.lookBackMinutes, target));
    const inTime = removeWorse(candidates.filter(function (j) { return j.arrive <= target; }));
    inTime.sort(function (a, b) { return b.board - a.board || a.transfers - b.transfers; });
    result.journeys = inTime.slice(0, CONFIG.maxOptions);

    if (result.journeys.length) {
      result.status = "ok";
    } else {
      const later = journeysBetween(patterns, query.day, target - CONFIG.lookBackMinutes, target + 180)
        .filter(function (j) { return j.arrive > target; })
        .sort(function (a, b) { return a.arrive - b.arrive || a.transfers - b.transfers; });
      result.status = later.length ? "late" : "none";
      result.late = later[0] || null;
    }
  } else {
    const after = removeWorse(uniqueJourneys(journeysBetween(patterns, query.day, query.time, query.time + 120)));
    after.sort(function (a, b) { return a.arrive - b.arrive || a.transfers - b.transfers || b.board - a.board; });
    result.journeys = after.slice(0, CONFIG.maxOptions);
    result.status = result.journeys.length ? "ok" : "none";
  }

  return result;
}

/* ---------- walking tip ---------- */

const NEARBY_WALK = 6;  // minutes someone would walk to a better stop
const WORTH_WALKING = 5; // minutes it must save to be worth saying

/*
 * Whether walking beats the planned shuttles: all the way, or to a nearby stop at either end.
 * Compares the whole trip, waiting included. "Saves" means arriving earlier, or, for a trip
 * with a deadline, leaving later. Returns null when the shuttle from here is the better answer.
 *   { kind: "walk", minutes, saves }
 *   { kind: "nearby", from, to, walkFrom, walkTo, journey, saves, query }
 */
export function walkingTip(result) {
  const query = result.query;
  if (result.status !== "ok") return null;
  const arriveBy = query.mode === "arrive";
  const deadline = query.time - query.early;
  // One number to compare trips by, higher is better: when you can leave, or minus when you arrive.
  const score = function (journey, walkFrom, walkTo) {
    return arriveBy ? journey.board - walkFrom : -(journey.arrive + walkTo);
  };
  const best = function (journeys, walkFrom, walkTo) {
    return journeys.reduce(function (top, j) {
      return !top || score(j, walkFrom, walkTo) > score(top, walkFrom, walkTo) ? j : top;
    }, null);
  };
  const now = score(best(result.journeys, 0, 0), 0, 0);
  const onFoot = (arriveBy ? deadline - result.walk : -(query.time + result.walk)) - now;

  let tip = onFoot >= WORTH_WALKING ? { kind: "walk", minutes: result.walk, saves: onFoot } : null;
  const near = function (id) {
    return STOPS.map(function (s) { return { id: s.id, walk: s.id === id ? 0 : walkMinutes(s.id, id) }; })
      .filter(function (s) { return s.walk <= NEARBY_WALK; });
  };
  const ends = near(query.to);
  near(query.from).forEach(function (a) {
    ends.forEach(function (b) {
      if (a.id === b.id || (!a.walk && !b.walk) || a.walk + b.walk >= result.walk) return;
      const changed = { ...query, from: a.id, to: b.id, time: arriveBy ? query.time - b.walk : query.time + a.walk };
      const other = planTrip(changed);
      if (other.status !== "ok") return;
      const journey = best(other.journeys, a.walk, b.walk);
      const saves = score(journey, a.walk, b.walk) - now;
      // Walking less wins a tie, and riding must clearly beat walking the whole way.
      const worth = saves >= WORTH_WALKING && saves > onFoot + 2;
      const lessWalking = tip && tip.kind === "nearby" && saves === tip.saves && a.walk + b.walk < tip.walkFrom + tip.walkTo;
      if (worth && (!tip || tip.kind === "walk" || saves > tip.saves || lessWalking)) {
        tip = { kind: "nearby", from: a.id, to: b.id, walkFrom: a.walk, walkTo: b.walk, journey: journey, saves: saves, query: changed };
      }
    });
  });
  return tip;
}

/* ---------- departures board ---------- */

// Next shuttles leaving a stop at or after `now`.
export function nextDepartures(stopId, dayKey, now, limit) {
  const list = [];
  DIRECTIONS.forEach(function (dir) {
    const i = dir.stops.indexOf(stopId);
    if (i === -1 || i === dir.stops.length - 1) return; // the shuttle ends here
    departuresFor(dir.route, dayKey).forEach(function (dep) {
      const at = dep + dir.minutes[i];
      if (at >= now) {
        list.push({ direction: dir, route: dir.route, at: at, busy: isPeak(dayKey, at) });
      }
    });
  });
  list.sort(function (a, b) { return a.at - b.at; });
  return list.slice(0, limit);
}

// First shuttle from a stop on a given day.
export function firstDeparture(stopId, dayKey) {
  const list = nextDepartures(stopId, dayKey, 0, 1);
  return list.length ? list[0].at : null;
}

/* ---------- route summaries ---------- */

// "Every 7 min, 5 at peak"
export function frequencyText(route, dayKey) {
  const service = SERVICE[dayKey];
  if (!service) return "No service";
  const normal = headway(route, dayKey, false);
  let text = "Every " + normal + " min";
  if (service.peaks.length) {
    const peak = headway(route, dayKey, true);
    if (peak < normal) text += ", " + peak + " at peak";
  }
  return text;
}

