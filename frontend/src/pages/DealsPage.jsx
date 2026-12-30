import React, { useEffect, useState } from 'react';
import { Tag, Clock } from 'lucide-react';
import { api } from '../lib/api';
import { EmptyState, DiscountBadge, ExpiryPill, formatCurrency, formatDateTime } from '../components/ui';

export default function DealsPage({ onGoToRescue }) {
  const [deals, setDeals] = useState(null);

  useEffect(() => {
    api.listDeals().then((r) => setDeals(r.items));
  }, []);

  if (!deals) return <div className="h-48 animate-pulse rounded-2xl bg-slate-200/70" />;

  if (deals.length === 0) {
    return (
      <EmptyState
        icon={Tag}
        title="No active customer deals yet"
        description="Approve a discount plan in the Rescue Planner to publish real deals here. Expired batches never appear in Customer Deals."
        action={
          <button onClick={onGoToRescue} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700">
            Open Rescue Planner
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Active Customer Deals ({deals.length})</h2>
        <p className="text-xs text-slate-500">Live non-expired markdowns scoped to your store</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {deals.map((d) => (
          <div key={d.id} className="rounded-2xl border-2 border-emerald-200 bg-white p-5 shadow-card">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{d.name}</h3>
                <p className="font-mono text-[11px] text-slate-500">{d.category} · Batch {d.batch_number}</p>
              </div>
              <DiscountBadge percent={d.discount_percent} />
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold text-emerald-700">{formatCurrency(d.current_price)}</span>
              <span className="font-mono text-sm text-slate-400 line-through">{formatCurrency(d.original_price)}</span>
              <span className="text-xs text-slate-500">/ {d.unit}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="font-mono font-semibold text-slate-700">{d.stock_qty} {d.unit} left</span>
              <ExpiryPill days={d.days_to_expiry} hours={d.hours_to_cutoff} isExpired={d.is_expired} />
            </div>
            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
              <Clock className="h-3 w-3" /> Valid until {formatDateTime(d.sale_cutoff_at)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
