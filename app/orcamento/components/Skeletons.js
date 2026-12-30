'use client';

import React from 'react';

export function Skel({ className = '', style = {}, width, height, radius }) {
  const inline = {
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(radius !== undefined ? { borderRadius: radius } : {}),
    ...style,
  };
  return <span className={`orc-skel ${className}`.trim()} style={inline} aria-hidden="true" />;
}

export function TopProgressBar({ active }) {
  if (!active) return null;
  return (
    <div className="orc-progress-bar" role="status" aria-live="polite" aria-label="A processar pedido">
      <span className="orc-progress-bar-fill" />
    </div>
  );
}

export function KpiGridSkeleton() {
  return (
    <div className="orc-bento-row" aria-busy="true" aria-label="A carregar indicadores">
      <div className="orc-kpi-grid-2x2">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={idx === 0 ? 'orc-skel-hero' : 'orc-skel-kpi'}
          >
            <div className="orc-skel-row-between">
              <Skel width="48%" height={12} radius={6} />
              <Skel width={32} height={32} radius={999} />
            </div>
            <div className="orc-skel-row-between" style={{ marginTop: 18 }}>
              <Skel width="58%" height={26} radius={8} />
              <Skel width={72} height={22} radius={999} />
            </div>
            <Skel width="70%" height={11} radius={6} style={{ marginTop: 14 }} />
          </div>
        ))}
      </div>

      <div className="orc-card orc-skel-card">
        <div className="orc-skel-row-between" style={{ marginBottom: 18 }}>
          <Skel width="52%" height={18} radius={7} />
          <Skel width={32} height={32} radius={999} />
        </div>
        <Skel width="62%" height={30} radius={10} style={{ marginBottom: 20 }} />
        {[0, 1, 2].map((i) => (
          <div key={i} className="orc-skel-info-row">
            <Skel width="38%" height={12} radius={6} />
            <Skel width="28%" height={12} radius={6} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableRowsSkeleton({ columns = 5, rows = 5 }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={`skel-row-${rIdx}`} className="orc-skel-tr" aria-hidden="true">
          {Array.from({ length: columns }).map((__, cIdx) => (
            <td key={`skel-cell-${rIdx}-${cIdx}`}>
              <Skel
                width={cIdx === 0 ? '72%' : cIdx === columns - 1 ? '60%' : '56%'}
                height={13}
                radius={6}
              />
              {cIdx === 0 ? (
                <Skel width="46%" height={10} radius={5} style={{ marginTop: 6 }} />
              ) : null}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function MiniListSkeleton({ rows = 4 }) {
  return (
    <div className="orc-skel-stack" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="orc-skel-info-row" style={{ padding: '12px 0' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
            <Skel width="48%" height={13} radius={6} />
            <Skel width="32%" height={10} radius={5} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            <Skel width={74} height={13} radius={6} />
            <Skel width={60} height={18} radius={999} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton({ label = 'A carregar…' }) {
  return (
    <div className="orc-shell" aria-busy="true" aria-label={label}>
      <TopProgressBar active />
      <aside className="orc-sidebar">
        <div className="orc-brand" style={{ justifyContent: 'center' }}>
          <Skel width={36} height={36} radius={12} />
        </div>
        <nav className="orc-nav" style={{ alignItems: 'center', marginTop: 18 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skel key={i} width={40} height={40} radius={12} />
          ))}
        </nav>
        <div className="orc-skel-stack" style={{ alignItems: 'center' }}>
          <Skel width={40} height={40} radius={12} />
        </div>
      </aside>

      <div className="orc-main">
        <header className="orc-topbar">
          <div className="orc-topbar-left">
            <Skel width={260} height={38} radius={999} />
          </div>
          <div className="orc-topbar-right">
            <Skel width={96} height={14} radius={6} className="orc-hide-mobile" />
            <Skel width={38} height={38} radius={999} />
            <Skel width={38} height={38} radius={999} />
          </div>
        </header>

        <main className="orc-content">
          <div className="orc-page-head">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Skel width={220} height={26} radius={8} />
              <Skel width={320} height={13} radius={6} />
            </div>
            <div className="orc-head-actions">
              <Skel width={120} height={40} radius={999} />
              <Skel width={140} height={40} radius={999} />
            </div>
          </div>

          <KpiGridSkeleton />

          <div className="orc-card orc-skel-card">
            <div className="orc-skel-row-between" style={{ marginBottom: 16 }}>
              <Skel width="28%" height={18} radius={7} />
              <Skel width={96} height={28} radius={999} />
            </div>
            <MiniListSkeleton rows={4} />
          </div>
        </main>
      </div>
    </div>
  );
}
