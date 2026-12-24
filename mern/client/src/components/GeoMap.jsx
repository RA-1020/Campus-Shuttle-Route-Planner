// The street map (MapLibre GL + OpenFreeMap). Loaded only when someone switches
// to it, so the rest of the site never pays for it.
//   Live: shuttles glide along the real roads between 5-second sensor updates;
//         tap one to follow it with a tilted 3D camera. Moving the map by hand
//         pauses the camera; it never fights the rider's fingers. While a rider waits
//         (`waitAt`), it frames their stop and the shuttle's way there, closing in as it comes.
//   Plan: the chosen journey is drawn on the real roads.
import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildDirections, getRoutes, getStops } from '../lib/planner.js';
import { bounds, distanceAt, legLine, metres, pointAlong, routeLine, runLine } from '../lib/geo.js';

const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const LOAD_TIMEOUT = 12000;
const UPDATE_MS = 5000;
const FOLLOW = { zoom: 17.3, pitch: 55 };
const NONE = [];
const NO_MARKS = {};
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const currentTheme = () => {
  const forced = document.documentElement.getAttribute('data-theme');
  if (forced === 'light' || forced === 'dark') return forced;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const lineFeature = (coordinates, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates } });
const pointFeature = (coordinates, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates } });
const collection = (features) => ({ type: 'FeatureCollection', features });

function routesData(closedRoutes) {
  return collection(getRoutes().map((r) => lineFeature(routeLine(r), { id: r.id, color: r.color, closed: closedRoutes.includes(r.id) })));
}

function stopsData(closedStops, marked) {
  const served = new Map();
  getRoutes().forEach((r) => r.stops.forEach(([id]) => served.set(id, (served.get(id) || 0) + 1)));
  return collection(getStops().map((s) => pointFeature([s.lng, s.lat], {
    id: s.id,
    name: s.name,
    interchange: (served.get(s.id) || 0) > 1,
    closed: closedStops.includes(s.id),
    mark: marked[s.id] || '',
  })));
}

function journeyData(journey) {
  if (!journey) return collection([]);
  return collection(journey.legs.map((leg) => lineFeature(legLine(leg), { color: leg.route.color })));
}

// Our layers sit on top of whichever base style is loaded; added again after a theme change.
function addLayers(map, theme) {
  const dark = theme === 'dark';
  const casing = dark ? '#000000' : '#ffffff';
  const label = dark ? '#f5f5f7' : '#1d1d1f';
  const halo = dark ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.92)';

  // 3D buildings, when the base map has building heights (shown when tilted).
  if (map.getSource('openmaptiles') && !map.getLayer('cs-buildings-3d')) {
    const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    map.addLayer({
      id: 'cs-buildings-3d',
      source: 'openmaptiles',
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 15,
      paint: {
        'fill-extrusion-color': dark ? '#2c2c2e' : '#e5e5ea',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 16, 0.85],
      },
    }, firstSymbol);
  }

  map.addSource('cs-routes', { type: 'geojson', data: collection([]) });
  map.addSource('cs-journey', { type: 'geojson', data: collection([]) });
  map.addSource('cs-stops', { type: 'geojson', data: collection([]) });

  map.addLayer({ id: 'cs-route-casing', type: 'line', source: 'cs-routes', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 6, 18, 14], 'line-opacity': ['case', ['get', 'dim'], 0.25, 1] } });
  map.addLayer({ id: 'cs-route', type: 'line', source: 'cs-routes', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 8],
      'line-opacity': ['case', ['get', 'dim'], 0.2, ['get', 'closed'], 0.45, 0.95],
      'line-dasharray': ['case', ['get', 'closed'], ['literal', [0.5, 2]], ['literal', [1, 0]]],
    } });
  map.addLayer({ id: 'cs-journey-casing', type: 'line', source: 'cs-journey', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 10, 18, 20] } });
  map.addLayer({ id: 'cs-journey', type: 'line', source: 'cs-journey', layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 6, 18, 12] } });
  map.addLayer({ id: 'cs-stops', type: 'circle', source: 'cs-stops',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, ['case', ['get', 'interchange'], 5, 3.5], 18, ['case', ['get', 'interchange'], 10, 7]],
      'circle-color': ['case', ['!=', ['get', 'mark'], ''], label, casing],
      'circle-stroke-color': ['case', ['get', 'closed'], '#ff3b30', label],
      'circle-stroke-width': ['case', ['get', 'interchange'], 2.5, 1.8],
    } });
  map.addLayer({ id: 'cs-stop-labels', type: 'symbol', source: 'cs-stops', minzoom: 14.5,
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 14],
      'text-offset': [0, 1.1],
      'text-anchor': 'top',
      'text-optional': true,
    },
    paint: { 'text-color': label, 'text-halo-color': halo, 'text-halo-width': 1.6 } });
}

function markerElement(onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'geo-vehicle';
  // The map positions the button itself, so anything that scales sits inside it.
  el.innerHTML = '<span class="geo-vehicle-dot"><span class="geo-vehicle-arrow"></span><span class="geo-vehicle-seats"></span></span>';
  el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return el;
}

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const angleTo = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

// Narrow maps (phones) need every pixel for the campus, so the frame margin shrinks.
const edgePad = (el) => ((el?.clientWidth || 0) < 480 ? 10 : 40);

export default function GeoMap({
  vehicles = NONE, journey = null, focusRoutes = NONE, closedRoutes = NONE, closedStops = NONE, marked = NO_MARKS,
  onStopClick, selectedVehicle, onVehicleClick, onReady, onError, label = 'Street map', active = true,
  follow = false, paused = false, onFollowPause, fullScreen = false, bottomInset = 0, waitAt = null,
}) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const markers = useRef(new Map()); // vehicle id -> { marker, el, anim }
  const latest = useRef({});
  const [themeVersion, setThemeVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const handsOnUntil = useRef(0);   // the rider is touching the map until this time
  const engaged = useRef(null);     // the shuttle the camera has moved in on
  latest.current = { onReady, onError, vehicles, journey, focusRoutes, closedRoutes, closedStops, marked, onStopClick, onVehicleClick, selectedVehicle, follow, paused, onFollowPause, bottomInset, waitAt };

  const refreshData = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.getSource('cs-routes')) return;
    const l = latest.current;
    const routes = routesData(l.closedRoutes);
    const focus = l.journey ? l.journey.legs.map((leg) => leg.route.id) : l.focusRoutes;
    routes.features.forEach((f) => { f.properties.dim = focus.length > 0 && !focus.includes(f.properties.id); });
    map.getSource('cs-routes').setData(routes);
    map.getSource('cs-stops').setData(stopsData(l.closedStops, l.marked));
    map.getSource('cs-journey').setData(journeyData(l.journey));
  }, []);

  // Create the map once.
  useEffect(() => {
    let map;
    let timer;
    let failed = false;
    const fail = (why) => {
      if (failed) return;
      failed = true;
      latest.current.onError?.(why);
    };
    try {
      map = new maplibregl.Map({
        container: box.current,
        style: STYLES[currentTheme()],
        bounds: bounds(getRoutes().flatMap(routeLine)),
        fitBoundsOptions: { padding: edgePad(box.current) },
        maxPitch: 70,
        attributionControl: { compact: true },
        // In the page, one finger scrolls the page and two move the map.
        cooperativeGestures: isTouch(),
        locale: { 'CooperativeGesturesHandler.MobileHelpText': 'Use two fingers to move the map' },
        // Phones report 3x screens; 2x looks the same here and draws less than half the pixels.
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        fadeDuration: 150,
      });
    } catch (err) {
      fail('Your browser cannot draw the street map (WebGL is off).');
      return undefined;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    timer = setTimeout(() => { if (!map.loaded()) fail('The street map took too long to load.'); }, LOAD_TIMEOUT);

    const theme = { value: currentTheme() };
    map.on('style.load', () => {
      addLayers(map, theme.value);
      refreshData();
    });
    map.once('load', () => {
      clearTimeout(timer);
      setReady(true);
      latest.current.onReady?.();
    });
    map.on('error', (e) => {
      const status = e?.error?.status;
      if (!map.loaded() && (status >= 400 || e?.error?.message?.includes('Failed to fetch'))) fail('The street map could not be loaded.');
    });
    // Stops are small dots, so a tap counts when it lands near one.
    map.on('click', (e) => {
      if (!latest.current.onStopClick || !map.getLayer('cs-stops')) return;
      const reach = isTouch() ? 20 : 6;
      const { x, y } = e.point;
      const hits = map.queryRenderedFeatures([[x - reach, y - reach], [x + reach, y + reach]], { layers: ['cs-stops'] });
      const away = (f) => { const at = map.project(f.geometry.coordinates); return Math.hypot(at.x - x, at.y - y); };
      const nearest = hits.sort((p, q) => away(p) - away(q))[0];
      if (nearest) latest.current.onStopClick(nearest.properties.id);
    });
    map.on('mouseenter', 'cs-stops', () => { if (latest.current.onStopClick) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'cs-stops', () => { map.getCanvas().style.cursor = ''; });

    // While a finger or mouse button is down the follow camera waits: moving the camera
    // cancels the gesture in progress. The short tail leaves room for a double tap.
    const el = box.current;
    const handsOn = () => { handsOnUntil.current = Infinity; };
    const handsOff = (e) => {
      if (handsOnUntil.current !== Infinity || e.touches?.length) return;
      handsOnUntil.current = performance.now() + 350;
      // Inside the page two fingers both zoom and move, so go by where the shuttle ended up.
      const { follow: on, paused: already, onFollowPause: pause, selectedVehicle: id } = latest.current;
      const at = markers.current.get(id)?.anim.at;
      if (!on || already || !at || !map.cooperativeGestures.isEnabled()) return;
      const p = map.project(at);
      const { clientWidth: w, clientHeight: h } = el;
      if (Math.hypot(p.x - w / 2, p.y - h / 2) > Math.min(w, h) / 4) pause?.();
    };
    const onWheel = () => { handsOnUntil.current = performance.now() + 350; };
    el.addEventListener('touchstart', handsOn, { passive: true });
    el.addEventListener('mousedown', handsOn);
    el.addEventListener('wheel', onWheel, { passive: true });
    ['touchend', 'touchcancel', 'mouseup'].forEach((name) => window.addEventListener(name, handsOff));
    // Dragging away pauses following; pinching to zoom does not.
    map.on('dragstart', (e) => {
      const { follow: on, paused: already, onFollowPause: pause } = latest.current;
      if (on && !already && e.originalEvent && !(e.originalEvent.touches?.length > 1)) pause?.();
    });

    // Theme changes: swap the base style, keep our layers.
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onTheme = () => {
      const next = currentTheme();
      if (next === theme.value) return;
      theme.value = next;
      map.setStyle(STYLES[next]);
      setThemeVersion((v) => v + 1);
    };
    const observer = new MutationObserver(onTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    media.addEventListener('change', onTheme);

    // Keep the canvas sized to its box (it may start hidden behind the diagram).
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(box.current);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
      media.removeEventListener('change', onTheme);
      resize.disconnect();
      ['touchend', 'touchcancel', 'mouseup'].forEach((name) => window.removeEventListener(name, handsOff));
      markers.current.forEach(({ marker }) => marker.remove());
      markers.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [refreshData]);

  useEffect(() => { refreshData(); }, [refreshData, journey, focusRoutes, closedRoutes, closedStops, marked, themeVersion]);

  // Fit the journey when it changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !journey || latest.current.follow) return;
    const pts = journey.legs.flatMap(legLine);
    if (pts.length) map.fitBounds(bounds(pts), { padding: 60, duration: 700, maxZoom: 17 });
  }, [journey, ready]);

  // Full screen has no page to scroll, so one finger can move the map there.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isTouch()) return;
    if (fullScreen) map.cooperativeGestures.disable(); else map.cooperativeGestures.enable();
  }, [fullScreen, ready]);

  // New sensor readings: give each marker a new target to glide to.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const directions = buildDirections();
    const seen = new Set();
    const now = performance.now();
    for (const v of vehicles) {
      const dir = directions.filter((d) => d.route.id === v.route)[v.dir];
      if (!dir) continue;
      const stopCount = dir.route.loop ? dir.route.stops.length + 1 : dir.stops.length;
      const line = runLine(dir, stopCount);
      const target = distanceAt(line, v.stopIndex, v.progress);
      const runKey = `${v.route}.${v.dir}.${v.run || ''}`;
      seen.add(v.id);

      let entry = markers.current.get(v.id);
      if (!entry) {
        const el = markerElement(() => latest.current.onVehicleClick?.(v.id));
        const at = pointAlong(line, target);
        // Without subpixel positions every marker is rounded to whole pixels and shivers as the map moves.
        const marker = new maplibregl.Marker({ element: el, rotationAlignment: 'viewport', pitchAlignment: 'viewport', subpixelPositioning: true })
          .setLngLat(at.point).addTo(map);
        entry = { marker, el, anim: { line, from: target, to: target, t0: now, every: UPDATE_MS, runKey, shown: target, at: at.point, slip: null, bearing: at.bearing } };
        markers.current.set(v.id, entry);
      }
      const a = entry.anim;
      const sameRun = a.runKey === runKey && a.line === line && target >= a.shown - 5;
      if (!sameRun || target !== a.to) {
        // Match the glide to how often readings really arrive, plus a little, so a slow
        // connection does not make the shuttle stop and start.
        const gap = now - a.t0;
        if (gap > 2000 && gap < 12000) a.every = a.every * 0.6 + gap * 0.4;
        if (sameRun) {
          a.from = a.shown;
          a.slip = null;
        } else {
          // A new run starts on another line: slide across a short gap, jump a long one.
          const start = pointAlong(line, target).point;
          a.slip = metres(a.at, start) < 250 ? [a.at[0] - start[0], a.at[1] - start[1]] : null;
          a.line = line;
          a.from = target;
          a.shown = target;
          a.runKey = runKey;
        }
        a.to = target;
        a.t0 = now;
      }
      const free = v.seats - v.occupied;
      const seatsEl = entry.el.querySelector('.geo-vehicle-seats');
      if (seatsEl.textContent !== String(free)) seatsEl.textContent = String(free);
      entry.el.style.setProperty('--route', dir.route.color);
      entry.el.classList.toggle('is-stale', Boolean(v.stale));
      entry.el.classList.toggle('is-full', free === 0);
      entry.el.classList.toggle('is-selected', selectedVehicle === v.id);
      entry.el.setAttribute('aria-label', `${v.id}: ${free} of ${v.seats} seats free${v.delay >= 3 ? `, ${v.delay} minutes late` : ''}`);
    }
    for (const [id, entry] of markers.current) {
      if (!seen.has(id)) {
        entry.marker.remove();
        markers.current.delete(id);
      }
    }
  }, [vehicles, ready, selectedVehicle]);

  // One animation loop for every marker and the follow camera; it stops when the map is
  // behind the diagram or the tab is hidden.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !active) return undefined;
    const reduce = lessMotion();
    let frame;
    let last = performance.now();

    const moveMarkers = (now, dt) => {
      const mapBearing = map.getBearing();
      for (const { marker, el, anim: a } of markers.current.values()) {
        const t = reduce ? 1 : Math.min(1, (now - a.t0) / (a.every * 1.1));
        a.shown = a.from + (a.to - a.from) * t;
        const { point, bearing: heading } = pointAlong(a.line, a.shown);
        const at = a.slip ? [point[0] + a.slip[0] * (1 - t), point[1] + a.slip[1] * (1 - t)] : point;
        if (at[0] !== a.at[0] || at[1] !== a.at[1]) marker.setLngLat(at);
        a.at = at;
        // Turn the arrow smoothly at corners, at the same speed on any screen.
        a.bearing = (a.bearing + angleTo(a.bearing, heading) * (1 - Math.exp(-dt / 120)) + 360) % 360;
        const angle = Math.round(a.bearing - mapBearing);
        if (a.angle !== angle) { a.angle = angle; el.style.setProperty('--heading', `${angle}deg`); }
      }
    };

    let view = null; // the framing being moved to, worked out twice a second
    let viewAt = 0;
    const frameWait = (l, target, now, dt) => {
      const { point, run, stopIndex } = l.waitAt;
      const starting = engaged.current !== 'wait';
      if (starting || !view || now - viewAt > 500) {
        viewAt = now;
        const pts = [point];
        if (target) {
          pts.push(target.at);
          // Include the road between them, so a shuttle coming round the loop stays in the picture.
          const { cum, points, stopAt } = target.line;
          if (target.runKey.endsWith(`.${run}`)) points.forEach((p, i) => { if (cum[i] > target.shown && cum[i] < stopAt[stopIndex]) pts.push(p); });
        }
        const next = map.cameraForBounds(bounds(pts), { padding: { top: 70, left: 44, right: 60, bottom: l.bottomInset + 44 }, maxZoom: 17, bearing: 0 });
        if (next) view = { center: [next.center.lng, next.center.lat], zoom: next.zoom };
      }
      if (!view) return;
      if (starting) {
        engaged.current = 'wait';
        map.easeTo({ ...view, pitch: 0, bearing: 0, padding: { top: 0, left: 0, right: 0, bottom: 0 }, duration: 1100, easing: easeInOut });
        return;
      }
      if (map.isMoving()) return;
      const centre = map.getCenter();
      const away = [view.center[0] - centre.lng, view.center[1] - centre.lat, view.zoom - map.getZoom()];
      if (Math.abs(away[0]) + Math.abs(away[1]) < 2e-6 && Math.abs(away[2]) < 0.002) return;
      const k = reduce ? 1 : 1 - Math.exp(-dt / 700);
      map.jumpTo({ center: [centre.lng + away[0] * k, centre.lat + away[1] * k], zoom: map.getZoom() + away[2] * k });
    };

    const moveCamera = (now, dt) => {
      const l = latest.current;
      const target = l.follow ? markers.current.get(l.selectedVehicle)?.anim : null;
      if (!l.follow) {
        if (engaged.current) {
          engaged.current = null;
          map.stop();
          map.resize(); // full screen may have just closed
          map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
          map.fitBounds(bounds(getRoutes().flatMap(routeLine)), { padding: edgePad(box.current), duration: 900, pitch: 0, bearing: 0 });
        }
        return;
      }
      if (l.paused) { engaged.current = 'paused'; return; }
      if (now < handsOnUntil.current) return;
      if (l.waitAt) { frameWait(l, target, now, dt); return; }
      if (!target) return;
      const padding = { top: 0, left: 0, right: 0, bottom: l.bottomInset };
      const centre = map.getCenter();
      const far = !map.isMoving() && metres([centre.lng, centre.lat], target.at) > 400;
      if (engaged.current !== l.selectedVehicle || far) {
        engaged.current = l.selectedVehicle;
        map.easeTo({ center: target.at, zoom: Math.max(map.getZoom(), FOLLOW.zoom), pitch: reduce ? 0 : FOLLOW.pitch, padding, duration: 1100, easing: easeInOut });
        return;
      }
      if (map.isMoving()) return; // still easing in, or a flick is settling
      // Close in on the shuttle a little each frame, so nothing ever snaps.
      const k = reduce ? 1 : 1 - Math.exp(-dt / 260);
      const turn = reduce ? 0 : angleTo(map.getBearing(), target.bearing) * (1 - Math.exp(-dt / 1400));
      const drop = map.getPadding().bottom;
      map.jumpTo({
        center: [centre.lng + (target.at[0] - centre.lng) * k, centre.lat + (target.at[1] - centre.lat) * k],
        bearing: map.getBearing() + turn,
        padding: { ...padding, bottom: drop + (l.bottomInset - drop) * k },
      });
    };

    let odd = false;
    const tick = () => {
      const now = performance.now();
      odd = !odd;
      // Zoomed out, a shuttle moves a few pixels a second: every other frame is plenty.
      if (latest.current.follow || engaged.current || odd) {
        const dt = Math.min(100, now - last);
        last = now;
        moveMarkers(now, dt);
        moveCamera(now, dt);
      }
      frame = requestAnimationFrame(tick);
    };
    const start = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(tick); };
    const stop = () => { cancelAnimationFrame(frame); frame = undefined; };
    const onVisible = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisible);
    start();
    return () => { stop(); document.removeEventListener('visibilitychange', onVisible); };
  }, [ready, active]);

  return <div ref={box} className="geo-map" role="region" aria-label={label} />;
}
