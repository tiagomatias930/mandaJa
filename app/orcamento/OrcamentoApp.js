'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Download,
  ExternalLink,
  Filter,
  LayoutGrid,
  Lock,
  Pencil,
  PieChart as PieChartIcon,
  PiggyBank,
  Play,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { BrandWaveLogo, CategoryDonutChart, EnvelopeBarChart, fmtAOA, WaveDecor } from './components/Charts';
import { DashboardSkeleton, KpiGridSkeleton, TopProgressBar } from './components/Skeletons';

const TYPE_LABELS = {
  fixed: 'Fixo',
  cap: 'Teto / Variável',
  family_aid: 'Auxílio Familiar',
  personal: 'Cuidados Pessoais',
  savings: 'Poupança',
};

const PRIORITY_LABELS = {
  essential: 'Essencial',
  commitment: 'Compromisso',
  flexible: 'Flexível',
};

const DIRECTION_LABELS = {
  expense: 'Saída / Gasto',
  income: 'Ganho confirmado',
  expected: 'A Receber',
};

const parseAmt = (raw) => {
  if (typeof raw === 'number') return raw;
  return Number(String(raw || '').trim().replace(/\s+/g, '').replace(/\./g, '').replace(',', '.'));
};

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  catch { return iso; }
};

const fmtHeaderDate = () => {
  const s = new Date().toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: 'short' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const fmtCountdown = (secs) => {
  const safe = Math.max(0, Math.floor(secs || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const currentMonthKey = () => new Date().toISOString().slice(0, 7);

const shiftMonth = (monthKey, delta) => {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  const t = new Date(y, m - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function exportCSV(filename, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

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

function Modal({ open, onClose, title, subtitle, children }) {
  if (!open) return null;
  return (
    <div className="orc-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="orc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="orc-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="orc-icon-action" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function OrcamentoApp() {
  const [tab, setTab] = useState('resumo');
  const [expanded, setExpanded] = useState(false);
  const [month, setMonth] = useState(currentMonthKey);
  const [summary, setSummary] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [search, setSearch] = useState('');
  const [toastMsg, setToastMsg] = useState(null);
  const [tick, setTick] = useState(Date.now());
  const notifRef = useRef(null);

  // Filters
  const [envStatusFilter, setEnvStatusFilter] = useState('all');
  const [envTypeFilter, setEnvTypeFilter] = useState('all');
  const [envSort, setEnvSort] = useState('default');
  const [movDirFilter, setMovDirFilter] = useState('all');

  // Modals
  const [entryModal, setEntryModal] = useState(false);
  const [envModal, setEnvModal] = useState(false);
  const [editingEnv, setEditingEnv] = useState(null);
  const [refModal, setRefModal] = useState(false);

  // Forms
  const [entryForm, setEntryForm] = useState({ direction: 'expense', amount: '', envelopeId: '', note: '' });
  const [envForm, setEnvForm] = useState({ name: '', type: 'cap', priority: 'essential', monthlyLimit: '', notes: '' });
  const [refForm, setRefForm] = useState({ vaultType: 'constant', amount: '', reason: '', isEmergency: false });
  const [savingsRate, setSavingsRate] = useState(3);
  const [roundingUnit, setRoundingUnit] = useState(500);
  const [depositThreshold, setDepositThreshold] = useState('2000');
  const [monthlyCap, setMonthlyCap] = useState('0');
  const [microEnabled, setMicroEnabled] = useState(false);
  const [incomeMode, setIncomeMode] = useState('fixed');
  const [monthlySalary, setMonthlySalary] = useState('0');
  const [busy, setBusy] = useState(false);
  const [paymentBanner, setPaymentBanner] = useState(null);

  const showToast = useCallback((message, tone = 'ok') => {
    setToastMsg({ message, tone });
    setTimeout(() => setToastMsg(null), 3600);
  }, []);

  const load = useCallback(async (targetMonth = month) => {
    setRefreshing(true);
    try {
      const [sumData, tplData, ntfData] = await Promise.all([
        api(`/api/me/budgets/summary?month=${encodeURIComponent(targetMonth)}`),
        api('/api/me/budgets/templates'),
        api('/api/me/notifications').catch(() => ({ notifications: [] })),
      ]);
      setAuthError(null);
      setSummary(sumData);
      setTemplates(tplData.templates || []);
      setNotifications(ntfData.notifications || []);
      setSavingsRate(sumData.microSavings.savingsRate);
      setRoundingUnit(sumData.microSavings.roundingUnit);
      setDepositThreshold(String(sumData.microSavings.depositThreshold));
      setMonthlyCap(String(sumData.microSavings.monthlyCap));
      setMicroEnabled(sumData.microSavings.enabled);
      setIncomeMode(sumData.profile.incomeMode);
      setMonthlySalary(String(sumData.profile.monthlySalary || 0));
      setEntryForm((p) => ({ ...p, envelopeId: p.envelopeId || sumData.envelopes[0]?.id || '' }));
    } catch (err) {
      if (err.status === 401) {
        window.location.href = '/application';
        return;
      }
      setAuthError({ status: err.status, code: err.code, message: err.message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [month]);

  useEffect(() => { load(month); }, [month, load]);

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onDoc = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get('tab');
    if (['resumo', 'envelopes', 'movimentos', 'poupar', 'escudo'].includes(t)) setTab(t);
    const dep = p.get('deposit');
    const budgetRef = p.get('budgetRef');
    if (dep === 'success' || dep === 'failure') {
      setPaymentBanner({ status: dep, budgetRef });
      showToast(
        dep === 'success' ? 'Pagamento confirmado! Saldo atualizado.' : 'Pagamento não concluído.',
        dep === 'success' ? 'ok' : 'error',
      );
      window.history.replaceState({}, '', '/orcamento?tab=poupar');
    }
  }, [showToast]);

  const effectiveIncome = summary?.income.effectiveIncome || 0;
  const spent = summary?.totals.spent || 0;
  const spentPct = effectiveIncome > 0 ? Math.round((spent / effectiveIncome) * 100) : 0;
  const allocPct = effectiveIncome > 0 ? Math.round(((summary?.totals.allocated || 0) / effectiveIncome) * 100) : 0;
  const previewMonthly = Math.round(effectiveIncome * (savingsRate / 100) * 100) / 100;
  const previewConstant = Math.round((previewMonthly / 2) * 100) / 100;
  const previewEmergency = Math.round((previewMonthly - previewConstant) * 100) / 100;
  const previewAnnual = Math.round(previewMonthly * 12 * 100) / 100;
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const envMap = useMemo(() => {
    const map = new Map();
    for (const e of summary?.envelopes || []) map.set(e.id, e.name);
    return map;
  }, [summary?.envelopes]);

  const filteredEnvelopes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...(summary?.envelopes || [])].filter((e) => {
      if (envStatusFilter !== 'all' && e.alertLevel !== envStatusFilter) return false;
      if (envTypeFilter !== 'all' && e.type !== envTypeFilter) return false;
      if (q && !`${e.name} ${e.notes || ''} ${TYPE_LABELS[e.type]}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (envSort === 'spent_desc') list.sort((a, b) => b.spent - a.spent);
    if (envSort === 'pct_desc') list.sort((a, b) => b.percentUsed - a.percentUsed);
    if (envSort === 'limit_desc') list.sort((a, b) => b.monthlyLimit - a.monthlyLimit);
    return list;
  }, [summary?.envelopes, search, envStatusFilter, envTypeFilter, envSort]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...(summary?.expectedEntries || []), ...(summary?.entries || [])]
      .filter((e) => {
        if (movDirFilter !== 'all' && e.direction !== movDirFilter) return false;
        if (q) {
          const hay = `${e.note || ''} ${envMap.get(e.envelopeId) || ''} ${DIRECTION_LABELS[e.direction]}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [summary?.expectedEntries, summary?.entries, movDirFilter, search, envMap]);

  // Actions
  const handleReadAllNotifs = async () => {
    await api('/api/me/notifications/read-all', { method: 'POST' }).catch(() => null);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleEntry = async (e) => {
    e.preventDefault();
    const numeric = parseAmt(entryForm.amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showToast('Indique um valor válido superior a zero.', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/api/me/budgets/entries', {
        method: 'POST',
        body: {
          direction: entryForm.direction,
          amount: numeric,
          envelopeId: entryForm.direction === 'expense' ? entryForm.envelopeId : null,
          note: entryForm.note.trim(),
          month,
        },
      });
      setEntryForm((p) => ({ ...p, amount: '', note: '' }));
      setEntryModal(false);
      await load(month);
      showToast('Registo guardado com sucesso!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEnv = async (e) => {
    e.preventDefault();
    const limit = parseAmt(envForm.monthlyLimit || '0');
    if (!Number.isFinite(limit) || limit < 0) {
      showToast('Indique um limite mensal válido.', 'error');
      return;
    }
    setBusy(true);
    try {
      const url = editingEnv ? `/api/me/budgets/envelopes/${editingEnv.id}` : '/api/me/budgets/envelopes';
      await api(url, {
        method: editingEnv ? 'PATCH' : 'POST',
        body: { ...envForm, monthlyLimit: limit },
      });
      setEnvModal(false);
      setEditingEnv(null);
      await load(month);
      showToast(editingEnv ? 'Envelope atualizado!' : 'Envelope criado com sucesso!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEnv = async (env) => {
    if (!window.confirm(`Remover o envelope "${env.name}" e os seus registos?`)) return;
    try {
      await api(`/api/me/budgets/envelopes/${env.id}`, { method: 'DELETE' });
      await load(month);
      showToast(`Envelope "${env.name}" removido.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteEntry = async (id) => {
    try {
      await api(`/api/me/budgets/entries/${id}`, { method: 'DELETE' });
      await load(month);
      showToast('Registo removido.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleConfirmExpected = async (id) => {
    try {
      await api(`/api/me/budgets/entries/${id}/confirm-income`, { method: 'POST', body: { month } });
      await load(month);
      showToast('Entrada confirmada na renda do mês!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleApplyTemplate = async (templateId, name) => {
    try {
      await api('/api/me/budgets/apply-template', { method: 'POST', body: { templateId, month } });
      await load(month);
      showToast(`Modelo "${name}" aplicado!`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveMicro = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/budgets/micro-savings', {
        method: 'PUT',
        body: {
          enabled: microEnabled,
          savingsRate,
          roundingUnit,
          depositThreshold: parseAmt(depositThreshold || '2000'),
          monthlyCap: parseAmt(monthlyCap || '0'),
          month,
        },
      });
      await load(month);
      showToast('Regras de micro-poupança guardadas!');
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
      await api('/api/me/budgets/profile', {
        method: 'PUT',
        body: { incomeMode, monthlySalary: parseAmt(monthlySalary || '0'), month },
      });
      await load(month);
      showToast('Perfil de renda atualizado!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDepositViaMandaJa = async (source) => {
    const amount = source === 'micro_savings' ? (summary?.microSavings?.virtualBalance || 0) : previewMonthly;
    if (amount <= 0) {
      showToast('Configure o salário ou acumule micro-sobras antes de depositar.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api('/api/me/budgets/savings-deposit-intent', {
        method: 'POST',
        body: { source, amount, savingsRate, month },
      });
      showToast('A abrir o pagamento seguro no MandaJá…', 'info');
      window.location.href = res.depositUrl;
    } catch (err) {
      showToast(err.message, 'error');
      setBusy(false);
    }
  };

  const handleStartReflection = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/budgets/reflection-withdrawal', {
        method: 'POST',
        body: {
          vaultType: refForm.vaultType,
          amount: parseAmt(refForm.amount),
          reason: refForm.reason.trim(),
          isEmergency: refForm.isEmergency,
          month,
        },
      });
      setRefForm({ vaultType: 'constant', amount: '', reason: '', isEmergency: false });
      setRefModal(false);
      await load(month);
      showToast('Pausa anti-impulso iniciada!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelReflection = async (id) => {
    try {
      await api(`/api/me/budgets/reflection-withdrawal/${id}/cancel`, { method: 'POST', body: { month } });
      await load(month);
      showToast('Ótima decisão! Poupança protegida.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleProceedReflection = async (id) => {
    try {
      await api(`/api/me/budgets/reflection-withdrawal/${id}/proceed`, { method: 'POST', body: { month } });
      await load(month);
      showToast('Levantamento confirmado após reflexão.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Verified account lock screen
  if (authError?.code === 'EMAIL_NOT_VERIFIED' || authError?.status === 403) {
    return (
      <div className="orc-lock">
        <div className="orc-lock-card">
          <div style={{ width: 56, height: 56, margin: '0 auto 14px', borderRadius: 18, background: '#eef0ff', color: '#4b3ff5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Lock size={26} />
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800 }}>Conta não verificada</h1>
          <p style={{ margin: '0 0 22px', color: '#5e6678', fontSize: 13.5, lineHeight: 1.55 }}>
            Apenas utilizadores com conta verificada podem aceder ao <strong>Meu Orçamento</strong>.
            Confirme o seu e-mail no MandaJá para desbloquear esta funcionalidade.
          </p>
          <a href="/application" className="orc-btn-dark">Voltar à carteira MandaJá</a>
        </div>
      </div>
    );
  }

  if (loading && !summary) {
    return <DashboardSkeleton label="A carregar o seu orçamento…" />;
  }

  const firstName = (summary?.user?.name || 'Utilizador').split(' ')[0];
  const navItems = [
    { id: 'resumo', label: 'Resumo', icon: PieChartIcon },
    { id: 'envelopes', label: 'Envelopes', icon: LayoutGrid },
    { id: 'movimentos', label: 'Movimentos', icon: ReceiptText },
    { id: 'poupar', label: 'Poupar', icon: PiggyBank },
    { id: 'escudo', label: 'Escudo', icon: ShieldCheck },
  ];

  return (
    <div className="orc-shell">
      <TopProgressBar active={refreshing || busy} />
      {/* Desktop Slim Icon Sidebar */}
      <aside className={`orc-sidebar ${expanded ? 'expanded' : ''}`}>
        <button
          type="button"
          className="orc-sidebar-toggle"
          onClick={() => setExpanded((p) => !p)}
          aria-label={expanded ? 'Recolher menu' : 'Expandir menu'}
        >
          {expanded ? <ChevronsLeft size={14} /> : <ChevronsRight size={14} />}
        </button>

        <div>
          <a href="/application" className="orc-brand">
            <BrandWaveLogo />
            {expanded ? (
              <div className="orc-brand-text">
                <strong>MandaJá</strong>
                <small>Orçamento</small>
              </div>
            ) : null}
          </a>

          <nav className="orc-nav">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                title={!expanded ? label : undefined}
                onClick={() => setTab(id)}
                className={`orc-nav-btn ${tab === id ? 'active' : ''}`}
              >
                <Icon size={19} strokeWidth={tab === id ? 2.2 : 1.9} />
                {expanded ? <span>{label}</span> : null}
              </button>
            ))}
          </nav>
        </div>

        <a href="/application" className="orc-nav-btn" title="Voltar à carteira MandaJá">
          <Wallet size={19} strokeWidth={1.9} />
          {expanded ? <span>Carteira</span> : null}
        </a>
      </aside>

      {/* Main Column */}
      <div className="orc-main-col">
        <header className="orc-topbar">
          <div className="orc-topbar-left">
            <div className="orc-search-wrap">
              <Search size={16} className="orc-search-icon" />
              <input
                type="search"
                className="orc-search-input"
                placeholder="Pesquisar envelopes ou notas..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <span className="orc-date-link">Hoje, {fmtHeaderDate()}</span>
          </div>

          <div className="orc-topbar-right">
            <a href="/application" className="orc-btn-soft orc-hide-mobile">
              <Wallet size={15} />
              Carteira
            </a>

            <div className="orc-notif-wrap" ref={notifRef}>
              <button
                type="button"
                className="orc-icon-circle"
                onClick={() => setNotifOpen((p) => !p)}
                aria-label="Notificações"
              >
                <Bell size={18} />
                {unreadNotifs > 0 ? <span className="orc-bell-dot" /> : null}
              </button>

              {notifOpen ? (
                <div className="orc-notif-pop">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>Notificações ({unreadNotifs})</strong>
                    {unreadNotifs > 0 ? (
                      <button
                        type="button"
                        onClick={handleReadAllNotifs}
                        className="orc-pill blue"
                        style={{ border: 0, cursor: 'pointer' }}
                      >
                        <CheckCheck size={13} /> Marcar lidas
                      </button>
                    ) : null}
                  </div>
                  <div style={{ maxHeight: 280, overflowY: 'auto', marginTop: 6 }}>
                    {notifications.length === 0 ? (
                      <p style={{ textAlign: 'center', fontSize: 12.5, color: '#8b93a5', padding: '18px 0' }}>
                        Sem notificações.
                      </p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className={`orc-notif-item ${n.read ? 'read' : ''}`}
                          onClick={() => setNotifOpen(false)}
                        >
                          <strong>{n.title}</strong>
                          <span>{n.body}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="orc-avatar" title={summary?.user?.name}>
              {summary?.user?.initials || 'MJ'}
            </div>
          </div>
        </header>

        <main className="orc-content">
          {/* Page Header */}
          <div className="orc-page-head">
            <div>
              <h1>
                {tab === 'resumo' && `Olá, ${firstName}! 👋`}
                {tab === 'envelopes' && 'Envelopes do mês'}
                {tab === 'movimentos' && 'Movimentos'}
                {tab === 'poupar' && 'Micro-Poupança'}
                {tab === 'escudo' && 'Escudo Anti-Impulso'}
              </h1>
              <p>
                {tab === 'resumo' && 'Eis o que está a acontecer no seu orçamento este mês.'}
                {tab === 'envelopes' && 'Controle limites por categoria com alertas automáticos em 80% e 100%.'}
                {tab === 'movimentos' && 'Histórico completo de saídas, ganhos confirmados e valores A Receber.'}
                {tab === 'poupar' && 'Ajuste a percentagem e deposite diretamente na carteira MandaJá.'}
                {tab === 'escudo' && 'Proteja o dinheiro futuro e dê 24h de pausa antes de mexer na poupança.'}
              </p>
            </div>

            <div className="orc-head-actions">
              <div className="orc-month-picker">
                <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Mês anterior">
                  <ChevronLeft size={16} />
                </button>
                <span className="orc-month-label">
                  <Calendar size={14} color="#4b3ff5" />
                  {monthLabel(month)}
                </span>
                <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Mês seguinte">
                  <ChevronRight size={16} />
                </button>
              </div>

              {tab === 'envelopes' ? (
                <button
                  type="button"
                  className="orc-btn-dark"
                  onClick={() => {
                    setEditingEnv(null);
                    setEnvForm({ name: '', type: 'cap', priority: 'essential', monthlyLimit: '', notes: '' });
                    setEnvModal(true);
                  }}
                >
                  <Plus size={16} /> Novo envelope
                </button>
              ) : tab === 'escudo' ? (
                <button type="button" className="orc-btn-dark" onClick={() => setRefModal(true)}>
                  <ShieldCheck size={16} /> Nova pausa 24h
                </button>
              ) : tab === 'poupar' ? (
                <button
                  type="button"
                  disabled={busy || previewMonthly <= 0}
                  className="orc-btn-indigo"
                  onClick={() => handleDepositViaMandaJa('calculated_savings')}
                >
                  Depositar {fmtAOA(previewMonthly)} <ExternalLink size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  className="orc-btn-dark"
                  onClick={() => {
                    setEntryForm({ direction: 'expense', amount: '', envelopeId: summary?.envelopes?.[0]?.id || '', note: '' });
                    setEntryModal(true);
                  }}
                >
                  <Plus size={16} /> Registo rápido
                </button>
              )}
            </div>
          </div>

          {summary?.totals?.tightMonth ? (
            <div className="orc-banner warn">
              <span><strong>Mês apertado:</strong> {summary.totals.message}</span>
            </div>
          ) : null}

          {paymentBanner ? (
            <div className={`orc-banner ${paymentBanner.status === 'success' ? 'ok' : 'error'}`}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {paymentBanner.status === 'success' ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                {paymentBanner.status === 'success'
                  ? `Pagamento confirmado no MandaJá${paymentBanner.budgetRef ? ` (${paymentBanner.budgetRef})` : ''}!`
                  : `Pagamento não concluído${paymentBanner.budgetRef ? ` (${paymentBanner.budgetRef})` : ''}.`}
              </span>
              <button type="button" className="orc-btn-soft" style={{ padding: '4px 10px' }} onClick={() => setPaymentBanner(null)}>
                Fechar
              </button>
            </div>
          ) : null}

          {/* ===================== RESUMO ===================== */}
          {tab === 'resumo' && (
            <>
              {refreshing ? (
                <KpiGridSkeleton />
              ) : (
              <div className="orc-bento-row">
                <div className="orc-kpi-grid-2x2">
                  <button type="button" className="orc-hero" onClick={() => setEntryModal(true)}>
                    <div className="orc-kpi-top">
                      <span>Livre para gastar</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{fmtAOA(summary?.shield?.freeToSpend)}</span>
                      <span className={`orc-pill ${(summary?.shield?.freeToSpend || 0) >= 0 ? 'hero-ok' : 'hero-warn'}`}>
                        ↑ {Math.max(0, 100 - spentPct)}% livre
                      </span>
                    </div>
                    <p className="orc-kpi-sub">Já descontando despesas e micro-sobras</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('movimentos')}>
                    <div className="orc-kpi-top">
                      <span>Total gasto no mês</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{fmtAOA(spent)}</span>
                      <span className={`orc-pill ${spentPct <= 80 ? 'mint' : 'coral'}`}>{spentPct}% renda</span>
                    </div>
                    <p className="orc-kpi-sub">{summary?.entries?.filter((e) => e.direction === 'expense').length || 0} saídas registadas</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('poupar')}>
                    <div className="orc-kpi-top">
                      <span>Renda considerada</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{fmtAOA(effectiveIncome)}</span>
                      <span className={`orc-pill ${allocPct <= 100 ? 'mint' : 'coral'}`}>{allocPct}% alocado</span>
                    </div>
                    <p className="orc-kpi-sub">{summary?.income?.mode === 'variable' ? 'Modo variável / diária' : 'Salário fixo mensal'}</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('escudo')}>
                    <div className="orc-kpi-top">
                      <span>Intocável (Carteira)</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{fmtAOA(summary?.shield?.untouchableBalance)}</span>
                      <span className="orc-pill mint">+{fmtAOA(summary?.microSavings?.virtualBalance || 0, true)}</span>
                    </div>
                    <p className="orc-kpi-sub">Protegido na carteira MandaJá</p>
                  </button>
                </div>

                <div className="orc-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Saídas do mês</h2>
                      <span style={{ fontSize: 12, color: '#8b93a5' }}>Evolução diária</span>
                    </div>
                    <button type="button" className="orc-arrow-btn dark" onClick={() => setTab('movimentos')}>
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <EnvelopeBarChart data={summary?.charts?.dailySeries || []} />
                </div>
              </div>
              )}

              <div className="orc-bento-row">
                <div className="orc-dual-wave-wrap">
                  <button type="button" className="orc-card hoverable orc-wave-card" onClick={() => setTab('escudo')}>
                    <WaveDecor />
                    <div className="orc-icon-circle" style={{ position: 'relative', zIndex: 2 }}><Clock size={16} /></div>
                    <div style={{ position: 'relative', zIndex: 2, marginTop: 28 }}>
                      <div className="orc-wave-num">
                        <strong>{summary?.shield?.expectedCount || 0}</strong>
                        <span>a receber</span>
                      </div>
                      <p style={{ margin: '8px 0 0', fontSize: 12, color: '#8b93a5' }}>
                        <span style={{ color: '#e05d4f', fontWeight: 700 }}>{fmtAOA(summary?.shield?.expectedPending)}</span> pendentes de confirmação.
                      </p>
                    </div>
                  </button>

                  <button type="button" className="orc-card hoverable orc-wave-card" onClick={() => setTab('escudo')}>
                    <WaveDecor />
                    <div className="orc-icon-circle" style={{ position: 'relative', zIndex: 2 }}><ShieldCheck size={16} /></div>
                    <div style={{ position: 'relative', zIndex: 2, marginTop: 28 }}>
                      <div className="orc-wave-num">
                        <strong>{summary?.shield?.activeReflections?.length || 0}</strong>
                        <span>pausas 24h</span>
                      </div>
                      <p style={{ margin: '8px 0 0', fontSize: 12, color: '#8b93a5' }}>
                        Pedidos em <span style={{ color: '#e05d4f', fontWeight: 700 }}>reflexão ativa</span>.
                      </p>
                    </div>
                  </button>

                  <button type="button" className="orc-center-float-arrow" onClick={() => setTab('escudo')} aria-label="Abrir Escudo">
                    <ArrowUpRight size={17} />
                  </button>
                </div>

                <div className="orc-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Gastos por Categoria</h2>
                      <span style={{ fontSize: 12, color: '#8b93a5' }}>Distribuição dos envelopes</span>
                    </div>
                    <button type="button" className="orc-arrow-btn dark" onClick={() => setTab('envelopes')}>
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <CategoryDonutChart data={summary?.charts?.byCategory || []} />
                </div>
              </div>
            </>
          )}

          {/* ===================== ENVELOPES ===================== */}
          {tab === 'envelopes' && (
            <>
              <div className="orc-accent-grid">
                <button type="button" className={`orc-accent-card ${envStatusFilter === 'all' ? 'active' : ''}`} onClick={() => setEnvStatusFilter('all')}>
                  <div className="orc-accent-head" style={{ background: '#8BA8FA' }}>Total envelopes</div>
                  <div className="orc-accent-body">
                    <strong>{summary?.counts?.envelopesTotal || 0}</strong>
                    <div className="orc-accent-meta"><small>Ativos este mês</small></div>
                  </div>
                </button>
                <button type="button" className={`orc-accent-card ${envStatusFilter === 'exceeded' ? 'active' : ''}`} onClick={() => setEnvStatusFilter((p) => p === 'exceeded' ? 'all' : 'exceeded')}>
                  <div className="orc-accent-head" style={{ background: '#F59E70' }}>Limite atingido (100%)</div>
                  <div className="orc-accent-body">
                    <strong>{summary?.counts?.envelopesExceeded || 0}</strong>
                    <div className="orc-accent-meta">
                      <span className={`orc-pill ${(summary?.counts?.envelopesExceeded || 0) > 0 ? 'coral' : 'mint'}`}>
                        {(summary?.counts?.envelopesExceeded || 0) > 0 ? 'Alerta' : 'Ok'}
                      </span>
                      <small>Prioridade imediata</small>
                    </div>
                  </div>
                </button>
                <button type="button" className={`orc-accent-card ${envStatusFilter === 'warning' ? 'active' : ''}`} onClick={() => setEnvStatusFilter((p) => p === 'warning' ? 'all' : 'warning')}>
                  <div className="orc-accent-head" style={{ background: '#FFE27A' }}>Atenção (80%–99%)</div>
                  <div className="orc-accent-body">
                    <strong>{summary?.counts?.envelopesWarning || 0}</strong>
                    <div className="orc-accent-meta"><small>Quase no limite</small></div>
                  </div>
                </button>
                <button type="button" className={`orc-accent-card ${envStatusFilter === 'ok' ? 'active' : ''}`} onClick={() => setEnvStatusFilter((p) => p === 'ok' ? 'all' : 'ok')}>
                  <div className="orc-accent-head" style={{ background: '#6BE79F' }}>Controlados</div>
                  <div className="orc-accent-body">
                    <strong>{summary?.counts?.envelopesOk || 0}</strong>
                    <div className="orc-accent-meta"><small>Dentro da meta</small></div>
                  </div>
                </button>
              </div>

              <div className="orc-card orc-table-card">
                <div className="orc-toolbar">
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#5e6678' }}>{filteredEnvelopes.length} envelopes</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="orc-btn-soft"
                      style={{ color: '#4b3ff5', borderColor: 'transparent' }}
                      onClick={() => exportCSV(
                        `envelopes-${month}.csv`,
                        ['Envelope', 'Categoria', 'Prioridade', 'Gasto', 'Limite', 'Uso (%)'],
                        filteredEnvelopes.map((e) => [e.name, TYPE_LABELS[e.type], PRIORITY_LABELS[e.priority], e.spent, e.monthlyLimit, e.percentUsed]),
                      )}
                    >
                      <Download size={15} /> Exportar
                    </button>
                    <select className="orc-select" style={{ width: 'auto', padding: '8px 14px', borderRadius: 999 }} value={envSort} onChange={(e) => setEnvSort(e.target.value)}>
                      <option value="default">Ordenar: padrão</option>
                      <option value="pct_desc">Maior uso (%)</option>
                      <option value="spent_desc">Maior gasto</option>
                      <option value="limit_desc">Maior limite</option>
                    </select>
                  </div>
                </div>

                <div className="orc-chip-row">
                  <Filter size={14} color="#8b93a5" />
                  {['all', 'fixed', 'cap', 'family_aid', 'personal', 'savings'].map((t) => (
                    <button key={t} type="button" className={`orc-chip ${envTypeFilter === t ? 'active' : ''}`} onClick={() => setEnvTypeFilter(t)}>
                      {t === 'all' ? 'Todas categorias' : TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>

                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead>
                      <tr>
                        <th>Envelope</th>
                        <th>Categoria</th>
                        <th>Prioridade</th>
                        <th>Gasto</th>
                        <th>Limite</th>
                        <th>Progresso</th>
                        <th>Estado</th>
                        <th style={{ textAlign: 'right' }}>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEnvelopes.length === 0 ? (
                        <tr><td colSpan={8} style={{ textAlign: 'center', color: '#8b93a5', padding: 34 }}>Nenhum envelope encontrado. Crie um ou aplique um modelo pronto abaixo.</td></tr>
                      ) : (
                        filteredEnvelopes.map((env) => (
                          <tr key={env.id}>
                            <td>
                              <strong>{env.name}</strong>
                              {env.notes ? <div style={{ fontSize: 11.5, color: '#8b93a5', marginTop: 2 }}>{env.notes}</div> : null}
                            </td>
                            <td>{TYPE_LABELS[env.type]}</td>
                            <td><span className={`orc-pill ${env.priority === 'essential' ? 'blue' : env.priority === 'commitment' ? 'amber' : 'gray'}`}>{PRIORITY_LABELS[env.priority]}</span></td>
                            <td><strong>{fmtAOA(env.spent)}</strong></td>
                            <td>{fmtAOA(env.monthlyLimit)}</td>
                            <td>
                              <div className="orc-progress-wrap">
                                <div className="orc-progress">
                                  <span style={{ width: `${Math.min(100, env.percentUsed)}%`, background: env.alertLevel === 'exceeded' ? '#ef4444' : env.alertLevel === 'warning' ? '#f59e0b' : '#4b3ff5' }} />
                                </div>
                                <strong style={{ fontSize: 11.5, color: '#5e6678', width: 34, textAlign: 'right' }}>{env.percentUsed}%</strong>
                              </div>
                            </td>
                            <td>
                              <span className={`orc-pill ${env.alertLevel === 'exceeded' ? 'coral' : env.alertLevel === 'warning' ? 'amber' : 'mint'}`}>
                                {env.alertLevel === 'exceeded' ? 'Excedido' : env.alertLevel === 'warning' ? 'Atenção' : 'Controlado'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="orc-icon-action"
                                aria-label="Editar"
                                onClick={() => {
                                  setEditingEnv(env);
                                  setEnvForm({ name: env.name, type: env.type, priority: env.priority, monthlyLimit: String(env.monthlyLimit), notes: env.notes || '' });
                                  setEnvModal(true);
                                }}
                              >
                                <Pencil size={15} />
                              </button>
                              <button type="button" className="orc-icon-action danger" aria-label="Remover" onClick={() => handleDeleteEnv(env)}>
                                <Trash2 size={15} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <Sparkles size={17} color="#4b3ff5" />
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Modelos prontos</h2>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
                  {templates.map((tpl) => (
                    <div key={tpl.id} className="orc-card hoverable" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
                      <div>
                        <strong style={{ fontSize: 15 }}>{tpl.name}</strong>
                        <p style={{ margin: '5px 0 10px', fontSize: 12.5, color: '#8b93a5', lineHeight: 1.45 }}>{tpl.description}</p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {tpl.envelopes.map((e) => (
                            <span key={e.name} className="orc-pill gray">{e.name}</span>
                          ))}
                        </div>
                      </div>
                      <button type="button" className="orc-btn-soft" onClick={() => handleApplyTemplate(tpl.id, tpl.name)}>
                        Aplicar modelo
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ===================== MOVIMENTOS ===================== */}
          {tab === 'movimentos' && (
            <div className="orc-card orc-table-card">
              <div className="orc-toolbar">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {['all', 'expense', 'income', 'expected'].map((d) => (
                    <button key={d} type="button" className={`orc-chip ${movDirFilter === d ? 'active' : ''}`} onClick={() => setMovDirFilter(d)}>
                      {d === 'all' ? 'Todos' : DIRECTION_LABELS[d]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="orc-btn-soft"
                  style={{ color: '#4b3ff5', borderColor: 'transparent' }}
                  onClick={() => exportCSV(
                    `movimentos-${month}.csv`,
                    ['Referência', 'Data', 'Tipo', 'Envelope', 'Nota', 'Valor', 'Micro-sobra'],
                    filteredEntries.map((e) => [e.id, fmtDate(e.createdAt), DIRECTION_LABELS[e.direction], envMap.get(e.envelopeId) || '-', e.note || '-', e.amount, e.roundUpAmount || 0]),
                  )}
                >
                  <Download size={15} /> Exportar CSV
                </button>
              </div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead>
                    <tr>
                      <th>Referência</th>
                      <th>Nota</th>
                      <th>Envelope</th>
                      <th>Data</th>
                      <th>Tipo</th>
                      <th>Valor</th>
                      <th>Micro-sobra</th>
                      <th style={{ textAlign: 'right' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.length === 0 ? (
                      <tr><td colSpan={8} style={{ textAlign: 'center', color: '#8b93a5', padding: 34 }}>Sem movimentos registados.</td></tr>
                    ) : (
                      filteredEntries.map((e) => (
                        <tr key={e.id}>
                          <td style={{ fontFamily: 'monospace', fontSize: 12, color: '#5e6678' }}>#{e.id.slice(-6).toUpperCase()}</td>
                          <td><strong>{e.note || 'Sem descrição'}</strong></td>
                          <td>{e.envelopeId ? envMap.get(e.envelopeId) || 'Removido' : '—'}</td>
                          <td>{fmtDate(e.createdAt)}</td>
                          <td><span className={`orc-pill ${e.direction === 'income' ? 'mint' : e.direction === 'expected' ? 'amber' : 'coral'}`}>{DIRECTION_LABELS[e.direction]}</span></td>
                          <td><strong>{e.direction === 'expense' ? '− ' : '+ '}{fmtAOA(e.amount)}</strong></td>
                          <td style={{ color: '#4b3ff5', fontWeight: 700 }}>{e.roundUpAmount > 0 ? `+${fmtAOA(e.roundUpAmount)}` : '—'}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {e.direction === 'expected' ? (
                              <button type="button" className="orc-pill mint" style={{ border: 0, cursor: 'pointer', marginRight: 6 }} onClick={() => handleConfirmExpected(e.id)}>
                                <CheckCircle2 size={13} /> Confirmar
                              </button>
                            ) : null}
                            <button type="button" className="orc-icon-action danger" onClick={() => handleDeleteEntry(e.id)} aria-label="Remover">
                              <Trash2 size={15} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ===================== POUPAR ===================== */}
          {tab === 'poupar' && (
            <>
              <div className="orc-accent-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
                <button type="button" className="orc-hero" onClick={() => handleDepositViaMandaJa('calculated_savings')}>
                  <div className="orc-kpi-top">
                    <span>Poupança calculada ({savingsRate}%)</span>
                    <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                  </div>
                  <div className="orc-kpi-mid">
                    <span className="orc-kpi-value">{fmtAOA(previewMonthly)}</span>
                  </div>
                  <p className="orc-kpi-sub">Clique para depositar no MandaJá</p>
                </button>
                <div className="orc-kpi-card" style={{ cursor: 'default' }}>
                  <div className="orc-kpi-top"><span>Micro-sobras acumuladas</span></div>
                  <div className="orc-kpi-mid"><span className="orc-kpi-value">{fmtAOA(summary?.microSavings?.virtualBalance)}</span></div>
                  <p className="orc-kpi-sub">Mínimo sugerido: {fmtAOA(summary?.microSavings?.depositThreshold)}</p>
                </div>
                <div className="orc-kpi-card" style={{ cursor: 'default' }}>
                  <div className="orc-kpi-top"><span>Já depositado no MandaJá</span></div>
                  <div className="orc-kpi-mid"><span className="orc-kpi-value">{fmtAOA(summary?.microSavings?.totalConverted)}</span></div>
                  <p className="orc-kpi-sub">Projeção anual: {fmtAOA(previewAnnual)}</p>
                </div>
              </div>

              <div className="orc-bento-row">
                <form className="orc-card" onSubmit={handleSaveMicro} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #edf1f7', paddingBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ width: 42, height: 42, borderRadius: 14, background: '#eef0ff', color: '#4b3ff5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <PiggyBank size={20} />
                      </div>
                      <div>
                        <strong style={{ display: 'block', fontSize: 15.5 }}>Arredondamento virtual</strong>
                        <span style={{ fontSize: 12, color: '#8b93a5' }}>Acumula trocos a cada despesa registada</span>
                      </div>
                    </div>
                    <button type="button" className={`orc-switch ${microEnabled ? 'on' : ''}`} onClick={() => setMicroEnabled((p) => !p)} aria-label="Ativar micro-sobras" />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13, fontWeight: 600 }}>
                      <span style={{ color: '#5e6678' }}>Taxa de poupança (% da renda)</span>
                      <span className="orc-pill blue">{savingsRate}%</span>
                    </div>
                    <input type="range" min={1} max={20} step={0.5} value={savingsRate} onChange={(e) => setSavingsRate(Number(e.target.value))} className="orc-slider" />
                  </div>

                  <div className="orc-grid-3">
                    <label className="orc-field">
                      <span>Arredondar para</span>
                      <select className="orc-select" value={roundingUnit} onChange={(e) => setRoundingUnit(Number(e.target.value))}>
                        <option value={0}>Desligado</option>
                        <option value={100}>100 AOA</option>
                        <option value={500}>500 AOA</option>
                        <option value={1000}>1.000 AOA</option>
                      </select>
                    </label>
                    <label className="orc-field">
                      <span>Mín. depósito</span>
                      <input className="orc-input" value={depositThreshold} onChange={(e) => setDepositThreshold(e.target.value)} />
                    </label>
                    <label className="orc-field">
                      <span>Teto mensal</span>
                      <input className="orc-input" value={monthlyCap} onChange={(e) => setMonthlyCap(e.target.value)} />
                    </label>
                  </div>

                  <div className="orc-split-box">
                    <div><small>Constante (50%)</small><strong>{fmtAOA(previewConstant)}</strong></div>
                    <div><small>Emergência (50%)</small><strong>{fmtAOA(previewEmergency)}</strong></div>
                    <div><small style={{ color: '#4b3ff5' }}>Total 12 meses</small><strong style={{ color: '#4b3ff5' }}>{fmtAOA(previewAnnual)}</strong></div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
                    {(summary?.microSavings?.virtualBalance || 0) > 0 ? (
                      <button type="button" disabled={busy} className="orc-btn-soft" onClick={() => handleDepositViaMandaJa('micro_savings')}>
                        Depositar micro-sobras ({fmtAOA(summary.microSavings.virtualBalance)})
                      </button>
                    ) : null}
                    <button type="button" disabled={busy || previewMonthly <= 0} className="orc-btn-indigo" onClick={() => handleDepositViaMandaJa('calculated_savings')}>
                      Depositar poupança <ArrowRight size={15} />
                    </button>
                    <button type="submit" disabled={busy} className="orc-btn-dark">Guardar regras</button>
                  </div>
                </form>

                <form className="orc-card" onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid #edf1f7', paddingBottom: 14 }}>
                      <div style={{ width: 42, height: 42, borderRadius: 14, background: '#dffbe9', color: '#1a9b54', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Wallet size={20} />
                      </div>
                      <div>
                        <strong style={{ display: 'block', fontSize: 15.5 }}>Perfil de renda</strong>
                        <span style={{ fontSize: 12, color: '#8b93a5' }}>Define a base do cálculo mensal</span>
                      </div>
                    </div>
                    <label className="orc-field">
                      <span>Tipo de renda</span>
                      <select className="orc-select" value={incomeMode} onChange={(e) => setIncomeMode(e.target.value)}>
                        <option value="fixed">Salário fixo mensal</option>
                        <option value="variable">Renda variável / diária</option>
                      </select>
                    </label>
                    <label className="orc-field">
                      <span>Salário mensal base (AOA)</span>
                      <input className="orc-input" value={monthlySalary} onChange={(e) => setMonthlySalary(e.target.value)} />
                    </label>
                  </div>
                  <button type="submit" disabled={busy} className="orc-btn-dark" style={{ width: '100%' }}>Guardar perfil de renda</button>
                </form>
              </div>

              <div className="orc-card orc-table-card">
                <div className="orc-toolbar">
                  <strong style={{ fontSize: 15.5 }}>Depósitos enviados para o MandaJá</strong>
                  <span style={{ fontSize: 12, color: '#8b93a5' }}>{summary?.walletDeposits?.length || 0} registos</span>
                </div>
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead>
                      <tr>
                        <th>Ref. Orçamento</th>
                        <th>Ref. MandaJá</th>
                        <th>Descrição</th>
                        <th>Data</th>
                        <th>Valor</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(summary?.walletDeposits || []).length === 0 ? (
                        <tr><td colSpan={6} style={{ textAlign: 'center', color: '#8b93a5', padding: 28 }}>Sem depósitos enviados a partir do Orçamento.</td></tr>
                      ) : (
                        summary.walletDeposits.map((dep) => (
                          <tr key={dep.id}>
                            <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{dep.budgetRef}</td>
                            <td style={{ fontFamily: 'monospace', color: '#5e6678' }}>{dep.mandaJaReferenceId || '—'}</td>
                            <td>{dep.note}</td>
                            <td>{fmtDate(dep.createdAt)}</td>
                            <td><strong>{fmtAOA(dep.amount)}</strong></td>
                            <td>
                              <span className={`orc-pill ${dep.status === 'accepted' ? 'mint' : dep.status === 'rejected' ? 'coral' : 'amber'}`}>
                                {dep.status === 'accepted' ? 'Confirmado' : dep.status === 'rejected' ? 'Não concluído' : 'A aguardar'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ===================== ESCUDO ===================== */}
          {tab === 'escudo' && (
            <div className="orc-bento-row">
              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 16.5 }}>A Receber</h2>
                    <span style={{ fontSize: 12, color: '#8b93a5' }}>Só conta na renda quando confirmar</span>
                  </div>
                  <button
                    type="button"
                    className="orc-btn-soft"
                    onClick={() => {
                      setEntryForm({ direction: 'expected', amount: '', envelopeId: '', note: '' });
                      setEntryModal(true);
                    }}
                  >
                    <Plus size={14} /> Adicionar
                  </button>
                </div>

                {(summary?.expectedEntries || []).length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#8b93a5', fontSize: 13, padding: '28px 0', background: '#f8fafe', borderRadius: 16 }}>
                    Sem valores pendentes na lista A Receber.
                  </div>
                ) : (
                  summary.expectedEntries.map((item) => (
                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: 14, background: '#fafbfe', border: '1px solid #edf1f7', borderRadius: 16 }}>
                      <div>
                        <strong style={{ fontSize: 13.5 }}>{item.note || 'Recebimento esperado'}</strong>
                        <div style={{ fontSize: 12, color: '#8b93a5', marginTop: 2 }}>{fmtDate(item.createdAt)} · <strong style={{ color: '#171a21' }}>{fmtAOA(item.amount)}</strong></div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <button type="button" className="orc-pill mint" style={{ border: 0, cursor: 'pointer', padding: '7px 12px' }} onClick={() => handleConfirmExpected(item.id)}>
                          <CheckCircle2 size={13} /> Confirmar
                        </button>
                        <button type="button" className="orc-icon-action danger" onClick={() => handleDeleteEntry(item.id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 16.5 }}>Pausa Anti-Impulso (24h)</h2>
                    <span style={{ fontSize: 12, color: '#8b93a5' }}>Proteja a Poupança Constante de impulsos</span>
                  </div>
                </div>

                {(summary?.shield?.allReflections || []).length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#8b93a5', fontSize: 13, padding: '28px 0', background: '#f8fafe', borderRadius: 16 }}>
                    Nenhum pedido de reflexão registado.
                  </div>
                ) : (
                  summary.shield.allReflections.map((req) => {
                    const secs = Math.max(0, Math.ceil((new Date(req.unlocksAt).getTime() - tick) / 1000));
                    const cooling = req.status === 'cooling_off' && secs > 0;
                    const ready = req.status === 'ready' || (req.status === 'cooling_off' && secs === 0);
                    return (
                      <div key={req.id} style={{ padding: 14, background: '#fafbfe', border: '1px solid #edf1f7', borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <strong style={{ fontSize: 15 }}>{fmtAOA(req.amount)}</strong>
                          <span className={`orc-pill ${cooling ? 'amber' : ready ? 'blue' : req.status === 'proceeded' ? 'mint' : 'gray'}`}>
                            {cooling ? `Em pausa · ${fmtCountdown(secs)}` : req.status === 'ready' ? 'Pronto' : req.status === 'proceeded' ? 'Concluído' : 'Cancelado'}
                          </span>
                        </div>
                        <span style={{ fontSize: 12.5, color: '#5e6678' }}>{req.reason || 'Sem motivo'}</span>
                        {(cooling || ready) ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                            <button type="button" className="orc-pill mint" style={{ border: 0, cursor: 'pointer', padding: '7px 12px' }} onClick={() => handleCancelReflection(req.id)}>
                              <XCircle size={13} /> Cancelar e poupar
                            </button>
                            {ready ? (
                              <button type="button" className="orc-btn-dark" style={{ padding: '6px 14px', fontSize: 12 }} onClick={() => handleProceedReflection(req.id)}>
                                <Play size={12} /> Prosseguir
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="orc-mobile-nav">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            <Icon size={16} />
            <span>{label}</span>
          </button>
        ))}
        <a href="/application" aria-label="Voltar à carteira">
          <Wallet size={16} />
          <span>Carteira</span>
        </a>
      </nav>

      {/* Modals */}
      <Modal open={entryModal} onClose={() => setEntryModal(false)} title="Registo rápido" subtitle="Adicione uma saída, ganho ou valor A Receber.">
        <form onSubmit={handleEntry} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="orc-seg">
            {[{ id: 'expense', label: 'Saída' }, { id: 'income', label: 'Ganho' }, { id: 'expected', label: 'A Receber' }].map((o) => (
              <button key={o.id} type="button" className={entryForm.direction === o.id ? 'active' : ''} onClick={() => setEntryForm((p) => ({ ...p, direction: o.id }))}>
                {o.label}
              </button>
            ))}
          </div>
          <label className="orc-field"><span>Valor (AOA)</span><input className="orc-input" required placeholder="Ex.: 5.500,00" value={entryForm.amount} onChange={(e) => setEntryForm((p) => ({ ...p, amount: e.target.value }))} /></label>
          {entryForm.direction === 'expense' ? (
            <label className="orc-field">
              <span>Envelope</span>
              <select className="orc-select" required value={entryForm.envelopeId} onChange={(e) => setEntryForm((p) => ({ ...p, envelopeId: e.target.value }))}>
                {(summary?.envelopes || []).length === 0 ? <option value="">Sem envelopes</option> : summary.envelopes.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
          ) : null}
          <label className="orc-field"><span>Nota (opcional)</span><input className="orc-input" placeholder="Ex.: Táxi segunda-feira" value={entryForm.note} onChange={(e) => setEntryForm((p) => ({ ...p, note: e.target.value }))} /></label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" className="orc-btn-soft" onClick={() => setEntryModal(false)}>Cancelar</button>
            <button type="submit" disabled={busy} className="orc-btn-dark">Guardar registo</button>
          </div>
        </form>
      </Modal>

      <Modal open={envModal} onClose={() => { setEnvModal(false); setEditingEnv(null); }} title={editingEnv ? 'Editar envelope' : 'Novo envelope'} subtitle="Defina categoria, prioridade e teto mensal.">
        <form onSubmit={handleSaveEnv} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="orc-field"><span>Nome</span><input className="orc-input" required value={envForm.name} onChange={(e) => setEnvForm((p) => ({ ...p, name: e.target.value }))} /></label>
          <div className="orc-bento-row" style={{ gap: 12 }}>
            <label className="orc-field"><span>Categoria</span><select className="orc-select" value={envForm.type} onChange={(e) => setEnvForm((p) => ({ ...p, type: e.target.value }))}>{Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="orc-field"><span>Prioridade</span><select className="orc-select" value={envForm.priority} onChange={(e) => setEnvForm((p) => ({ ...p, priority: e.target.value }))}>{Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <label className="orc-field"><span>Limite mensal (AOA)</span><input className="orc-input" required value={envForm.monthlyLimit} onChange={(e) => setEnvForm((p) => ({ ...p, monthlyLimit: e.target.value }))} /></label>
          <label className="orc-field"><span>Notas (opcional)</span><input className="orc-input" value={envForm.notes} onChange={(e) => setEnvForm((p) => ({ ...p, notes: e.target.value }))} /></label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" className="orc-btn-soft" onClick={() => setEnvModal(false)}>Cancelar</button>
            <button type="submit" disabled={busy} className="orc-btn-dark">{editingEnv ? 'Guardar alterações' : 'Criar envelope'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={refModal} onClose={() => setRefModal(false)} title="Pausa Anti-Impulso (24h)" subtitle="É uma emergência real ou um impulso momentâneo?">
        <form onSubmit={handleStartReflection} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="orc-field"><span>Cofre</span><select className="orc-select" value={refForm.vaultType} onChange={(e) => setRefForm((p) => ({ ...p, vaultType: e.target.value }))}><option value="constant">Poupança Constante (pausa 24h)</option><option value="emergency">Reserva de Emergência (imediato)</option></select></label>
          <label className="orc-field"><span>Valor (AOA)</span><input className="orc-input" required value={refForm.amount} onChange={(e) => setRefForm((p) => ({ ...p, amount: e.target.value }))} /></label>
          <label className="orc-field"><span>Motivo</span><input className="orc-input" value={refForm.reason} onChange={(e) => setRefForm((p) => ({ ...p, reason: e.target.value }))} /></label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" className="orc-btn-soft" onClick={() => setRefModal(false)}>Cancelar</button>
            <button type="submit" disabled={busy} className="orc-btn-indigo">Iniciar reflexão</button>
          </div>
        </form>
      </Modal>

      {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
    </div>
  );
}
