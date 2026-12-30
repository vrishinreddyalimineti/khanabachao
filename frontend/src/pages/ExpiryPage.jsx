import React, { useState } from 'react';
import { AlertOctagon, Clock, CheckCircle2, Tag, Zap, Eye } from 'lucide-react';
import { ExpiryPill, RiskBadge, DiscountBadge, formatCurrency, formatDate } from '../components/ui';

export default function ExpiryPage({ expiryData, onRunSweep, onApplyDiscount, busy }) {
  const [tab, setTab] = useState('within_7_days');
  if (!expiryData) {
    return <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70" />;
  }

  const tabs = [
    {
      id: 'within_7_days',
      label: '≤ 7 Days (Auto 50% Off)',
      count: expiryData.counts.within_7_days,
      icon: Clock,
      activeCls: 'border-amber-500 bg-amber-50 text-amber-900',
    },
    {
      id: 'expired',
      label: 'Already Expired',
      count: expiryData.counts.expired,
      icon: AlertOctagon,
      activeCls: 'border-rose-600 bg-rose-50 text-rose-900',
    },
    {
      id: 'within_14_days',
      label: '8–14 Days Watchlist',
      count: expiryData.counts.within_14_days,
      icon: Eye,
      activeCls: 'border-sky-500 bg-sky-50 text-sky-900',
    },
    {
      id: 'healthy',
      label: 'Healthy (15+ Days)',
      count: expiryData.counts.healthy,
      icon: CheckCircle2,
      activeCls: 'border-emerald-600 bg-emerald-50 text-emerald-900',
    },
  ];

  const items = expiryData[tab] || [];

  return (
    <div className="space-y-5">
      {/* Policy Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-900 via-teal-800 to-emerald-900 p-6 text-white shadow-lg sm:flex-row sm:items-center">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
            Automated Store Markdown Policy
          </p>
          <h2 className="mt-1 text-xl font-extrabold">
            7-Day Pre-Expiry Alert &amp; Automatic 50% Half-Price Discount
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-emerald-100">
            Every batch reaching ≤ {expiryData.policy.alert_days_before_expiry} days before expiry automatically triggers a manager alert and reduces price by{' '}
            <strong>{expiryData.policy.auto_discount_percent}% OFF</strong>.{' '}
            {expiryData.counts.pending_50_discount > 0
              ? `${expiryData.counts.pending_50_discount} batch(es) are currently waiting for discount application.`
              : 'All eligible batches already have 50% OFF applied!'}
          </p>
        </div>
        <button
          onClick={onRunSweep}
          disabled={busy}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-xs font-extrabold text-slate-950 shadow-md transition hover:bg-amber-300 disabled:opacity-60"
        >
          <Zap className="h-4 w-4" />
          {busy ? 'Sweeping…' : 'Run 7-Day Sweep Now'}
        </button>
      </div>

      {/* Tabs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tabs.map(({ id, label, count, icon: Icon, activeCls }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center justify-between rounded-2xl border-2 p-4 text-left transition ${
                active ? activeCls : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div>
                <p className="text-xs font-bold">{label}</p>
                <p className="mt-1 font-mono text-2xl font-extrabold">{count}</p>
              </div>
              <Icon className="h-6 w-6 opacity-70" />
            </button>
          );
        })}
      </div>

      {/* Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((p) => (
          <div
            key={p.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-card transition hover:shadow-soft"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{p.name}</h3>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {p.category} · {p.batch_number} · {p.storage_location}
                  </p>
                </div>
                <RiskBadge level={p.risk_level} />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <ExpiryPill days={p.days_to_expiry} />
                <span className="text-xs text-slate-500">Exp: {formatDate(p.expiry_date)}</span>
                <DiscountBadge percent={p.discount_percent} />
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                <div>
                  <p className="font-mono text-sm font-bold text-slate-900">{p.stock_qty}</p>
                  <p className="text-[10px] text-slate-500">Qty Left</p>
                </div>
                <div>
                  <p className="font-mono text-sm font-bold text-slate-900">
                    {formatCurrency(p.current_price)}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {p.discount_percent > 0 ? (
                      <span className="line-through">{formatCurrency(p.original_price)}</span>
                    ) : (
                      'Price'
                    )}
                  </p>
                </div>
                <div>
                  <p className="font-mono text-sm font-bold text-red-700">{p.predicted_waste_units}</p>
                  <p className="text-[10px] text-slate-500">Pred. Waste</p>
                </div>
              </div>
            </div>

            <div className="mt-4">
              {p.is_expired || p.days_to_expiry < 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-center text-xs font-bold text-rose-800">
                  Past Sale Cutoff — No Discount or Donation Allowed
                </div>
              ) : p.discount_percent < 50 ? (
                <button
                  onClick={() => onApplyDiscount(p.id, 50)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
                >
                  <Tag className="h-3.5 w-3.5" />
                  Apply 50% Half-Price ({formatCurrency(p.original_price)} → {formatCurrency(p.original_price * 0.5)})
                </button>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-xs font-bold text-emerald-800">
                  50% Half-Price Active · {p.units_saved_by_discount} unit(s) saved est.
                </div>
              )}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-12 text-center text-sm text-slate-500">
            No batches in this expiry window right now.
          </div>
        )}
      </div>
    </div>
  );
}
