'use strict';

module.exports = function registerRoutes(app) {
  require('./routes/auth')(app);
  require('./routes/user')(app);
  require('./routes/admin')(app);
  require('./routes/webhook')(app);
  require('../modules/goals/routes')(app);
  require('../modules/budgets/routes')(app);
  require('../modules/withdrawals/routes')(app);
  require('../modules/notifications/routes')(app);
  require('../modules/support/routes')(app);
  return app;
};
