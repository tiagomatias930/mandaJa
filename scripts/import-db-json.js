'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../core/config');
const store = require('../core/store');

async function main() {
  if (!config.databaseUrl) throw new Error('Defina DATABASE_URL com a ligação PostgreSQL da Supabase.');
  const sourcePath = path.resolve(process.argv[2] || config.dataFile);
  if (!fs.existsSync(sourcePath)) throw new Error(`Não encontrei o ficheiro de dados: ${sourcePath}`);
  const snapshot = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const overwrite = process.argv.includes('--overwrite');
  const totals = await store.importSnapshot(snapshot, { overwrite });
  console.log(`Importação concluída: ${totals.users} utilizadores, ${totals.deposits} depósitos e ${totals.withdrawals} levantamentos.`);
  console.log('Metas, notificações, subscrições push, definições e histórico de e-mail também foram importados.');
}

main().catch((error) => {
  console.error(`[importação] ${error.message}`);
  process.exitCode = 1;
});
