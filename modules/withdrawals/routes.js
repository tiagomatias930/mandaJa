'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const { HttpError, requireUser, requireAdmin } = require('../../core/auth');
const notifications = require('../../core/notifications');
const {
  availableBalance, hasActiveWithdrawal, withdrawalDateFor, withdrawalAvailable, normalizeAngolaIban, maskIban,
} = require('../../core/withdrawals');

const WITHDRAWAL_FEE_RATE = 0.01;
const ESTIMATED_PAYOUT_MINUTES = 10;
const ESTIMATED_PAYOUT_MS = ESTIMATED_PAYOUT_MINUTES * 60 * 1000;
const MAX_PROOF_BYTES = 3 * 1024 * 1024;
const ALLOWED_PROOF_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
]);

function parseProofPayload(rawProof) {
  if (!rawProof || typeof rawProof !== 'object') return null;
  const dataUrl = String(rawProof.dataUrl || '').trim();
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new HttpError(400, 'Formato de comprovativo inválido. Envie imagem (PNG, JPG, WEBP) ou PDF.', 'INVALID_PROOF');
  }
  const type = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_PROOF_TYPES.has(type)) {
    throw new HttpError(400, 'Tipo de ficheiro não suportado. Use PNG, JPG, WEBP ou PDF.', 'INVALID_PROOF_TYPE');
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_PROOF_BYTES) {
    throw new HttpError(400, 'O comprovativo deve ter no máximo 3 MB.', 'PROOF_TOO_LARGE');
  }
  const rawName = String(rawProof.name || 'comprovativo').trim().slice(0, 120);
  const name = rawName.replace(/[^\w.\- ()]/g, '_') || 'comprovativo';
  return {
    name,
    type,
    size: buffer.length,
    dataUrl: `data:${type};base64,${buffer.toString('base64')}`,
    uploadedAt: new Date().toISOString(),
  };
}

function publicWithdrawal(item, { includeIban = false } = {}) {
  const { iban, proof, ...safe } = item;
  const gross = Number(safe.amount || 0);
  const feeAmount = safe.feeAmount !== undefined ? Number(safe.feeAmount) : Number((gross * WITHDRAWAL_FEE_RATE).toFixed(2));
  const netAmount = safe.netAmount !== undefined ? Number(safe.netAmount) : Number((gross - feeAmount).toFixed(2));
  const owner = store.state.users.find((user) => user.id === item.userId);
  const hasProof = Boolean(proof?.dataUrl);
  return {
    ...safe,
    ...(includeIban ? { iban: iban || null } : {}),
    userPhone: item.userPhone || owner?.phone || null,
    feeRate: safe.feeRate !== undefined ? Number(safe.feeRate) : WITHDRAWAL_FEE_RATE,
    feeAmount,
    netAmount,
    estimatedMinutes: Number(safe.estimatedMinutes || ESTIMATED_PAYOUT_MINUTES),
    estimatedCompleteAt: safe.estimatedCompleteAt || null,
    ibanMasked: item.ibanMasked || maskIban(iban) || null,
    hasProof,
    proofName: hasProof ? (proof.name || 'comprovativo') : null,
    proofType: hasProof ? (proof.type || null) : null,
    proofUrl: hasProof ? `/api/withdrawals/${item.id}/proof` : null,
  };
}

module.exports = function registerWithdrawalRoutes(app) {
  app.get('/api/me/withdrawals', async (ctx) => {
    const user = requireUser(ctx);
    return {
      body: {
        withdrawals: store.state.withdrawals
          .filter((item) => item.userId === user.id)
          .map(publicWithdrawal),
      },
    };
  });

  app.post('/api/me/withdrawals', async (ctx) => {
    const user = requireUser(ctx);
    if (!withdrawalAvailable(user.id)) {
      throw new HttpError(403, `Os levantamentos estarão disponíveis a partir de ${withdrawalDateFor(user.id)}.`, 'WITHDRAWAL_NOT_OPEN');
    }
    const amount = Number(ctx.body.amount);
    const balance = availableBalance(user.id);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      throw new HttpError(400, 'O valor deve ser superior a zero e não pode exceder o saldo disponível.', 'INVALID_WITHDRAWAL_AMOUNT');
    }
    if (hasActiveWithdrawal(user.id)) {
      throw new HttpError(409, 'Já existe um pedido de levantamento em análise ou processamento.', 'WITHDRAWAL_PENDING');
    }
    const enteredIban = String(ctx.body.iban || '').trim();
    const iban = enteredIban ? normalizeAngolaIban(enteredIban) : user.withdrawalIban;
    if (!iban) throw new HttpError(400, 'Indique um IBAN angolano válido (AO06 seguido de 21 dígitos).', 'INVALID_IBAN');
    if (enteredIban) {
      const ibanTaken = store.state.users.some(
        (u) => u.id !== user.id && String(u.withdrawalIban || '').replace(/\s+/g, '').toUpperCase() === iban,
      );
      if (ibanTaken) {
        throw new HttpError(409, 'Já existe uma conta com este IBAN.', 'IBAN_TAKEN');
      }
      user.withdrawalIban = iban;
    }

    const grossAmount = Number(amount.toFixed(2));
    const feeAmount = Number((grossAmount * WITHDRAWAL_FEE_RATE).toFixed(2));
    const netAmount = Number((grossAmount - feeAmount).toFixed(2));
    if (netAmount <= 0) {
      throw new HttpError(400, 'O valor líquido após a taxa de 1% deve ser superior a zero.', 'INVALID_WITHDRAWAL_AMOUNT');
    }

    const now = new Date();
    const estimatedCompleteAt = new Date(now.getTime() + ESTIMATED_PAYOUT_MS).toISOString();

    const item = {
      id: `wd_${crypto.randomBytes(8).toString('hex')}`,
      userId: user.id,
      userPhone: user.phone || null,
      amount: grossAmount,
      feeRate: WITHDRAWAL_FEE_RATE,
      feeAmount,
      netAmount,
      method: 'Transferência bancária · Manual',
      iban,
      ibanMasked: maskIban(iban),
      status: 'pending',
      reason: null,
      statusReason: null,
      estimatedMinutes: ESTIMATED_PAYOUT_MINUTES,
      estimatedCompleteAt,
      createdAt: now.toISOString(),
      reviewedAt: null,
      reviewedBy: null,
      paidAt: null,
      cashoutReference: `MDJ-WD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      wipayId: null,
      proof: null,
    };
    store.state.withdrawals.push(item);
    store.save();

    const admins = store.state.users.filter((u) => (u.role === 'admin' || u.role === 'finance') && !u.blocked);
    for (const admin of admins) {
      notifications.addNotification(admin.id, {
        title: 'Novo pedido de levantamento',
        body: `${user.name} pediu ${grossAmount.toLocaleString('pt-PT')} AOA (líquido: ${netAmount.toLocaleString('pt-PT')} AOA). IBAN: ${iban} · Tel: ${user.phone || '—'}.`,
        type: 'withdrawal',
        data: { withdrawalId: item.id, iban, phone: user.phone || null },
        url: '/admin',
      });
    }
    notifications.addNotification(user.id, {
      title: 'Levantamento solicitado',
      body: `O seu pedido de ${grossAmount.toLocaleString('pt-PT')} AOA foi enviado ao administrador. Tempo estimado de conclusão: ${ESTIMATED_PAYOUT_MINUTES} minutos.`,
      type: 'withdrawal',
      data: { withdrawalId: item.id, status: item.status, estimatedCompleteAt },
      url: '/application?screen=withdrawals',
    });

    return { status: 201, body: { withdrawal: publicWithdrawal(item) } };
  });

  app.get('/api/withdrawals/:id/proof', async (ctx) => {
    const user = requireUser(ctx);
    const item = store.state.withdrawals.find((entry) => entry.id === ctx.params.id);
    if (!item) throw new HttpError(404, 'Pedido de levantamento não encontrado.', 'WITHDRAWAL_NOT_FOUND');
    const isAdmin = user.role === 'admin' || user.role === 'finance';
    if (!isAdmin && item.userId !== user.id) {
      throw new HttpError(403, 'Sem permissão para aceder a este comprovativo.', 'FORBIDDEN');
    }
    if (!item.proof?.dataUrl) {
      throw new HttpError(404, 'Comprovativo não encontrado.', 'PROOF_NOT_FOUND');
    }
    return {
      body: {
        proof: {
          name: item.proof.name || 'comprovativo',
          type: item.proof.type || 'application/octet-stream',
          size: item.proof.size || null,
          dataUrl: item.proof.dataUrl,
          uploadedAt: item.proof.uploadedAt || null,
        },
      },
    };
  });

  app.get('/api/admin/withdrawals', async (ctx) => {
    requireAdmin(ctx);
    return {
      body: {
        withdrawals: [...store.state.withdrawals]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((item) => {
            const owner = store.state.users.find((user) => user.id === item.userId);
            return {
              ...publicWithdrawal(item, { includeIban: true }),
              userName: owner?.name || '—',
              userPhone: item.userPhone || owner?.phone || null,
              lastError: item.lastError || null,
            };
          }),
      },
    };
  });

  app.patch('/api/admin/withdrawals/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const item = store.state.withdrawals.find((entry) => entry.id === ctx.params.id);
    if (!item) throw new HttpError(404, 'Pedido de levantamento não encontrado.', 'WITHDRAWAL_NOT_FOUND');
    if (item.status !== 'pending') throw new HttpError(409, 'Este pedido já foi concluído.', 'WITHDRAWAL_ALREADY_REVIEWED');

    const rawDecision = String(ctx.body.status || '');
    const decision = rawDecision === 'approved' ? 'paid' : rawDecision;
    const reason = String(ctx.body.reason || '').trim();
    if (!['paid', 'rejected'].includes(decision)) throw new HttpError(400, 'A decisão deve ser confirmar ou negar.', 'INVALID_DECISION');

    if (decision === 'rejected') {
      if (reason.length < 10 || reason.length > 500) {
        throw new HttpError(400, 'Explique a decisão em pelo menos 10 caracteres.', 'REASON_REQUIRED');
      }
      item.status = 'rejected';
      item.reason = reason;
      item.reviewedAt = new Date().toISOString();
      item.statusDatetime = item.reviewedAt;
      item.reviewedBy = admin.id;
      item.reviewedByName = admin.name || admin.email || 'Admin';
      item.reviewedByRole = admin.role;
      item.ibanMasked = item.ibanMasked || maskIban(item.iban);
      delete item.iban;
      store.save();
      notifications.addNotification(item.userId, {
        title: 'Pedido de levantamento recusado',
        body: `${Number(item.amount).toLocaleString('pt-PT')} AOA. Motivo: ${reason}`,
        type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/application?screen=withdrawals',
      });
      return { body: { withdrawal: publicWithdrawal(item) } };
    }

    if (admin.role === 'finance') {
      const limit = Number(admin.approvalLimit || 0);
      if (limit > 0 && Number(item.amount) > limit) {
        throw new HttpError(
          403,
          `Este levantamento excede o seu limite de aprovação (${limit.toLocaleString('pt-PT')} AOA). Peça ao administrador principal.`,
          'APPROVAL_LIMIT_EXCEEDED',
        );
      }
    }
    if (Number(item.amount) > availableBalance(item.userId)) {
      throw new HttpError(409, 'O saldo disponível já não cobre este pedido.', 'INSUFFICIENT_BALANCE');
    }

    const proof = parseProofPayload(ctx.body.proof);
    if (!proof) {
      throw new HttpError(400, 'Anexe o comprovativo de pagamento antes de confirmar o levantamento.', 'PROOF_REQUIRED');
    }

    const nowIso = new Date().toISOString();
    const cashoutAmount = item.netAmount !== undefined
      ? Number(item.netAmount)
      : Number((Number(item.amount) * (1 - WITHDRAWAL_FEE_RATE)).toFixed(2));

    item.status = 'paid';
    item.method = 'Transferência bancária · Manual';
    item.reason = reason || 'Transferência manual confirmada com comprovativo.';
    item.reviewedAt = nowIso;
    item.paidAt = nowIso;
    item.statusDatetime = nowIso;
    item.reviewedBy = admin.id;
    item.reviewedByName = admin.name || admin.email || 'Admin';
    item.reviewedByRole = admin.role;
    item.proof = proof;
    item.ibanMasked = item.ibanMasked || maskIban(item.iban);
    delete item.iban;
    item.lastError = null;
    store.save();

    notifications.addNotification(item.userId, {
      title: 'Levantamento confirmado',
      body: `A transferência de ${cashoutAmount.toLocaleString('pt-PT')} AOA (líquido após taxa de 1%) foi concluída. O comprovativo está disponível em Levantamentos.`,
      type: 'withdrawal',
      data: { withdrawalId: item.id, status: item.status, hasProof: true },
      url: '/application?screen=withdrawals',
    });

    return { body: { withdrawal: publicWithdrawal(item, { includeIban: true }) } };
  });
};
