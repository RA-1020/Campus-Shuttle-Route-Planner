// Switches between the diagram and the street map with a calendar page turn.
// The street map's code is fetched while the browser is idle, the map itself is
// only created the first time someone asks for it, and the page only turns once
// the map has drawn, so the reveal is never a blank box.
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';

const loadGeoMap = () => import('./GeoMap.jsx');
const GeoMap = lazy(loadGeoMap);
const KEY = 'campusShuttle.mapView';
const TURN_MS = 700;

// Once someone turns back to the diagram, the map stops opening by itself until they reload.
let prefersDiagram = false;

function readView() {
  try { return localStorage.getItem(KEY) === 'map' ? 'map' : 'diagram'; } catch { return 'diagram'; }
}

export function MapViewSwitch({ view, onChange, loading, disabled, reason }) {
  return (
    <div className="segmented map-switch" role="radiogroup" aria-label="Map view">
      <button type="button" role="radio" aria-checked={view === 'diagram'} className="segment" onClick={() => onChange('diagram')}>Diagram</button>
      <button type="button" role="radio" aria-checked={view === 'map'} className="segment" disabled={disabled} title={disabled ? reason : undefined} onClick={() => onChange('map')}>
        {loading ? <span className="segment-spinner" aria-hidden="true" /> : null}
        Map
      </button>
    </div>
  );
}

// `force` brings the map to the front at once, without the page turn and without
// changing the rider's saved choice. Following a shuttle on a phone uses it.
export default function useMapFlip({ available, force = false }) {
  const toast = useToast();
  const [view, setView] = useState(() => (available ? readView() : 'diagram'));
  const [wanted, setWanted] = useState(view);       // what the user asked for
  const [mounted, setMounted] = useState(view === 'map');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');
  const [turn, setTurn] = useState(null);           // 'to-map' | 'to-diagram' | null
  const timer = useRef(null);

  // Fetch the map code in the background once the page is idle.
  useEffect(() => {
    if (!available) return undefined;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    const cancel = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => { loadGeoMap().catch(() => {}); });
    return () => cancel(id);
  }, [available]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // The network (and so the coordinates) arrives after the first render:
  // honour a saved "map" preference as soon as the map can be shown.
  const asked = useRef(false);
  useEffect(() => {
    if (!available || asked.current) return;
    asked.current = true;
    if (readView() === 'map' && !mounted) {
      setWanted('map');
      setMounted(true);
    }
  }, [available, mounted]);

  useEffect(() => { if (force && available) setMounted(true); }, [force, available]);

  const keep = useRef(true); // whether this turn becomes the saved choice
  const startTurn = useCallback((to) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTurn(to === 'map' ? 'to-map' : 'to-diagram');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setView(to); setTurn(null); }, reduce ? 200 : TURN_MS);
    if (keep.current) try { localStorage.setItem(KEY, to); } catch { /* storage blocked */ }
  }, []);

  const change = useCallback((to) => {
    if (to === wanted || turn) return;
    setWanted(to);
    if (to === 'map' && !ready) {
      setMounted(true); // the turn starts when the map reports it has drawn
      return;
    }
    startTurn(to);
  }, [wanted, turn, ready, startTurn]);

  const choose = useCallback((to) => {
    prefersDiagram = to === 'diagram';
    keep.current = true;
    change(to);
  }, [change]);

  // Turns to the map as part of the trip (a departure was picked), without changing the saved choice.
  const openMap = useCallback(() => {
    if (!available || failed || prefersDiagram || wanted === 'map' || turn) return;
    keep.current = false;
    change('map');
  }, [available, failed, wanted, turn, change]);

  const onReady = useCallback(() => {
    setReady(true);
    setWanted((w) => {
      if (w === 'map') startTurn('map');
      return w;
    });
  }, [startTurn]);

  const onError = useCallback((why) => {
    setFailed(why);
    setMounted(false);
    setReady(false);
    setWanted('diagram');
    setView('diagram');
    setTurn(null);
    try { localStorage.setItem(KEY, 'diagram'); } catch { /* ignore */ }
    toast(`${why} Showing the diagram instead.`);
  }, [toast]);

  // The two faces stacked: the diagram stays in normal flow (it sets the height),
  // the map fills the same box. Only the face in front can be focused or clicked.
  const render = (diagram, mapProps) => {
    const forced = force && mounted;
    const mapInFront = forced || (view === 'map' && turn !== 'to-diagram') || turn === 'to-map';
    const classes = ['flip', turn && !forced ? `is-turning ${turn}` : '', view === 'map' || forced ? 'is-map' : 'is-diagram'].join(' ');
    return (
      <div className={classes}>
        <div className="flip-face flip-diagram" inert={forced || (view === 'map' && !turn) ? '' : undefined}>{diagram}</div>
        {mounted && (
          <div className="flip-face flip-map" inert={!mapInFront ? '' : undefined} aria-hidden={!mapInFront}>
            <Suspense fallback={null}>
              <GeoMap {...mapProps} active={mapInFront} onReady={onReady} onError={onError} />
            </Suspense>
            {!ready && (forced || wanted === 'map') && <div className="flip-loading"><span className="spinner" /></div>}
          </div>
        )}
      </div>
    );
  };

  const switcher = (
    <MapViewSwitch
      view={wanted}
      onChange={choose}
      loading={wanted === 'map' && !ready && mounted}
      disabled={!available || Boolean(failed)}
      reason={failed || 'Street map coordinates are not loaded.'}
    />
  );

  return { view, render, switcher, openMap, canMap: available && !failed, showingMap: (force && mounted) || (view === 'map' && !turn) };
}
