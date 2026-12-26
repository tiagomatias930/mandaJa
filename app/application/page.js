import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import LegacyApp from '../legacy-app';

export const metadata = {
  title: 'MandaJá — Carteira Digital',
  description: 'A sua carteira digital de poupança mensal em kwanza.',
};

export default function ApplicationPage() {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  const markup = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  return <LegacyApp markup={markup} />;
}
