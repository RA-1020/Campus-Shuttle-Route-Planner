import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from './api.js';

// Loads JSON from the API with loading, error and reload.
export function useApi(path, { enabled = true, interval = 0 } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: enabled });
  const latest = useRef(0);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!path || !enabled) return;
    const id = ++latest.current;
    if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await get(path);
      if (id === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === latest.current) setState((s) => ({ data: quiet ? s.data : null, error, loading: false }));
    }
  }, [path, enabled]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!interval) return undefined;
    const timer = setInterval(() => load({ quiet: true }), interval);
    return () => clearInterval(timer);
  }, [interval, load]);

  return { ...state, reload: load, setData: (fn) => setState((s) => ({ ...s, data: fn(s.data) })) };
}

// Re-renders every `ms` milliseconds (for live countdowns).
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

export function useDocumentTitle(title) {
  useEffect(() => { document.title = title ? `${title} · Campus Shuttle` : 'Campus Shuttle'; }, [title]);
}

export function useDebounced(value, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

// True while a media query matches, e.g. useMedia('(max-width: 719px)').
export function useMedia(query) {
  const [matches, setMatches] = useState(() => Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

export const PHONE = '(max-width: 719px), (max-height: 500px) and (pointer: coarse)';
