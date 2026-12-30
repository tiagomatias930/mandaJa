'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const TOKEN_KEY = 'mandaja_admin_token';
let token = localStorage.getItem(TOKEN_KEY);

const money = (v) => new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v || 0));
const dateFmt = (v) => v ? new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(v)) : '—';
function esc(t) { return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

const STATUS = {
  accepted: 'Confirmado', pending: 'Pendente', rejected: 'Recusado',
  failed: 'Recusado', cancelled: 'Cancelado', canceled: 'Cancelado', expired: 'Expirado',
};

function toast(message, type = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3600);
}

async function api(path, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (token && !options._cookieOnly) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = {};
  try { data = await response.json(); } catch { /* vazio */ }
  if (!response.ok) {
    const error = new Error(data?.error?.message || 'Operação falhada.');
    error.status = response.status;
    if (response.status === 401 && !options._skipLogoutOn401) logout({ revokeCookie: false });
    throw error;
  }
  return data;
}

function logout({ revokeCookie = true } = {}) {
  token = null;
  localStorage.removeItem(TOKEN_KEY);
  if (revokeCookie) {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  }
  $('#admin-app').hidden = true;
  $('#admin-auth').hidden = false;
  $('#admin-auth-error').hidden = true;
}

async function login(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  const btn = $('button[type=submit]', form);
  btn.disabled = true;
  $('#admin-auth-error').hidden = true;
  try {
    const result = await api('/api/auth/login', { method: 'POST', body: data });
    if (result.user.role !== 'admin') {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      throw new Error('Esta conta não tem permissões de administrador.');
    }
    token = result.token;
    localStorage.setItem(TOKEN_KEY, token);
    $('#admin-avatar').textContent = result.user.name.charAt(0).toUpperCase();
    $('#admin-name').textContent = result.user.name;
    $('#admin-email').textContent = result.user.email;
    $('#admin-auth').hidden = true;
    $('#admin-app').hidden = false;
    await loadAll();
  } catch (error) {
    $('#admin-auth-error').textContent = error.message;
    $('#admin-auth-error').hidden = false;
  } finally {
    btn.disabled = false;
  }
}

async function loadAll() {
  try {
    const [kpis, users, deposits, settings, notificationData, withdrawals, scheduleTickets, supportData] = await Promise.all([
      api('/api/admin/kpis'), api('/api/admin/users'),
      api('/api/admin/deposits'), api('/api/admin/settings'),
      api('/api/admin/notifications'),
      api('/api/admin/withdrawals'),
      api('/api/admin/schedule-tickets'),
      api('/api/admin/support'),
    ]);
    renderKpis(kpis);
    renderWithdraw(kpis.withdrawal);
    renderRecent(kpis.recentDeposits);
    renderUsers(users.users);
    renderDeposits(deposits.deposits);
    fillSettings(settings.settings);
    renderNotifications(notificationData);
    renderWithdrawals(withdrawals.withdrawals);
    renderScheduleTickets(scheduleTickets.tickets);
    renderSupportTickets(supportData.tickets || []);
  } catch (error) {
    if (error.status !== 401) toast(error.message, 'error');
  }
}

function renderScheduleTickets(tickets) {
  const body = $('#tickets-body');
  if (!body) return;
  const day = (value) => value ? `Depósito: dia ${value.depositDayOfMonth} · Levantamento: ${dateFmt(value.withdrawalDate)}` : 'Não definido';
  body.innerHTML = tickets.length ? tickets.map((ticket) => `<tr>
    <td><strong>${esc(ticket.userName)}</strong><small>${esc(ticket.userEmail)}</small></td>
    <td>${esc(day(ticket.currentSchedule))}</td><td>${esc(day(ticket.proposed))}</td>
    <td><span class="badge ${ticket.status === 'pending' ? 'pending' : ticket.status === 'approved' ? 'accepted' : 'rejected'}">${ticket.status === 'pending' ? 'Pendente' : ticket.status === 'approved' ? 'Aprovado' : 'Recusado'}</span>${ticket.reviewNote ? `<small>${esc(ticket.reviewNote)}</small>` : ''}</td>
    <td>${esc(dateFmt(ticket.createdAt))}</td><td>${ticket.status === 'pending' ? `<button class="btn small success" data-ticket="${esc(ticket.id)}" data-ticket-status="approved">Aprovar</button> <button class="btn small danger" data-ticket="${esc(ticket.id)}" data-ticket-status="rejected">Recusar</button>` : '—'}</td>
  </tr>`).join('') : '<tr><td colspan="6" class="hint">Ainda não há tickets de calendário.</td></tr>';
  $$('[data-ticket]').forEach((button) => button.addEventListener('click', async () => {
    const status = button.dataset.ticketStatus;
    const note = window.prompt(status === 'approved' ? 'Nota para o utilizador (opcional):' : 'Motivo da recusa:');
    if (note === null) return;
    try {
      await api(`/api/admin/schedule-tickets/${encodeURIComponent(button.dataset.ticket)}`, { method: 'PATCH', body: { status, note } });
      toast(status === 'approved' ? 'Calendário actualizado.' : 'Ticket recusado.', 'ok');
      await loadAll();
    } catch (error) { toast(error.message, 'error'); }
  }));
}

function renderSupportTickets(tickets) {
  const body = $('#support-body');
  if (!body) return;
  const catLabels = {
    bug_error: 'Erro / dificuldade',
    overpayment: 'Dinheiro a mais',
    correction: 'Correcção',
    delete_goal: 'Eliminar meta',
    delete_account: 'Eliminar conta',
    other: 'Outro',
  };
  const statusLabels = {
    open: 'Em aberto',
    in_progress: 'Em análise',
    resolved: 'Resolvido',
    closed: 'Fechado',
  };
  const badgeClass = (s) => (s === 'resolved' ? 'accepted' : s === 'closed' ? 'rejected' : 'pending');
  body.innerHTML = tickets.length ? tickets.map((t) => `<tr>
    <td><strong>${esc(t.userName)}</strong><small>${esc(t.userEmail)}</small></td>
    <td>${esc(catLabels[t.category] || t.category)}</td>
    <td><strong>${esc(t.subject)}</strong><small style="display:block;white-space:pre-line">${esc(t.message)}</small>${t.adminReply ? `<small style="display:block;color:#2f6bff">Resposta: ${esc(t.adminReply)}</small>` : ''}</td>
    <td><span class="badge ${badgeClass(t.status)}">${esc(statusLabels[t.status] || t.status)}</span></td>
    <td>${esc(dateFmt(t.createdAt))}</td>
    <td>
      <button class="btn small" data-support-id="${esc(t.id)}" data-support-status="in_progress">Analisar</button>
      <button class="btn small success" data-support-id="${esc(t.id)}" data-support-status="resolved">Resolver</button>
      <button class="btn small danger" data-support-id="${esc(t.id)}" data-support-status="closed">Fechar</button>
    </td>
  </tr>`).join('') : '<tr><td colspan="6" class="hint">Ainda não há pedidos de assistência.</td></tr>';
  $$('[data-support-id]').forEach((button) => button.addEventListener('click', async () => {
    const status = button.dataset.supportStatus;
    const reply = window.prompt('Resposta para o utilizador (opcional):', '');
    if (reply === null) return;
    try {
      await api(`/api/admin/support/${encodeURIComponent(button.dataset.supportId)}`, {
        method: 'PATCH',
        body: { status, ...(reply.trim() ? { adminReply: reply.trim() } : {}) },
      });
      toast('Pedido de assistência actualizado.', 'ok');
      await loadAll();
    } catch (error) { toast(error.message, 'error'); }
  }));
}

function renderWithdrawals(items) {
  const body = $('#withdrawals-body');
  if (!body) return;
  const labels = { pending: 'A aguardar aprovação', submitting: 'A confirmar com WiPay', processing: 'A aguardar banco', paid: 'Pago', approved: 'Aprovado', rejected: 'Recusado', failed: 'Verificação manual' };
  body.innerHTML = items.length ? items.map((w) => `<tr>
    <td><strong>${esc(w.userName)}</strong></td><td>${money(w.amount)} AOA${w.feeAmount !== undefined ? `<br><small>Taxa 1%: ${money(w.feeAmount)} · Líquido: ${money(w.netAmount)} AOA</small>` : ''}</td><td>${esc(w.ibanMasked || '—')}</td>
    <td><span class="badge ${esc(w.status)}">${labels[w.status] || esc(w.status)}</span>${w.reason ? `<small>${esc(w.reason)}</small>` : ''}${w.lastError ? `<small class="error-text">${esc(w.lastError)}</small>` : ''}</td>
    <td>${esc(dateFmt(w.createdAt))}</td><td>${w.status === 'pending' ? `<button class="btn small success" data-review="${esc(w.id)}" data-decision="approved">Aprovar</button> <button class="btn small danger" data-review="${esc(w.id)}" data-decision="rejected">Negar</button>` : '—'}</td></tr>`).join('')
    : '<tr><td colspan="6" class="hint">Sem pedidos de levantamento.</td></tr>';
  $$('[data-review]').forEach((button) => button.addEventListener('click', async () => {
    const decision = button.dataset.decision;
    const reason = window.prompt(decision === 'approved' ? 'Justificação da aprovação:' : 'Motivo da recusa:');
    if (reason === null) return;
    try {
      const result = await api(`/api/admin/withdrawals/${encodeURIComponent(button.dataset.review)}`, { method: 'PATCH', body: { status: decision, reason } });
      toast(decision === 'approved' ? 'Levantamento enviado à WiPay.' : 'Levantamento recusado.', 'ok');
      await loadAll();
    } catch (error) { toast(error.message, 'error'); }
  }));
}

function renderKpis(k) {
  const cards = [
    { label: 'Total poupado', value: `${money(k.money.totalSaved)} AOA`, meta: `${money(k.money.monthSaved)} AOA este mês`, pct: 100 },
    { label: 'Depósitos confirmados', value: k.deposits.accepted, meta: `${k.deposits.pending} pendentes · ${k.deposits.rejected} recusados`, pct: k.deposits.conversion },
    { label: 'Utilizadores activos', value: k.users.active, meta: `${k.users.blocked} bloqueados · ${k.users.total} no total`, pct: k.users.total ? Math.round(k.users.active / k.users.total * 100) : 0 },
    { label: 'Taxa de conversão', value: `${k.deposits.conversion}%`, meta: 'Pagamentos aprovados / finalizados', pct: k.deposits.conversion },
  ];
  $('#kpis').innerHTML = cards.map((c) => `<div class="kpi">
    <div class="label">${esc(c.label)}</div><div class="value">${esc(c.value)}</div>
    <div class="meta">${esc(c.meta)}</div><div class="bar"><span style="width:${Math.max(0, Math.min(100, c.pct))}%"></span></div>
  </div>`).join('');
}

function renderWithdraw(w) {
  const days = w.daysRemaining;
  const label = days === null ? 'A definir' : days > 0 ? `Faltam ${days} dias` : days === 0 ? 'É hoje!' : 'Já disponível';
  $('#withdraw-info').innerHTML = `
    <div class="big-date">${esc(label)}</div>
    <div class="row"><span>Data</span><strong>${esc(dateFmt(w.date))}</strong></div>
    <div class="row"><span>Método</span><strong>${esc(w.method)}</strong></div>
    <div class="row"><span>Acesso dos utilizadores</span><strong>${w.accessBlocked ? 'Bloqueado' : 'Normal'}</strong></div>`;
}

function renderRecent(list) {
  $('#recent-deposits').innerHTML = list.length ? list.map((d) => `
    <div class="mini-item"><div><strong>${esc(d.userName)}</strong><small>${esc(d.referenceId)} · ${esc(dateFmt(d.createdAt))}</small></div>
    <div style="text-align:right"><strong>${money(d.amount)} AOA</strong><br><span class="badge ${d.status}">${STATUS[d.status] || d.status}</span></div></div>`).join('')
    : '<p class="hint">Sem actividade registada.</p>';
}

function renderUsers(users) {
  $('#users-body').innerHTML = users.map((u) => `
    <tr>
      <td><strong>${esc(u.name)}${u.role === 'admin' ? ' <span class="badge admin">admin</span>' : ''}</strong><small>${esc(u.email)}</small></td>
      <td>${esc(u.phone)}</td>
      <td><strong>${money(u.balance)} AOA</strong></td>
      <td>${u.depositsCount}</td>
      <td><span class="badge ${u.role === 'admin' ? 'admin' : u.blocked ? 'blocked' : 'active'}">${u.role === 'admin' ? 'admin' : u.blocked ? 'bloqueado' : 'activo'}</span></td>
      <td>${u.role === 'admin' ? '—' : `<button class="btn small ${u.blocked ? 'success' : 'danger'}" data-block="${esc(u.id)}" data-value="${!u.blocked}">${u.blocked ? 'Desbloquear' : 'Bloquear'}</button>`}</td>
    </tr>`).join('');

  $$('[data-block]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      await api(`/api/admin/users/${encodeURIComponent(btn.dataset.block)}/block`, {
        method: 'PATCH', body: { blocked: btn.dataset.value === 'true' },
      });
      toast(btn.dataset.value === 'true' ? 'Utilizador bloqueado.' : 'Utilizador desbloqueado.', 'ok');
      await loadAll();
    } catch (error) { toast(error.message, 'error'); }
  }));
}

function renderDeposits(deposits) {
  $('#deposits-body').innerHTML = deposits.length ? deposits.map((d) => `
    <tr><td><strong>${esc(d.referenceId)}</strong></td><td>${esc(d.userName)}</td>
    <td><strong>${money(d.amount)} AOA</strong></td>
    <td><span class="badge ${d.status}">${STATUS[d.status] || d.status}</span></td>
    <td>${esc(dateFmt(d.statusDatetime || d.createdAt))}</td></tr>`).join('')
    : '<tr><td colspan="5" class="hint">Sem depósitos registados.</td></tr>';
}

function renderNotifications(data) {
  const s = data.stats;
  const cards = [
    { label: 'Próximo envio', value: s.nextSendAt ? dateFmt(s.nextSendAt) : 'Desactivado', meta: s.enabled ? 'Lembrete automático activo' : 'Lembrete desactivado', pct: s.enabled ? 100 : 0 },
    { label: 'E-mails enviados', value: s.emailsSent, meta: `${s.failed} falhas`, pct: 100 },
    { label: 'Último envio', value: s.lastSentAt ? dateFmt(s.lastSentAt) : 'Nunca', meta: 'Registo mais recente', pct: 100 },
    { label: 'Avisos por ler', value: s.inAppUnread, meta: 'Notificações na app', pct: 100 },
  ];
  $('#notification-kpis').innerHTML = cards.map((c) => `<div class="kpi">
    <div class="label">${esc(c.label)}</div><div class="value">${esc(c.value)}</div>
    <div class="meta">${esc(c.meta)}</div><div class="bar"><span style="width:${c.pct}%"></span></div>
  </div>`).join('');

  const form = $('#reminder-form');
  const r = data.settings;
  form.elements.enabled.checked = !!r.enabled;
  form.elements.time.value = r.time;
  form.elements.subject.value = r.subject;
  form.elements.message.value = r.message;
  $('#provider-mode').textContent = !s.emailConfigured
    ? 'Envio de e-mail indisponível. Configure RESEND_API_KEY no servidor.'
    : 'Integração com a Resend activa.';

  $('#reminder-log').innerHTML = data.log.length ? data.log.slice(0, 12).map((l) => `
    <div class="log-item"><div><strong>${esc(l.to)}</strong><small>${esc(dateFmt(l.at))} · ${l.kind === 'test' ? 'teste' : l.kind === 'verification' ? 'confirmação de e-mail' : l.kind === 'notification' ? 'notificação' : l.manual ? 'manual' : 'automático'}${l.error ? ' · ' + esc(l.error) : ''}</small></div>
    <span class="badge ${l.status}">${l.status === 'sent' ? 'enviado' : 'falha'}</span></div>`).join('')
    : '<p class="hint">Sem envios registados.</p>';
}

function fillSettings(s) {
  $('#settings-form').elements.withdrawalDate.value = s.withdrawalDate;
  $('#settings-form').elements.depositDayOfMonth.value = String(s.depositDayOfMonth || s.reminder?.dayOfMonth || 1);
  $('#settings-form').elements.accessBlocked.checked = !!s.accessBlocked;
}

function go(section) {
  $$('.side-nav button').forEach((b) => b.classList.toggle('active', b.dataset.section === section));
  $$('.section').forEach((s) => s.classList.toggle('active', s.id === `section-${section}`));
  const titles = {
    overview: ['Visão geral', 'Acompanhe a actividade da carteira.'],
    users: ['Utilizadores', 'Gestão de contas e acessos — bloqueie ou desbloqueie o acesso à carteira.'],
    deposits: ['Depósitos', 'Todas as transacções registadas na plataforma.'],
    withdrawals: ['Pedidos de levantamento', 'Analise cada pedido e registe uma justificação para a decisão.'],
    tickets: ['Tickets de calendário', 'Analise os pedidos de alteração dos calendários individuais.'],
    support: ['Assistência', 'Responda aos pedidos de suporte, erros, correcções e eliminação de conta.'],
    settings: ['Definições gerais', 'Configure o dia mensal do depósito e a data de levantamento para todos os utilizadores.'],
    notifications: ['Lembretes e notificações', 'Defina quando o app envia e-mail e avisos para o utilizador fazer o depósito mensal.'],
  };
  $('#page-title').textContent = titles[section][0];
  $('#page-sub').textContent = titles[section][1];
}

function bind() {
  $('#admin-login-form').addEventListener('submit', (e) => { e.preventDefault(); login(e.target); });
  $('#admin-logout').addEventListener('click', () => logout());
  $$('.side-nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.section)));
  $('#reload-btn').addEventListener('click', async () => { await loadAll(); toast('Dados actualizados.', 'ok'); });
  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const body = {
      withdrawalDate: form.elements.withdrawalDate.value,
      depositDayOfMonth: Number(form.elements.depositDayOfMonth.value),
      accessBlocked: form.elements.accessBlocked.checked,
    };
    const status = $('#settings-status');
    status.hidden = true;
    try {
      await api('/api/admin/settings', { method: 'PUT', body });
      status.textContent = 'Definições guardadas com sucesso.';
      status.classList.remove('error');
      status.hidden = false;
      await loadAll();
      toast('Definições guardadas.', 'ok');
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      status.hidden = false;
    }
  });

  $('#reminder-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const body = {
      enabled: form.elements.enabled.checked,
      time: form.elements.time.value,
      subject: form.elements.subject.value,
      message: form.elements.message.value,
    };
    const status = $('#reminder-status');
    status.hidden = true;
    try {
      await api('/api/admin/notifications/settings', { method: 'PUT', body });
      status.textContent = 'Configuração guardada.';
      status.classList.remove('error');
      status.hidden = false;
      await loadAll();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      status.hidden = false;
    }
  });

  $('#send-reminder-btn').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    const result = $('#send-result');
    result.hidden = true;
    try {
      const data = await api('/api/admin/notifications/send', { method: 'POST' });
      if (data.skipped) {
        result.textContent = data.reason;
        result.classList.add('error');
      } else {
        result.textContent = `${data.sent} destinatário(s) · ${data.failed} falha(s)`;
        result.classList.remove('error');
        toast('Lembrete processado.', 'ok');
        await loadAll();
      }
      result.hidden = false;
    } catch (error) {
      result.textContent = error.message;
      result.classList.add('error');
      result.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  $('#email-test-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = $('#email-test-status');
    const button = $('button[type=submit]', form);
    status.hidden = true;
    button.disabled = true;
    try {
      await api('/api/admin/notifications/test-email', {
        method: 'POST', body: { email: form.elements.email.value },
      });
      status.textContent = `E-mail de teste enviado para ${form.elements.email.value}.`;
      status.classList.remove('error');
      toast('E-mail de teste enviado.', 'ok');
      await loadAll();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
    } finally {
      status.hidden = false;
      button.disabled = false;
    }
  });

  for (let day = 1; day <= 31; day++) {
    $('#deposit-day').insertAdjacentHTML('beforeend', `<option value="${day}">${day}</option>`);
  }
}

bind();
$('#today').textContent = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
// Validar sempre a sessão activa do servidor (cookie HttpOnly) antes de
// confiar num token antigo em localStorage, evitando auto-login cruzado.
api('/api/auth/me', { _cookieOnly: true, _skipLogoutOn401: true }).then((r) => {
  if (r.user.role !== 'admin') return logout({ revokeCookie: false });
  token = '';
  $('#admin-avatar').textContent = r.user.name.charAt(0).toUpperCase();
  $('#admin-name').textContent = r.user.name;
  $('#admin-email').textContent = r.user.email;
  $('#admin-auth').hidden = true;
  $('#admin-app').hidden = false;
  loadAll();
}).catch(() => logout({ revokeCookie: false }));
