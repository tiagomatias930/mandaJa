import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = () => new Response(readFileSync(join(process.cwd(), 'admin', 'styles.css'), 'utf8'), {
  headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' },
});
