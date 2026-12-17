'use strict';

const path = require('node:path');
const config = require('./core/config');
const { createApp } = require('./core/http');
const registerRoutes = require('./core/register-routes');

const app = registerRoutes(createApp({
  publicDir: path.join(__dirname, 'public'),
  adminDir: path.join(__dirname, 'admin'),
}));

// Agenda o lembrete mensal (verifica a cada minuto, hora de Luanda).
require('./core/notifications').startScheduler();

app.listen(config.port);
