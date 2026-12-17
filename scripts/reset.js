'use strict';

// Apaga a base de dados local. O próximo arranque recria apenas o administrador.
const fs = require('node:fs');
const config = require('../core/config');

for (const file of [config.dataFile, `${config.dataFile}.tmp`]) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
console.log('Base de dados reiniciada. Execute `npm start` para voltar a criar os dados.');
