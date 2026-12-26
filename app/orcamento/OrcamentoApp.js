'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';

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

const fmtAOA = (value) =>
  `${Number(value || 0).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AOA`;

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString('pt-PT'); } catch { return iso; }
};

const fmtCountdown = (seconds) => {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

const currentMonthKey = () => new Date().toISOString().slice(0, 7);

const shiftMonth = (monthKey, delta) => {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  const text = new Date(y, m - 1, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
  return text.charAt(0).toUpperCase() + text.slice(1);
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
    const err = new Error(data.error || 'Ocorreu um erro.');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

function BarChart({ data }) {
  if (!data || !data.length) {
    return <div style={{ padding: '56px 0', textAlign: 'center', color: '#8b93a5', fontSize: 13 }}>Sem saídas registadas neste mês.</div>;
  }
  const max = Math.max(...data.map((d) => Number(d.expenses || 0)), 1);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 220, paddingTop: 22 }}>
      {data.map((point) => {
        const h = Math.max(8, Math.round((Number(point.expenses || 0) / max) * 165));
        return (
          <div key={point.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#5e6678' }}>
              {point.expenses >= 1000 ? `${Math.round(point.expenses / 1000)}k` : point.expenses}
            </span>
            <div
              title={fmtAOA(point.expenses)}
              style={{
                width: '100%',
                maxWidth: 42,
                height: h,
                borderRadius: 12,
                background: 'linear-gradient(180deg, #5648ff 0%, #4b3ff5 100%)',
                transition: 'height 0.25s ease',
              }}
            />
            <span style={{ fontSize: 10, fontWeight: 600, color: '#8b93a5', whiteSpace: 'nowrap' }}>{point.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function DonutChart({ data }) {
  if (!data || !data.length) {
    return <div style={{ padding: '44px 0', textAlign: 'center', color: '#8b93a5', fontSize: 13 }}>Registe despesas para ver a distribuição.</div>;
  }
  const total = data.reduce((sum, s) => sum + Number(s.value || 0), 0) || 1;
  let offset = 0;
  const r = 60;
  const c = 2 * Math.PI * r;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 20 }}>
      <svg width="160" height="160" viewBox="0 0 160 160" style={{ transform: 'rotate(-90deg)' }}>
        {data.map((slice) => {
          const frac = Number(slice.value || 0) / total;
          const dash = frac * c;
          const el = (
            <circle
              key={slice.type}
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={slice.color}
              strokeWidth="26"
              strokeDasharray={`${dash} ${c}`}
              strokeDashoffset={-offset}
            />
          );
          offset += dash;
          return el;
        })}
      </svg>
      <div style={{ flex: 1, minWidth: 160, display: 'flex', flexDirection: 'column', gap: 9 }}>
        {data.map((slice) => (
          <div key={slice.type} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <i style={{ width: 9, height: 9, borderRadius: 999, background: slice.color, display: 'inline-block' }} />
              {slice.label}
            </span>
            <strong>{slice.percent}%</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OrcamentoApp() {
  const [tab, setTab] = useState('resumo');
  const [month, setMonth] = useState(currentMonthKey);
  const [summary, setSummary] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [search, setSearch] = useState('');
  const [toastMsg, setToastMsg] = useState(null);
  const [tick, setTick] = useState(Date.now());

  // Forms
  const [entryForm, setEntryForm] = useState({ direction: 'expense', amount: '', envelopeId: '', note: '' });
  const [envForm, setEnvForm] = useState({ name: '', type: 'cap', priority: 'essential', monthlyLimit: '' });
  const [refForm, setRefForm] = useState({ vaultType: 'constant', amount: '', reason: '' });
  const [savingsRate, setSavingsRate] = useState(3);
  const [roundingUnit, setRoundingUnit] = useState(500);
  const [microEnabled, setMicroEnabled] = useState(false);
  const [incomeMode, setIncomeMode] = useState('fixed');
  const [monthlySalary, setMonthlySalary] = useState('0');
  const [busy, setBusy] = useState(false);

  const showToast = useCallback((message, tone = 'ok') => {
    setToastMsg({ message, tone });
    setTimeout(() => setToastMsg(null), 3600);
  }, []);

  const load = useCallback(async (targetMonth = month) => {
    setLoading(true);
    try {
      const [sumData, tplData] = await Promise.all([
        api(`/api/me/budgets/summary?month=${encodeURIComponent(targetMonth)}`),
        api('/api/me/budgets/templates'),
      ]);
      setAuthError(null);
      setSummary(sumData);
      setTemplates(tplData.templates || []);
      setSavingsRate(sumData.microSavings.savingsRate);
      setRoundingUnit(sumData.microSavings.roundingUnit);
      setMicroEnabled(sumData.microSavings.enabled);
      setIncomeMode(sumData.profile.incomeMode);
      setMonthlySalary(String(sumData.profile.monthlySalary || 0));
      setEntryForm((prev) => ({
        ...prev,
        envelopeId: prev.envelopeId || sumData.envelopes[0]?.id || '',
      }));
    } catch (err) {
      if (err.status === 401) {
        window.location.href = '/application';
        return;
      }
      setAuthError({ status: err.status, code: err.code, message: err.message });
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { load(month); }, [month, load]);

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get('tab');
    if (['resumo', 'envelopes', 'poupar', 'escudo'].includes(t)) setTab(t);
    const dep = p.get('deposit');
    if (dep === 'success') {
      showToast('Pagamento confirmado! O saldo já reflete na carteira e no Orçamento.');
      window.history.replaceState({}, '', '/orcamento?tab=poupar');
    } else if (dep === 'failure') {
      showToast('Pagamento não concluído. Pode tentar novamente.', 'error');
      window.history.replaceState({}, '', '/orcamento?tab=poupar');
    }
  }, [showToast]);

  const effectiveIncome = summary?.income.effectiveIncome || 0;
  const previewMonthly = Math.round(effectiveIncome * (savingsRate / 100) * 100) / 100;
  const previewConstant = Math.round((previewMonthly / 2) * 100) / 100;
  const previewEmergency = Math.round((previewMonthly - previewConstant) * 100) / 100;

  const filteredEnvelopes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (summary?.envelopes || []).filter((e) =>
      !q || `${e.name} ${TYPE_LABELS[e.type]}`.toLowerCase().includes(q),
    );
  }, [summary?.envelopes, search]);

  const handleEntry = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/budgets/entries', {
        method: 'POST',
        body: {
          direction: entryForm.direction,
          amount: Number(String(entryForm.amount).replace(/\./g, '').replace(',', '.')),
          envelopeId: entryForm.direction === 'expense' ? entryForm.envelopeId : null,
          note: entryForm.note,
          month,
        },
      });
      setEntryForm((p) => ({ ...p, amount: '', note: '' }));
      await load(month);
      showToast('Registo guardado!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEnvelope = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/me/budgets/envelopes', {
        method: 'POST',
        body: {
          ...envForm,
          monthlyLimit: Number(String(envForm.monthlyLimit || '0').replace(/\./g, '').replace(',', '.')),
        },
      });
      setEnvForm({ name: '', type: 'cap', priority: 'essential', monthlyLimit: '' });
      await load(month);
      showToast('Envelope criado!');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEnvelope = async (id) => {
    try {
      await api(`/api/me/budgets/envelopes/${id}`, { method: 'DELETE' });
      await load(month);
      showToast('Envelope removido.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleApplyTemplate = async (templateId) => {
    try {
      await api('/api/me/budgets/apply-template', { method: 'POST', body: { templateId, month } });
      await load(month);
      showToast('Modelo aplicado!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveMicro = async (e) => {
    e.preventDefault();
    try {
      await api('/api/me/budgets/micro-savings', {
        method: 'PUT',
        body: { enabled: microEnabled, savingsRate, roundingUnit, month },
      });
      await load(month);
      showToast('Regras de poupança guardadas!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await api('/api/me/budgets/profile', {
        method: 'PUT',
        body: {
          incomeMode,
          monthlySalary: Number(String(monthlySalary || '0').replace(/\./g, '').replace(',', '.')),
          month,
        },
      });
      await load(month);
      showToast('Perfil de renda atualizado!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDepositViaMandaJa = async (source) => {
    const amount = source === 'micro_savings'
      ? (summary?.microSavings.virtualBalance || 0)
      : previewMonthly;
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
      showToast('A abrir o pagamento seguro no MandaJá…');
      window.location.href = res.depositUrl;
    } catch (err) {
      showToast(err.message, 'error');
      setBusy(false);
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

  const handleStartReflection = async (e) => {
    e.preventDefault();
    try {
      await api('/api/me/budgets/reflection-withdrawal', {
        method: 'POST',
        body: {
          vaultType: refForm.vaultType,
          amount: Number(String(refForm.amount).replace(/\./g, '').replace(',', '.')),
          reason: refForm.reason,
          month,
        },
      });
      setRefForm({ vaultType: 'constant', amount: '', reason: '' });
      await load(month);
      showToast('Pausa anti-impulso iniciada!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCancelReflection = async (id) => {
    try {
      await api(`/api/me/budgets/reflection-withdrawal/${id}/cancel`, { method: 'POST', body: { month } });
      await load(month);
      showToast('Pedido cancelado — poupança protegida!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleProceedReflection = async (id) => {
    try {
      await api(`/api/me/budgets/reflection-withdrawal/${id}/proceed`, { method: 'POST', body: { month } });
      await load(month);
      showToast('Levantamento libertado após reflexão.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Verified account lock screen
  if (authError?.code === 'EMAIL_NOT_VERIFIED' || authError?.status === 403) {
    return (
      <div className="orc-lock">
        <div className="orc-lock-card">
          <div style={{ fontSize: 40, marginBottom: 12 }}>🔒</div>
          <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800 }}>Conta não verificada</h1>
          <p style={{ margin: '0 0 22px', color: '#5e6678', fontSize: 13.5, lineHeight: 1.55 }}>
            Apenas utilizadores com conta verificada podem aceder ao módulo <strong>Meu Orçamento</strong>.
            Confirme o seu e-mail no MandaJá para desbloquear esta funcionalidade.
          </p>
          <a href="/application" className="orc-btn-dark">Voltar à carteira MandaJá</a>
        </div>
      </div>
    );
  }

  if (loading && !summary) {
    return (
      <div className="orc-lock">
        <div className="orc-lock-card">
          <p style={{ margin: 0, color: '#5e6678', fontWeight: 600 }}>A carregar o seu orçamento…</p>
        </div>
      </div>
    );
  }

  const firstName = (summary?.user?.name || 'Utilizador').split(' ')[0];

  return (
    <div className="orc-shell">
      <aside className="orc-sidebar">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <a href="/application" className="orc-logo" title="Voltar ao MandaJá">MJ</a>
          <nav className="orc-nav">
            {[
              { id: 'resumo', icon: '◔', title: 'Resumo' },
              { id: 'envelopes', icon: '▦', title: 'Envelopes' },
              { id: 'poupar', icon: '◈', title: 'Poupar' },
              { id: 'escudo', icon: '⛨', title: 'Escudo' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.title}
                onClick={() => setTab(item.id)}
                className={`orc-nav-btn ${tab === item.id ? 'active' : ''}`}
              >
                {item.icon}
              </button>
            ))}
          </nav>
        </div>
        <a href="/application" className="orc-nav-btn" title="Voltar à carteira">↩</a>
      </aside>

      <div className="orc-main-wrap">
        <header className="orc-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flex: 1, minWidth: 200 }}>
            <input
              type="search"
              className="orc-search"
              placeholder="Pesquisar envelopes..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="orc-date">
              Hoje, {new Date().toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: 'short' })}
            </span>
          </div>
          <div className="orc-top-actions">
            <a href="/application" className="orc-btn-soft">Carteira MandaJá</a>
            <div className="orc-avatar">{summary?.user?.initials || 'MJ'}</div>
          </div>
        </header>

        <main className="orc-content">
          <div className="orc-header-row">
            <div>
              <h1>Olá, {firstName}!</h1>
              <p>O seu espaço privado de orçamento, envelopes, poupança e escudo anti-impulso.</p>
            </div>
            <div className="orc-month-pill">
              <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))}>‹</button>
              <span>{monthLabel(month)}</span>
              <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))}>›</button>
            </div>
          </div>

          {tab === 'resumo' && (
            <>
              <div className="orc-grid-2">
                <div className="orc-kpi-grid">
                  <div className="orc-hero">
                    <div style={{ fontSize: 13, opacity: 0.88 }}>Livre para gastar</div>
                    <div className="orc-kpi-val">{fmtAOA(summary?.shield.freeToSpend)}</div>
                    <span className="orc-pill dark">Conta verificada</span>
                  </div>
                  <div className="orc-card">
                    <div style={{ fontSize: 13, color: '#5e6678' }}>Total gasto</div>
                    <div className="orc-kpi-val">{fmtAOA(summary?.totals.spent)}</div>
                    <span className="orc-pill coral">{summary?.entries.filter((e) => e.direction === 'expense').length || 0} saídas</span>
                  </div>
                  <div className="orc-card">
                    <div style={{ fontSize: 13, color: '#5e6678' }}>Renda considerada</div>
                    <div className="orc-kpi-val">{fmtAOA(effectiveIncome)}</div>
                    <span className="orc-pill blue">{summary?.income.mode === 'variable' ? 'Variável' : 'Fixa'}</span>
                  </div>
                  <div className="orc-card">
                    <div style={{ fontSize: 13, color: '#5e6678' }}>Intocável (Carteira)</div>
                    <div className="orc-kpi-val">{fmtAOA(summary?.shield.untouchableBalance)}</div>
                    <span className="orc-pill mint">MandaJá</span>
                  </div>
                </div>

                <div className="orc-card">
                  <h2 style={{ margin: '0 0 6px', fontSize: 17 }}>Saídas do mês</h2>
                  <BarChart data={summary?.charts?.dailySeries} />
                </div>
              </div>

              <div className="orc-grid-2">
                <form className="orc-card" onSubmit={handleEntry} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 17 }}>Registo rápido</h2>
                  <div className="orc-grid-2">
                    <label className="orc-field">
                      <span>Tipo</span>
                      <select
                        className="orc-select"
                        value={entryForm.direction}
                        onChange={(e) => setEntryForm((p) => ({ ...p, direction: e.target.value }))}
                      >
                        <option value="expense">Saída / Gasto</option>
                        <option value="income">Ganho de hoje</option>
                        <option value="expected">A Receber</option>
                      </select>
                    </label>
                    <label className="orc-field">
                      <span>Valor (AOA)</span>
                      <input
                        className="orc-input"
                        required
                        placeholder="2.500,00"
                        value={entryForm.amount}
                        onChange={(e) => setEntryForm((p) => ({ ...p, amount: e.target.value }))}
                      />
                    </label>
                  </div>
                  {entryForm.direction === 'expense' && (
                    <label className="orc-field">
                      <span>Envelope</span>
                      <select
                        className="orc-select"
                        required
                        value={entryForm.envelopeId}
                        onChange={(e) => setEntryForm((p) => ({ ...p, envelopeId: e.target.value }))}
                      >
                        {(summary?.envelopes || []).length === 0 ? (
                          <option value="">Crie um envelope primeiro</option>
                        ) : (
                          summary.envelopes.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)
                        )}
                      </select>
                    </label>
                  )}
                  <label className="orc-field">
                    <span>Nota</span>
                    <input
                      className="orc-input"
                      placeholder="Ex.: Alimentação / Táxi"
                      value={entryForm.note}
                      onChange={(e) => setEntryForm((p) => ({ ...p, note: e.target.value }))}
                    />
                  </label>
                  <button type="submit" disabled={busy} className="orc-btn-dark">Registar</button>
                </form>

                <div className="orc-card">
                  <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Gastos por Categoria</h2>
                  <DonutChart data={summary?.charts?.byCategory} />
                </div>
              </div>
            </>
          )}

          {tab === 'envelopes' && (
            <>
              <div className="orc-accent-grid">
                <div className="orc-accent-card">
                  <div className="orc-accent-head" style={{ background: '#8BA8FA' }}>Total envelopes</div>
                  <div className="orc-accent-body"><strong>{summary?.counts?.envelopesTotal || 0}</strong><span>ativos</span></div>
                </div>
                <div className="orc-accent-card">
                  <div className="orc-accent-head" style={{ background: '#F59E70' }}>Excedidos (100%)</div>
                  <div className="orc-accent-body"><strong>{summary?.counts?.envelopesExceeded || 0}</strong><span>alerta</span></div>
                </div>
                <div className="orc-accent-card">
                  <div className="orc-accent-head" style={{ background: '#FFE27A' }}>Atenção (80%+)</div>
                  <div className="orc-accent-body"><strong>{summary?.counts?.envelopesWarning || 0}</strong><span>quase no limite</span></div>
                </div>
                <div className="orc-accent-card">
                  <div className="orc-accent-head" style={{ background: '#6BE79F' }}>Controlados</div>
                  <div className="orc-accent-body"><strong>{summary?.counts?.envelopesOk || 0}</strong><span>dentro da meta</span></div>
                </div>
              </div>

              <div className="orc-card orc-table-wrap">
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
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEnvelopes.length === 0 ? (
                      <tr><td colSpan={8} style={{ textAlign: 'center', color: '#8b93a5', padding: 28 }}>Sem envelopes criados ainda.</td></tr>
                    ) : (
                      filteredEnvelopes.map((env) => (
                        <tr key={env.id}>
                          <td><strong>{env.name}</strong></td>
                          <td>{TYPE_LABELS[env.type]}</td>
                          <td>{PRIORITY_LABELS[env.priority]}</td>
                          <td><strong>{fmtAOA(env.spent)}</strong></td>
                          <td>{fmtAOA(env.monthlyLimit)}</td>
                          <td>
                            <div className="orc-progress">
                              <span
                                style={{
                                  width: `${Math.min(100, env.percentUsed)}%`,
                                  background: env.alertLevel === 'exceeded' ? '#ef4444' : env.alertLevel === 'warning' ? '#f59e0b' : '#4b3ff5',
                                }}
                              />
                            </div>
                          </td>
                          <td>
                            <span className={`orc-pill ${env.alertLevel === 'exceeded' ? 'coral' : env.alertLevel === 'warning' ? 'amber' : 'mint'}`}>
                              {env.alertLevel === 'exceeded' ? 'Excedido' : env.alertLevel === 'warning' ? 'Atenção' : 'Controlado'}
                            </span>
                          </td>
                          <td>
                            <button type="button" className="orc-btn-soft" style={{ padding: '5px 10px' }} onClick={() => handleDeleteEnvelope(env.id)}>
                              Remover
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="orc-grid-2">
                <form className="orc-card" onSubmit={handleCreateEnvelope} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>Novo envelope</h2>
                  <label className="orc-field"><span>Nome</span><input className="orc-input" required value={envForm.name} onChange={(e) => setEnvForm((p) => ({ ...p, name: e.target.value }))} /></label>
                  <div className="orc-grid-2">
                    <label className="orc-field">
                      <span>Categoria</span>
                      <select className="orc-select" value={envForm.type} onChange={(e) => setEnvForm((p) => ({ ...p, type: e.target.value }))}>
                        {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                    <label className="orc-field">
                      <span>Prioridade</span>
                      <select className="orc-select" value={envForm.priority} onChange={(e) => setEnvForm((p) => ({ ...p, priority: e.target.value }))}>
                        {Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="orc-field"><span>Limite mensal (AOA)</span><input className="orc-input" required value={envForm.monthlyLimit} onChange={(e) => setEnvForm((p) => ({ ...p, monthlyLimit: e.target.value }))} /></label>
                  <button type="submit" disabled={busy} className="orc-btn-dark">Criar envelope</button>
                </form>

                <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>Modelos prontos</h2>
                  {templates.map((tpl) => (
                    <div key={tpl.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 12, background: '#f8fafe', borderRadius: 14 }}>
                      <div>
                        <strong style={{ fontSize: 13.5 }}>{tpl.name}</strong>
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: '#8b93a5' }}>{tpl.description}</p>
                      </div>
                      <button type="button" className="orc-btn-soft" onClick={() => handleApplyTemplate(tpl.id)}>Aplicar</button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'poupar' && (
            <>
              <div className="orc-grid-2">
                <form className="orc-card" onSubmit={handleSaveMicro} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ margin: 0, fontSize: 17 }}>Poupança calculada ({savingsRate}%)</h2>
                    <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <input type="checkbox" checked={microEnabled} onChange={(e) => setMicroEnabled(e.target.checked)} />
                      Micro-sobras ativas
                    </label>
                  </div>

                  <input
                    type="range"
                    min={1}
                    max={20}
                    step={0.5}
                    value={savingsRate}
                    onChange={(e) => setSavingsRate(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#4b3ff5' }}
                  />

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, background: '#f4f6ff', borderRadius: 16, padding: 14 }}>
                    <div><div style={{ fontSize: 11, color: '#6c7487' }}>Total mensal</div><strong>{fmtAOA(previewMonthly)}</strong></div>
                    <div><div style={{ fontSize: 11, color: '#6c7487' }}>Constante (50%)</div><strong>{fmtAOA(previewConstant)}</strong></div>
                    <div><div style={{ fontSize: 11, color: '#6c7487' }}>Emergência (50%)</div><strong>{fmtAOA(previewEmergency)}</strong></div>
                  </div>

                  <label className="orc-field">
                    <span>Arredondar para múltiplos de</span>
                    <select className="orc-select" value={roundingUnit} onChange={(e) => setRoundingUnit(Number(e.target.value))}>
                      <option value={0}>Desligado</option>
                      <option value={100}>100 AOA</option>
                      <option value={500}>500 AOA</option>
                      <option value={1000}>1.000 AOA</option>
                    </select>
                  </label>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <button type="button" disabled={busy || previewMonthly <= 0} className="orc-btn-indigo" onClick={() => handleDepositViaMandaJa('calculated_savings')}>
                      Depositar {fmtAOA(previewMonthly)} no MandaJá
                    </button>
                    {(summary?.microSavings?.virtualBalance || 0) > 0 && (
                      <button type="button" disabled={busy} className="orc-btn-soft" onClick={() => handleDepositViaMandaJa('micro_savings')}>
                        Depositar micro-sobras ({fmtAOA(summary.microSavings.virtualBalance)})
                      </button>
                    )}
                    <button type="submit" className="orc-btn-dark">Guardar regras</button>
                  </div>
                </form>

                <form className="orc-card" onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <h2 style={{ margin: 0, fontSize: 17 }}>Perfil de renda</h2>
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
                  <button type="submit" className="orc-btn-dark">Guardar perfil</button>
                </form>
              </div>

              <div className="orc-card orc-table-wrap">
                <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Depósitos enviados para o MandaJá</h2>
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
                      <tr><td colSpan={6} style={{ textAlign: 'center', color: '#8b93a5', padding: 24 }}>Ainda sem depósitos enviados a partir do Orçamento.</td></tr>
                    ) : (
                      summary.walletDeposits.map((dep) => (
                        <tr key={dep.id}>
                          <td><strong>{dep.budgetRef}</strong></td>
                          <td>{dep.mandaJaReferenceId || '—'}</td>
                          <td>{dep.note}</td>
                          <td>{fmtDate(dep.createdAt)}</td>
                          <td><strong>{fmtAOA(dep.amount)}</strong></td>
                          <td>
                            <span className={`orc-pill ${dep.status === 'accepted' ? 'mint' : dep.status === 'rejected' ? 'coral' : 'amber'}`}>
                              {dep.status === 'accepted' ? 'Confirmado' : dep.status === 'rejected' ? 'Recusado' : 'A aguardar'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'escudo' && (
            <div className="orc-grid-2">
              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>A Receber (só conta quando cair)</h2>
                {(summary?.expectedEntries || []).length === 0 ? (
                  <p style={{ color: '#8b93a5', fontSize: 13 }}>Sem valores pendentes.</p>
                ) : (
                  summary.expectedEntries.map((item) => (
                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: 12, background: '#f8fafe', borderRadius: 14 }}>
                      <div>
                        <strong>{item.note || 'Recebimento esperado'}</strong>
                        <div style={{ fontSize: 12, color: '#8b93a5' }}>{fmtAOA(item.amount)}</div>
                      </div>
                      <button type="button" className="orc-btn-soft" onClick={() => handleConfirmExpected(item.id)}>Confirmar</button>
                    </div>
                  ))
                )}
              </div>

              <div className="orc-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>Pausa Anti-Impulso (24h)</h2>
                <form onSubmit={handleStartReflection} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="orc-grid-2">
                    <select className="orc-select" value={refForm.vaultType} onChange={(e) => setRefForm((p) => ({ ...p, vaultType: e.target.value }))}>
                      <option value="constant">Poupança Constante (24h)</option>
                      <option value="emergency">Emergência (imediato)</option>
                    </select>
                    <input className="orc-input" required placeholder="Valor (AOA)" value={refForm.amount} onChange={(e) => setRefForm((p) => ({ ...p, amount: e.target.value }))} />
                  </div>
                  <input className="orc-input" placeholder="Motivo" value={refForm.reason} onChange={(e) => setRefForm((p) => ({ ...p, reason: e.target.value }))} />
                  <button type="submit" className="orc-btn-dark">Iniciar pausa de reflexão</button>
                </form>

                {(summary?.shield?.allReflections || []).map((req) => {
                  const secs = Math.max(0, Math.ceil((new Date(req.unlocksAt).getTime() - tick) / 1000));
                  const cooling = req.status === 'cooling_off' && secs > 0;
                  const ready = req.status === 'ready' || (req.status === 'cooling_off' && secs === 0);
                  return (
                    <div key={req.id} style={{ padding: 12, background: '#f8fafe', borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{fmtAOA(req.amount)}</strong>
                        <span className={`orc-pill ${cooling ? 'amber' : ready ? 'blue' : req.status === 'proceeded' ? 'mint' : 'coral'}`}>
                          {cooling ? fmtCountdown(secs) : req.status === 'ready' ? 'Pronto' : req.status}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: '#5e6678' }}>{req.reason || 'Sem motivo'}</div>
                      {(cooling || ready) && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="orc-btn-soft" onClick={() => handleCancelReflection(req.id)}>Cancelar e poupar</button>
                          {ready && <button type="button" className="orc-btn-dark" onClick={() => handleProceedReflection(req.id)}>Prosseguir</button>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>
      </div>

      <nav className="orc-mobile-nav">
        {[
          { id: 'resumo', label: 'Resumo' },
          { id: 'envelopes', label: 'Envelopes' },
          { id: 'poupar', label: 'Poupar' },
          { id: 'escudo', label: 'Escudo' },
        ].map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>

      {toastMsg && <div className={`orc-toast ${toastMsg.tone === 'error' ? 'error' : ''}`}>{toastMsg.message}</div>}
    </div>
  );
}
