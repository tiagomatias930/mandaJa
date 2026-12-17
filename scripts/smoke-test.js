'use strict';

// Verificações não destrutivas da shell PWA e dos recursos públicos.
const BASE = process.env.TEST_URL || 'http://localhost:3000';
let passed = 0;

function check(label, condition) {
  if (!condition) throw new Error(`FALHOU: ${label}`);
  passed++;
  console.log(`✓ ${label}`);
}

async function get(path) {
  return fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
}

(async () => {
  const home = await fetch(BASE);
  check('PWA servida', home.ok && (await home.text()).includes('MandaJa'));

  const manifest = await get('/manifest.webmanifest');
  const manifestData = await manifest.json();
  check('Manifest instalável', manifest.ok && manifestData.display === 'standalone');

  for (const path of ['/app.js', '/styles.css', '/sw.js', '/logo.png']) {
    const response = await get(path);
    check(`Recurso disponível: ${path}`, response.ok);
  }

  const health = await get('/api/health');
  check('Rota de saúde disponível', [200, 503].includes(health.status));
  console.log(`\n${passed} verificações concluídas.`);
})().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
