import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const LiveContext = createContext({ status: 'connecting', snapshot: null, vehicles: [] });

// One server-sent-events connection for the whole app: shuttle positions and
// seats as the sensors report them, pushed every 5 seconds.
export function LiveProvider({ children }) {
  const [state, setState] = useState({ status: 'connecting', snapshot: null });

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setState({ status: 'unsupported', snapshot: null });
      return undefined;
    }
    const source = new EventSource('/api/live/stream');
    source.onopen = () => setState((s) => ({ ...s, status: 'live' }));
    source.onmessage = (e) => {
      try { setState({ status: 'live', snapshot: JSON.parse(e.data) }); } catch { /* ignore a bad frame */ }
    };
    source.onerror = () => setState((s) => ({ ...s, status: 'reconnecting' }));
    return () => source.close();
  }, []);

  const value = useMemo(() => {
    const vehicles = state.snapshot?.vehicles || [];
    return { ...state, vehicles, vehicle: (id) => vehicles.find((v) => v.id === id) };
  }, [state]);

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export const useLive = () => useContext(LiveContext);
