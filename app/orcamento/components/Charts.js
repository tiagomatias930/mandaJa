'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export const fmtAOA = (value, compact = false) => {
  const num = Number(value || 0);
  if (compact && Math.abs(num) >= 1_000_000) {
    return `${(num / 1_000_000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}M AOA`;
  }
  if (compact && Math.abs(num) >= 1_000) {
    return `${(num / 1_000).toLocaleString('pt-PT', { maximumFractionDigits: 0 })}k AOA`;
  }
  return `${num.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AOA`;
};

function BarTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div style={{
      background: '#ffffff',
      border: '1px solid #e7ecf3',
      borderRadius: 12,
      padding: '8px 12px',
      boxShadow: '0 8px 20px rgba(15,23,42,0.12)',
    }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#8b93a5', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ marginTop: 2, fontSize: 13, fontWeight: 800, color: '#171a21' }}>{fmtAOA(payload[0].value)}</div>
    </div>
  );
}

export function EnvelopeBarChart({ data }) {
  if (!data || data.length === 0) {
    return (
      <div style={{
        height: 245,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f8fafe',
        borderRadius: 16,
        color: '#8b93a5',
        fontSize: 13,
      }}>
        Ainda não existem saídas registadas neste mês.
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: 245 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 14, right: 8, left: -10, bottom: 2 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#8b93a5', fontSize: 10.5, fontWeight: 600 }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: '#8b93a5', fontSize: 10.5, fontWeight: 600 }}
            tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
          />
          <Tooltip content={<BarTooltip />} cursor={{ fill: 'rgba(75,63,245,0.06)', radius: 10 }} />
          <Bar
            dataKey="expenses"
            fill="#4B3FF5"
            radius={[10, 10, 10, 10]}
            maxBarSize={42}
            activeBar={{ fill: '#372be0' }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonutChart({ data }) {
  if (!data || data.length === 0) {
    return (
      <div style={{
        height: 180,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f8fafe',
        borderRadius: 16,
        color: '#8b93a5',
        fontSize: 13,
      }}>
        Registe despesas para ver a distribuição.
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', alignItems: 'center', gap: 18 }}>
      <div style={{ width: 175, height: 175, margin: '0 auto' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius={48}
              outerRadius={80}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((slice) => (
                <Cell key={slice.type} fill={slice.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value) => fmtAOA(value)}
              contentStyle={{
                borderRadius: 12,
                border: '1px solid #e7ecf3',
                boxShadow: '0 8px 20px rgba(15,23,42,0.1)',
                fontSize: 12,
                fontWeight: 600,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.map((slice) => (
          <div key={slice.type} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12.5 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{ width: 10, height: 10, borderRadius: 999, background: slice.color, flexShrink: 0 }} />
              <span style={{ color: '#3b4252', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {slice.label}
              </span>
            </div>
            <strong style={{ color: '#171a21', fontVariantNumeric: 'tabular-nums' }}>{slice.percent}%</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WaveDecor() {
  return (
    <svg viewBox="0 0 280 120" fill="none" aria-hidden="true" className="orc-wave-svg">
      <path d="M10 110 C 70 40, 120 120, 190 50 S 250 10, 290 25" stroke="#4B3FF5" strokeOpacity="0.18" strokeWidth="1.2" />
      <path d="M18 116 C 78 48, 128 124, 196 56 S 256 18, 296 33" stroke="#4B3FF5" strokeOpacity="0.13" strokeWidth="1.1" />
      <path d="M26 122 C 86 56, 136 128, 202 62 S 262 26, 302 41" stroke="#6384F8" strokeOpacity="0.1" strokeWidth="1" />
      <path d="M34 128 C 94 64, 144 132, 208 68 S 268 34, 308 49" stroke="#6384F8" strokeOpacity="0.08" strokeWidth="0.9" />
    </svg>
  );
}

export function BrandWaveLogo() {
  return (
    <div className="orc-logo-mark">
      <svg viewBox="0 0 36 36" width="26" height="26" fill="none" aria-hidden="true">
        <path
          d="M5 12c4-3 8 3 13 0s9 3 13 0M5 18c4-3 8 3 13 0s9 3 13 0M5 24c4-3 8 3 13 0s9 3 13 0"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
