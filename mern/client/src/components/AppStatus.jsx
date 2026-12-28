// Two small pieces of the installed app: a note while there is no connection, and the button
// that puts the app on the home screen (only in browsers that offer it).
import { useEffect, useState, useSyncExternalStore } from 'react';

const watch = (tell) => {
  window.addEventListener('online', tell);
  window.addEventListener('offline', tell);
  return () => { window.removeEventListener('online', tell); window.removeEventListener('offline', tell); };
};

export function OfflineNote() {
  const online = useSyncExternalStore(watch, () => navigator.onLine);
  if (online) return null;
  return (
    <div className="offline-note" role="status">
      <p className="container">You're offline. You can still plan with the last timetable, but alerts may be out of date and live shuttles are paused.</p>
    </div>
  );
}

export function InstallButton() {
  const [offer, setOffer] = useState(null);
  useEffect(() => {
    const ask = (e) => { e.preventDefault(); setOffer(e); };
    const done = () => setOffer(null);
    window.addEventListener('beforeinstallprompt', ask);
    window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', ask); window.removeEventListener('appinstalled', done); };
  }, []);
  if (!offer) return null;
  return <button type="button" className="link-button" onClick={() => { offer.prompt(); setOffer(null); }}>Install the app</button>;
}
