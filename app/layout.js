import './styles.css';

export const metadata = {
  title: 'MandaJa — Poupança',
  description: 'Acompanhe a sua poupança com segurança.',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'MandaJa' },
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
};

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#2f6bff' };

export default function RootLayout({ children }) {
  return <html lang="pt-AO"><head>
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="stylesheet" href="/styles.css?v=35" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  </head><body>{children}</body></html>;
}
