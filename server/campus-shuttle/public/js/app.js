// Planner, departures board and routes. Starts with start() at the bottom.

// Example searches for the empty state.
const EXAMPLE_TRIPS = [
  { from: "hajveri", to: "nbs", mode: "arrive", time: "09:00", label: "Ghazali & Beruni to NBS & S3H by 9:00 am" },
  { from: "fatima", to: "smme", mode: "arrive", time: "14:00", label: "Fatima Hostel to SMME & SNS by 2:00 pm" },
  { from: "seecs", to: "zakaria", mode: "depart", time: "13:00", label: "SEECS to Razi & Rehmat after 1:00 pm" }
];

// localStorage keeps one non-sensitive preference: the last start stop.
const HOME_STOP_KEY = "campusShuttle.homeStop";

const Preference = {
  getHomeStop: function () {
    try { return localStorage.getItem(HOME_STOP_KEY); } catch (error) { return null; }
  },
  setHomeStop: function (stopId) {
    try { localStorage.setItem(HOME_STOP_KEY, stopId); } catch (error) { /* storage blocked */ }
  }
};

const KIND_GROUPS = [
  { kind: "hostel", label: "Hostels" },
  { kind: "academic", label: "Schools" },
  { kind: "facility", label: "Around campus" },
  { kind: "gate", label: "Gates" }
];

const state = {
  result: null,         // last planTrip() result
  selected: 0,          // index of the highlighted journey
  routeFilter: "all",   // route id or "all"
  boardLive: true,      // departures board follows the clock
  legendRoute: null     // route highlighted from the map legend
};

/* ---------- small helpers ---------- */

const $ = function (selector) { return document.querySelector(selector); };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function nowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function todayKey() {
  return dayKeyFor(new Date());
}

function stopName(id) {
  return getStop(id).name;
}

// Fill a <select> with stops grouped by kind.
function fillStopSelect(select) {
  KIND_GROUPS.forEach(function (group) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    STOPS.filter(function (s) { return s.kind === group.kind; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .forEach(function (stop) {
        const option = document.createElement("option");
        option.value = stop.id;
        option.textContent = stop.name;
        optgroup.appendChild(option);
      });
    select.appendChild(optgroup);
  });
}

// Route name on a pill in the route's colour.
function routeBadge(route) {
  const badge = el("span", "route-badge", route.name);
  badge.style.setProperty("--route", route.color);
  return badge;
}

function routeSwatch(route) {
  const swatch = el("span", "swatch");
  swatch.style.setProperty("--route", route.color);
  swatch.setAttribute("aria-hidden", "true");
  return swatch;
}

/* ================================================================
   1. Trip planner
   ================================================================ */

const form = $("#plan-form");
const fromSelect = $("#from");
const toSelect = $("#to");
const modeSelect = $("#mode");
const timeInput = $("#time");
const earlyInput = $("#early");
const transferInput = $("#transfer");
const resultsBody = $("#results-body");

// M T W T F buttons: radios in the planner, checkboxes for saved trips.
function buildDayPicker(container, type, name, idPrefix) {
  const today = dayCodeFor(new Date());
  WEEK.forEach(function (day) {
    const input = document.createElement("input");
    input.type = type;
    input.name = name;
    input.id = idPrefix + day.code;
    input.value = day.code;

    const label = document.createElement("label");
    label.htmlFor = input.id;
    label.className = day.code === today ? "is-today" : "";
    label.append(el("span", "day-letter", day.letter), el("span", "visually-hidden", day.long + (day.code === today ? ", today" : "")));
    label.firstChild.setAttribute("aria-hidden", "true");
    label.title = day.long + (day.code === today ? " (today)" : "");

    container.append(input, label);
  });
}

function buildDayOptions() {
  buildDayPicker($("#day-options"), "radio", "day", "day-");
  // Default to today, or Monday at the weekend.
  const today = dayCodeFor(new Date());
  form.querySelector("#day-" + (today || "mon")).checked = true;
  if (!today) {
    $("#day-note").hidden = false;
    $("#day-note").textContent = "No shuttles at the weekend. Showing Monday.";
  }
}

// "mon".."fri"
function selectedDay() {
  const checked = form.querySelector('input[name="day"]:checked');
  return checked ? checked.value : "mon";
}

// Summary next to "Options", e.g. "5 min early, changes on".
function syncOptionsSummary() {
  const parts = [];
  if (modeSelect.value === "arrive") parts.push((Number(earlyInput.value) || 0) + " min early");
  parts.push(transferInput.checked ? "changes on" : "direct only");
  $("#options-value").textContent = parts.join(", ");
}

// Open the folded Options panel if a field inside it is invalid.
function revealInvalid(formEl) {
  const invalid = formEl.querySelector("input:invalid, select:invalid");
  const details = invalid ? invalid.closest("details") : null;
  if (details) details.open = true;
}

document.addEventListener("invalid", function (event) {
  const details = event.target.closest("details");
  if (details) details.open = true;
}, true);

// Half an hour from now, inside service hours.
function defaultTime() {
  const start = toMinutes(SERVICE.weekday.first);
  const end = toMinutes(SERVICE.weekday.last);
  let minutes = Math.ceil((nowMinutes() + 30) / 5) * 5;
  if (minutes < start || minutes > end) minutes = toMinutes("08:00");
  return toInputTime(minutes);
}

// "Minutes early" only makes sense when arriving by a time.
function syncModeFields() {
  const arriving = modeSelect.value === "arrive";
  $("#early-field").hidden = !arriving;
  earlyInput.disabled = !arriving;
  syncOptionsSummary();
}

// Rules the browser cannot check on its own.
function validateCustom() {
  const toError = $("#to-error");
  const timeError = $("#time-error");

  if (fromSelect.value && fromSelect.value === toSelect.value) {
    toSelect.setCustomValidity("Choose a destination different from where you start.");
    toError.textContent = "Start and destination are the same stop.";
  } else {
    toSelect.setCustomValidity("");
    toError.textContent = "";
  }

  timeError.textContent = "";
  timeInput.setCustomValidity("");
  if (timeInput.validity.valueMissing) {
    timeInput.setCustomValidity("Enter a time, for example 08:00.");
  } else if (timeInput.validity.rangeUnderflow || timeInput.validity.rangeOverflow) {
    timeInput.setCustomValidity("Pick a time between 6:00 am and 11:00 pm.");
    timeError.textContent = "Shuttles are only planned between 6:00 am and 11:00 pm.";
  }

  earlyInput.setCustomValidity("");
  if (!earlyInput.disabled && (earlyInput.validity.rangeUnderflow || earlyInput.validity.rangeOverflow)) {
    earlyInput.setCustomValidity("Use a number from 0 to 30.");
  }
}

function readQuery() {
  const code = selectedDay();
  return {
    from: fromSelect.value,
    to: toSelect.value,
    day: serviceKeyFor(code),   // timetable: "weekday" or "friday"
    dayCode: code,              // "mon".."fri", for labels and saving
    mode: modeSelect.value,
    time: toMinutes(timeInput.value),
    early: modeSelect.value === "arrive" ? Number(earlyInput.value) || 0 : 0,
    transfer: transferInput.checked
  };
}

function runSearch() {
  validateCustom();
  if (!form.checkValidity()) {
    revealInvalid(form);
    form.reportValidity();
    return false;
  }
  state.result = planTrip(readQuery());
  state.selected = 0;
  renderResults();
  return true;
}

// Scroll the answer into view if it is below the fold.
function revealResults() {
  const top = $("#results").getBoundingClientRect().top;
  if (top > window.innerHeight * 0.6) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#results").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }
}

// Fill the planner from an example or saved trip and search.
function planTripFrom(trip) {
  fromSelect.value = trip.from;
  toSelect.value = trip.to;
  modeSelect.value = trip.mode;
  timeInput.value = trip.time;
  if (trip.early !== undefined) earlyInput.value = trip.early;
  if (trip.allowChanges !== undefined) transferInput.checked = trip.allowChanges;
  const dayInput = trip.dayCode ? form.querySelector("#day-" + trip.dayCode) : null;
  if (dayInput) dayInput.checked = true;
  syncModeFields();
  if (runSearch()) revealResults();
}

/* ---------- results ---------- */

function renderEmptyState() {
  resultsBody.replaceChildren();
  const box = el("div", "results-empty");
  box.append(el("h3", "results-heading", "Where are you headed?"), el("p", "results-text", "Or try one of these."));
  const list = el("ul", "example-list");
  EXAMPLE_TRIPS.forEach(function (trip) {
    const item = el("li");
    const button = el("button", "example-button", trip.label);
    button.type = "button";
    button.addEventListener("click", function () {
      planTripFrom({ from: trip.from, to: trip.to, mode: trip.mode, time: trip.time });
    });
    item.appendChild(button);
    list.appendChild(item);
  });
  box.appendChild(list);
  resultsBody.appendChild(box);
  ShuttleMap.clear();
}

// Extra advice when the best shuttle is likely full.
function seatText(result) {
  const day = result.query.day;
  const best = result.journeys[0];
  if (journeyCrowding(best, day) !== "full") return "";
  const seats = best.legs[0].route.seats;
  const calmer = result.journeys.slice(1).find(function (j) { return journeyCrowding(j, day) !== "full"; });
  if (calmer) return " Often full (" + seats + " seats). The " + formatTime(calmer.board) + " is safer.";
  return " Often full (" + seats + " seats), so be early.";
}

function summaryFor(result) {
  const q = result.query;
  const to = stopName(q.to);
  const best = result.journeys[0];

  if (result.status === "ok" && q.mode === "arrive") {
    const spare = q.time - best.arrive;
    return {
      heading: "Catch the " + formatTime(best.board) + " shuttle.",
      text: "Arrives " + formatTime(best.arrive) + (spare === 0 ? ", right on time." : ", " + spare + " min to spare.") + seatText(result)
    };
  }
  if (result.status === "ok") {
    return {
      heading: "Next shuttle: " + formatTime(best.board) + ".",
      text: "Arrives at " + to + " at " + formatTime(best.arrive) + "." + seatText(result)
    };
  }
  if (result.status === "late") {
    const lateBy = result.late.arrive - q.time;
    return {
      heading: "No shuttle gets you there by " + formatTime(q.time) + ".",
      text: lateBy <= 0
        ? "The closest arrives " + formatTime(result.late.arrive) + ", inside your " + q.early + " min buffer."
        : "The earliest arrives " + formatTime(result.late.arrive) + ", " + lateBy + " min late."
    };
  }
  if (result.status === "none") {
    return {
      heading: "No shuttles after " + formatTime(q.time) + ".",
      text: "The last shuttles leave at " + formatTime(toMinutes(SERVICE[q.day].last)) + "."
    };
  }
  if (result.status === "no-route") {
    return {
      heading: "No shuttle connects these stops" + (q.transfer ? "." : " directly."),
      text: q.transfer ? "It would take more than two changes." : "Turn on Allow changes under Options."
    };
  }
  return {
    heading: "No shuttles that day.",
    text: "Shuttles run Monday to Friday."
  };
}

function walkText(result) {
  const q = result.query;
  const walk = result.walk;
  const best = result.journeys[0];

  if (best && walk <= best.duration) return "Walking takes about " + walk + " min, quicker than the shuttle.";
  if (result.status !== "ok" && q.mode === "arrive") {
    return "Walking takes about " + walk + " min. Leave by " + formatTime(q.time - q.early - walk) + ".";
  }
  return "Walking takes about " + walk + " min.";
}

// Mentions the Jummah break near the chosen time.
function pauseText(query) {
  let note = "";
  ROUTES.forEach(function (route) {
    const service = SERVICE[query.day];
    if (!service || note) return;
    service.pause.forEach(function (p) {
      const start = toMinutes(p[0]);
      const end = toMinutes(p[1]);
      if (query.time >= start - 30 && query.time <= end + 30) {
        note = "Shuttles pause for Jummah, " + formatTime(start) + " to " + formatTime(end) + ".";
      }
    });
  });
  return note;
}

// "full" if any ride is with the peak crowd, "busy" if any is at peak time.
function journeyCrowding(journey, day) {
  const levels = journey.legs.map(function (leg) { return crowding(leg, day); });
  if (levels.indexOf("full") !== -1) return "full";
  if (levels.indexOf("busy") !== -1) return "busy";
  return "";
}

function journeyTags(journey) {
  const tags = [];
  const level = journeyCrowding(journey, state.result.query.day);
  if (level === "full") tags.push({ text: "Likely full", warn: true });
  if (level === "busy") tags.push({ text: "Busy", warn: true });
  return tags;
}

function renderLegs(list, journey) {
  journey.legs.forEach(function (leg, i) {
    if (i > 0) {
      const wait = leg.board - journey.legs[i - 1].arrive;
      const change = el("li", "leg-change", "Change at " + stopName(leg.from) + ", wait " + wait + " min");
      list.appendChild(change);
    }
    const item = el("li", "leg");
    item.style.setProperty("--route", leg.route.color);
    const ride = el("p", "leg-ride");
    ride.append(
      el("strong", "", leg.route.name),
      document.createTextNode((leg.route.loop ? ", " : " ") + leg.direction.heading)
    );
    const from = el("p", "leg-stop");
    from.append(el("time", "", formatTime(leg.board)), document.createTextNode(stopName(leg.from)));
    const to = el("p", "leg-stop");
    to.append(el("time", "", formatTime(leg.arrive)), document.createTextNode(stopName(leg.to)));
    const count = el("p", "leg-count", leg.stopCount + (leg.stopCount === 1 ? " stop" : " stops") + ", " + (leg.arrive - leg.board) + " min");
    item.append(from, ride, count, to);
    list.appendChild(item);
  });
}

function renderJourneyList(journeys, mode) {
  const list = el("ol", "journey-list");
  const template = $("#journey-template");

  journeys.forEach(function (journey, index) {
    const node = template.content.firstElementChild.cloneNode(true);
    const button = node.querySelector(".journey-select");
    const legs = node.querySelector(".legs");
    const legsId = "legs-" + index;

    node.querySelector(".journey-board").textContent = formatTime(journey.board);
    node.querySelector(".journey-summary").textContent =
      "Arrive " + formatTime(journey.arrive) + ", " + formatDuration(journey.duration);

    const routes = node.querySelector(".journey-routes");
    journey.legs.forEach(function (leg, i) {
      if (i > 0) routes.appendChild(el("span", "route-sep", "›")).setAttribute("aria-hidden", "true");
      routes.appendChild(routeBadge(leg.route));
    });

    const tags = node.querySelector(".journey-tags");
    journeyTags(journey).forEach(function (tag) {
      tags.appendChild(el("span", tag.warn ? "tag tag-busy" : "tag", tag.text));
    });

    renderLegs(legs, journey);
    legs.id = legsId;
    button.setAttribute("aria-controls", legsId);

    const isSelected = index === state.selected;
    node.classList.toggle("is-selected", isSelected);
    button.setAttribute("aria-expanded", String(isSelected));
    legs.hidden = !isSelected;

    button.addEventListener("click", function () {
      state.selected = index;
      renderResults({ keepFocus: index });
    });

    list.appendChild(node);
  });
  return list;
}

function renderResults(options) {
  const result = state.result;
  if (!result) return renderEmptyState();
  resultsBody.replaceChildren();

  const summary = summaryFor(result);
  const head = el("div", "results-summary");
  head.append(el("h3", "results-heading", summary.heading), el("p", "results-text", summary.text));
  resultsBody.appendChild(head);

  let shown = result.journeys;
  if (result.status === "late" && result.late) shown = [result.late];

  resetLegend();
  if (shown.length) {
    if (state.selected >= shown.length) state.selected = 0;
    resultsBody.appendChild(renderJourneyList(shown, result.query.mode));
    ShuttleMap.showJourney(shown[state.selected]);
  } else {
    ShuttleMap.clear();
  }

  resultsBody.appendChild(el("p", "walk-note", walkText(result)));
  const pause = pauseText(result.query);
  if (pause) resultsBody.appendChild(el("p", "walk-note", pause));

  if (result.query.day !== "weekend") {
    const save = el("button", "button button-quiet save-search", "Save this trip");
    save.type = "button";
    save.addEventListener("click", function () {
      const q = result.query;
      Trips.startCreate({
        from: q.from, to: q.to, days: [q.dayCode], mode: q.mode, time: toInputTime(q.time),
        early: q.mode === "arrive" ? q.early : Number(earlyInput.value) || 5, allowChanges: q.transfer
      });
    });
    resultsBody.appendChild(save);
  }

  if (options && options.keepFocus !== undefined) {
    const buttons = resultsBody.querySelectorAll(".journey-select");
    if (buttons[options.keepFocus]) buttons[options.keepFocus].focus();
  }
}

function setupPlanner() {
  [fromSelect, toSelect, $("#board-stop")].forEach(fillStopSelect);
  buildDayOptions();
  timeInput.value = defaultTime();
  timeInput.min = CONFIG.serviceStart;
  timeInput.max = CONFIG.serviceEnd;
  syncModeFields();

  const homeStop = Preference.getHomeStop();
  if (homeStop && STOPS.some(function (s) { return s.id === homeStop; })) {
    fromSelect.value = homeStop;
  }
  fromSelect.addEventListener("change", function () {
    if (fromSelect.value) Preference.setHomeStop(fromSelect.value);
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (runSearch()) revealResults();
  });

  [fromSelect, toSelect, timeInput, earlyInput].forEach(function (input) {
    input.addEventListener("input", validateCustom);
    input.addEventListener("change", validateCustom);
  });

  modeSelect.addEventListener("change", syncModeFields);
  earlyInput.addEventListener("input", syncOptionsSummary);
  transferInput.addEventListener("change", syncOptionsSummary);

  $("#swap").addEventListener("click", function () {
    const from = fromSelect.value;
    fromSelect.value = toSelect.value;
    toSelect.value = from;
    validateCustom();
    if (state.result && fromSelect.value && toSelect.value) runSearch();
  });

  // Changing the day or "Allow changes" refreshes visible results.
  form.addEventListener("change", function (event) {
    const live = event.target.name === "day" || event.target === transferInput;
    if (live && state.result) runSearch();
  });

  renderEmptyState();
}

/* ================================================================
   2. Departures board
   ================================================================ */

const boardStop = $("#board-stop");
const boardTime = $("#board-time");
const board = $("#board");

function boardMinutes() {
  if (state.boardLive) return nowMinutes();
  const value = toMinutes(boardTime.value);
  return isNaN(value) ? nowMinutes() : value;
}

function renderBoard() {
  const date = new Date();
  const day = dayKeyFor(date);
  const now = boardMinutes();
  if (state.boardLive) boardTime.value = toInputTime(now);
  $("#board-now").setAttribute("aria-pressed", String(state.boardLive));

  const list = nextDepartures(boardStop.value, day, now, 6);
  board.replaceChildren();

  const caption = el("p", state.boardLive ? "board-caption is-live" : "board-caption",
    state.boardLive ? "Live" : "From " + formatTime(now));
  board.appendChild(caption);

  if (!list.length) {
    const next = nextServiceDay(date);
    const first = firstDeparture(boardStop.value, next.key);
    const empty = el("div", "board-empty");
    empty.append(
      el("p", "board-empty-title", day === "weekend" ? "No shuttles at the weekend." : "No more shuttles today."),
      el("p", "", first !== null ? "First shuttle " + next.words + ": " + formatTime(first) + "." : "")
    );
    board.appendChild(empty);
    return;
  }

  const ol = el("ol", "board-list");
  list.forEach(function (dep) {
    const row = el("li", "board-row");
    row.style.setProperty("--route", dep.route.color);

    const where = el("div", "board-where");
    const badges = el("p", "board-badges");
    badges.appendChild(routeBadge(dep.route));
    if (dep.busy) badges.appendChild(el("span", "tag tag-busy", "Busy"));
    where.append(el("p", "board-heading", dep.direction.short), badges);

    const wait = dep.at - now;
    const when = el("p", "board-when");
    const big = el("span", "board-count");
    if (wait <= 0) {
      big.textContent = "Now";
    } else if (wait < 60) {
      big.append(document.createTextNode(String(wait)), el("small", "", " min"));
    } else {
      big.textContent = formatTime(dep.at).replace(/ (am|pm)$/, "");
      big.appendChild(el("small", "", " " + formatTime(dep.at).slice(-2)));
    }
    when.append(big, el("time", "board-clock", wait < 60 ? formatTime(dep.at) : "in " + formatDuration(wait)));

    row.append(where, when);
    ol.appendChild(row);
  });
  board.appendChild(ol);
}

function setupBoard() {
  boardStop.value = "seecs";
  boardStop.addEventListener("change", renderBoard);

  boardTime.addEventListener("change", function () {
    if (!boardTime.value) {
      state.boardLive = true;
    } else {
      state.boardLive = false;
    }
    renderBoard();
  });

  $("#board-now").addEventListener("click", function () {
    state.boardLive = true;
    renderBoard();
  });

  // Keep the board on the planner's start stop.
  fromSelect.addEventListener("change", function () {
    if (fromSelect.value) {
      boardStop.value = fromSelect.value;
      renderBoard();
    }
  });

  renderBoard();
  setInterval(function () {
    if (state.boardLive) renderBoard();
  }, 30000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && state.boardLive) renderBoard();
  });
}

/* ================================================================
   3. Routes list with stop search and route filter
   ================================================================ */

const searchInput = $("#stop-search");
const routeList = $("#route-list");
const routeStatus = $("#route-status");

function buildRouteFilter() {
  const row = $("#route-filter");
  const options = [{ id: "all", name: "All routes" }].concat(ROUTES);
  options.forEach(function (option) {
    const chip = el("button", "chip");
    chip.type = "button";
    chip.dataset.route = option.id;
    chip.setAttribute("aria-pressed", String(option.id === state.routeFilter));
    if (option.color) chip.appendChild(routeSwatch(option));
    chip.appendChild(document.createTextNode(option.name));
    chip.addEventListener("click", function () {
      state.routeFilter = option.id;
      row.querySelectorAll(".chip").forEach(function (c) {
        c.setAttribute("aria-pressed", String(c.dataset.route === option.id));
      });
      renderRoutes();
    });
    row.appendChild(chip);
  });
}

function timetableBlock(route, day) {
  const block = el("div", "timetable");
  const first = route.stops[0][0];
  const last = route.stops[route.stops.length - 1][0];
  const times = departuresFor(route, day);
  const ends = route.loop ? [first] : [first, last];

  ends.forEach(function (endId) {
    const column = el("div", "timetable-column");
    column.appendChild(el("h4", "", (route.loop
      ? "From " + stopName(endId) + ", both ways"
      : "From " + stopName(endId)) + " (" + (day === "friday" ? "Fri" : "Mon–Thu") + ")"));
    const ul = el("ul", "time-grid");
    times.forEach(function (t) {
      const li = el("li");
      li.appendChild(el("time", "", formatTime(t)));
      ul.appendChild(li);
    });
    column.appendChild(ul);
    block.appendChild(column);
  });
  return block;
}

function renderRoutes() {
  const query = searchInput.value.trim().toLowerCase();
  const today = todayKey();
  const tableDay = today === "weekend" ? "weekday" : today;

  const matches = function (stopId) {
    return query !== "" && stopName(stopId).toLowerCase().includes(query);
  };

  const visible = ROUTES.filter(function (route) {
    const passFilter = state.routeFilter === "all" || state.routeFilter === route.id;
    const passSearch = query === "" || route.stops.some(function (s) { return matches(s[0]); });
    return passFilter && passSearch;
  });

  routeList.replaceChildren();

  if (!visible.length) {
    routeStatus.textContent = query
      ? "No stop called “" + searchInput.value.trim() + "”. Try SEECS or Razi."
      : "No routes to show.";
    return;
  }

  if (query) {
    const stopCount = STOPS.filter(function (s) { return s.name.toLowerCase().includes(query); }).length;
    routeStatus.textContent = visible.length + (visible.length === 1 ? " route serves " : " routes serve ") +
      (stopCount === 1 ? "this stop." : "these " + stopCount + " stops.");
  } else {
    routeStatus.textContent = "";
  }

  visible.forEach(function (route) {
    const item = el("li", "route-item");
    item.style.setProperty("--route", route.color);

    const head = el("div", "route-head");
    const title = el("h3", "route-name", route.name);
    const ends = el("p", "route-ends", route.loop
      ? "Loop, both ways"
      : stopName(route.stops[0][0]) + " to " + stopName(route.stops[route.stops.length - 1][0]));
    const freq = el("p", "route-freq", frequencyText(route, tableDay));
    head.append(title, ends, freq);

    const strip = el("ol", "stop-strip");
    route.stops.forEach(function (s) {
      const li = el("li", "strip-stop");
      const name = matches(s[0]) ? el("mark", "", stopName(s[0])) : el("span", "", stopName(s[0]));
      li.appendChild(name);
      li.appendChild(el("span", "strip-minutes", s[1] === 0 ? "Start" : "+" + s[1] + " min"));

      const others = routesAtStop(s[0]).filter(function (r) { return r !== route; });
      if (others.length) {
        const change = el("span", "strip-change");
        others.forEach(function (r) { change.appendChild(routeSwatch(r)); });
        change.appendChild(el("span", "visually-hidden",
          "Change for " + others.map(function (r) { return r.name; }).join(" and ")));
        li.appendChild(change);
      }
      strip.appendChild(li);
    });
    if (route.loop) {
      const back = el("li", "strip-stop");
      back.append(el("span", "", stopName(route.stops[0][0])),
        el("span", "strip-minutes", "+" + route.lapMinutes + " min, lap complete"));
      strip.appendChild(back);
    }

    // Folded unless searching.
    const stops = el("details", "route-details");
    stops.open = query !== "";
    stops.append(el("summary", "", route.stops.length + " stops"), strip);

    const table = el("details", "route-details");
    table.append(el("summary", "", "Timetable"), timetableBlock(route, tableDay));

    item.append(head, stops, table);
    routeList.appendChild(item);
  });
}

function setupRoutes() {
  routeList.style.setProperty("--routes", ROUTES.length);
  const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  const count = words[ROUTES.length] || String(ROUTES.length);
  $("#route-count").textContent = count.charAt(0).toUpperCase() + count.slice(1) + " routes, " +
    STOPS.length + " stops, " + ROUTES[0].seats + "-seat shuttles.";
  buildRouteFilter();
  searchInput.addEventListener("input", renderRoutes);
  renderRoutes();
}

/* ================================================================
   4. Map legend and site navigation
   ================================================================ */

function resetLegend() {
  state.legendRoute = null;
  document.querySelectorAll(".legend-button").forEach(function (b) {
    b.setAttribute("aria-pressed", "false");
  });
}

function setupMap() {
  ShuttleMap.draw($("#map"));
  const legend = $("#map-legend");
  const list = el("ul", "legend-list");

  ROUTES.forEach(function (route) {
    const item = el("li");
    const button = el("button", "legend-button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.append(routeSwatch(route), document.createTextNode(route.name));
    button.addEventListener("click", function () {
      const turningOn = state.legendRoute !== route.id;
      state.legendRoute = turningOn ? route.id : null;
      legend.querySelectorAll(".legend-button").forEach(function (b) {
        b.setAttribute("aria-pressed", "false");
      });
      if (turningOn) {
        button.setAttribute("aria-pressed", "true");
        ShuttleMap.showRoutes([route.id]);
      } else if (state.result) {
        renderResults();
      } else {
        ShuttleMap.clear();
      }
    });
    item.appendChild(button);
    list.appendChild(item);
  });
  legend.appendChild(list);
}

let navReady = false;

function setupNav() {
  if (navReady) return;
  navReady = true;
  const button = $(".menu-button");
  const nav = $("#site-nav");

  function setOpen(open) {
    button.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  }

  button.addEventListener("click", function () {
    setOpen(button.getAttribute("aria-expanded") !== "true");
  });
  nav.addEventListener("click", function (event) {
    if (event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      button.focus();
    }
  });
}

/* ---------- start ---------- */

// Loading and error states for the timetable.
function showNetworkState(kind, message) {
  const holder = $("#network-status");
  holder.hidden = false;
  holder.replaceChildren();
  const box = el("div", kind === "error" ? "status-panel status-error" : "status-panel");
  box.setAttribute("role", kind === "error" ? "alert" : "status");
  if (kind === "loading") box.appendChild(el("span", "spinner"));
  box.appendChild(el("p", "status-title", kind === "loading" ? "Loading the timetable…" : "Could not load the timetable."));
  if (message) box.appendChild(el("p", "status-text", message));
  if (kind === "error") {
    const retry = el("button", "button button-quiet", "Try again");
    retry.type = "button";
    retry.addEventListener("click", start);
    box.appendChild(retry);
  }
  holder.appendChild(box);
}

let started = false;

async function start() {
  setupNav();
  form.setAttribute("aria-busy", "true");
  form.querySelector('button[type="submit"]').disabled = true;
  showNetworkState("loading");
  try {
    await loadNetwork();
  } catch (error) {
    showNetworkState("error", error.message);
    return;
  }
  $("#network-status").hidden = true;
  $("#network-status").replaceChildren();
  form.removeAttribute("aria-busy");
  form.querySelector('button[type="submit"]').disabled = false;
  if (!started) {
    started = true;
    setupMap();
    setupPlanner();
    setupBoard();
    setupRoutes();
  }
  Trips.setup();
}

start();
