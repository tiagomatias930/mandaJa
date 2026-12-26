'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Bell,
  CheckCircle2,
  Headphones,
  LayoutDashboard,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Settings,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { BrandWaveLogo, fmtAOA } from '../orcamento/components/Charts';

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  catch { return iso || '—'; }
};

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error?.message || data.error || 'Ocorreu um erro.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export default function AdminApp() {
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState('dashboard');
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [toastMsg, setToastMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const [kpis, setKpis] = useState(null);
  const [users, setUsers] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [settings, setSettings] = useState({ depositDayOfMonth: 1, withdrawalDate: '', accessBlocked: false });
  const [notifSettings, setNotifSettings] = useState({ enabled: true, dayOfMonth: 1, time: '09:00', subject: '', message: '' });
  const [tickets, setTickets] = useState([]);

  const showToast = useCallback((message, tone = 'ok') => {
    setToastMsg({ message, tone });
    setTimeout(() => setToastMsg(null), 3600);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [k, u, d, s, n, w, sp] = await Promise.all([
        api('/api/admin/kpis'),
        api('/api/admin/users'),
        api('/api/admin/deposits'),
        api('/api/admin/settings'),
        api('/api/admin/notifications'),
        api('/api/admin/withdrawals'),
        api('/api/admin/support'),
      ]);
      setKpis(k);
      setUsers(u.users || []);
      setDeposits(d.deposits || []);
      if (s.settings) setSettings(s.settings);
      if (n.reminder) setNotifSettings(n.reminder);
      setWithdrawals(w.withdrawals || []);
      setTickets(sp.tickets || []);
      setAuthed(true);
    } catch (err) {
      if (err.status === 401 || err.status === 403) setAuthed(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: loginForm });
      await loadAll();
      showToast('Sessão administrativa iniciada.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => null);
    setAuthed(false);
  };

  const handleToggleBlock = async (user) => {
    try {
      await api(`/api/admin/users/${encodeURIComponent(user.id)}/block`, {
        method: 'PATCH',
        body: { blocked: !user.blocked },
      });
      await loadAll();
      showToast(user.blocked ? 'Utilizador desbloqueado.' : 'Utilizador bloqueado.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleReviewWithdrawal = async (id, status) => {
    const reason = status === 'rejected' ? window.prompt('Motivo da recusa:') || '' : '';
    try {
      await api(`/api/admin/withdrawals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status, reason },
      });
      await loadAll();
      showToast(status === 'approved' ? 'Levantamento aprovado!' : 'Levantamento recusado.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/admin/settings', { method: 'PUT', body: settings });
      showToast('Definições guardadas!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNotifs = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/admin/notifications/settings', { method: 'PUT', body: notifSettings });
      showToast('Configuração de lembretes guardada!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReminderNow = async () => {
    setBusy(true);
    try {
      await api('/api/admin/notifications/send', { method: 'POST' });
      showToast('Lembrete enviado aos utilizadores ativos!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReplyTicket = async (id) => {
    const reply = window.prompt('Escreva a resposta ao utilizador:');
    if (!reply) return;
    try {
      await api(`/api/admin/support/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { reply, status: 'answered' },
      });
      await loadAll();
      showToast('Resposta enviada!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  if (checking) {
    return (
      <div className="orc-lock">
        <div className="orc-lock-card">
          <p style={{ margin: 0, color: '#5e6678', fontWeight: 600 }}>A carregar painel administrativo…</p>
        </div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="orc-lock">
        <form className="orc-card" onSubmit={handleLogin} style={{ maxWidth: 420, width: '100%', padding: 30, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
            <BrandWaveLogo />
            <div>
              <strong style={{ fontSize: 17, display: 'block' }}>MandaJá Admin</strong>
              <span style={{ fontSize: 12, color: '#4b3ff5', fontWeight: 700 }}>Acesso restrito</span>
            </div>
          </div>
          <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={loginForm.email} onChange={(e) => setLoginForm((p) => ({ ...p, email: e.target.value }))} /></label>
          <label className="orc-field"><span>Palavra-passe</span><input className="orc-input" type="password" required value={loginForm.password} onChange={(e) => setLoginForm((p) => ({ ...p, password: e.target.value }))} /></label>
          <button type="submit" disabled={busy} className="orc-btn-dark" style={{ width: '100%' }}>
            <Lock size={15} /> Entrar no painel
          </button>
          {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
        </form>
      </div>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Resumo', icon: LayoutDashboard },
    { id: 'users', label: 'Utilizadores', icon: Users },
    { id: 'deposits', label: 'Depósitos', icon: ArrowDownToLine },
    { id: 'withdrawals', label: 'Levantamentos', icon: Wallet },
    { id: 'notifications', label: 'Lembretes', icon: Bell },
    { id: 'support', label: 'Suporte', icon: Headphones },
    { id: 'settings', label: 'Definições', icon: Settings },
  ];

  return (
    <div className="orc-shell">
      <aside className="orc-sidebar">
        <div>
          <BrandWaveLogo />
          <nav className="orc-nav">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" title={label} onClick={() => setTab(id)} className={`orc-nav-btn ${tab === id ? 'active' : ''}`}>
                <Icon size={19} />
              </button>
            ))}
          </nav>
        </div>
        <button type="button" onClick={handleLogout} className="orc-nav-btn" title="Sair">
          <LogOut size={19} />
        </button>
      </aside>

      <div className="orc-main-col">
        <header className="orc-topbar">
          <strong style={{ fontSize: 16 }}>MandaJá <span style={{ color: '#4b3ff5' }}>Admin</span></strong>
          <div className="orc-topbar-right">
            <button type="button" className="orc-btn-soft" onClick={loadAll}><RefreshCw size={14} /> Atualizar</button>
          </div>
        </header>

        <main className="orc-content">
          {tab === 'dashboard' && (
            <>
              <div className="orc-page-head">
                <div>
                  <h1>Visão Geral</h1>
                  <p>Métricas principais da carteira digital MandaJá.</p>
                </div>
              </div>
              <div className="orc-accent-grid">
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#8BA8FA' }}>Total poupado</div>
                  <div className="orc-accent-body"><strong style={{ fontSize: 20 }}>{fmtAOA(kpis?.totalSaved)}</strong></div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#6BE79F' }}>Utilizadores ativos</div>
                  <div className="orc-accent-body"><strong>{kpis?.activeUsers ?? users.length}</strong></div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#FFE27A' }}>Depósitos pendentes</div>
                  <div className="orc-accent-body"><strong>{kpis?.pendingDeposits ?? 0}</strong></div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#F59E70' }}>Levantamentos pendentes</div>
                  <div className="orc-accent-body"><strong>{withdrawals.filter((w) => w.status === 'pending').length}</strong></div>
                </div>
              </div>
            </>
          )}

          {tab === 'users' && (
            <div className="orc-card orc-table-card">
              <div className="orc-toolbar"><strong>Utilizadores ({users.length})</strong></div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead><tr><th>Nome</th><th>Email</th><th>Verificado</th><th>Estado</th><th style={{ textAlign: 'right' }}>Ação</th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.name}</strong></td>
                        <td>{u.email}</td>
                        <td><span className={`orc-pill ${u.emailVerified === false ? 'amber' : 'mint'}`}>{u.emailVerified === false ? 'Não' : 'Sim'}</span></td>
                        <td><span className={`orc-pill ${u.blocked ? 'coral' : 'mint'}`}>{u.blocked ? 'Bloqueado' : 'Ativo'}</span></td>
                        <td style={{ textAlign: 'right' }}>
                          {u.role !== 'admin' ? (
                            <button type="button" className="orc-btn-soft" onClick={() => handleToggleBlock(u)}>
                              {u.blocked ? 'Desbloquear' : 'Bloquear'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'deposits' && (
            <div className="orc-card orc-table-card">
              <div className="orc-toolbar"><strong>Depósitos ({deposits.length})</strong></div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead><tr><th>Ref.</th><th>Origem</th><th>Data</th><th>Valor</th><th>Estado</th></tr></thead>
                  <tbody>
                    {deposits.map((d) => (
                      <tr key={d.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{d.referenceId}</td>
                        <td>{d.budgetRef ? <span className="orc-pill blue">Orçamento</span> : 'Carteira'}</td>
                        <td>{fmtDate(d.createdAt)}</td>
                        <td><strong>{fmtAOA(d.amount)}</strong></td>
                        <td><span className={`orc-pill ${d.status === 'accepted' ? 'mint' : d.status === 'pending' ? 'amber' : 'coral'}`}>{d.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'withdrawals' && (
            <div className="orc-card orc-table-card">
              <div className="orc-toolbar"><strong>Levantamentos ({withdrawals.length})</strong></div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead><tr><th>Utilizador</th><th>IBAN</th><th>Valor</th><th>Estado</th><th style={{ textAlign: 'right' }}>Decisão</th></tr></thead>
                  <tbody>
                    {withdrawals.map((w) => (
                      <tr key={w.id}>
                        <td>{w.userName || w.userId}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{w.ibanMasked || w.iban || '—'}</td>
                        <td><strong>{fmtAOA(w.amount)}</strong></td>
                        <td><span className={`orc-pill ${w.status === 'paid' ? 'mint' : w.status === 'pending' ? 'amber' : 'coral'}`}>{w.status}</span></td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {w.status === 'pending' ? (
                            <>
                              <button type="button" className="orc-pill mint" style={{ border: 0, cursor: 'pointer', marginRight: 6 }} onClick={() => handleReviewWithdrawal(w.id, 'approved')}><CheckCircle2 size={13} /> Aprovar</button>
                              <button type="button" className="orc-pill coral" style={{ border: 0, cursor: 'pointer' }} onClick={() => handleReviewWithdrawal(w.id, 'rejected')}><XCircle size={13} /> Recusar</button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'notifications' && (
            <form className="orc-card" onSubmit={handleSaveNotifs} style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0 }}>Lembretes mensais</h2>
              <div className="orc-bento-row" style={{ gap: 12 }}>
                <label className="orc-field"><span>Dia do mês</span><input className="orc-input" type="number" min={1} max={31} value={notifSettings.dayOfMonth} onChange={(e) => setNotifSettings((p) => ({ ...p, dayOfMonth: Number(e.target.value) }))} /></label>
                <label className="orc-field"><span>Hora (Luanda)</span><input className="orc-input" value={notifSettings.time} onChange={(e) => setNotifSettings((p) => ({ ...p, time: e.target.value }))} /></label>
              </div>
              <label className="orc-field"><span>Assunto</span><input className="orc-input" value={notifSettings.subject} onChange={(e) => setNotifSettings((p) => ({ ...p, subject: e.target.value }))} /></label>
              <label className="orc-field"><span>Mensagem</span><textarea className="orc-input" rows={4} value={notifSettings.message} onChange={(e) => setNotifSettings((p) => ({ ...p, message: e.target.value }))} /></label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" disabled={busy} className="orc-btn-dark">Guardar</button>
                <button type="button" disabled={busy} className="orc-btn-indigo" onClick={handleSendReminderNow}><Send size={14} /> Enviar agora</button>
              </div>
            </form>
          )}

          {tab === 'support' && (
            <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0 }}>Tickets de suporte ({tickets.length})</h2>
              {tickets.length === 0 ? <p style={{ color: '#8b93a5' }}>Sem tickets.</p> : tickets.map((t) => (
                <div key={t.id} style={{ padding: 14, background: '#f8fafe', borderRadius: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <strong>{t.subject}</strong>
                    <p style={{ margin: '4px 0', fontSize: 12.5, color: '#5e6678' }}>{t.message}</p>
                    {t.reply ? <span className="orc-pill mint">Respondido</span> : null}
                  </div>
                  <button type="button" className="orc-btn-soft" onClick={() => handleReplyTicket(t.id)}>Responder</button>
                </div>
              ))}
            </div>
          )}

          {tab === 'settings' && (
            <form className="orc-card" onSubmit={handleSaveSettings} style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0 }}>Definições globais</h2>
              <label className="orc-field"><span>Dia mensal do depósito</span><input className="orc-input" type="number" min={1} max={31} value={settings.depositDayOfMonth || 1} onChange={(e) => setSettings((p) => ({ ...p, depositDayOfMonth: Number(e.target.value) }))} /></label>
              <label className="orc-field"><span>Data do próximo levantamento</span><input className="orc-input" type="date" value={settings.withdrawalDate || ''} onChange={(e) => setSettings((p) => ({ ...p, withdrawalDate: e.target.value }))} /></label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
                <input type="checkbox" checked={Boolean(settings.accessBlocked)} onChange={(e) => setSettings((p) => ({ ...p, accessBlocked: e.target.checked }))} />
                Suspender temporariamente o acesso dos utilizadores
              </label>
              <button type="submit" disabled={busy} className="orc-btn-dark">Guardar definições</button>
            </form>
          )}
        </main>
      </div>

      {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
    </div>
  );
}
