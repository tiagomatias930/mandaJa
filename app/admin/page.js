import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Script from 'next/script';

export const metadata = { title: 'MandaJa — Painel Administrativo' };

export default function AdminPage() {
  const html = readFileSync(join(process.cwd(), 'admin', 'index.html'), 'utf8');
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  const markup = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  return <>
    <link rel="stylesheet" href="/admin/styles.css" />
    <div dangerouslySetInnerHTML={{ __html: markup }} />
    <Script src="/admin/app.js" strategy="afterInteractive" />
  </>;
}
