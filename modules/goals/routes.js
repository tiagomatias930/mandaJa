'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const { HttpError, requireUser } = require('../../core/auth');

const PERIODS = ['daily', 'weekly', 'monthly'];
const uid = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

module.exports = function registerGoalRoutes(app) {
  app.get('/api/me/goals', async (ctx) => {
    const user = requireUser(ctx);
    return { body: { goals: store.state.goals.filter((goal) => goal.userId === user.id) } };
  });

  app.post('/api/me/goals', async (ctx) => {
    const user = requireUser(ctx);
    const name = String(ctx.body.name || '').trim();
    const targetAmount = Number(ctx.body.targetAmount);
    const contributionAmount = Number(ctx.body.contributionAmount);
    const period = String(ctx.body.period || 'monthly');
    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Indique um nome de meta válido.', 'INVALID_GOAL_NAME');
    if (!Number.isFinite(targetAmount) || targetAmount <= 0 || targetAmount > 1_000_000_000) {
      throw new HttpError(400, 'O valor da meta deve ser superior a zero.', 'INVALID_TARGET');
    }
    if (!Number.isFinite(contributionAmount) || contributionAmount <= 0 || contributionAmount > targetAmount) {
      throw new HttpError(400, 'O depósito periódico deve ser maior que zero e não pode exceder a meta.', 'INVALID_CONTRIBUTION');
    }
    if (!PERIODS.includes(period)) throw new HttpError(400, 'Escolha uma periodicidade diária, semanal ou mensal.', 'INVALID_PERIOD');
    const goal = { id: uid('goal'), userId: user.id, name, targetAmount, contributionAmount, period,
      savedAmount: 0, status: 'active', createdAt: new Date().toISOString() };
    store.state.goals.push(goal);
    store.save();
    return { status: 201, body: { goal } };
  });

  app.patch('/api/me/goals/:id', async (ctx) => {
    const user = requireUser(ctx);
    const goal = store.state.goals.find((item) => item.id === ctx.params.id && item.userId === user.id);
    if (!goal) throw new HttpError(404, 'Meta não encontrada.', 'GOAL_NOT_FOUND');
    if (ctx.body.status !== 'active' && ctx.body.status !== 'paused') throw new HttpError(400, 'Estado inválido.', 'INVALID_STATUS');
    goal.status = ctx.body.status;
    store.save();
    return { body: { goal } };
  });

  app.delete('/api/me/goals/:id', async (ctx) => {
    const user = requireUser(ctx);
    const index = store.state.goals.findIndex((item) => item.id === ctx.params.id && item.userId === user.id);
    if (index === -1) throw new HttpError(404, 'Meta não encontrada.', 'GOAL_NOT_FOUND');
    const [removed] = store.state.goals.splice(index, 1);
    store.state.deposits.forEach((deposit) => {
      if (deposit.userId === user.id && deposit.goalId === removed.id) {
        deposit.goalId = null;
      }
    });
    store.save();
    return { body: { ok: true, deletedId: removed.id } };
  });
};
