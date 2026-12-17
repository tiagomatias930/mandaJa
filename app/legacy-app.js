'use client';

import { useEffect } from 'react';

export default function LegacyApp({ markup }) {
  useEffect(() => {
    if (window.__mandajaAppLoaded) return;
    window.__mandajaAppLoaded = true;
    const script = document.createElement('script');
    script.src = '/app.js';
    script.async = false;
    document.body.appendChild(script);
  }, []);

  return <div dangerouslySetInnerHTML={{ __html: markup }} />;
}
