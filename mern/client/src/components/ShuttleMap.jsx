import { useEffect, useMemo, useRef } from 'react';
import { buildDirections, getRoutes, getStops, getStop } from '../lib/planner.js';
import {
  LABEL_OFFSETS, MAP_CLOSED_ROADS, MAP_LAKE_LABEL, MAP_ROADS, MAP_WATER,
  legPoints, pointsAttr, routePoints, vehiclePoint,
} from '../lib/map.js';

const routesAtStop = (stopId) => getRoutes().filter((r) => r.stops.some(([id]) => id === stopId));

// "Rehmat,|Razi" is drawn on two lines; side labels are centred on the dot.
function Label({ stop, side, text }) {
  const o = LABEL_OFFSETS[side] || LABEL_OFFSETS.s;
  const lines = text.split('|');
  const shift = side === 'e' || side === 'w' ? -((lines.length - 1) * 23) / 2 : 0;
  return (
    <text className="map-label" x={stop.x + o.dx} y={stop.y + o.dy + shift} textAnchor={o.anchor}>
      {lines.map((line, i) => <tspan key={i} x={stop.x + o.dx} dy={i === 0 ? 0 : 23}>{line}</tspan>)}
    </text>
  );
}

// The campus map. Shows a whole route, a planned journey, or everything.
// Closed stops and routes (from service alerts) are drawn crossed out.
export default function ShuttleMap({ journey, focusRoutes = [], closedRoutes = [], closedStops = [], marked = {}, onStopClick, vehicles = [], selectedVehicle, onVehicleClick }) {
  const scroller = useRef(null);
  const routes = getRoutes();
  const stops = getStops();

  const active = useMemo(() => {
    const ids = new Set();
    if (journey) journey.legs.forEach((leg) => leg.direction.stops.slice(leg.fromIndex, leg.toIndex + 1).forEach((id) => ids.add(id)));
    focusRoutes.forEach((rid) => routes.find((r) => r.id === rid)?.stops.forEach(([id]) => ids.add(id)));
    return ids;
  }, [journey, focusRoutes, routes]);

  const focused = Boolean(journey) || focusRoutes.length > 0;
  const directions = useMemo(() => buildDirections(), [routes]);
  const placed = vehicles.map((v) => {
    const dir = directions.filter((d) => d.route.id === v.route)[v.dir];
    return dir ? { ...v, point: vehiclePoint(dir, v.stopIndex, v.progress), color: dir.route.color } : null;
  }).filter(Boolean);

  // On narrow screens, scroll the map so the journey is in view.
  useEffect(() => {
    const box = scroller.current;
    if (!box || box.scrollWidth <= box.clientWidth) return;
    let xs = [];
    if (journey) {
      const a = getStop(journey.legs[0].from);
      const b = getStop(journey.legs[journey.legs.length - 1].to);
      xs = [a.x, b.x];
    } else if (focusRoutes[0]) {
      const route = routes.find((r) => r.id === focusRoutes[0]);
      if (route) xs = routePoints(route).map((p) => p[0]);
    }
    if (!xs.length) return;
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    box.scrollTo({ left: (middle / 1000) * box.scrollWidth - box.clientWidth / 2, behavior: 'smooth' });
  }, [journey, focusRoutes, routes]);

  return (
    <div className="map-scroll" ref={scroller} tabIndex={0} aria-label="Shuttle map, scroll sideways to see all of it">
      <svg className={`map${focused ? ' is-focused' : ''}`} viewBox="0 0 1000 820" role="img" aria-labelledby="map-title map-desc">
        <title id="map-title">Campus shuttle map</title>
        <desc id="map-desc">Map of NUST H-12 showing the shuttle routes along the real roads and the stops they serve.{onStopClick ? ' Select a stop to plan from or to it.' : ''}</desc>
        <g className="map-background" aria-hidden="true">
          {MAP_WATER.map((shape, i) => <polygon key={i} className="map-water" points={pointsAttr(shape)} />)}
          {MAP_ROADS.map((road, i) => <polyline key={i} className="map-road" points={pointsAttr(road)} />)}
          {MAP_CLOSED_ROADS.map((road, i) => (
            <g key={i}>
              <polyline className="map-road-closed" points={pointsAttr(road.points)} />
              <text className="map-closed-label" x={road.label[0]} y={road.label[1]}>Closed</text>
            </g>
          ))}
          <text className="map-water-label" x={MAP_LAKE_LABEL[0]} y={MAP_LAKE_LABEL[1]}>NUST Lake</text>
        </g>

        <g className="map-lines">
          {routes.map((route) => (
            <polyline
              key={route.id}
              className={`map-line${focusRoutes.includes(route.id) ? ' is-active' : ''}${closedRoutes.includes(route.id) ? ' is-closed' : ''}`}
              points={pointsAttr(routePoints(route))}
              stroke={route.color}
            />
          ))}
        </g>

        {journey && (
          <g className="map-overlay">
            {journey.legs.map((leg, i) => (
              <polyline key={i} className="map-ride" points={pointsAttr(legPoints(leg))} stroke={leg.route.color} />
            ))}
            {[getStop(journey.legs[0].from), getStop(journey.legs[journey.legs.length - 1].to)].map((s, i) => (
              <circle key={i} className="map-endpoint" cx={s.x} cy={s.y} r="17" />
            ))}
          </g>
        )}

        <g className="map-stops">
          {stops.map((stop) => {
            const served = routesAtStop(stop.id);
            const interchange = served.length > 1;
            const closed = closedStops.includes(stop.id);
            const mark = marked[stop.id];
            const classes = ['map-stop', active.has(stop.id) && 'is-active', closed && 'is-closed', mark && `is-${mark}`, onStopClick && 'is-clickable'].filter(Boolean).join(' ');
            const title = `${stop.name} (${served.map((r) => r.name).join(', ') || 'no service'})${closed ? ', closed' : ''}`;
            const content = (
              <>
                <title>{title}</title>
                <circle
                  className={interchange ? 'map-dot map-dot-interchange' : 'map-dot'}
                  cx={stop.x}
                  cy={stop.y}
                  r={interchange ? 11 : 8}
                  stroke={interchange ? 'var(--ink)' : served[0]?.color || 'var(--ink-3)'}
                />
                {closed && <path className="map-stop-x" d={`M${stop.x - 6} ${stop.y - 6}L${stop.x + 6} ${stop.y + 6}M${stop.x + 6} ${stop.y - 6}L${stop.x - 6} ${stop.y + 6}`} />}
                <Label stop={stop} side={stop.label} text={stop.mapName || stop.name} />
                {stop.extraLabel && <Label stop={stop} side={stop.extraLabel.side} text={stop.extraLabel.text} />}
              </>
            );
            if (!onStopClick) return <g key={stop.id} className={classes}>{content}</g>;
            return (
              <g
                key={stop.id}
                className={classes}
                role="button"
                tabIndex={-1}
                aria-label={`Plan with ${stop.name}`}
                onClick={() => onStopClick(stop.id)}
              >
                <circle className="map-hit" cx={stop.x} cy={stop.y} r="22" />
                {content}
              </g>
            );
          })}
        </g>
        {placed.length > 0 && (
          <g className="map-vehicles">
            {placed.map((v) => {
              const free = v.seats - v.occupied;
              return (
                <g
                  key={v.id}
                  className={`map-vehicle${v.stale ? ' is-stale' : ''}${selectedVehicle === v.id ? ' is-selected' : ''}${onVehicleClick ? ' is-clickable' : ''}`}
                  transform={`translate(${v.point[0]} ${v.point[1]})`}
                  onClick={onVehicleClick ? () => onVehicleClick(v.id) : undefined}
                >
                  <title>{`${v.id}: ${free} of ${v.seats} seats free${v.delay ? `, ${v.delay} min late` : ''}`}</title>
                  <rect x="-19" y="-13" width="38" height="26" rx="13" fill={v.color} />
                  <text className="map-vehicle-text" y="5">{free}</text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
    </div>
  );
}
