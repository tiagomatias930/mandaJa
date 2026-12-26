'use client';

import { useEffect } from 'react';

export default function LegacyApp({ markup }) {
  useEffect(() => {
    if (window.__mandajaAppLoaded) {
      window.MandaJaI18n?.apply?.(window.MandaJaI18n.getLang());
      return;
    }
    window.__mandajaAppLoaded = true;

    const loadApp = () => {
      const script = document.createElement('script');
      script.src = '/app.js?v=19';
      script.async = false;
      document.body.appendChild(script);
    };

    if (window.MandaJaI18n) {
      window.MandaJaI18n.apply(window.MandaJaI18n.getLang());
      loadApp();
      return;
    }

    const i18nScript = document.createElement('script');
    i18nScript.src = '/i18n.js';
    i18nScript.async = false;
    i18nScript.onload = loadApp;
    i18nScript.onerror = loadApp;
    document.body.appendChild(i18nScript);
  }, []);

  return <div dangerouslySetInnerHTML={{ __html: markup }} />;
}
