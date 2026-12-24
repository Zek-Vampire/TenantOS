import { Alert } from './FieldFeedback.jsx';
import React, { useEffect, useState } from 'react';

/** Connectivity is a hint. Only the response can confirm server reachability. */
export default function NetworkNotice({ demo }) {
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  if (!offline) return null;
  return (
    <Alert tone="warning">
      {demo
        ? 'Offline. This demo uses local data. Reconnect before opening new pages.'
        : 'Offline. Live data may be outdated. Reconnect before saving or reloading.'}
    </Alert>
  );
}
