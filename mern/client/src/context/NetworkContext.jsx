import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get } from '../api.js';
import { setNetwork } from '../lib/planner.js';

const NetworkContext = createContext(null);
const REFRESH_MS = 60000;

// Loads the network and current alerts, and keeps the
// planner in step: closure alerts take routes or stops out of planning.
export function NetworkProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', error: null, network: null, alerts: [], version: 0 });

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setState((s) => ({ ...s, status: s.network ? 'ready' : 'loading', error: null }));
    try {
      const [network, alertData] = await Promise.all([get('/network'), get('/alerts?status=current')]);
      const active = alertData.alerts.filter((a) => a.status === 'active');
      const closures = active.filter((a) => a.severity === 'closure');
      setNetwork(network, {
        closedRoutes: closures.flatMap((a) => a.routes),
        closedStops: closures.flatMap((a) => a.stops),
      });
      setState((s) => ({ status: 'ready', error: null, network, alerts: alertData.alerts, version: s.version + 1 }));
    } catch (error) {
      setState((s) => (s.network && quiet ? s : { ...s, status: 'error', error }));
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => load({ quiet: true }), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const value = useMemo(() => {
    const active = state.alerts.filter((a) => a.status === 'active');
    return {
      ...state,
      reload: load,
      activeAlerts: active,
      alertsForRoute: (routeId) => active.filter((a) => a.routes.includes(routeId)),
      alertsForStop: (stopId) => active.filter((a) => a.stops.includes(stopId)),
    };
  }, [state, load]);

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export const useNetwork = () => useContext(NetworkContext);
