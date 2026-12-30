import React, { useEffect, useState } from 'react';
import { HeartHandshake, Leaf, Utensils } from 'lucide-react';
import { api } from '../lib/api';
import { KpiCard, EmptyState, ExpiryPill, formatCurrency, formatDateTime } from '../components/ui';

export default function DonationsPage({ products, onDataChanged, onToast }) {
  const [data, setData] = useState(null);
  const [partner, setPartner] = useState('FreshBridge Community Food Bank');
  const [busyId, setBusyId] = useState('');

  const load = async () => {
    const res = await api.listDonations();
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const eligible = products.filter((p) => !p.is_expired && p.stock_qty > 0 && p.status !== 'donated');

  const donate = async (p) => {
    setBusyId(p.id);
    try {
      await api.donateProduct(p.id, { partner_name: partner, quantity: p.stock_qty });
      await load();
      await onDataChanged?.();
      onToast?.({ type: 'success', title: 'Donation Logged', message: `${p.name} donated to ${partner}.` });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Donation Failed', message: err.message });
    } finally {
      setBusyId('');
    }
  };

  if (!data) return <div className="h-48 animate-pulse rounded-2xl bg-slate-200/70" />;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Meals Donated" value={data.total_meals} subtext="From real logged donations" icon={Utensils} tone="emerald" />
        <KpiCard label="CO₂e Avoided" value={`${data.total_co2_kg} kg`} subtext="Estimated carbon saved" icon={Leaf} tone="sky" />
        <KpiCard label="Retail Value Shared" value={formatCurrency(data.total_value_inr)} subtext={`${data.items.length} donation record(s)`} icon={HeartHandshake} tone="emerald" />
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Eligible Non-Expired Batches</h3>
            <p className="text-xs text-slate-500">Expired stock is automatically excluded from donations.</p>
          </div>
          <select
            value={partner}
            onChange={(e) => setPartner(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option>FreshBridge Community Food Bank</option>
            <option>City Harvest Kitchen</option>
            <option>GreenShare Pantry</option>
          </select>
        </div>

        {eligible.length === 0 ? (
          <EmptyState
            icon={HeartHandshake}
            title="No eligible batches for donation"
            description="Only active, non-expired product batches with stock can be donated."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {eligible.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{p.name}</p>
                  <div className="mt-1 flex items-center gap-2 text-slate-500">
                    <span className="font-mono">{p.stock_qty} {p.unit}</span>
                    <ExpiryPill days={p.days_to_expiry} hours={p.hours_to_cutoff} isExpired={p.is_expired} />
                  </div>
                </div>
                <button
                  onClick={() => donate(p)}
                  disabled={busyId === p.id}
                  className="rounded-lg bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyId === p.id ? 'Saving…' : 'Donate Batch'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">Donation History ({data.items.length})</h3>
        </div>
        {data.items.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No donations logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">Product / Batch</th>
                  <th className="px-4 py-3">Partner</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Meals</th>
                  <th className="px-5 py-3 text-right">Value (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((d) => (
                  <tr key={d.id}>
                    <td className="px-5 py-3 text-slate-500">{formatDateTime(d.created_at)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{d.product_name} ({d.batch_number})</td>
                    <td className="px-4 py-3 text-slate-700">{d.partner_name}</td>
                    <td className="px-4 py-3 font-mono">{d.quantity} {d.unit}</td>
                    <td className="px-4 py-3 font-mono font-bold text-emerald-700">{d.estimated_meals}</td>
                    <td className="px-5 py-3 text-right font-mono font-bold">{formatCurrency(d.value_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
