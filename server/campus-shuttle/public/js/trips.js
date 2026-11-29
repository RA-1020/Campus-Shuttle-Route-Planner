/*
 * My trips: sign-in and saved trips (create, read, update, delete) via fetch.
 * Server text is always set with textContent, never innerHTML.
 */

const Trips = (function () {
  const TRIP_FIELDS = { label: "trip-label", from: "trip-from", to: "trip-to", days: "trip-days",
    mode: "trip-mode", time: "trip-time", early: "trip-early", allowChanges: "trip-changes" };
  const ACCOUNT_FIELDS = { name: "auth-name", email: "auth-email", password: "auth-password" };

  const t = {
    user: null,
    trips: [],
    editingId: null,     // id of the trip being edited, or null when creating
    pending: null,       // trip waiting to be saved once the student signs in
    authMode: "login",   // "login" or "register"
    ready: false
  };

  const $ = function (selector) { return document.querySelector(selector); };
  const body = function () { return $("#trips-body"); };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stopName(id) {
    const stop = STOPS.find(function (s) { return s.id === id; });
    return stop ? stop.name : "Unknown stop";
  }

  /* ---------- messages ---------- */

  let toastTimer = null;

  function toast(message) {
    const box = $("#toast");
    box.textContent = message;
    box.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("is-visible"); }, 3200);
  }

  function setStatus(kind, title, text, retry) {
    const panel = el("div", kind === "error" ? "status-panel status-error" : "status-panel");
    panel.setAttribute("role", kind === "error" ? "alert" : "status");
    if (kind === "loading") panel.appendChild(el("span", "spinner"));
    panel.appendChild(el("p", "status-title", title));
    if (text) panel.appendChild(el("p", "status-text", text));
    if (retry) {
      const button = el("button", "button button-quiet", "Try again");
      button.type = "button";
      button.addEventListener("click", retry);
      panel.appendChild(button);
    }
    body().replaceChildren(panel);
  }

  function clearFieldErrors(formEl) {
    formEl.querySelectorAll("[aria-invalid]").forEach(function (input) { input.removeAttribute("aria-invalid"); });
    formEl.querySelectorAll(".field-error").forEach(function (p) { p.textContent = ""; });
    const summary = formEl.querySelector(".form-error");
    if (summary) summary.textContent = "";
  }

  // Show each server error under its field.
  function showFieldErrors(formEl, fields, map) {
    let first = null;
    Object.keys(fields).forEach(function (key) {
      const input = document.getElementById(map[key]);
      if (!input) return;
      input.setAttribute("aria-invalid", "true");
      const message = document.getElementById(map[key] + "-error");
      if (message) message.textContent = fields[key];
      if (!first) first = input;
    });
    if (first) first.focus();
  }

  function showFormError(formEl, message) {
    formEl.querySelector(".form-error").textContent = message;
  }

  function setBusy(button, busy, busyText) {
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = busyText;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.disabled = false;
    }
  }

  // Session expired or CSRF failure. Returns true if handled.
  function handleCommonError(error, formEl) {
    if (error.status === 401 && t.user) {
      t.user = null;
      render();
      toast("Your session ended. Sign in again.");
      return true;
    }
    if (error.status === 403 && formEl) {
      showFormError(formEl, error.message);
      return true;
    }
    return false;
  }

  /* ---------- account ---------- */

  function renderAccount() {
    const signedIn = Boolean(t.user);
    $("#auth-form").hidden = signedIn;
    $("#trip-form").hidden = !signedIn;
    $("#account-bar").hidden = !signedIn;
    if (signedIn) $("#account-name").textContent = t.user.name;

    const registering = t.authMode === "register";
    $("#auth-title").textContent = registering ? "Create an account" : "Sign in";
    $("#auth-name-field").hidden = !registering;
    $("#auth-name").required = registering;
    $("#auth-name").disabled = !registering;
    $("#auth-password").autocomplete = registering ? "new-password" : "current-password";
    $("#auth-password").minLength = registering ? 8 : 0;
    $("#auth-submit").textContent = registering ? "Create account" : "Sign in";
    $("#auth-switch-text").textContent = registering ? "Already have an account?" : "New here?";
    $("#auth-switch").textContent = registering ? "Sign in" : "Create an account";
  }

  async function submitAuth(event) {
    event.preventDefault();
    const formEl = $("#auth-form");
    clearFieldErrors(formEl);
    if (!formEl.checkValidity()) {
      formEl.reportValidity();
      return;
    }

    const payload = { action: t.authMode, email: $("#auth-email").value, password: $("#auth-password").value };
    if (t.authMode === "register") payload.name = $("#auth-name").value;

    const button = $("#auth-submit");
    setBusy(button, true, t.authMode === "register" ? "Creating account…" : "Signing in…");
    try {
      const data = await Api.post("api/session.php", payload);
      t.user = data.user;
      formEl.reset();
      toast(t.authMode === "register" ? "Account created. You’re signed in." : "Signed in as " + data.user.name + ".");
      render();
      await loadTrips();
      if (t.pending) {
        startCreate(t.pending);
        t.pending = null;
      }
    } catch (error) {
      if (error.status === 422 || error.status === 409) {
        showFormError(formEl, error.message);
        showFieldErrors(formEl, error.fields, ACCOUNT_FIELDS);
      } else {
        showFormError(formEl, error.message);
      }
    } finally {
      setBusy(button, false);
    }
  }

  async function signOut() {
    const button = $("#sign-out");
    setBusy(button, true, "Signing out…");
    try {
      await Api.post("api/session.php", { action: "logout" });
      t.user = null;
      t.trips = [];
      cancelEdit();
      render();
      toast("Signed out.");
    } catch (error) {
      toast(error.message);
    } finally {
      setBusy(button, false);
    }
  }

  /* ---------- list ---------- */

  async function loadTrips() {
    if (!t.user) return render();
    setStatus("loading", "Loading your trips…");
    try {
      const data = await Api.get("api/trips.php");
      t.trips = data.trips;
      renderList();
    } catch (error) {
      if (handleCommonError(error)) return;
      setStatus("error", "Could not load your trips.", error.message, loadTrips);
    }
  }

  // "Mon, Wed", "Mon–Thu" or "Every weekday"
  function daysText(days) {
    const codes = WEEK.map(function (d) { return d.code; }).filter(function (c) { return days.indexOf(c) !== -1; });
    if (codes.length === 5) return "Every weekday";
    if (codes.join() === "mon,tue,wed,thu") return "Mon–Thu";
    return codes.map(function (c) { return weekDay(c).short; }).join(", ");
  }

  // Today if it is one of the trip's days, otherwise its next day.
  function nextTripDay(days) {
    const today = dayCodeFor(new Date());
    const start = today ? WEEK.findIndex(function (d) { return d.code === today; }) : 0;
    for (let i = 0; i < 5; i++) {
      const day = WEEK[(start + i) % 5];
      if (days.indexOf(day.code) !== -1) {
        let when = day.short;
        if (today && i === 0) when = "Today";
        else if (today && i === 1 && start + 1 < 5) when = "Tomorrow";
        return { code: day.code, when: when };
      }
    }
    return { code: "mon", when: "Mon" };
  }

  // The planner's answer for the trip's next day.
  function nextCart(trip) {
    const next = nextTripDay(trip.days);
    const day = serviceKeyFor(next.code);
    const result = planTrip({
      from: trip.from, to: trip.to, day: day, mode: trip.mode,
      time: toMinutes(trip.time), early: trip.mode === "arrive" ? trip.early : 0,
      transfer: trip.allowChanges
    });
    const best = result.journeys[0];
    if (result.status === "ok") {
      const crowd = journeyCrowding(best, day);
      return { when: next.when, code: next.code, time: formatTime(best.board), note: "arrives " + formatTime(best.arrive),
        legs: best.legs, tag: crowd === "full" ? "Likely full" : crowd === "busy" ? "Busy" : "" };
    }
    return { when: next.when, code: next.code, time: "Walk", note: "about " + result.walk + " min", legs: [], tag: "" };
  }

  function renderList() {
    if (!t.user) return;
    if (t.trips.length === 0) {
      const empty = el("div", "trips-empty");
      empty.append(
        el("p", "status-title", "No saved trips yet."),
        el("p", "status-text", "Add one with the form, or press “Save this trip” after planning.")
      );
      body().replaceChildren(empty);
      return;
    }

    const list = el("ul", "trip-list");
    t.trips.forEach(function (trip) {
      const item = el("li", "trip-card");
      if (trip.id === t.editingId) item.classList.add("is-editing");
      const next = nextCart(trip);

      const main = el("div", "trip-main");
      main.append(
        el("h3", "trip-name", trip.label),
        el("p", "trip-route", stopName(trip.from) + " → " + stopName(trip.to)),
        el("p", "trip-when", daysText(trip.days) + ", " + (trip.mode === "arrive" ? "arrive by " : "leave after ") +
          formatTime(toMinutes(trip.time)))
      );
      if (next.legs.length) {
        const badges = el("p", "trip-badges");
        next.legs.forEach(function (leg, i) {
          if (i > 0) badges.appendChild(el("span", "route-sep", "›")).setAttribute("aria-hidden", "true");
          badges.appendChild(routeBadge(leg.route));
        });
        main.appendChild(badges);
      }

      const catchBox = el("div", "trip-catch");
      catchBox.append(el("span", "trip-catch-when", next.when), el("span", "trip-catch-time", next.time), el("span", "trip-catch-note", next.note));
      if (next.tag) catchBox.appendChild(el("span", "tag tag-busy", next.tag));

      const actions = el("div", "trip-actions");
      renderActions(actions, trip, next.code);
      item.append(main, catchBox, actions);
      list.appendChild(item);
    });
    body().replaceChildren(list);
  }

  function actionButton(text, className, handler, label) {
    const button = el("button", "trip-action " + (className || ""), text);
    button.type = "button";
    if (label) button.setAttribute("aria-label", label);
    button.addEventListener("click", handler);
    return button;
  }

  function renderActions(actions, trip, dayCode) {
    actions.replaceChildren(
      actionButton("Plan", "trip-action-primary", function () {
        planTripFrom(Object.assign({}, trip, { dayCode: dayCode }));
      }, "Plan " + trip.label),
      actionButton("Edit", "", function () { startEdit(trip); }, "Edit " + trip.label),
      actionButton("Delete", "trip-action-danger", function () { confirmDelete(actions, trip); }, "Delete " + trip.label)
    );
  }

  // Inline confirmation instead of a browser pop-up.
  function confirmDelete(actions, trip) {
    const question = el("span", "trip-confirm", "Delete this trip?");
    const yes = actionButton("Delete", "trip-action-danger", function () { deleteTrip(trip, yes); });
    const no = actionButton("Keep", "", function () { renderActions(actions, trip, nextTripDay(trip.days).code); });
    actions.replaceChildren(question, yes, no);
    no.focus();
  }

  async function deleteTrip(trip, button) {
    setBusy(button, true, "Deleting…");
    try {
      await Api.delete("api/trips.php?id=" + encodeURIComponent(trip.id));
      t.trips = t.trips.filter(function (x) { return x.id !== trip.id; });
      if (t.editingId === trip.id) cancelEdit();
      renderList();
      toast("Trip deleted.");
    } catch (error) {
      if (handleCommonError(error)) return;
      setBusy(button, false);
      toast(error.message);
      if (error.status === 404) loadTrips();
    }
  }

  /* ---------- create and edit ---------- */

  function fillTripForm(trip) {
    $("#trip-label").value = trip.label || "";
    $("#trip-from").value = trip.from || "";
    $("#trip-to").value = trip.to || "";
    const days = trip.days || [dayCodeFor(new Date()) || "mon"];
    document.querySelectorAll('#trip-days input').forEach(function (box) {
      box.checked = days.indexOf(box.value) !== -1;
    });
    $("#trip-mode").value = trip.mode || "arrive";
    $("#trip-time").value = trip.time || "08:00";
    $("#trip-early").value = trip.early !== undefined ? trip.early : 5;
    $("#trip-changes").checked = trip.allowChanges !== false;
    syncTripMode();
  }

  function syncTripMode() {
    const arriving = $("#trip-mode").value === "arrive";
    $("#trip-early-field").hidden = !arriving;
    $("#trip-options-value").textContent = (arriving ? (Number($("#trip-early").value) || 0) + " min early, " : "") +
      ($("#trip-changes").checked ? "changes on" : "direct only");
  }

  function checkedDays() {
    return Array.from(document.querySelectorAll('#trip-days input:checked')).map(function (box) { return box.value; });
  }

  function showForm(editing) {
    $("#trip-form-title").textContent = editing ? "Edit trip" : "New trip";
    $("#trip-submit").textContent = editing ? "Save changes" : "Save trip";
    $("#trip-cancel").hidden = !editing;
  }

  function scrollToTrips() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#trips").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }

  // Also used by the planner's "Save this trip" button.
  function startCreate(prefill) {
    if (!t.user) {
      t.pending = prefill;
      t.authMode = "login";
      renderAccount();
      scrollToTrips();
      showFormError($("#auth-form"), "Sign in or create an account to save this trip.");
      $("#auth-email").focus({ preventScroll: true });
      return;
    }
    t.editingId = null;
    clearFieldErrors($("#trip-form"));
    fillTripForm(prefill || {});
    showForm(false);
    renderList();
    scrollToTrips();
    $("#trip-label").focus({ preventScroll: true });
  }

  function startEdit(trip) {
    t.editingId = trip.id;
    clearFieldErrors($("#trip-form"));
    fillTripForm(trip);
    showForm(true);
    renderList();
    $("#trip-form").scrollIntoView({ block: "nearest" });
    $("#trip-label").focus({ preventScroll: true });
  }

  function cancelEdit() {
    t.editingId = null;
    $("#trip-form").reset();
    clearFieldErrors($("#trip-form"));
    fillTripForm({});
    showForm(false);
  }

  function readTripForm() {
    return {
      label: $("#trip-label").value,
      from: $("#trip-from").value,
      to: $("#trip-to").value,
      days: checkedDays(),
      mode: $("#trip-mode").value,
      time: $("#trip-time").value,
      early: Number($("#trip-early").value),
      allowChanges: $("#trip-changes").checked
    };
  }

  async function submitTrip(event) {
    event.preventDefault();
    const formEl = $("#trip-form");
    clearFieldErrors(formEl);

    const to = $("#trip-to");
    to.setCustomValidity(to.value && to.value === $("#trip-from").value ? "Choose a destination different from where you start." : "");
    if (!formEl.checkValidity()) {
      revealInvalid(formEl);
      formEl.reportValidity();
      return;
    }
    if (checkedDays().length === 0) {
      $("#trip-days-error").textContent = "Pick at least one day.";
      $("#trip-days input").focus();
      return;
    }

    const editing = t.editingId !== null;
    const button = $("#trip-submit");
    setBusy(button, true, "Saving…");
    try {
      const data = editing
        ? await Api.put("api/trips.php?id=" + encodeURIComponent(t.editingId), readTripForm())
        : await Api.post("api/trips.php", readTripForm());
      if (editing) {
        t.trips = t.trips.map(function (x) { return x.id === data.trip.id ? data.trip : x; });
      } else {
        t.trips.push(data.trip);
      }
      t.trips.sort(function (a, b) { return a.time.localeCompare(b.time) || a.id - b.id; });
      setBusy(button, false);
      cancelEdit();
      renderList();
      toast(editing ? "Trip updated." : "Trip saved.");
    } catch (error) {
      setBusy(button, false);
      if (handleCommonError(error, formEl)) return;
      showFormError(formEl, error.message);
      if (error.status === 422) showFieldErrors(formEl, error.fields, TRIP_FIELDS);
      if (error.status === 404) {
        cancelEdit();
        loadTrips();
      }
    }
  }

  /* ---------- setup ---------- */

  function render() {
    renderAccount();
    if (!t.user) {
      const box = el("div", "trips-empty");
      box.append(
        el("p", "status-title", "Sign in to see your trips."),
        el("p", "status-text", "Save the trips you make every week.")
      );
      body().replaceChildren(box);
    }
  }

  async function setup() {
    if (!t.ready) {
      t.ready = true;
      fillStopSelect($("#trip-from"));
      fillStopSelect($("#trip-to"));
      buildDayPicker($("#trip-days"), "checkbox", "days", "trip-day-");
      $("#trip-time").min = CONFIG.serviceStart;
      $("#trip-time").max = CONFIG.serviceEnd;
      fillTripForm({});

      $("#auth-form").addEventListener("submit", submitAuth);
      $("#auth-switch").addEventListener("click", function () {
        t.authMode = t.authMode === "login" ? "register" : "login";
        clearFieldErrors($("#auth-form"));
        renderAccount();
        $(t.authMode === "register" ? "#auth-name" : "#auth-email").focus();
      });
      $("#sign-out").addEventListener("click", signOut);
      $("#trip-form").addEventListener("submit", submitTrip);
      $("#trip-cancel").addEventListener("click", function () { cancelEdit(); renderList(); });
      $("#trip-mode").addEventListener("change", syncTripMode);
      $("#trip-early").addEventListener("input", syncTripMode);
      $("#trip-changes").addEventListener("change", syncTripMode);
      $("#trip-days").addEventListener("change", function () { $("#trip-days-error").textContent = ""; });
      $("#trip-form").addEventListener("input", function (event) {
        event.target.removeAttribute("aria-invalid");
        const message = document.getElementById(event.target.id + "-error");
        if (message) message.textContent = "";
      });
      $("#new-trip").addEventListener("click", function () { startCreate({}); });
    }

    setStatus("loading", "Checking your account…");
    try {
      const data = await Api.get("api/session.php");
      t.user = data.user;
      render();
      if (t.user) await loadTrips();
    } catch (error) {
      setStatus("error", "Could not reach your account.", error.message, setup);
    }
  }

  return { setup: setup, startCreate: startCreate };
})();
