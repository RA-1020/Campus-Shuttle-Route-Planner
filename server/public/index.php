<?php
// Page shell: session, CSRF token and security headers. Data loads via fetch().

declare(strict_types=1);

require dirname(__DIR__) . '/src/bootstrap.php';

start_session();
$token = csrf_token();
try {
    $user = current_user();
} catch (Throwable $error) {
    error_log('[campus-shuttle] ' . $error);
    $user = null; // the page still loads; the API calls show the error state
}

header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="description" content="Plan a shuttle trip across NUST H-12: find the shuttle that gets you to class on time.">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
  <meta name="csrf-token" content="<?= e($token) ?>">
  <title>Campus Shuttle — NUST shuttle route planner</title>
  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="css/styles.css">
</head>
<body>
  <a class="skip-link" href="#plan-form">Skip to the trip planner</a>

  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="#top" aria-label="Campus Shuttle home">
        <svg class="brand-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 18 L10 12 L20 12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="4" cy="18" r="2.6" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
          <circle cx="20" cy="12" r="2.6" fill="var(--bg)" stroke="currentColor" stroke-width="2"/>
        </svg>
        <span>Campus Shuttle</span>
      </a>

      <button class="menu-button" type="button" aria-expanded="false" aria-controls="site-nav">
        <span class="visually-hidden">Menu</span>
        <span class="menu-icon" aria-hidden="true"></span>
      </button>

      <nav id="site-nav" class="site-nav" aria-label="Main">
        <ul>
          <li><a href="#plan">Plan</a></li>
          <li><a href="#trips">My trips</a></li>
          <li><a href="#departures">Departures</a></li>
          <li><a href="#routes">Routes</a></li>
        </ul>
      </nav>
    </div>
  </header>

  <main id="top">
    <!-- 1. Trip planner -->
    <section id="plan" class="section plan" aria-labelledby="plan-title">
      <div class="container">
        <div class="intro">
          <h1 id="plan-title">Get to class on time.</h1>
          <p class="lede">Shuttle times across NUST H‑12.</p>
        </div>

        <div class="plan-grid">
          <form id="plan-form" class="panel plan-form">
            <fieldset class="trip-fields">
              <legend class="visually-hidden">Trip</legend>
              <div class="field">
                <label for="from">From</label>
                <select id="from" name="from" required>
                  <option value="">Choose a stop</option>
                </select>
              </div>
              <button class="swap-button" type="button" id="swap" aria-label="Swap start and destination">
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M6 3v13M6 16l-3-3M6 16l3-3M14 17V4M14 4l-3 3M14 4l3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <div class="field">
                <label for="to">To</label>
                <select id="to" name="to" required>
                  <option value="">Choose a stop</option>
                </select>
                <p class="field-error" id="to-error" aria-live="polite"></p>
              </div>
            </fieldset>

            <fieldset class="day-field">
              <legend>Day</legend>
              <div class="day-picker" id="day-options"></div>
              <p class="day-note" id="day-note" hidden></p>
            </fieldset>

            <fieldset class="when-fields">
              <legend class="visually-hidden">Time</legend>
              <div class="field">
                <label for="mode">I want to</label>
                <select id="mode" name="mode">
                  <option value="arrive">Arrive by</option>
                  <option value="depart">Leave after</option>
                </select>
              </div>
              <div class="field">
                <label for="time">Time</label>
                <input id="time" name="time" type="time" required min="06:00" max="23:00" step="60">
                <p class="field-error" id="time-error" aria-live="polite"></p>
              </div>
            </fieldset>

            <details class="more-options" id="more-options">
              <summary><span>Options</span><span class="options-value" id="options-value"></span></summary>
              <div class="options-row">
                <div class="field field-inline" id="early-field">
                  <label for="early">Minutes early</label>
                  <input id="early" name="early" type="number" inputmode="numeric" min="0" max="30" step="1" value="5" required>
                </div>
                <label class="toggle" for="transfer">
                  <input id="transfer" name="transfer" type="checkbox" role="switch" checked>
                  <span class="toggle-track" aria-hidden="true"></span>
                  <span>Allow changes</span>
                </label>
              </div>
            </details>

            <button class="button button-primary" type="submit">Find shuttles</button>
            <p class="form-hint">Mon–Fri, 7:30 am to 5 pm. Jummah break on Fridays.</p>
          </form>

          <section class="results" id="results" aria-labelledby="results-title" aria-live="polite">
            <h2 id="results-title" class="visually-hidden">Results</h2>
            <div id="results-body"></div>
          </section>

          <figure class="map-panel panel" id="map-panel">
            <div class="network-status" id="network-status" aria-live="polite"></div>
            <div class="map-scroll" tabindex="0" aria-label="Shuttle map, scroll sideways to see all of it">
              <svg id="map" class="map" viewBox="0 0 1000 820" role="img" aria-labelledby="map-title map-desc">
                <title id="map-title">Campus shuttle map</title>
                <desc id="map-desc">Map of NUST H-12 showing the shuttle routes along the real roads and the stops they serve.</desc>
              </svg>
            </div>
            <figcaption class="map-legend" id="map-legend"></figcaption>
          </figure>
        </div>
      </div>
    </section>

    <!-- 2. My trips -->
    <section id="trips" class="section trips" aria-labelledby="trips-title">
      <div class="container">
        <header class="section-head">
          <h2 id="trips-title">My trips</h2>
          <p>Your regular trips, one tap away.</p>
        </header>

        <div class="trips-layout">
          <div class="trips-side">
            <form id="auth-form" class="panel side-form"<?= $user ? ' hidden' : '' ?>>
              <h3 id="auth-title" class="side-title">Sign in</h3>
              <p class="form-error" role="alert"></p>
              <div class="field" id="auth-name-field" hidden>
                <label for="auth-name">Name</label>
                <input id="auth-name" name="name" type="text" autocomplete="name" maxlength="40" disabled aria-describedby="auth-name-error">
                <p class="field-error" id="auth-name-error"></p>
              </div>
              <div class="field">
                <label for="auth-email">Email</label>
                <input id="auth-email" name="email" type="email" autocomplete="email" maxlength="120" required aria-describedby="auth-email-error">
                <p class="field-error" id="auth-email-error"></p>
              </div>
              <div class="field">
                <label for="auth-password">Password</label>
                <input id="auth-password" name="password" type="password" autocomplete="current-password" maxlength="72" required aria-describedby="auth-password-error">
                <p class="field-error" id="auth-password-error"></p>
              </div>
              <button class="button button-primary" id="auth-submit" type="submit">Sign in</button>
              <p class="auth-switch"><span id="auth-switch-text">New here?</span> <button type="button" class="link-button" id="auth-switch">Create an account</button></p>
            </form>

            <form id="trip-form" class="panel side-form"<?= $user ? '' : ' hidden' ?>>
              <h3 id="trip-form-title" class="side-title">New trip</h3>
              <p class="form-error" role="alert"></p>
              <div class="field">
                <label for="trip-label">Name</label>
                <input id="trip-label" name="label" type="text" maxlength="60" required placeholder="Monday lab" aria-describedby="trip-label-error">
                <p class="field-error" id="trip-label-error"></p>
              </div>
              <div class="field">
                <label for="trip-from">From</label>
                <select id="trip-from" name="from" required aria-describedby="trip-from-error">
                  <option value="">Choose a stop</option>
                </select>
                <p class="field-error" id="trip-from-error"></p>
              </div>
              <div class="field">
                <label for="trip-to">To</label>
                <select id="trip-to" name="to" required aria-describedby="trip-to-error">
                  <option value="">Choose a stop</option>
                </select>
                <p class="field-error" id="trip-to-error"></p>
              </div>
              <fieldset class="day-field" aria-describedby="trip-days-error">
                <legend>Days</legend>
                <div class="day-picker" id="trip-days"></div>
                <p class="field-error" id="trip-days-error"></p>
              </fieldset>
              <div class="pair">
                <div class="field">
                  <label for="trip-mode">I want to</label>
                  <select id="trip-mode" name="mode" aria-describedby="trip-mode-error">
                    <option value="arrive">Arrive by</option>
                    <option value="depart">Leave after</option>
                  </select>
                  <p class="field-error" id="trip-mode-error"></p>
                </div>
                <div class="field">
                  <label for="trip-time">Time</label>
                  <input id="trip-time" name="time" type="time" required step="60" aria-describedby="trip-time-error">
                  <p class="field-error" id="trip-time-error"></p>
                </div>
              </div>
              <details class="more-options" id="trip-options">
                <summary><span>Options</span><span class="options-value" id="trip-options-value"></span></summary>
                <div class="options-row">
                  <div class="field field-inline" id="trip-early-field">
                    <label for="trip-early">Minutes early</label>
                    <input id="trip-early" name="early" type="number" inputmode="numeric" min="0" max="30" step="1" required aria-describedby="trip-early-error">
                    <p class="field-error" id="trip-early-error"></p>
                  </div>
                  <label class="toggle" for="trip-changes">
                    <input id="trip-changes" name="allowChanges" type="checkbox" role="switch" checked>
                    <span class="toggle-track" aria-hidden="true"></span>
                    <span>Allow changes</span>
                  </label>
                </div>
                <p class="field-error" id="trip-changes-error"></p>
              </details>
              <div class="form-buttons">
                <button class="button button-primary" id="trip-submit" type="submit">Save trip</button>
                <button class="button button-quiet" id="trip-cancel" type="button" hidden>Cancel</button>
              </div>
            </form>
          </div>

          <div class="trips-main">
            <div class="account-bar" id="account-bar"<?= $user ? '' : ' hidden' ?>>
              <p>Signed in as <strong id="account-name"><?= $user ? e($user['name']) : '' ?></strong></p>
              <div class="account-actions">
                <button class="button button-quiet" id="new-trip" type="button">New trip</button>
                <button class="button button-quiet" id="sign-out" type="button">Sign out</button>
              </div>
            </div>
            <div id="trips-body" aria-live="polite"></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. Departures -->
    <section id="departures" class="section departures" aria-labelledby="departures-title">
      <div class="container">
        <header class="section-head">
          <h2 id="departures-title">Departures</h2>
          <p>The next shuttles from any stop.</p>
        </header>
        <div class="board-layout">
          <form class="board-controls" id="board-form">
            <div class="field">
              <label for="board-stop">Stop</label>
              <select id="board-stop" name="board-stop"></select>
            </div>
            <div class="field">
              <label for="board-time">Time</label>
              <div class="time-with-button">
                <input id="board-time" name="board-time" type="time" step="60">
                <button type="button" class="button button-quiet" id="board-now">Now</button>
              </div>
            </div>
          </form>
          <div class="board" id="board" aria-live="polite"></div>
        </div>
      </div>
    </section>

    <!-- 4. Routes -->
    <section id="routes" class="section routes" aria-labelledby="routes-title">
      <div class="container">
        <header class="section-head">
          <h2 id="routes-title">Routes</h2>
          <p id="route-count">Five routes.</p>
        </header>
        <div class="route-tools">
          <div class="field search-field">
            <label for="stop-search" class="visually-hidden">Search stops</label>
            <svg class="search-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
            <input id="stop-search" type="search" placeholder="Find a stop" autocomplete="off">
          </div>
          <div class="chip-row" id="route-filter" role="group" aria-label="Filter by route"></div>
        </div>
        <p class="route-status" id="route-status" aria-live="polite"></p>
        <ul class="route-list" id="route-list"></ul>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <p>Campus Shuttle</p>
      <p>Sample data, not an official NUST service.</p>
    </div>
  </footer>

  <template id="journey-template">
    <li class="journey">
      <button class="journey-select" type="button" aria-pressed="false">
        <span class="journey-head">
          <span class="journey-board"></span>
          <span class="journey-summary"></span>
        </span>
        <span class="journey-routes"></span>
        <span class="journey-tags"></span>
      </button>
      <ol class="legs"></ol>
    </li>
  </template>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>

  <script src="js/api.js"></script>
  <script src="js/network.js"></script>
  <script src="js/planner.js"></script>
  <script src="js/map.js"></script>
  <script src="js/trips.js"></script>
  <script src="js/app.js"></script>
</body>
</html>
