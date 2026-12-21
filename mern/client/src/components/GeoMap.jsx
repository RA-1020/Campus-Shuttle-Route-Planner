// The street map (MapLibre GL + OpenFreeMap). Loaded only when someone switches
// to it, so the rest of the site never pays for it.
//   Live: shuttles glide along the real roads between 5-second sensor updates;
//         tap one to follow it with a tilted 3D camera.
//   Plan: the chosen journey is drawn on the real roads.
import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { buildDirections, getRoutes, getStops } from '../lib/planner.js';
import { bounds, distanceAt, legLine, pointAlong, routeLine, runLine } from '../lib/geo.js';

const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const LOAD_TIMEOUT = 12000;
const UPDATE_MS = 5000;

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
  el.innerHTML = '<span class="geo-vehicle-arrow"></span><span class="geo-vehicle-seats"></span>';
  el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return el;
}

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const angleTo = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

// Narrow maps (phones) need every pixel for the campus, so the frame margin shrinks.
const edgePad = (el) => ((el?.clientWidth || 0) < 480 ? 10 : 40);

export default function GeoMap({
  vehicles = [], journey = null, focusRoutes = [], closedRoutes = [], closedStops = [], marked = {},
  onStopClick, selectedVehicle, onVehicleClick, onReady, onError, follow = false, onFollowEnd, label = 'Street map', active = true,
}) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const markers = useRef(new Map()); // vehicle id -> { marker, el, anim }
  const latest = useRef({});
  const [themeVersion, setThemeVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const cameraBusyUntil = useRef(0);
  latest.current = { onReady, onError, vehicles, journey, focusRoutes, closedRoutes, closedStops, marked, onStopClick, onVehicleClick, selectedVehicle, follow, onFollowEnd };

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
        cooperativeGestures: false,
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
    map.on('click', 'cs-stops', (e) => {
      const id = e.features?.[0]?.properties?.id;
      if (id && latest.current.onStopClick) latest.current.onStopClick(id);
    });
    map.on('mouseenter', 'cs-stops', () => { if (latest.current.onStopClick) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'cs-stops', () => { map.getCanvas().style.cursor = ''; });
    // Dragging the map ends follow mode.
    map.on('dragstart', (e) => { if (e.originalEvent && latest.current.follow) latest.current.onFollowEnd?.(); });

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
    if (!map || !ready || !journey) return;
    const pts = journey.legs.flatMap(legLine);
    if (pts.length) map.fitBounds(bounds(pts), { padding: 60, duration: 700, maxZoom: 17 });
  }, [journey, ready]);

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
        const marker = new maplibregl.Marker({ element: el, rotationAlignment: 'viewport', pitchAlignment: 'viewport' })
          .setLngLat(pointAlong(line, target).point).addTo(map);
        entry = { marker, el, anim: { line, from: target, to: target, t0: now, runKey, shown: target, bearing: 0 } };
        markers.current.set(v.id, entry);
      }
      const a = entry.anim;
      const sameRun = a.runKey === runKey && a.line === line;
      // Glide forward on the same run; jump if the shuttle started a new run.
      if (sameRun && target >= a.shown - 5) {
        a.from = a.shown;
        a.to = target;
      } else {
        a.line = line;
        a.from = target;
        a.to = target;
        a.runKey = runKey;
      }
      a.t0 = now;
      const free = v.seats - v.occupied;
      const seatsEl = entry.el.querySelector('.geo-vehicle-seats');
      if (seatsEl.textContent !== String(free)) seatsEl.textContent = String(free);
      entry.el.style.setProperty('--route', dir.route.color);
      entry.el.classList.toggle('is-stale', Boolean(v.stale));
      entry.el.classList.toggle('is-full', free === 0);
      entry.el.classList.toggle('is-selected', latest.current.selectedVehicle === v.id);
      entry.el.setAttribute('aria-label', `${v.id}: ${free} of ${v.seats} seats free${v.delay >= 3 ? `, ${v.delay} minutes late` : ''}`);
    }
    for (const [id, entry] of markers.current) {
      if (!seen.has(id)) {
        entry.marker.remove();
        markers.current.delete(id);
      }
    }
  }, [vehicles, ready, selectedVehicle]);

  // One animation loop for every marker (and the follow camera); paused when the tab is hidden.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !active) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame;
    let camBearing = map.getBearing();
    const tick = () => {
      const now = performance.now();
      const { follow: following, selectedVehicle: chosen } = latest.current;
      for (const [id, { marker, el, anim }] of markers.current) {
        const t = reduce ? 1 : Math.min(1, (now - anim.t0) / UPDATE_MS);
        anim.shown = anim.from + (anim.to - anim.from) * t;
        const { point, bearing: heading } = pointAlong(anim.line, anim.shown);
        // Smooth the heading so arrows turn rather than snap at corners.
        anim.bearing = (anim.bearing + angleTo(anim.bearing, heading) * 0.15 + 360) % 360;
        marker.setLngLat(point);
        el.style.setProperty('--heading', `${anim.bearing - map.getBearing()}deg`);
        if (following && chosen === id && now > cameraBusyUntil.current) {
          camBearing = (camBearing + angleTo(camBearing, anim.bearing) * 0.04 + 360) % 360;
          map.jumpTo({ center: point, bearing: camBearing });
        }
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

  // Follow mode: tilt in on the chosen shuttle; leaving it eases back to the whole campus.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (follow && selectedVehicle && markers.current.has(selectedVehicle)) {
      const at = markers.current.get(selectedVehicle).marker.getLngLat();
      cameraBusyUntil.current = performance.now() + 1250;
      map.easeTo({ center: at, zoom: 17.3, pitch: 58, duration: 1200, easing: easeInOut });
    } else if (!follow && map.getPitch() > 1) {
      map.fitBounds(bounds(getRoutes().flatMap(routeLine)), { padding: edgePad(box.current), duration: 900, pitch: 0, bearing: 0 });
    }
  }, [follow, selectedVehicle, ready]);

  return <div ref={box} className="geo-map" role="region" aria-label={label} />;
}
