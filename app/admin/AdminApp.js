'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Ban,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Unlock,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrandWaveLogo, fmtAOA } from '../orcamento/components/Charts';
import {
  DashboardSkeleton,
  KpiGridSkeleton,
  MiniListSkeleton,
  TableRowsSkeleton,
  TopProgressBar,
} from '../orcamento/components/Skeletons';

const TOKEN_KEY = 'mandaja_admin_token';

const STATUS_LABELS = {
  accepted: 'Confirmado',
  pending: 'Pendente',
  rejected: 'Recusado',
  failed: 'Recusado',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  expired: 'Expirado',
};

const WITHDRAW_LABELS = {
  pending: 'A aguardar aprovação',
  submitting: 'A confirmar com WiPay',
  processing: 'A aguardar banco',
  paid: 'Pago',
  approved: 'Aprovado',
  rejected: 'Recusado',
  failed: 'Verificação manual',
};

const SUPPORT_CAT_LABELS = {
  bug_error: 'Erro / dificuldade',
  overpayment: 'Dinheiro a mais',
  correction: 'Correcção',
  delete_goal: 'Eliminar meta',
  delete_account: 'Eliminar conta',
  other: 'Outro',
};

const SUPPORT_STATUS_LABELS = {
  open: 'Em aberto',
  in_progress: 'Em análise',
  resolved: 'Resolvido',
  closed: 'Fechado',
};

const NAV_ITEMS = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'users', label: 'Utilizadores', icon: Users },
  { id: 'deposits', label: 'Depósitos', icon: ReceiptText },
  { id: 'withdrawals', label: 'Levantamentos', icon: ArrowUpRight },
  { id: 'tickets', label: 'Calendários', icon: CalendarClock },
  { id: 'support', label: 'Assistência', icon: LifeBuoy },
  { id: 'settings', label: 'Definições', icon: Settings },
  { id: 'notifications', label: 'Notificações', icon: Bell },
];

const PAGE_TITLES = {
  overview: ['Visão geral', 'Acompanhe a actividade da carteira MandaJá em tempo real.'],
  users: ['Utilizadores', 'Gestão de contas e acessos — bloqueie ou desbloqueie o acesso à carteira.'],
  deposits: ['Depósitos', 'Todas as transacções registadas na plataforma.'],
  withdrawals: ['Pedidos de levantamento', 'Analise cada pedido e registe uma justificação para a decisão.'],
  tickets: ['Tickets de calendário', 'Analise os pedidos de alteração dos calendários individuais.'],
  support: ['Assistência', 'Responda aos pedidos de suporte, erros, correcções e eliminação de conta.'],
  settings: ['Definições gerais', 'Configure o dia mensal do depósito e a data de levantamento.'],
  notifications: ['Lembretes e notificações', 'Configure o envio automático e manual de avisos por e-mail.'],
};

const fmtDate = (v) => {
  if (!v) return '—';
  try {
    return new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(v));
  } catch {
    return String(v);
  }
};

const fmtDateTime = (v) => {
  if (!v) return 'Nunca';
  try {
    return new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(v));
  } catch {
    return String(v);
  }
};

const fmtHeaderDate = () => {
  const s = new Date().toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: 'short' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const pillToneForStatus = (status) => {
  if (['accepted', 'active', 'sent', 'approved', 'paid', 'resolved'].includes(status)) return 'mint';
  if (['rejected', 'blocked', 'failed', 'closed', 'cancelled', 'canceled', 'expired'].includes(status)) return 'coral';
  if (['pending', 'submitting', 'processing', 'open', 'in_progress'].includes(status)) return 'amber';
  if (status === 'admin') return 'blue';
  return 'gray';
};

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

export default function AdminApp() {
  const [token, setToken] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState(null);
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [tab, setTab] = useState('overview');
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);

  // Filters
  const [userFilter, setUserFilter] = useState('all');
  const [depositFilter, setDepositFilter] = useState('all');
  const [withdrawalFilter, setWithdrawalFilter] = useState('all');
  const [supportFilter, setSupportFilter] = useState('all');

  // Data
  const [kpis, setKpis] = useState(null);
  const [users, setUsers] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [scheduleTickets, setScheduleTickets] = useState([]);
  const [supportTickets, setSupportTickets] = useState([]);
  const [notificationsData, setNotificationsData] = useState(null);

  // Forms
  const [settingsForm, setSettingsForm] = useState({
    depositDayOfMonth: 1,
    withdrawalDate: '',
    accessBlocked: false,
  });
  const [settingsStatus, setSettingsStatus] = useState(null);
  const [reminderForm, setReminderForm] = useState({
    enabled: false,
    time: '09:00',
    subject: '',
    message: '',
  });
  const [reminderStatus, setReminderStatus] = useState(null);
  const [sendResult, setSendResult] = useState(null);
  const [testEmail, setTestEmail] = useState('');
  const [testEmailStatus, setTestEmailStatus] = useState(null);
  const [pushForm, setPushForm] = useState({ title: '', body: '', url: '/application' });
  const [pushStatus, setPushStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  // Decision Modal (replaces window.prompt)
  const [decisionModal, setDecisionModal] = useState(null);
  const [decisionText, setDecisionText] = useState('');
  const [decisionProof, setDecisionProof] = useState(null);
  const [decisionError, setDecisionError] = useState('');

  const showToast = useCallback((message, tone = 'ok') => {
    setToastMsg({ message, tone });
    setTimeout(() => setToastMsg(null), 3600);
  }, []);

  const clearAdminSession = useCallback(() => {
    setToken(null);
    setAdminUser(null);
    setLoginError('');
    setKpis(null);
    setUsers([]);
    setDeposits([]);
    setWithdrawals([]);
    setScheduleTickets([]);
    setSupportTickets([]);
    setNotificationsData(null);
    if (typeof window !== 'undefined') localStorage.removeItem(TOKEN_KEY);
  }, []);

  const logout = useCallback(({ revokeCookie = true } = {}) => {
    clearAdminSession();
    if (revokeCookie && typeof window !== 'undefined') {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    }
  }, [clearAdminSession]);

  const api = useCallback(async (path, options = {}, overrideToken = null) => {
    const activeToken = overrideToken ?? token;
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (activeToken) headers.Authorization = `Bearer ${activeToken}`;
    const response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    if (!response.ok) {
      const error = new Error(data?.error?.message || 'Operação falhada.');
      error.status = response.status;
      if (response.status === 401 && !options._skipLogoutOn401) clearAdminSession();
      throw error;
    }
    return data;
  }, [token, clearAdminSession]);

  const loadAll = useCallback(async (overrideToken = null, showNotice = false) => {
    setRefreshing(true);
    try {
      const [kpiRes, userRes, depRes, setRes, ntfRes, witRes, ticRes, supRes] = await Promise.all([
        api('/api/admin/kpis', {}, overrideToken),
        api('/api/admin/users', {}, overrideToken),
        api('/api/admin/deposits', {}, overrideToken),
        api('/api/admin/settings', {}, overrideToken),
        api('/api/admin/notifications', {}, overrideToken),
        api('/api/admin/withdrawals', {}, overrideToken),
        api('/api/admin/schedule-tickets', {}, overrideToken),
        api('/api/admin/support', {}, overrideToken),
      ]);
      setKpis(kpiRes);
      setUsers(userRes.users || []);
      setDeposits(depRes.deposits || []);
      setWithdrawals(witRes.withdrawals || []);
      setScheduleTickets(ticRes.tickets || []);
      setSupportTickets(supRes.tickets || []);
      setNotificationsData(ntfRes);

      const s = setRes.settings || {};
      setSettingsForm({
        depositDayOfMonth: Number(s.depositDayOfMonth || s.reminder?.dayOfMonth || 1),
        withdrawalDate: s.withdrawalDate || '',
        accessBlocked: Boolean(s.accessBlocked),
      });

      const r = ntfRes.settings || {};
      setReminderForm({
        enabled: Boolean(r.enabled),
        time: r.time || '09:00',
        subject: r.subject || '',
        message: r.message || '',
      });

      if (showNotice) showToast('Dados actualizados.');
    } catch (error) {
      if (error.status !== 401) showToast(error.message, 'error');
    } finally {
      setRefreshing(false);
    }
  }, [api, showToast]);

  useEffect(() => {
    let active = true;
    // Validar sempre a sessão activa do servidor (cookie HttpOnly) antes de
    // confiar num token antigo em localStorage, evitando auto-login cruzado
    // quando existe uma sessão de utilizador normal activa no browser.
    api('/api/auth/me', { _skipLogoutOn401: true }, '')
      .then((res) => {
        if (!active) return undefined;
        if (res.user?.role !== 'admin') {
          clearAdminSession();
          return undefined;
        }
        setAdminUser(res.user);
        setToken('');
        return loadAll('');
      })
      .catch(() => {
        if (!active) return;
        clearAdminSession();
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const result = await api('/api/auth/login', { method: 'POST', body: loginForm }, '');
      if (result.user?.role !== 'admin') {
        fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
        throw new Error('Esta conta não tem permissões de administrador.');
      }
      localStorage.setItem(TOKEN_KEY, result.token);
      setToken(result.token);
      setAdminUser(result.user);
      await loadAll(result.token);
    } catch (error) {
      setLoginError(error.message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleToggleBlock = async (user) => {
    const nextBlocked = !user.blocked;
    setBusy(true);
    try {
      await api(`/api/admin/users/${encodeURIComponent(user.id)}/block`, {
        method: 'PATCH',
        body: { blocked: nextBlocked },
      });
      showToast(nextBlocked ? 'Utilizador bloqueado.' : 'Utilizador desbloqueado.');
      await loadAll();
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (user) => {
    if (!window.confirm(`Eliminar definitivamente a conta de "${user.name}" (${user.email})? Esta acção não pode ser desfeita.`)) {
      return;
    }
    setBusy(true);
    try {
      await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      showToast('Conta eliminada definitivamente.');
      await loadAll();
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openDecisionModal = (config) => {
    setDecisionText('');
    setDecisionProof(null);
    setDecisionError('');
    setDecisionModal(config);
  };

  const handleProofFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setDecisionProof(null);
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setDecisionError('Use um ficheiro PNG, JPG, WEBP ou PDF.');
      setDecisionProof(null);
      e.target.value = '';
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setDecisionError('O comprovativo deve ter no máximo 3 MB.');
      setDecisionProof(null);
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDecisionError('');
      setDecisionProof({ name: file.name, type: file.type, size: file.size, dataUrl: String(reader.result || '') });
    };
    reader.onerror = () => {
      setDecisionError('Não foi possível ler o ficheiro selecionado.');
      setDecisionProof(null);
    };
    reader.readAsDataURL(file);
  };

  const openProofFromUrl = async (endpoint) => {
    try {
      const data = await api(endpoint);
      const proof = data?.proof;
      if (!proof?.dataUrl) throw new Error('Comprovativo indisponível.');
      const res = await fetch(proof.dataUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = proof.name || 'comprovativo';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      showToast(error.message || 'Erro ao abrir comprovativo.', 'error');
    }
  };

  const openProof = (withdrawalId) => openProofFromUrl(`/api/withdrawals/${encodeURIComponent(withdrawalId)}/proof`);
  const openDepositProof = (depositId) => openProofFromUrl(`/api/deposits/${encodeURIComponent(depositId)}/proof`);

  const copyText = async (value, label) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      showToast(`${label} copiado.`);
    } catch {
      showToast(`${label}: ${value}`);
    }
  };

  const submitDecision = async (e) => {
    e.preventDefault();
    if (!decisionModal) return;
    const text = decisionText.trim();
    if (decisionModal.requireProof && !decisionProof) {
      setDecisionError('Anexe o comprovativo de pagamento antes de confirmar.');
      return;
    }
    if (decisionModal.requiredMin && text.length < decisionModal.requiredMin) {
      setDecisionError(`Indique pelo menos ${decisionModal.requiredMin} caracteres.`);
      return;
    }
    setBusy(true);
    setDecisionError('');
    try {
      if (decisionModal.kind === 'withdrawal') {
        await api(`/api/admin/withdrawals/${encodeURIComponent(decisionModal.id)}`, {
          method: 'PATCH',
          body: {
            status: decisionModal.status,
            reason: text,
            ...(decisionModal.requireProof && decisionProof ? { proof: decisionProof } : {}),
          },
        });
        showToast(decisionModal.status === 'paid' || decisionModal.status === 'approved'
          ? 'Levantamento confirmado com comprovativo.'
          : 'Levantamento recusado.');
      } else if (decisionModal.kind === 'deposit') {
        await api(`/api/admin/deposits/${encodeURIComponent(decisionModal.id)}`, {
          method: 'PATCH',
          body: { status: decisionModal.status, reason: text },
        });
        showToast(decisionModal.status === 'accepted' ? 'Depósito confirmado e comprovativo removido.' : 'Depósito recusado.');
      } else if (decisionModal.kind === 'ticket') {
        await api(`/api/admin/schedule-tickets/${encodeURIComponent(decisionModal.id)}`, {
          method: 'PATCH',
          body: { status: decisionModal.status, note: text },
        });
        showToast(decisionModal.status === 'approved' ? 'Calendário actualizado.' : 'Ticket recusado.');
      } else if (decisionModal.kind === 'support') {
        await api(`/api/admin/support/${encodeURIComponent(decisionModal.id)}`, {
          method: 'PATCH',
          body: { status: decisionModal.status, ...(text ? { adminReply: text } : {}) },
        });
        showToast('Pedido de assistência actualizado.');
      }
      setDecisionModal(null);
      await loadAll();
    } catch (error) {
      setDecisionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsStatus(null);
    setBusy(true);
    try {
      await api('/api/admin/settings', {
        method: 'PUT',
        body: {
          withdrawalDate: settingsForm.withdrawalDate,
          depositDayOfMonth: Number(settingsForm.depositDayOfMonth),
          accessBlocked: Boolean(settingsForm.accessBlocked),
        },
      });
      setSettingsStatus({ tone: 'ok', text: 'Definições guardadas com sucesso.' });
      showToast('Definições guardadas.');
      await loadAll();
    } catch (error) {
      setSettingsStatus({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReminder = async (e) => {
    e.preventDefault();
    setReminderStatus(null);
    setBusy(true);
    try {
      await api('/api/admin/notifications/settings', {
        method: 'PUT',
        body: {
          enabled: Boolean(reminderForm.enabled),
          time: reminderForm.time,
          subject: reminderForm.subject,
          message: reminderForm.message,
        },
      });
      setReminderStatus({ tone: 'ok', text: 'Configuração de lembrete guardada.' });
      showToast('Configuração guardada.');
      await loadAll();
    } catch (error) {
      setReminderStatus({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSendReminder = async () => {
    setSendResult(null);
    setBusy(true);
    try {
      const data = await api('/api/admin/notifications/send', { method: 'POST' });
      if (data.skipped) {
        setSendResult({ tone: 'error', text: data.reason });
      } else {
        setSendResult({ tone: 'ok', text: `${data.sent} destinatário(s) · ${data.failed} falha(s)` });
        showToast('Lembrete processado.');
        await loadAll();
      }
    } catch (error) {
      setSendResult({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleTestEmail = async (e) => {
    e.preventDefault();
    setTestEmailStatus(null);
    setBusy(true);
    try {
      await api('/api/admin/notifications/test-email', {
        method: 'POST',
        body: { email: testEmail.trim() },
      });
      setTestEmailStatus({ tone: 'ok', text: `E-mail de teste enviado para ${testEmail.trim()}.` });
      showToast('E-mail de teste enviado.');
      await loadAll();
    } catch (error) {
      setTestEmailStatus({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSendPushBroadcast = async (e) => {
    e.preventDefault();
    setPushStatus(null);
    const title = pushForm.title.trim();
    const body = pushForm.body.trim();
    if (title.length < 2) {
      setPushStatus({ tone: 'error', text: 'Indique um título com pelo menos 2 caracteres.' });
      return;
    }
    if (body.length < 2) {
      setPushStatus({ tone: 'error', text: 'Escreva o conteúdo da notificação.' });
      return;
    }
    setBusy(true);
    try {
      const res = await api('/api/admin/notifications/push', {
        method: 'POST',
        body: { title, body, url: pushForm.url || '/application' },
      });
      const pushRes = res.push || {};
      const detail = pushRes.configured
        ? `Enviado para ${pushRes.sent || 0} de ${pushRes.totalSubscriptions || 0} dispositivo(s) push${pushRes.failed ? ` (${pushRes.failed} falha(s))` : ''} e ${res.inAppCreated || 0} aviso(s) dentro da app.`
        : `Chaves VAPID não configuradas no servidor. Criados ${res.inAppCreated || 0} aviso(s) dentro da app.`;
      setPushStatus({ tone: pushRes.configured ? 'ok' : 'info', text: detail });
      setPushForm((p) => ({ ...p, title: '', body: '' }));
      showToast('Push notification enviada!');
      await loadAll();
    } catch (error) {
      setPushStatus({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  };

  // Counts for badges
  const pendingWithdrawals = useMemo(() => withdrawals.filter((w) => w.status === 'pending').length, [withdrawals]);
  const paidWithdrawals = useMemo(() => withdrawals.filter((w) => w.status === 'paid').length, [withdrawals]);
  const pendingTickets = useMemo(() => scheduleTickets.filter((t) => t.status === 'pending').length, [scheduleTickets]);
  const openSupport = useMemo(() => supportTickets.filter((t) => ['open', 'in_progress'].includes(t.status)).length, [supportTickets]);

  const activityChartData = useMemo(() => {
    const today = new Date();
    const buckets = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
      buckets.push({ key, label, depositos: 0, levantamentos: 0 });
    }
    const byKey = new Map(buckets.map((b) => [b.key, b]));
    for (const dep of deposits) {
      const stamp = String(dep.statusDatetime || dep.createdAt || '').slice(0, 10);
      const bucket = byKey.get(stamp);
      if (bucket) bucket.depositos += Number(dep.amount || 0);
    }
    for (const wd of withdrawals) {
      const stamp = String(wd.paidAt || wd.createdAt || '').slice(0, 10);
      const bucket = byKey.get(stamp);
      if (bucket) bucket.levantamentos += Number(wd.amount || 0);
    }
    return buckets;
  }, [deposits, withdrawals]);

  const total7dDeposits = useMemo(
    () => activityChartData.reduce((sum, item) => sum + item.depositos, 0),
    [activityChartData],
  );
  const total7dWithdrawals = useMemo(
    () => activityChartData.reduce((sum, item) => sum + item.levantamentos, 0),
    [activityChartData],
  );

  const badgeByTab = {
    withdrawals: pendingWithdrawals,
    tickets: pendingTickets,
    support: openSupport,
  };

  // Filtered lists
  const q = search.trim().toLowerCase();

  const filteredUsers = useMemo(() => users.filter((u) => {
    if (userFilter === 'active' && (u.blocked || u.role === 'admin')) return false;
    if (userFilter === 'blocked' && !u.blocked) return false;
    if (userFilter === 'admin' && u.role !== 'admin') return false;
    if (q && !`${u.name} ${u.email} ${u.phone || ''}`.toLowerCase().includes(q)) return false;
    return true;
  }), [users, userFilter, q]);

  const filteredDeposits = useMemo(() => deposits.filter((d) => {
    if (depositFilter !== 'all' && d.status !== depositFilter) return false;
    if (q && !`${d.referenceId} ${d.userName}`.toLowerCase().includes(q)) return false;
    return true;
  }), [deposits, depositFilter, q]);

  const filteredWithdrawals = useMemo(() => withdrawals.filter((w) => {
    if (withdrawalFilter !== 'all' && w.status !== withdrawalFilter) return false;
    if (q && !`${w.userName} ${w.ibanMasked || ''} ${w.reason || ''}`.toLowerCase().includes(q)) return false;
    return true;
  }), [withdrawals, withdrawalFilter, q]);

  const filteredTickets = useMemo(() => scheduleTickets.filter((t) => {
    if (q && !`${t.userName} ${t.userEmail} ${t.reviewNote || ''}`.toLowerCase().includes(q)) return false;
    return true;
  }), [scheduleTickets, q]);

  const filteredSupport = useMemo(() => supportTickets.filter((t) => {
    if (supportFilter !== 'all' && t.status !== supportFilter) return false;
    if (q && !`${t.userName} ${t.userEmail} ${t.subject} ${t.message}`.toLowerCase().includes(q)) return false;
    return true;
  }), [supportTickets, supportFilter, q]);

  if (!authReady) {
    return <DashboardSkeleton label="A verificar sessão de administrador…" />;
  }

  if (!adminUser) {
    return (
      <div className="adm-login-wrap">
        <div className="adm-login-card">
          <div className="orc-brand">
            <BrandWaveLogo />
            <div className="orc-brand-text">
              <strong>MandaJá</strong>
              <small>Painel administrativo</small>
            </div>
          </div>

          <h1>Acesso restrito</h1>
          <p>Entre com a conta de administrador para gerir a carteira.</p>

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <label className="orc-field">
              <span>Email</span>
              <input
                className="orc-input"
                type="email"
                required
                autoComplete="username"
                placeholder="admin@mandaja.ao"
                value={loginForm.email}
                onChange={(e) => setLoginForm((p) => ({ ...p, email: e.target.value }))}
              />
            </label>

            <label className="orc-field">
              <span>Palavra-passe</span>
              <input
                className="orc-input"
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={loginForm.password}
                onChange={(e) => setLoginForm((p) => ({ ...p, password: e.target.value }))}
              />
            </label>

            {loginError ? (
              <div className="orc-banner error" style={{ padding: '10px 14px', fontSize: 12.5 }}>
                <span>{loginError}</span>
              </div>
            ) : null}

            <button className="orc-btn-dark" style={{ width: '100%', padding: '12px 18px', marginTop: 4 }} type="submit" disabled={loginBusy}>
              <ShieldCheck size={16} />
              {loginBusy ? 'A entrar…' : 'Entrar no painel'}
            </button>
          </form>

          <div style={{ marginTop: 18, textAlign: 'center' }}>
            <a href="/application" className="orc-btn-soft" style={{ width: '100%' }}>
              <Wallet size={15} />
              Voltar à carteira MandaJá
            </a>
          </div>
        </div>
      </div>
    );
  }

  const initials = (adminUser.name || 'A').charAt(0).toUpperCase();
  const withdrawDays = kpis?.withdrawal?.daysRemaining ?? null;
  const withdrawLabel = withdrawDays === null
    ? 'A definir'
    : withdrawDays > 0
      ? `Faltam ${withdrawDays} dias`
      : withdrawDays === 0
        ? 'É hoje!'
        : 'Já disponível';

  const notifStats = notificationsData?.stats || {};
  const notifLog = notificationsData?.log || [];
  const pushStatsData = notificationsData?.push || { configured: false, devices: 0, users: 0 };

  return (
    <div className="orc-shell">
      <TopProgressBar active={refreshing || busy || loginBusy} />
      {/* Desktop Slim Collapsible Sidebar (same as Orçamento) */}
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
          <a href="/application" className="orc-brand" title="MandaJá">
            <BrandWaveLogo />
            {expanded ? (
              <div className="orc-brand-text">
                <strong>MandaJá</strong>
                <small>Administração</small>
              </div>
            ) : null}
          </a>

          <nav className="orc-nav">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const badge = badgeByTab[id] || 0;
              return (
                <button
                  key={id}
                  type="button"
                  title={!expanded ? label : undefined}
                  onClick={() => setTab(id)}
                  className={`orc-nav-btn ${tab === id ? 'active' : ''}`}
                >
                  <Icon size={19} strokeWidth={tab === id ? 2.2 : 1.9} />
                  {expanded ? <span>{label}</span> : null}
                  {badge > 0 ? <span className="adm-nav-badge">{badge}</span> : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="adm-sidebar-foot">
          <a href="/application" className="orc-nav-btn" title="Voltar à carteira MandaJá">
            <Wallet size={19} strokeWidth={1.9} />
            {expanded ? <span>Carteira</span> : null}
          </a>
          <button type="button" className="orc-nav-btn" title="Terminar sessão" onClick={() => logout()}>
            <LogOut size={19} strokeWidth={1.9} />
            {expanded ? <span>Sair</span> : null}
          </button>
        </div>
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
                placeholder="Pesquisar utilizadores, referências..."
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

            <button
              type="button"
              className="orc-icon-circle"
              onClick={() => loadAll(null, true)}
              title="Actualizar dados"
              aria-label="Actualizar dados"
              disabled={refreshing}
            >
              <RefreshCw size={17} style={refreshing ? { opacity: 0.5 } : undefined} />
            </button>

            <button
              type="button"
              className="orc-icon-circle"
              onClick={() => setTab('support')}
              title="Assistência"
              aria-label="Assistência"
            >
              <Bell size={18} />
              {(openSupport + pendingWithdrawals + pendingTickets) > 0 ? <span className="orc-bell-dot" /> : null}
            </button>

            <div className="orc-avatar" title={`${adminUser.name} (${adminUser.email})`}>
              {initials}
            </div>
          </div>
        </header>

        <main className="orc-content">
          {/* Page Header */}
          <div className="orc-page-head">
            <div>
              <h1>{PAGE_TITLES[tab][0]}</h1>
              <p>{PAGE_TITLES[tab][1]}</p>
            </div>
            <div className="orc-head-actions">
              <button
                type="button"
                className="orc-btn-soft"
                onClick={() => loadAll(null, true)}
                disabled={refreshing}
              >
                <RefreshCw size={15} className={refreshing ? 'orc-spin' : ''} />
                {refreshing ? 'A actualizar…' : 'Actualizar'}
              </button>
              <button
                type="button"
                className="orc-btn-dark"
                onClick={() => logout()}
              >
                <LogOut size={15} />
                Terminar sessão
              </button>
            </div>
          </div>

          {/* ===================== OVERVIEW ===================== */}
          {tab === 'overview' && (
            <>
              {refreshing ? (
                <KpiGridSkeleton />
              ) : (
              <div className="orc-bento-row">
                <div className="orc-kpi-grid-2x2">
                  <button type="button" className="orc-hero" onClick={() => setTab('deposits')}>
                    <div className="orc-kpi-top">
                      <span>Total poupado</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{fmtAOA(kpis?.money?.totalSaved)}</span>
                      <span className="orc-pill hero-ok">+{fmtAOA(kpis?.money?.monthSaved || 0, true)} mês</span>
                    </div>
                    <p className="orc-kpi-sub">Capital total acumulado pelos utilizadores</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('deposits')}>
                    <div className="orc-kpi-top">
                      <span>Depósitos confirmados</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{kpis?.deposits?.accepted ?? 0}</span>
                      <span className="orc-pill amber">{kpis?.deposits?.pending ?? 0} pendentes</span>
                    </div>
                    <p className="orc-kpi-sub">{kpis?.deposits?.rejected ?? 0} recusados no total</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('users')}>
                    <div className="orc-kpi-top">
                      <span>Utilizadores activos</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{kpis?.users?.active ?? 0}</span>
                      <span className="orc-pill mint">{kpis?.users?.total ?? 0} total</span>
                    </div>
                    <p className="orc-kpi-sub">{kpis?.users?.blocked ?? 0} contas bloqueadas</p>
                  </button>

                  <button type="button" className="orc-kpi-card" onClick={() => setTab('deposits')}>
                    <div className="orc-kpi-top">
                      <span>Taxa de conversão</span>
                      <span className="orc-arrow-btn"><ArrowUpRight size={16} /></span>
                    </div>
                    <div className="orc-kpi-mid">
                      <span className="orc-kpi-value">{kpis?.deposits?.conversion ?? 0}%</span>
                      <span className="orc-pill blue">Pagamentos</span>
                    </div>
                    <p className="orc-kpi-sub">Aprovados / finalizados</p>
                  </button>
                </div>

                {/* Próximo Levantamento */}
                <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Próximo levantamento</h2>
                      </div>
                      <button type="button" className="orc-arrow-btn dark" onClick={() => setTab('settings')} aria-label="Configurar">
                        <ArrowUpRight size={16} />
                      </button>
                    </div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: '#4b3ff5', letterSpacing: '-0.025em', marginBottom: 12 }}>
                      {withdrawLabel}
                    </div>
                    <div className="adm-info-row">
                      <span>Data agendada</span>
                      <strong>{fmtDate(kpis?.withdrawal?.date)}</strong>
                    </div>
                    <div className="adm-info-row">
                      <span>Método</span>
                      <strong>{kpis?.withdrawal?.method || 'Transferência WiPay'}</strong>
                    </div>
                    <div className="adm-info-row">
                      <span>Acesso dos utilizadores</span>
                      <span className={`orc-pill ${kpis?.withdrawal?.accessBlocked ? 'coral' : 'mint'}`}>
                        {kpis?.withdrawal?.accessBlocked ? 'Bloqueado' : 'Normal'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              )}

              {/* Second row: Operations cards + 7-day Flow Chart + Recent activity */}
              <div className="orc-bento-row">
                <div className="adm-ops-col">
                  <div className="adm-ops-grid">
                    <button type="button" className="orc-card hoverable adm-ops-card" onClick={() => setTab('withdrawals')}>
                      <div className="adm-ops-head">
                        <span className="adm-ops-icon coral"><Clock size={17} /></span>
                        <span className="orc-arrow-btn dark" aria-hidden="true"><ArrowUpRight size={15} /></span>
                      </div>
                      <div className="adm-ops-body">
                        <div className="adm-ops-num">
                          <strong>{pendingWithdrawals}</strong>
                          <span>levantamentos</span>
                        </div>
                        <p className="adm-ops-sub">
                          <span className="adm-dot coral" />
                          {pendingWithdrawals > 0 ? 'A aguardar decisão' : 'Sem pendentes'} · {paidWithdrawals} pagos
                        </p>
                      </div>
                    </button>

                    <button type="button" className="orc-card hoverable adm-ops-card" onClick={() => setTab('support')}>
                      <div className="adm-ops-head">
                        <span className="adm-ops-icon indigo"><LifeBuoy size={17} /></span>
                        <span className="orc-arrow-btn dark" aria-hidden="true"><ArrowUpRight size={15} /></span>
                      </div>
                      <div className="adm-ops-body">
                        <div className="adm-ops-num">
                          <strong>{openSupport + pendingTickets}</strong>
                          <span>pedidos</span>
                        </div>
                        <p className="adm-ops-sub">
                          <span className="adm-dot indigo" />
                          {openSupport} assistência · {pendingTickets} calendários
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="orc-card adm-flow-card">
                    <div className="adm-flow-head">
                      <div>
                        <h3 className="adm-flow-title">Movimentos (últimos 7 dias)</h3>
                        <p className="adm-flow-sub">
                          <span><i className="adm-legend-dot indigo" /> Depósitos: <strong>{fmtAOA(total7dDeposits, true)}</strong></span>
                          <span><i className="adm-legend-dot mint" /> Levantamentos: <strong>{fmtAOA(total7dWithdrawals, true)}</strong></span>
                        </p>
                      </div>
                    </div>
                    <div className="adm-flow-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activityChartData} margin={{ top: 8, right: 6, left: -16, bottom: 0 }} barGap={4}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8b93a5', fontSize: 11, fontWeight: 600 }}
                            dy={4}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8b93a5', fontSize: 11, fontWeight: 600 }}
                            tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                            allowDecimals={false}
                            domain={[0, (max) => (max > 0 ? Math.ceil(max * 1.15) : 1000)]}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(75,63,245,0.06)', radius: 8 }}
                            content={({ active, payload, label }) => {
                              if (!active || !payload?.length) return null;
                              return (
                                <div className="adm-chart-tooltip">
                                  <div className="adm-chart-tooltip-label">{label}</div>
                                  {payload.map((entry) => (
                                    <div key={entry.dataKey} className="adm-chart-tooltip-row">
                                      <span style={{ color: entry.color, fontWeight: 700 }}>{entry.name}:</span>
                                      <strong>{fmtAOA(entry.value)}</strong>
                                    </div>
                                  ))}
                                </div>
                              );
                            }}
                          />
                          <Bar dataKey="depositos" name="Depósitos" fill="#4b3ff5" radius={[6, 6, 0, 0]} maxBarSize={20} />
                          <Bar dataKey="levantamentos" name="Levantamentos" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                <div className="orc-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Actividade recente</h2>
                    <button type="button" className="orc-arrow-btn dark" onClick={() => setTab('deposits')} aria-label="Ver depósitos">
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <div className="adm-mini-list">
                    {refreshing ? (
                      <MiniListSkeleton rows={4} />
                    ) : (kpis?.recentDeposits || []).length === 0 ? (
                      <div className="adm-empty">Sem actividade registada.</div>
                    ) : (
                      kpis.recentDeposits.map((d) => (
                        <div key={d.referenceId || d.id} className="adm-mini-item">
                          <div>
                            <strong>{d.userName}</strong>
                            <small>{d.referenceId} · {fmtDate(d.createdAt)}</small>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtAOA(d.amount)}</strong>
                            <span className={`orc-pill ${pillToneForStatus(d.status)}`} style={{ marginTop: 4 }}>
                              {STATUS_LABELS[d.status] || d.status}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ===================== USERS ===================== */}
          {tab === 'users' && (
            <div className="orc-card orc-table-card">
              <div className="orc-chip-row">
                {[
                  { id: 'all', label: `Todos (${users.length})` },
                  { id: 'active', label: 'Activos' },
                  { id: 'blocked', label: 'Bloqueados' },
                  { id: 'admin', label: 'Admins' },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`orc-chip ${userFilter === chip.id ? 'active' : ''}`}
                    onClick={() => setUserFilter(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead>
                    <tr>
                      <th>Utilizador</th>
                      <th>Contacto</th>
                      <th>Saldo</th>
                      <th>Depósitos</th>
                      <th>Último login</th>
                      <th>Estado</th>
                      <th>Acção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {refreshing ? (
                      <TableRowsSkeleton columns={7} rows={5} />
                    ) : filteredUsers.length === 0 ? (
                      <tr><td colSpan={7} className="adm-empty">Nenhum utilizador encontrado.</td></tr>
                    ) : filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.name}</strong>
                          <div style={{ fontSize: 11.5, color: '#8b93a5' }}>{u.email}</div>
                        </td>
                        <td>{u.phone || '—'}</td>
                        <td><strong>{fmtAOA(u.balance)}</strong></td>
                        <td>{u.depositsCount}</td>
                        <td style={{ fontSize: 12, color: u.lastLoginAt ? '#334155' : '#8b93a5', whiteSpace: 'nowrap' }}>
                          {fmtDateTime(u.lastLoginAt)}
                        </td>
                        <td>
                          <span className={`orc-pill ${u.role === 'admin' ? 'blue' : u.deletionScheduledAt ? 'amber' : u.blocked ? 'coral' : 'mint'}`}>
                            {u.role === 'admin'
                              ? 'Admin'
                              : u.deletionScheduledAt
                                ? 'Eliminação pendente'
                                : u.blocked
                                  ? 'Bloqueado'
                                  : 'Activo'}
                          </span>
                          {u.deletionScheduledAt ? (
                            <div style={{ fontSize: 11, color: '#b45309', marginTop: 4 }}>
                              {(() => {
                                const rem = Math.ceil((Date.parse(u.deletionScheduledAt) - Date.now()) / 86400000);
                                return rem > 0 ? `Faltam ${rem} dia(s)` : 'Pronto p/ eliminar';
                              })()}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {u.role === 'admin' ? (
                            <span style={{ color: '#8b93a5' }}>—</span>
                          ) : (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              <button
                                type="button"
                                disabled={busy}
                                className={`adm-pill-btn ${u.blocked ? 'mint' : 'coral'}`}
                                onClick={() => handleToggleBlock(u)}
                              >
                                {u.blocked ? <Unlock size={13} /> : <Ban size={13} />}
                                {u.blocked ? 'Desbloquear' : 'Bloquear'}
                              </button>
                              {u.deletionScheduledAt ? (() => {
                                const canDelete = Date.now() >= Date.parse(u.deletionScheduledAt);
                                const rem = Math.ceil((Date.parse(u.deletionScheduledAt) - Date.now()) / 86400000);
                                return (
                                  <button
                                    type="button"
                                    disabled={busy || !canDelete}
                                    className="adm-pill-btn coral"
                                    title={canDelete ? 'Eliminar definitivamente' : `Disponível em ${rem} dia(s)`}
                                    onClick={() => handleDeleteUser(u)}
                                  >
                                    {canDelete ? 'Eliminar agora' : `Eliminar (${rem}d)`}
                                  </button>
                                );
                              })() : null}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ===================== DEPOSITS ===================== */}
          {tab === 'deposits' && (
            <div className="orc-card orc-table-card">
              <div className="orc-chip-row">
                {[
                  { id: 'all', label: `Todos (${deposits.length})` },
                  { id: 'accepted', label: 'Confirmados' },
                  { id: 'pending', label: 'Pendentes' },
                  { id: 'rejected', label: 'Recusados' },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`orc-chip ${depositFilter === chip.id ? 'active' : ''}`}
                    onClick={() => setDepositFilter(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="orc-table-wrap">
                <table className="orc-table">
                  <thead>
                    <tr>
                      <th>Referência</th>
                      <th>Utilizador</th>
                      <th>Método</th>
                      <th>Valor</th>
                      <th>Comprovativo</th>
                      <th>Estado</th>
                      <th>Data</th>
                      <th>Acções</th>
                    </tr>
                  </thead>
                  <tbody>
                    {refreshing ? (
                      <TableRowsSkeleton columns={8} rows={5} />
                    ) : filteredDeposits.length === 0 ? (
                      <tr><td colSpan={8} className="adm-empty">Sem depósitos registados.</td></tr>
                    ) : filteredDeposits.map((d) => (
                      <tr key={d.id || d.referenceId}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{d.referenceId}</td>
                        <td>{d.userName}</td>
                        <td>{d.processor === 'e-kwanza' || d.method === 'e-kwanza-qr' ? 'Entidade / Ref.' : 'WiPay'}</td>
                        <td><strong>{fmtAOA(d.amount)}</strong></td>
                        <td>
                          {d.hasProof ? (
                            <button
                              type="button"
                              className="orc-btn-soft"
                              style={{ padding: '5px 10px', fontSize: 12 }}
                              onClick={() => openDepositProof(d.id)}
                            >
                              Ver comprovativo
                            </button>
                          ) : d.proofDeleted ? (
                            <span style={{ color: '#8b93a5', fontSize: 12 }}>Removido</span>
                          ) : (
                            <span style={{ color: '#8b93a5', fontSize: 12 }}>Não enviado</span>
                          )}
                        </td>
                        <td>
                          <span className={`orc-pill ${pillToneForStatus(d.status)}`}>
                            {STATUS_LABELS[d.status] || d.status}
                          </span>
                        </td>
                        <td>{fmtDate(d.statusDatetime || d.createdAt)}</td>
                        <td>
                          {d.status === 'pending' ? (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="orc-btn-indigo"
                                style={{ padding: '6px 10px', fontSize: 12 }}
                                disabled={busy}
                                onClick={() => openDecisionModal({
                                  kind: 'deposit',
                                  id: d.id,
                                  status: 'accepted',
                                  title: `Confirmar depósito ${d.referenceId}`,
                                  description: `Confirma que recebeu ${fmtAOA(d.amount)} de ${d.userName}? O comprovativo será apagado da base de dados para libertar espaço.`,
                                  label: 'Observação (opcional)',
                                  placeholder: 'Ex.: Comprovativo verificado',
                                  confirmText: 'Confirmar depósito',
                                  danger: false,
                                })}
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                className="orc-btn-soft"
                                style={{ padding: '6px 10px', fontSize: 12 }}
                                disabled={busy}
                                onClick={() => openDecisionModal({
                                  kind: 'deposit',
                                  id: d.id,
                                  status: 'rejected',
                                  title: `Recusar depósito ${d.referenceId}`,
                                  description: `Indique o motivo para recusar o depósito de ${fmtAOA(d.amount)} de ${d.userName}.`,
                                  label: 'Motivo (opcional)',
                                  placeholder: 'Ex.: Pagamento não identificado no e-Kwanza',
                                  confirmText: 'Recusar depósito',
                                  danger: true,
                                })}
                              >
                                Recusar
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: '#8b93a5', fontSize: 12 }}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ===================== WITHDRAWALS ===================== */}
          {tab === 'withdrawals' && (
            <>
              <div className="orc-card orc-table-card">
                <div className="orc-chip-row">
                  {[
                    { id: 'all', label: `Todos (${withdrawals.length})` },
                    { id: 'pending', label: `Pendentes (${pendingWithdrawals})` },
                    { id: 'paid', label: 'Pagos' },
                    { id: 'rejected', label: 'Recusados' },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={`orc-chip ${withdrawalFilter === chip.id ? 'active' : ''}`}
                      onClick={() => setWithdrawalFilter(chip.id)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead>
                      <tr>
                        <th>Utilizador</th>
                        <th>Valor</th>
                        <th>Destino</th>
                        <th>Estado</th>
                        <th>Data</th>
                        <th>Decisão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refreshing ? (
                        <TableRowsSkeleton columns={6} rows={5} />
                      ) : filteredWithdrawals.length === 0 ? (
                        <tr><td colSpan={6} className="adm-empty">Sem pedidos de levantamento.</td></tr>
                      ) : filteredWithdrawals.map((w) => (
                        <tr key={w.id}>
                          <td><strong>{w.userName}</strong></td>
                          <td>
                            <strong>{fmtAOA(w.amount)}</strong>
                            {w.feeAmount !== undefined ? (
                              <div style={{ fontSize: 11.5, color: '#8b93a5' }}>
                                Taxa 1%: {fmtAOA(w.feeAmount)} · Líquido: {fmtAOA(w.netAmount)}
                              </div>
                            ) : null}
                          </td>
                          <td style={{ fontFamily: 'monospace', fontSize: 12.5 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span>{w.iban || w.ibanMasked || '—'}</span>
                                {(w.iban || w.ibanMasked) ? (
                                  <button
                                    type="button"
                                    className="orc-chip"
                                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                                    onClick={() => copyText(w.iban || w.ibanMasked, 'IBAN')}
                                  >
                                    Copiar
                                  </button>
                                ) : null}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'inherit', color: '#5e6678', fontSize: 12 }}>
                                <span>Tel: <strong>{w.userPhone || '—'}</strong></span>
                                {w.userPhone ? (
                                  <button
                                    type="button"
                                    className="orc-chip"
                                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                                    onClick={() => copyText(w.userPhone, 'Telefone')}
                                  >
                                    Copiar
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className={`orc-pill ${pillToneForStatus(w.status)}`}>
                              {WITHDRAW_LABELS[w.status] || w.status}
                            </span>
                            {w.reason ? <div style={{ fontSize: 11.5, color: '#5e6678', marginTop: 4 }}>{w.reason}</div> : null}
                            {w.lastError ? <div style={{ fontSize: 11.5, color: '#d94646', marginTop: 4 }}>{w.lastError}</div> : null}
                          </td>
                          <td>{fmtDate(w.createdAt)}</td>
                          <td>
                            {w.status === 'pending' ? (
                              <div className="adm-action-group">
                                <button
                                  type="button"
                                  className="adm-pill-btn mint"
                                  onClick={() => openDecisionModal({
                                    kind: 'withdrawal',
                                    id: w.id,
                                    status: 'paid',
                                    requireProof: true,
                                    title: 'Confirmar levantamento',
                                    subtitle: `Envie ${fmtAOA(w.netAmount !== undefined ? w.netAmount : w.amount)} para ${w.userName} (${w.iban || w.ibanMasked || '—'} · Tel: ${w.userPhone || '—'}), anexe o comprovativo e confirme.`,
                                    label: 'Observação (opcional)',
                                    placeholder: 'Ex.: Transferência manual realizada com sucesso.',
                                    confirmText: 'Confirmar levantamento',
                                    tone: 'indigo',
                                  })}
                                >
                                  <CheckCircle2 size={13} /> Confirmar
                                </button>
                                <button
                                  type="button"
                                  className="adm-pill-btn coral"
                                  onClick={() => openDecisionModal({
                                    kind: 'withdrawal',
                                    id: w.id,
                                    status: 'rejected',
                                    title: 'Recusar levantamento',
                                    subtitle: `Indique o motivo da recusa para ${w.userName}.`,
                                    label: 'Motivo da recusa',
                                    placeholder: 'Ex.: IBAN inválido ou divergência de titularidade.',
                                    requiredMin: 10,
                                    confirmText: 'Confirmar recusa',
                                    tone: 'dark',
                                  })}
                                >
                                  <XCircle size={13} /> Negar
                                </button>
                              </div>
                            ) : w.hasProof ? (
                              <button
                                type="button"
                                className="orc-chip"
                                onClick={() => openProof(w.id)}
                              >
                                Ver comprovativo
                              </button>
                            ) : (
                              <span style={{ color: '#8b93a5' }}>—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#8b93a5' }}>
                Cada decisão exige uma justificação clara de pelo menos 10 caracteres.
              </p>
            </>
          )}

          {/* ===================== SCHEDULE TICKETS ===================== */}
          {tab === 'tickets' && (
            <>
              <div className="orc-card orc-table-card">
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead>
                      <tr>
                        <th>Utilizador</th>
                        <th>Calendário actual</th>
                        <th>Pedido</th>
                        <th>Estado</th>
                        <th>Data</th>
                        <th>Decisão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refreshing ? (
                        <TableRowsSkeleton columns={6} rows={4} />
                      ) : filteredTickets.length === 0 ? (
                        <tr><td colSpan={6} className="adm-empty">Ainda não há tickets de calendário.</td></tr>
                      ) : filteredTickets.map((ticket) => {
                        const fmtSched = (value) => value
                          ? `Depósito: dia ${value.depositDayOfMonth} · Levantamento: ${fmtDate(value.withdrawalDate)}`
                          : 'Não definido';
                        return (
                          <tr key={ticket.id}>
                            <td>
                              <strong>{ticket.userName}</strong>
                              <div style={{ fontSize: 11.5, color: '#8b93a5' }}>{ticket.userEmail}</div>
                            </td>
                            <td>{fmtSched(ticket.currentSchedule)}</td>
                            <td>{fmtSched(ticket.proposed)}</td>
                            <td>
                              <span className={`orc-pill ${ticket.status === 'pending' ? 'amber' : ticket.status === 'approved' ? 'mint' : 'coral'}`}>
                                {ticket.status === 'pending' ? 'Pendente' : ticket.status === 'approved' ? 'Aprovado' : 'Recusado'}
                              </span>
                              {ticket.reviewNote ? (
                                <div style={{ fontSize: 11.5, color: '#5e6678', marginTop: 4 }}>{ticket.reviewNote}</div>
                              ) : null}
                            </td>
                            <td>{fmtDate(ticket.createdAt)}</td>
                            <td>
                              {ticket.status === 'pending' ? (
                                <div className="adm-action-group">
                                  <button
                                    type="button"
                                    className="adm-pill-btn mint"
                                    onClick={() => openDecisionModal({
                                      kind: 'ticket',
                                      id: ticket.id,
                                      status: 'approved',
                                      title: 'Aprovar alteração de calendário',
                                      subtitle: `Substitui o calendário individual de ${ticket.userName}.`,
                                      label: 'Nota para o utilizador (opcional)',
                                      placeholder: 'Ex.: Novo calendário aplicado com sucesso.',
                                      requiredMin: 0,
                                      confirmText: 'Aprovar ticket',
                                      tone: 'indigo',
                                    })}
                                  >
                                    <CheckCircle2 size={13} /> Aprovar
                                  </button>
                                  <button
                                    type="button"
                                    className="adm-pill-btn coral"
                                    onClick={() => openDecisionModal({
                                      kind: 'ticket',
                                      id: ticket.id,
                                      status: 'rejected',
                                      title: 'Recusar alteração de calendário',
                                      subtitle: `Informe o motivo da recusa para ${ticket.userName}.`,
                                      label: 'Motivo da recusa',
                                      placeholder: 'Ex.: Data fora da janela permitida.',
                                      requiredMin: 0,
                                      confirmText: 'Recusar ticket',
                                      tone: 'dark',
                                    })}
                                  >
                                    <XCircle size={13} /> Recusar
                                  </button>
                                </div>
                              ) : (
                                <span style={{ color: '#8b93a5' }}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#8b93a5' }}>
                A aprovação substitui o calendário individual do utilizador.
              </p>
            </>
          )}

          {/* ===================== SUPPORT ===================== */}
          {tab === 'support' && (
            <>
              <div className="orc-card orc-table-card">
                <div className="orc-chip-row">
                  {[
                    { id: 'all', label: `Todos (${supportTickets.length})` },
                    { id: 'open', label: 'Em aberto' },
                    { id: 'in_progress', label: 'Em análise' },
                    { id: 'resolved', label: 'Resolvidos' },
                    { id: 'closed', label: 'Fechados' },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      className={`orc-chip ${supportFilter === chip.id ? 'active' : ''}`}
                      onClick={() => setSupportFilter(chip.id)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="orc-table-wrap">
                  <table className="orc-table">
                    <thead>
                      <tr>
                        <th>Utilizador</th>
                        <th>Tipo</th>
                        <th>Assunto / Mensagem</th>
                        <th>Estado</th>
                        <th>Data</th>
                        <th>Acção</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refreshing ? (
                        <TableRowsSkeleton columns={6} rows={4} />
                      ) : filteredSupport.length === 0 ? (
                        <tr><td colSpan={6} className="adm-empty">Ainda não há pedidos de assistência.</td></tr>
                      ) : filteredSupport.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.userName}</strong>
                            <div style={{ fontSize: 11.5, color: '#8b93a5' }}>{t.userEmail}</div>
                          </td>
                          <td>
                            <span className="orc-pill gray">{SUPPORT_CAT_LABELS[t.category] || t.category}</span>
                          </td>
                          <td style={{ maxWidth: 320 }}>
                            <strong>{t.subject}</strong>
                            <div style={{ fontSize: 12, color: '#5e6678', whiteSpace: 'pre-line', marginTop: 2 }}>{t.message}</div>
                            {t.adminReply ? (
                              <div style={{ fontSize: 12, color: '#4b3ff5', fontWeight: 600, marginTop: 4 }}>
                                Resposta: {t.adminReply}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span className={`orc-pill ${pillToneForStatus(t.status)}`}>
                              {SUPPORT_STATUS_LABELS[t.status] || t.status}
                            </span>
                          </td>
                          <td>{fmtDate(t.createdAt)}</td>
                          <td>
                            <div className="adm-action-group">
                              <button
                                type="button"
                                className="adm-pill-btn blue"
                                onClick={() => openDecisionModal({
                                  kind: 'support',
                                  id: t.id,
                                  status: 'in_progress',
                                  title: 'Colocar pedido em análise',
                                  subtitle: t.subject,
                                  label: 'Resposta para o utilizador (opcional)',
                                  placeholder: 'Ex.: Estamos a analisar o seu pedido.',
                                  requiredMin: 0,
                                  confirmText: 'Actualizar estado',
                                  tone: 'indigo',
                                })}
                              >
                                <Clock size={13} /> Analisar
                              </button>
                              <button
                                type="button"
                                className="adm-pill-btn mint"
                                onClick={() => openDecisionModal({
                                  kind: 'support',
                                  id: t.id,
                                  status: 'resolved',
                                  title: 'Resolver pedido',
                                  subtitle: t.subject,
                                  label: 'Resposta para o utilizador (opcional)',
                                  placeholder: 'Ex.: Problema corrigido. Obrigado pelo aviso!',
                                  requiredMin: 0,
                                  confirmText: 'Marcar resolvido',
                                  tone: 'indigo',
                                })}
                              >
                                <CheckCircle2 size={13} /> Resolver
                              </button>
                              <button
                                type="button"
                                className="adm-pill-btn coral"
                                onClick={() => openDecisionModal({
                                  kind: 'support',
                                  id: t.id,
                                  status: 'closed',
                                  title: 'Fechar pedido',
                                  subtitle: t.subject,
                                  label: 'Nota final (opcional)',
                                  placeholder: 'Ex.: Pedido encerrado.',
                                  requiredMin: 0,
                                  confirmText: 'Fechar pedido',
                                  tone: 'dark',
                                })}
                              >
                                <XCircle size={13} /> Fechar
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#8b93a5' }}>
                Pedidos enviados pelos utilizadores (erros, correcções, pagamentos a mais, eliminação de meta ou conta).
              </p>
            </>
          )}

          {/* ===================== SETTINGS ===================== */}
          {tab === 'settings' && (
            <div className="orc-card" style={{ maxWidth: 680 }}>
              <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <label className="orc-field">
                  <span>Dia mensal do depósito</span>
                  <select
                    className="orc-select"
                    value={settingsForm.depositDayOfMonth}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, depositDayOfMonth: Number(e.target.value) }))}
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>Dia {d}</option>
                    ))}
                  </select>
                  <small style={{ color: '#8b93a5', fontSize: 12 }}>
                    Dia do mês em que os utilizadores devem fazer o depósito. Também agenda o lembrete mensal.
                  </small>
                </label>

                <label className="orc-field">
                  <span>Dia de levantamento</span>
                  <input
                    className="orc-input"
                    type="date"
                    required
                    value={settingsForm.withdrawalDate}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, withdrawalDate: e.target.value }))}
                  />
                  <small style={{ color: '#8b93a5', fontSize: 12 }}>
                    Data em que os utilizadores poderão levantar a poupança acumulada.
                  </small>
                </label>

                <div className="adm-toggle-card">
                  <div>
                    <strong>Bloquear acesso geral</strong>
                    <small>Suspende o acesso de todos os utilizadores normais. O painel administrativo continua disponível.</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settingsForm.accessBlocked}
                    className={`orc-switch ${settingsForm.accessBlocked ? 'on' : ''}`}
                    onClick={() => setSettingsForm((p) => ({ ...p, accessBlocked: !p.accessBlocked }))}
                  />
                </div>

                <p style={{ margin: 0, fontSize: 12.5, color: '#8b93a5' }}>
                  Os levantamentos são pagos manualmente pelo administrador para o IBAN indicado, com envio de comprovativo (tempo estimado: 10 minutos).
                </p>

                {settingsStatus ? (
                  <div className={`orc-banner ${settingsStatus.tone}`}>
                    <span>{settingsStatus.text}</span>
                  </div>
                ) : null}

                <div>
                  <button className="orc-btn-dark" type="submit" disabled={busy}>
                    <Settings size={15} />
                    Guardar definições
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ===================== NOTIFICATIONS ===================== */}
          {tab === 'notifications' && (
            <>
              <div className="orc-accent-grid">
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#8BA8FA' }}>Próximo envio</div>
                  <div className="orc-accent-body">
                    <strong style={{ fontSize: 20 }}>{notifStats.nextSendAt ? fmtDate(notifStats.nextSendAt) : 'Desactivado'}</strong>
                  </div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#8EE0B0' }}>E-mails enviados</div>
                  <div className="orc-accent-body">
                    <strong>{notifStats.emailsSent ?? 0}</strong>
                    <div className="orc-accent-meta"><small>{notifStats.failed ?? 0} falhas</small></div>
                  </div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#FDE08D' }}>Último envio</div>
                  <div className="orc-accent-body">
                    <strong style={{ fontSize: 20 }}>{notifStats.lastSentAt ? fmtDate(notifStats.lastSentAt) : 'Nunca'}</strong>
                  </div>
                </div>
                <div className="orc-accent-card" style={{ cursor: 'default' }}>
                  <div className="orc-accent-head" style={{ background: '#F59E70' }}>Avisos por ler</div>
                  <div className="orc-accent-body">
                    <strong>{notifStats.inAppUnread ?? 0}</strong>
                    <div className="orc-accent-meta"><small>Na app</small></div>
                  </div>
                </div>
              </div>

              <div className="orc-card" style={{ marginBottom: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Bell size={18} color="#4b3ff5" />
                      Push notification para todos os utilizadores
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#5e6678' }}>
                      A notificação é entregue no ecrã do telefone (mesmo com o ecrã bloqueado) e também dentro da carteira.
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className={`orc-pill ${pushStatsData.configured ? 'mint' : 'amber'}`}>
                      {pushStatsData.configured ? 'Push activo' : 'VAPID por configurar'}
                    </span>
                    <span className="orc-pill blue">
                      {pushStatsData.devices ?? 0} dispositivo(s) · {pushStatsData.users ?? 0} utilizador(es)
                    </span>
                  </div>
                </div>

                <form onSubmit={handleSendPushBroadcast} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                    <label className="orc-field">
                      <span>Título da notificação</span>
                      <input
                        className="orc-input"
                        type="text"
                        maxLength={100}
                        placeholder="Ex.: Novidade no MandaJá"
                        value={pushForm.title}
                        onChange={(e) => setPushForm((p) => ({ ...p, title: e.target.value }))}
                        required
                      />
                    </label>
                    <label className="orc-field">
                      <span>Ao tocar na notificação, abrir</span>
                      <select
                        className="orc-input"
                        value={pushForm.url}
                        onChange={(e) => setPushForm((p) => ({ ...p, url: e.target.value }))}
                      >
                        <option value="/application">Carteira (/application)</option>
                        <option value="/orcamento">Meu Orçamento (/orcamento)</option>
                      </select>
                    </label>
                  </div>

                  <label className="orc-field">
                    <span>Conteúdo da notificação</span>
                    <textarea
                      className="adm-textarea"
                      rows={3}
                      maxLength={500}
                      placeholder="Escreva a mensagem que aparecerá no ecrã do telefone dos utilizadores…"
                      value={pushForm.body}
                      onChange={(e) => setPushForm((p) => ({ ...p, body: e.target.value }))}
                      required
                    />
                  </label>

                  {(pushForm.title.trim() || pushForm.body.trim()) ? (
                    <div style={{ padding: '12px 14px', borderRadius: 16, background: '#f5f7fc', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                      <img src="/icon-192.png" alt="MandaJá" width={36} height={36} style={{ borderRadius: 10, flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong style={{ fontSize: 13, color: '#0f172a' }}>{pushForm.title.trim() || 'Título da notificação'}</strong>
                          <small style={{ color: '#8b93a5', fontSize: 11 }}>agora</small>
                        </div>
                        <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#475569', wordBreak: 'break-word' }}>
                          {pushForm.body.trim() || 'O conteúdo da mensagem aparecerá aqui.'}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {pushStatus ? (
                    <div className={`orc-banner ${pushStatus.tone === 'ok' ? 'ok' : pushStatus.tone === 'error' ? 'error' : 'info'}`}>
                      <span>{pushStatus.text}</span>
                    </div>
                  ) : null}

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="orc-btn-indigo" type="submit" disabled={busy}>
                      <Send size={15} />
                      {busy ? 'A enviar…' : 'Enviar agora (instantâneo)'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="orc-bento-row">
                <div className="orc-card">
                  <h2 style={{ margin: '0 0 16px', fontSize: 17, fontWeight: 700 }}>Notificações do depósito mensal</h2>
                  <form onSubmit={handleSaveReminder} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
                    <div className="adm-toggle-card">
                      <div>
                        <strong>Lembrete activo</strong>
                        <small>Envia automaticamente no dia mensal do depósito, à hora definida (Africa/Luanda).</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={reminderForm.enabled}
                        className={`orc-switch ${reminderForm.enabled ? 'on' : ''}`}
                        onClick={() => setReminderForm((p) => ({ ...p, enabled: !p.enabled }))}
                      />
                    </div>

                    <label className="orc-field">
                      <span>Hora (Africa/Luanda)</span>
                      <input
                        className="orc-input"
                        type="time"
                        value={reminderForm.time}
                        onChange={(e) => setReminderForm((p) => ({ ...p, time: e.target.value }))}
                      />
                    </label>

                    <label className="orc-field">
                      <span>Assunto do e-mail</span>
                      <input
                        className="orc-input"
                        type="text"
                        maxLength={120}
                        value={reminderForm.subject}
                        onChange={(e) => setReminderForm((p) => ({ ...p, subject: e.target.value }))}
                      />
                    </label>

                    <label className="orc-field">
                      <span>Mensagem</span>
                      <textarea
                        className="adm-textarea"
                        rows={5}
                        maxLength={1000}
                        value={reminderForm.message}
                        onChange={(e) => setReminderForm((p) => ({ ...p, message: e.target.value }))}
                      />
                      <small style={{ color: '#8b93a5', fontSize: 12 }}>Use {'{name}'}, {'{balance}'}, {'{date}'} e {'{method}'} no texto.</small>
                    </label>

                    {reminderStatus ? (
                      <div className={`orc-banner ${reminderStatus.tone}`}>
                        <span>{reminderStatus.text}</span>
                      </div>
                    ) : null}

                    <div>
                      <button className="orc-btn-dark" type="submit" disabled={busy}>
                        Guardar configuração
                      </button>
                    </div>
                  </form>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                  <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Envio manual</h2>
                    <p style={{ margin: 0, fontSize: 13, color: '#5e6678' }}>
                      Envie o lembrete agora a todos os utilizadores activos com e-mail.
                    </p>
                    <p style={{ margin: 0, fontSize: 12.5, color: notifStats.emailConfigured ? '#1a9b54' : '#b27808', fontWeight: 600 }}>
                      {notifStats.emailConfigured
                        ? 'Integração com a Resend activa.'
                        : 'Envio de e-mail indisponível. Configure RESEND_API_KEY no servidor.'}
                    </p>
                    <div>
                      <button type="button" className="orc-btn-indigo" disabled={busy} onClick={handleSendReminder}>
                        <Send size={15} />
                        Enviar lembrete agora
                      </button>
                    </div>
                    {sendResult ? (
                      <div className={`orc-banner ${sendResult.tone}`}>
                        <span>{sendResult.text}</span>
                      </div>
                    ) : null}
                  </div>

                  <div className="orc-card">
                    <h2 style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 700 }}>Testar envio de e-mail</h2>
                    <form onSubmit={handleTestEmail} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <label className="orc-field">
                        <span>Endereço de e-mail</span>
                        <input
                          className="orc-input"
                          type="email"
                          required
                          placeholder="admin@mandaja.ao"
                          value={testEmail}
                          onChange={(e) => setTestEmail(e.target.value)}
                        />
                      </label>
                      {testEmailStatus ? (
                        <div className={`orc-banner ${testEmailStatus.tone}`}>
                          <span>{testEmailStatus.text}</span>
                        </div>
                      ) : null}
                      <div>
                        <button type="submit" className="orc-btn-soft" disabled={busy}>
                          <Mail size={15} />
                          Enviar teste
                        </button>
                      </div>
                    </form>
                  </div>

                  <div className="orc-card">
                    <h2 style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 700 }}>Histórico de envios</h2>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {notifLog.length === 0 ? (
                        <div className="adm-empty">Sem envios registados.</div>
                      ) : notifLog.slice(0, 12).map((l, idx) => (
                        <div key={`${l.to}-${l.at}-${idx}`} className="adm-log-item">
                          <div>
                            <strong>{l.to}</strong>
                            <small>
                              {fmtDate(l.at)} · {l.kind === 'test' ? 'teste' : l.kind === 'verification' ? 'confirmação' : l.kind === 'notification' ? 'notificação' : l.manual ? 'manual' : 'automático'}
                              {l.error ? ` · ${l.error}` : ''}
                            </small>
                          </div>
                          <span className={`orc-pill ${l.status === 'sent' ? 'mint' : 'coral'}`}>
                            {l.status === 'sent' ? 'Enviado' : 'Falha'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="orc-mobile-nav adm-mobile-nav-scroll">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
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

      {/* Decision Modal */}
      <Modal
        open={Boolean(decisionModal)}
        onClose={() => setDecisionModal(null)}
        title={decisionModal?.title || ''}
        subtitle={decisionModal?.subtitle || ''}
      >
        <form onSubmit={submitDecision} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {decisionModal?.requireProof ? (
            <label className="orc-field">
              <span>Comprovativo de pagamento (PNG, JPG, WEBP ou PDF · máx. 3 MB) *</span>
              <input
                className="orc-input"
                type="file"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={handleProofFileChange}
              />
              {decisionProof ? (
                <small style={{ color: '#1a9b54', fontWeight: 600 }}>
                  Anexado: {decisionProof.name} ({Math.max(1, Math.round(decisionProof.size / 1024))} KB)
                </small>
              ) : null}
            </label>
          ) : null}
          <label className="orc-field">
            <span>{decisionModal?.label || 'Nota'}</span>
            <textarea
              className="adm-textarea"
              rows={4}
              autoFocus
              placeholder={decisionModal?.placeholder || ''}
              value={decisionText}
              onChange={(e) => setDecisionText(e.target.value)}
            />
          </label>
          {decisionError ? (
            <div className="orc-banner error" style={{ padding: '10px 14px', fontSize: 12.5 }}>
              <span>{decisionError}</span>
            </div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="orc-btn-soft" onClick={() => setDecisionModal(null)}>
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className={decisionModal?.tone === 'indigo' ? 'orc-btn-indigo' : 'orc-btn-dark'}
            >
              {decisionModal?.confirmText || 'Confirmar'}
            </button>
          </div>
        </form>
      </Modal>

      {toastMsg ? <div className={`orc-toast ${toastMsg.tone}`}>{toastMsg.message}</div> : null}
    </div>
  );
}
