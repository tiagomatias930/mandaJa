'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  Headphones,
  Home,
  LayoutGrid,
  List,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { BrandWaveLogo, fmtAOA } from '../orcamento/components/Charts';

const parseAmt = (raw) =>
  Number(String(raw || '').trim().replace(/\s+/g, '').replace(/\./g, '').replace(',', '.'));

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
    err.code = data.error?.code || data.code;
    throw err;
  }
  return data;
}

const STATUS_MAP = {
  accepted: { label: 'Confirmado', tone: 'mint' },
  paid: { label: 'Pago', tone: 'mint' },
  approved: { label: 'Aprovado', tone: 'blue' },
  pending: { label: 'Pendente', tone: 'amber' },
  processing: { label: 'A processar', tone: 'blue' },
  rejected: { label: 'Recusado', tone: 'coral' },
  failed: { label: 'Falhou', tone: 'coral' },
  cancelled: { label: 'Cancelado', tone: 'gray' },
};

export default function WalletApp() {
  const [authView, setAuthView] = useState('login'); // login | register | verify | forgot | reset-code | reset-pw
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(true);
  const [screen, setScreen] = useState('home');
  const [toastMsg, setToastMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  // User data
  const [me, setMe] = useState(null);
  const [deposits, setDeposits] = useState([]);
  const [goals, setGoals] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);

  // Budget deep-link context
  const [budgetDeposit, setBudgetDeposit] = useState(null);

  // Forms
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [regForm, setRegForm] = useState({ name: '', phone: '', email: '', password: '' });
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [depAmount, setDepAmount] = useState('');
  const [depGoalId, setDepGoalId] = useState('');
  const [goalForm, setGoalForm] = useState({ name: '', targetAmount: '', contributionAmount: '', period: 'monthly' });
  const [withdrawForm, setWithdrawForm] = useState({ amount: '', iban: '', bankName: '', accountHolder: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [profileForm, setProfileForm] = useState({ name: '', phone: '', email: '' });
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });

  const showToast = useCallback((message, tone = 'ok') => {
    setToastMsg({ message, tone });
    setTimeout(() => setToastMsg(null), 3800);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [meRes, depRes, ntfRes, goalRes, wdRes] = await Promise.all([
        api('/api/me'),
        api('/api/me/deposits'),
        api('/api/me/notifications'),
        api('/api/me/goals'),
        api('/api/me/withdrawals'),
      ]);
      setMe(meRes);
      setDeposits(depRes.deposits || []);
      setNotifications(ntfRes.notifications || []);
      setGoals(goalRes.goals || []);
      setWithdrawals(wdRes.withdrawals || []);
      setProfileForm({
        name: meRes.user?.name || '',
        phone: meRes.user?.phone || '',
        email: meRes.user?.email || '',
      });
      setAuthed(true);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        setAuthed(false);
        if (err.code === 'EMAIL_NOT_VERIFIED') {
          setAuthView('verify');
        }
      }
    } finally {
      setChecking(false);
    }
  }, []);

  const loadSupport = useCallback(async () => {
    try {
      const res = await api('/api/me/support');
      setTickets(res.tickets || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      const sc = p.get('screen');
      if (['home', 'deposit', 'statement', 'goals', 'withdrawals', 'support', 'profile'].includes(sc)) {
        setScreen(sc);
      }
      const dep = p.get('deposit');
      if (dep === 'success') showToast('Pagamento confirmado! O saldo está a ser atualizado.');
      if (dep === 'failure') showToast('O pagamento não foi concluído.', 'error');

      const source = p.get('source');
      const budgetRef = p.get('budgetRef');
      const amount = p.get('amount');
      const returnUrl = p.get('returnUrl');
      if (sc === 'deposit' && source === 'orcamento' && amount) {
        const num = Number(amount);
        if (Number.isFinite(num) && num > 0) {
          setDepAmount(String(num));
          setBudgetDeposit({ source, budgetRef: budgetRef || '', returnUrl: returnUrl || '', amount: num });
        }
      }
    }
    loadAll();
  }, [loadAll, showToast]);

  useEffect(() => {
    if (authed && screen === 'support') loadSupport();
  }, [authed, screen, loadSupport]);

  useEffect(() => {
    const onDoc = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  // Auth handlers
  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: loginForm });
      showToast('Sessão iniciada!');
      await loadAll();
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setVerifyEmail(loginForm.email);
        setAuthView('verify');
      }
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/register', { method: 'POST', body: regForm });
      setVerifyEmail(regForm.email);
      setAuthView('verify');
      showToast('Conta criada! Confirme o código enviado para o seu e-mail.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/verify-email', { method: 'POST', body: { email: verifyEmail, code: verifyCode } });
      showToast('E-mail verificado com sucesso!');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: { email: verifyEmail } });
      showToast('Novo código enviado!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/forgot-password', { method: 'POST', body: { email: resetEmail } });
      setAuthView('reset-code');
      showToast('Código enviado para o seu e-mail.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyReset = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api('/api/auth/verify-reset-code', { method: 'POST', body: { email: resetEmail, code: resetCode } });
      setResetToken(res.resetToken);
      setAuthView('reset-pw');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: { email: resetEmail, resetToken, newPassword } });
      setAuthView('login');
      showToast('Palavra-passe atualizada! Faça login.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => null);
    setAuthed(false);
    setMe(null);
    setAuthView('login');
  };

  // Wallet handlers
  const handleDeposit = async (e) => {
    e.preventDefault();
    const amount = parseAmt(depAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Introduza um valor válido.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api('/api/deposits', {
        method: 'POST',
        body: {
          amount,
          goalId: depGoalId || undefined,
          budgetRef: budgetDeposit?.budgetRef || undefined,
          source: budgetDeposit?.source || undefined,
          budgetReturnUrl: budgetDeposit?.returnUrl || undefined,
        },
      });
      showToast('A abrir o pagamento seguro da MandaJá…', 'info');
      window.location.href = res.checkoutUrl;
    } catch (err) {
      showToast(err.message, 'error');
      setBusy(false);
    }
  };

  const handleSyncDeposits = async () => {
    setBusy(true);
    try {
      await api('/api/me/deposits/sync', { method: 'POST' });
      await loadAll();
      showToast('Depósitos sincronizados!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGoal = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/goals', {
        method: 'POST',
        body: {
          name: goalForm.name,
          targetAmount: parseAmt(goalForm.targetAmount),
          contributionAmount: parseAmt(goalForm.contributionAmount),
          period: goalForm.period,
        },
      });
      setGoalForm({ name: '', targetAmount: '', contributionAmount: '', period: 'monthly' });
      await loadAll();
      showToast('Meta criada!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGoal = async (id) => {
    try {
      await api(`/api/me/goals/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadAll();
      showToast('Meta removida.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/withdrawals', {
        method: 'POST',
        body: {
          amount: parseAmt(withdrawForm.amount),
          iban: withdrawForm.iban,
          bankName: withdrawForm.bankName,
          accountHolder: withdrawForm.accountHolder,
        },
      });
      setWithdrawForm({ amount: '', iban: '', bankName: '', accountHolder: '' });
      await loadAll();
      showToast('Pedido de levantamento enviado para aprovação!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSupport = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/support', { method: 'POST', body: supportForm });
      setSupportForm({ subject: '', message: '' });
      await loadSupport();
      showToast('Pedido de suporte enviado!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/profile', { method: 'PUT', body: profileForm });
      await loadAll();
      showToast('Perfil atualizado!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/password', { method: 'POST', body: pwForm });
      setPwForm({ currentPassword: '', newPassword: '' });
      showToast('Palavra-passe alterada com sucesso!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReadAllNotifs = async () => {
    await api('/api/me/notifications/read-all', { method: 'POST' }).catch(() => null);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  if (checking) {
    return (
      <div className="orc-lock">
        <div className="orc-lock-card">
          <p style={{ margin: 0, color: '#5e6678', fontWeight: 600 }}>A carregar a carteira MandaJá…</p>
        </div>
      </div>
    );
  }

  /* ===================== AUTH SCREENS ===================== */
  if (!authed) {
    return (
      <div className="orc-lock" style={{ padding: 24 }}>
        <div className="orc-card" style={{ maxWidth: 440, width: '100%', padding: 30 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <BrandWaveLogo />
            <div>
              <strong style={{ fontSize: 18, display: 'block' }}>MandaJá</strong>
              <span style={{ fontSize: 12, color: '#4b3ff5', fontWeight: 700 }}>Carteira Digital</span>
            </div>
          </div>

          {authView === 'login' && (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Bem-vindo de volta</h1>
              <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={loginForm.email} onChange={(e) => setLoginForm((p) => ({ ...p, email: e.target.value }))} /></label>
              <label className="orc-field"><span>Palavra-passe</span><input className="orc-input" type="password" required value={loginForm.password} onChange={(e) => setLoginForm((p) => ({ ...p, password: e.target.value }))} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%', marginTop: 4 }}>Entrar</button>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginTop: 4 }}>
                <button type="button" onClick={() => setAuthView('register')} style={{ border: 0, background: 'none', color: '#4b3ff5', fontWeight: 600, cursor: 'pointer' }}>Criar conta</button>
                <button type="button" onClick={() => setAuthView('forgot')} style={{ border: 0, background: 'none', color: '#5e6678', cursor: 'pointer' }}>Esqueceu a senha?</button>
              </div>
            </form>
          )}

          {authView === 'register' && (
            <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Criar conta</h1>
              <label className="orc-field"><span>Nome completo</span><input className="orc-input" required value={regForm.name} onChange={(e) => setRegForm((p) => ({ ...p, name: e.target.value }))} /></label>
              <label className="orc-field"><span>Telemóvel (9xxxxxxxx)</span><input className="orc-input" required value={regForm.phone} onChange={(e) => setRegForm((p) => ({ ...p, phone: e.target.value }))} /></label>
              <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={regForm.email} onChange={(e) => setRegForm((p) => ({ ...p, email: e.target.value }))} /></label>
              <label className="orc-field"><span>Palavra-passe</span><input className="orc-input" type="password" required value={regForm.password} onChange={(e) => setRegForm((p) => ({ ...p, password: e.target.value }))} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>Criar conta</button>
              <button type="button" onClick={() => setAuthView('login')} className="orc-btn-soft" style={{ width: '100%' }}>Já tenho conta</button>
            </form>
          )}

          {authView === 'verify' && (
            <form onSubmit={handleVerifyEmail} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Verificar e-mail</h1>
              <p style={{ margin: 0, fontSize: 13, color: '#5e6678' }}>Introduza o código de 6 dígitos enviado para o seu e-mail.</p>
              <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={verifyEmail} onChange={(e) => setVerifyEmail(e.target.value)} /></label>
              <label className="orc-field"><span>Código</span><input className="orc-input" required maxLength={6} value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>Confirmar código</button>
              <button type="button" onClick={handleResendVerification} className="orc-btn-soft" style={{ width: '100%' }}>Reenviar código</button>
              <button type="button" onClick={() => setAuthView('login')} style={{ border: 0, background: 'none', color: '#5e6678', cursor: 'pointer', fontSize: 12.5 }}>Voltar ao login</button>
            </form>
          )}

          {authView === 'forgot' && (
            <form onSubmit={handleForgot} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Recuperar acesso</h1>
              <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>Enviar código</button>
              <button type="button" onClick={() => setAuthView('login')} className="orc-btn-soft" style={{ width: '100%' }}>Voltar</button>
            </form>
          )}

          {authView === 'reset-code' && (
            <form onSubmit={handleVerifyReset} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Confirmar código</h1>
              <label className="orc-field"><span>Código (6 dígitos)</span><input className="orc-input" required maxLength={6} value={resetCode} onChange={(e) => setResetCode(e.target.value)} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>Validar</button>
            </form>
          )}

          {authView === 'reset-pw' && (
            <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Nova palavra-passe</h1>
              <label className="orc-field"><span>Nova palavra-passe</span><input className="orc-input" type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
              <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>Atualizar palavra-passe</button>
            </form>
          )}
        </div>
        {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
      </div>
    );
  }

  /* ===================== AUTHENTICATED WALLET ===================== */
  const user = me?.user || {};
  const initials = String(user.name || user.email || 'MJ').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const navItems = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'deposit', label: 'Depositar', icon: ArrowDownToLine },
    { id: 'statement', label: 'Extrato', icon: List },
    { id: 'goals', label: 'Metas', icon: Target },
    { id: 'withdrawals', label: 'Levantar', icon: Wallet },
    { id: 'support', label: 'Suporte', icon: Headphones },
    { id: 'profile', label: 'Perfil', icon: User },
  ];

  return (
    <div className="orc-shell">
      <aside className="orc-sidebar">
        <div>
          <a href="/application" className="orc-brand" onClick={(e) => { e.preventDefault(); setScreen('home'); }}>
            <BrandWaveLogo />
          </a>
          <nav className="orc-nav">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" title={label} onClick={() => setScreen(id)} className={`orc-nav-btn ${screen === id ? 'active' : ''}`}>
                <Icon size={19} />
              </button>
            ))}
            <Link href="/orcamento" title="Meu Orçamento" className="orc-nav-btn" style={{ color: '#4b3ff5' }}>
              <LayoutGrid size={19} />
            </Link>
          </nav>
        </div>
        <button type="button" onClick={handleLogout} className="orc-nav-btn" title="Terminar sessão">
          <LogOut size={19} />
        </button>
      </aside>

      <div className="orc-main-col">
        <header className="orc-topbar">
          <div className="orc-topbar-left">
            <strong style={{ fontSize: 16 }}>MandaJá <span style={{ color: '#4b3ff5' }}>Wallet</span></strong>
            <span className="orc-date-link">{user.email}</span>
          </div>
          <div className="orc-topbar-right">
            <Link href="/orcamento" className="orc-btn-indigo orc-hide-mobile">
              <LayoutGrid size={15} /> Meu Orçamento
            </Link>
            <button type="button" className="orc-icon-circle" onClick={loadAll} aria-label="Atualizar">
              <RefreshCw size={16} />
            </button>
            <div className="orc-notif-wrap" ref={notifRef}>
              <button type="button" className="orc-icon-circle" onClick={() => setNotifOpen((p) => !p)} aria-label="Notificações">
                <Bell size={18} />
                {unreadNotifs > 0 ? <span className="orc-bell-dot" /> : null}
              </button>
              {notifOpen ? (
                <div className="orc-notif-pop">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>Notificações ({unreadNotifs})</strong>
                    {unreadNotifs > 0 ? (
                      <button type="button" className="orc-pill blue" style={{ border: 0, cursor: 'pointer' }} onClick={handleReadAllNotifs}>
                        <CheckCheck size={12} /> Lidas
                      </button>
                    ) : null}
                  </div>
                  <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 6 }}>
                    {notifications.length === 0 ? <p style={{ fontSize: 12.5, color: '#8b93a5', textAlign: 'center' }}>Sem avisos.</p> : notifications.slice(0, 10).map((n) => (
                      <div key={n.id} className={`orc-notif-item ${n.read ? 'read' : ''}`}>
                        <strong>{n.title}</strong>
                        <span>{n.body}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <button type="button" onClick={() => setScreen('profile')} className="orc-avatar" style={{ border: 0, cursor: 'pointer' }}>{initials}</button>
          </div>
        </header>

        <main className="orc-content">
          {screen === 'home' && (
            <>
              <div className="orc-page-head">
                <div>
                  <h1>Olá, {(user.name || 'Utilizador').split(' ')[0]}! 👋</h1>
                  <p>A sua carteira digital de poupança em kwanza.</p>
                </div>
                <button type="button" className="orc-btn-dark" onClick={() => setScreen('deposit')}>
                  <Plus size={16} /> Novo depósito
                </button>
              </div>

              <div className="orc-bento-row">
                <button type="button" className="orc-hero" onClick={() => setScreen('deposit')}>
                  <div className="orc-kpi-top">
                    <span>Saldo disponível</span>
                    <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                  </div>
                  <div className="orc-kpi-mid">
                    <span className="orc-kpi-value" style={{ fontSize: 30 }}>{fmtAOA(me?.balance)}</span>
                  </div>
                  <p className="orc-kpi-sub">{me?.stats?.acceptedDeposits || 0} depósitos confirmados</p>
                </button>

                <div className="orc-kpi-grid-2x2">
                  <button type="button" className="orc-kpi-card" onClick={() => setScreen('withdrawals')}>
                    <div className="orc-kpi-top"><span>Próximo levantamento</span><Clock size={16} color="#4b3ff5" /></div>
                    <div className="orc-kpi-mid"><span className="orc-kpi-value" style={{ fontSize: 18 }}>{me?.withdrawal?.label || 'A definir'}</span></div>
                    <p className="orc-kpi-sub">{me?.withdrawal?.date || 'Definido pela conta'}</p>
                  </button>
                  <Link href="/orcamento" className="orc-kpi-card" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <div className="orc-kpi-top"><span>Meu Orçamento</span><span className="orc-arrow-btn dark"><ArrowUpRight size={14} /></span></div>
                    <div className="orc-kpi-mid"><span className="orc-kpi-value" style={{ fontSize: 18, color: '#4b3ff5' }}>Abrir painel</span></div>
                    <p className="orc-kpi-sub">Envelopes, poupança e escudo 24h</p>
                  </Link>
                </div>
              </div>

              <div className="orc-card orc-table-card">
                <div className="orc-toolbar">
                  <strong style={{ fontSize: 16 }}>Actividade recente</strong>
                  <button type="button" className="orc-btn-soft" onClick={() => setScreen('statement')}>Ver extrato</button>
                </div>
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead><tr><th>Referência</th><th>Data</th><th>Valor</th><th>Estado</th></tr></thead>
                    <tbody>
                      {(me?.recentDeposits || []).length === 0 ? (
                        <tr><td colSpan={4} style={{ textAlign: 'center', color: '#8b93a5', padding: 28 }}>Ainda sem depósitos registados.</td></tr>
                      ) : me.recentDeposits.map((d) => {
                        const st = STATUS_MAP[d.status] || { label: d.status, tone: 'gray' };
                        return (
                          <tr key={d.id}>
                            <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{d.referenceId}</td>
                            <td>{fmtDate(d.createdAt)}</td>
                            <td><strong>{fmtAOA(d.amount)}</strong></td>
                            <td><span className={`orc-pill ${st.tone}`}>{st.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {screen === 'deposit' && (
            <div className="orc-card" style={{ maxWidth: 560 }}>
              <h2 style={{ margin: '0 0 6px', fontSize: 21 }}>Novo depósito</h2>
              <p style={{ margin: '0 0 18px', fontSize: 13, color: '#8b93a5' }}>Pagamento seguro via WiPay (Multicaixa / Unitel Money).</p>

              {budgetDeposit ? (
                <div className="orc-banner ok" style={{ marginBottom: 16 }}>
                  <span>
                    <strong>Depósito vindo do Meu Orçamento</strong><br />
                    {budgetDeposit.budgetRef ? `Ref.: ${budgetDeposit.budgetRef}` : 'Valor pré-preenchido automaticamente.'}
                  </span>
                </div>
              ) : null}

              <form onSubmit={handleDeposit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label className="orc-field">
                  <span>Valor a depositar (AOA)</span>
                  <input className="orc-input" required placeholder="1.000,00" value={depAmount} onChange={(e) => setDepAmount(e.target.value)} />
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {[5000, 10000, 20000, 50000].map((val) => (
                    <button key={val} type="button" className="orc-chip" onClick={() => setDepAmount(String(val))}>
                      {val.toLocaleString('pt-PT')} AOA
                    </button>
                  ))}
                </div>
                <label className="orc-field">
                  <span>Associar a uma meta (opcional)</span>
                  <select className="orc-select" value={depGoalId} onChange={(e) => setDepGoalId(e.target.value)}>
                    <option value="">Poupança geral</option>
                    {goals.filter((g) => g.status === 'active').map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </label>
                <button type="submit" disabled={busy} className="orc-btn-indigo" style={{ width: '100%' }}>
                  {busy ? 'A abrir pagamento…' : 'Continuar para pagamento'}
                </button>
              </form>
            </div>
          )}

          {screen === 'statement' && (
            <div className="orc-card orc-table-card">
              <div className="orc-toolbar">
                <div>
                  <strong style={{ fontSize: 16 }}>Extrato de depósitos</strong>
                  <div style={{ fontSize: 12, color: '#8b93a5' }}>Saldo disponível: {fmtAOA(me?.balance)}</div>
                </div>
                <button type="button" disabled={busy} className="orc-btn-soft" onClick={handleSyncDeposits}>
                  <RefreshCw size={14} /> Sincronizar
                </button>
              </div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead><tr><th>Referência</th><th>Data</th><th>Processador</th><th>Valor</th><th>Estado</th></tr></thead>
                  <tbody>
                    {deposits.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', color: '#8b93a5', padding: 28 }}>Sem depósitos.</td></tr>
                    ) : deposits.map((d) => {
                      const st = STATUS_MAP[d.status] || { label: d.status, tone: 'gray' };
                      return (
                        <tr key={d.id}>
                          <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{d.referenceId}</td>
                          <td>{fmtDate(d.createdAt)}</td>
                          <td>{d.processor || 'WiPay'}</td>
                          <td><strong>{fmtAOA(d.amount)}</strong></td>
                          <td><span className={`orc-pill ${st.tone}`}>{st.label}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {screen === 'goals' && (
            <div className="orc-bento-row">
              <form className="orc-card" onSubmit={handleCreateGoal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Nova meta</h2>
                <label className="orc-field"><span>Nome da meta</span><input className="orc-input" required value={goalForm.name} onChange={(e) => setGoalForm((p) => ({ ...p, name: e.target.value }))} /></label>
                <label className="orc-field"><span>Valor alvo (AOA)</span><input className="orc-input" required value={goalForm.targetAmount} onChange={(e) => setGoalForm((p) => ({ ...p, targetAmount: e.target.value }))} /></label>
                <label className="orc-field"><span>Depósito periódico (AOA)</span><input className="orc-input" required value={goalForm.contributionAmount} onChange={(e) => setGoalForm((p) => ({ ...p, contributionAmount: e.target.value }))} /></label>
                <label className="orc-field"><span>Periodicidade</span><select className="orc-select" value={goalForm.period} onChange={(e) => setGoalForm((p) => ({ ...p, period: e.target.value }))}><option value="daily">Diária</option><option value="weekly">Semanal</option><option value="monthly">Mensal</option></select></label>
                <button type="submit" disabled={busy} className="orc-btn-dark">Criar meta</button>
              </form>
              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>As suas metas</h2>
                {goals.length === 0 ? <p style={{ color: '#8b93a5', fontSize: 13 }}>Nenhuma meta criada.</p> : goals.map((g) => {
                  const pct = g.targetAmount > 0 ? Math.min(100, Math.round((Number(g.savedAmount || 0) / Number(g.targetAmount)) * 100)) : 0;
                  return (
                    <div key={g.id} style={{ padding: 14, background: '#f8fafe', borderRadius: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{g.name}</strong>
                        <button type="button" className="orc-icon-action danger" onClick={() => handleDeleteGoal(g.id)}><Trash2 size={14} /></button>
                      </div>
                      <div style={{ fontSize: 12, color: '#5e6678', margin: '4px 0 8px' }}>{fmtAOA(g.savedAmount)} / {fmtAOA(g.targetAmount)} ({pct}%)</div>
                      <div className="orc-progress"><span style={{ width: `${pct}%`, background: '#4b3ff5' }} /></div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {screen === 'withdrawals' && (
            <div className="orc-bento-row">
              <form className="orc-card" onSubmit={handleWithdraw} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Pedir levantamento</h2>
                <label className="orc-field"><span>Valor (AOA)</span><input className="orc-input" required value={withdrawForm.amount} onChange={(e) => setWithdrawForm((p) => ({ ...p, amount: e.target.value }))} /></label>
                <label className="orc-field"><span>IBAN angolano (AO06...)</span><input className="orc-input" required value={withdrawForm.iban} onChange={(e) => setWithdrawForm((p) => ({ ...p, iban: e.target.value }))} /></label>
                <label className="orc-field"><span>Banco</span><input className="orc-input" value={withdrawForm.bankName} onChange={(e) => setWithdrawForm((p) => ({ ...p, bankName: e.target.value }))} /></label>
                <label className="orc-field"><span>Titular</span><input className="orc-input" value={withdrawForm.accountHolder} onChange={(e) => setWithdrawForm((p) => ({ ...p, accountHolder: e.target.value }))} /></label>
                <button type="submit" disabled={busy} className="orc-btn-dark">Submeter pedido</button>
              </form>
              <div className="orc-card orc-table-card">
                <div className="orc-toolbar"><strong>Histórico de levantamentos</strong></div>
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead><tr><th>Data</th><th>Valor</th><th>Estado</th></tr></thead>
                    <tbody>
                      {withdrawals.length === 0 ? <tr><td colSpan={3} style={{ textAlign: 'center', color: '#8b93a5', padding: 24 }}>Sem levantamentos.</td></tr> : withdrawals.map((w) => {
                        const st = STATUS_MAP[w.status] || { label: w.status, tone: 'gray' };
                        return <tr key={w.id}><td>{fmtDate(w.createdAt)}</td><td><strong>{fmtAOA(w.amount)}</strong></td><td><span className={`orc-pill ${st.tone}`}>{st.label}</span></td></tr>;
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {screen === 'support' && (
            <div className="orc-bento-row">
              <form className="orc-card" onSubmit={handleSupport} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Enviar mensagem ao suporte</h2>
                <label className="orc-field"><span>Assunto</span><input className="orc-input" required value={supportForm.subject} onChange={(e) => setSupportForm((p) => ({ ...p, subject: e.target.value }))} /></label>
                <label className="orc-field"><span>Mensagem</span><textarea className="orc-input" rows={4} required value={supportForm.message} onChange={(e) => setSupportForm((p) => ({ ...p, message: e.target.value }))} /></label>
                <button type="submit" disabled={busy} className="orc-btn-dark">Enviar</button>
              </form>
              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Os seus pedidos</h2>
                {tickets.length === 0 ? <p style={{ color: '#8b93a5', fontSize: 13 }}>Sem pedidos de suporte.</p> : tickets.map((t) => (
                  <div key={t.id} style={{ padding: 12, background: '#f8fafe', borderRadius: 14 }}>
                    <strong>{t.subject}</strong>
                    <p style={{ margin: '4px 0', fontSize: 12.5, color: '#5e6678' }}>{t.message}</p>
                    {t.reply ? <div className="orc-pill mint">Resposta: {t.reply}</div> : <span className="orc-pill amber">Em análise</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {screen === 'profile' && (
            <div className="orc-bento-row">
              <form className="orc-card" onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Dados da conta</h2>
                <label className="orc-field"><span>Nome</span><input className="orc-input" required value={profileForm.name} onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))} /></label>
                <label className="orc-field"><span>Telemóvel</span><input className="orc-input" required value={profileForm.phone} onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))} /></label>
                <label className="orc-field"><span>Email</span><input className="orc-input" type="email" required value={profileForm.email} onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))} /></label>
                <button type="submit" disabled={busy} className="orc-btn-dark">Guardar alterações</button>
              </form>
              <form className="orc-card" onSubmit={handleSavePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Segurança</h2>
                <label className="orc-field"><span>Palavra-passe atual</span><input className="orc-input" type="password" required value={pwForm.currentPassword} onChange={(e) => setPwForm((p) => ({ ...p, currentPassword: e.target.value }))} /></label>
                <label className="orc-field"><span>Nova palavra-passe</span><input className="orc-input" type="password" required value={pwForm.newPassword} onChange={(e) => setPwForm((p) => ({ ...p, newPassword: e.target.value }))} /></label>
                <button type="submit" disabled={busy} className="orc-btn-dark">Alterar palavra-passe</button>
              </form>
            </div>
          )}
        </main>
      </div>

      <nav className="orc-mobile-nav">
        {navItems.slice(0, 4).map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className={screen === id ? 'active' : ''} onClick={() => setScreen(id)}>
            <Icon size={16} /><span>{label}</span>
          </button>
        ))}
        <Link href="/orcamento" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: 700, color: '#4b3ff5', textDecoration: 'none', padding: '7px 10px' }}>
          <LayoutGrid size={16} /><span>Orçamento</span>
        </Link>
      </nav>

      {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
    </div>
  );
}
