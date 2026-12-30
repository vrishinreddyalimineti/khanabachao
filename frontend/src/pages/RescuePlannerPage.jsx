import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Tag, HeartHandshake, RotateCw, CheckCircle2, XCircle, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { EmptyState, RiskBadge, ExpiryPill, formatCurrency, formatDateTime } from '../components/ui';

export default function RescuePlannerPage({ onDataChanged, onToast, onAddProduct }) {
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState('');

  const load = async () => {
    const res = await api.getRescuePlans();
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const createPlan = async (product, plan_type, discount_percent = 50) => {
    setBusyId(`${product.id}-${plan_type}`);
    try {
      await api.createRescuePlan({
        product_id: product.id,
        plan_type,
        discount_percent: plan_type === 'discount' ? discount_percent : 0,
        target_qty: product.predicted_waste_units || product.stock_qty,
        partner_name: plan_type === 'donation' ? 'FreshBridge Community Food Bank' : '',
        notes: `Created from real sales forecast (${product.avg_daily_sales}/day avg)`,
      });
      await load();
      onToast?.({ type: 'success', title: 'Rescue Plan Proposed', message: `Review and approve to execute for ${product.name}.` });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Could not create plan', message: err.message });
    } finally {
      setBusyId('');
    }
  };

  const approvePlan = async (plan) => {
    setBusyId(plan.id);
    try {
      await api.approveRescuePlan(plan.id);
      await load();
      await onDataChanged?.();
      onToast?.({
        type: 'success',
        title: 'Rescue Plan Approved!',
        message:
          plan.plan_type === 'discount'
            ? `${plan.product_name} is now live in Customer Deals at ${formatCurrency(plan.deal_price)}.`
            : `${plan.product_name} action executed and logged.`,
      });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Approval Failed', message: err.message });
    } finally {
      setBusyId('');
    }
  };

  const rejectPlan = async (plan) => {
    await api.rejectRescuePlan(plan.id);
    await load();
  };

  if (!data) return <div className="h-48 animate-pulse rounded-2xl bg-slate-200/70" />;

  return (
    <div className="space-y-6">
      {/* Candidates from REAL forecasts only (no expired batches!) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles className="h-5 w-5 text-emerald-600" />
              Rescue Candidates (Real Sales Forecasts Only)
            </h2>
            <p className="text-xs text-slate-500">
              Only non-expired batches with real sales history and estimated unsold stock appear here.
            </p>
          </div>
        </div>

        {data.candidates.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No rescue candidates right now"
            description="Add products and enter last-7-days sales history (or record sales). Expired batches and products without sales data never generate discount or donation plans."
            action={
              <button onClick={onAddProduct} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700">
                Add Product
              </button>
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.candidates.map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                    <p className="font-mono text-[11px] text-slate-500">
                      Batch {p.batch_number} · {p.stock_qty} {p.unit} · {formatCurrency(p.original_price)}
                    </p>
                  </div>
                  <RiskBadge level={p.risk_level} score={p.risk_score} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <ExpiryPill days={p.days_to_expiry} hours={p.hours_to_cutoff} isExpired={p.is_expired} />
                  <span>Avg: <strong className="font-mono">{p.avg_daily_sales}/day</strong></span>
                  <span>Est. Unsold: <strong className="font-mono text-red-700">{p.predicted_waste_units} {p.unit}</strong></span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={() => createPlan(p, 'discount', p.suggested_discount_percent || 50)}
                    disabled={busyId === `${p.id}-discount`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Tag className="h-3.5 w-3.5" />
                    Propose {p.suggested_discount_percent || 50}% Deal
                  </button>
                  <button
                    onClick={() => createPlan(p, 'donation', 0)}
                    disabled={busyId === `${p.id}-donation`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    <HeartHandshake className="h-3.5 w-3.5" />
                    Propose Donation
                  </button>
                  <button
                    onClick={() => createPlan(p, 'fefo', 0)}
                    disabled={busyId === `${p.id}-fefo`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    FEFO Plan
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Saved Rescue Plans */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">Saved Rescue Plans ({data.plans.length})</h3>
        </div>
        {data.plans.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No rescue plans created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Product / Batch</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Offer / Qty</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.plans.map((pl) => (
                  <tr key={pl.id}>
                    <td className="px-5 py-3">
                      <p className="font-bold text-slate-900">{pl.product_name}</p>
                      <p className="font-mono text-[10px] text-slate-500">{pl.batch_number}</p>
                    </td>
                    <td className="px-4 py-3 uppercase font-bold text-emerald-700">{pl.plan_type}</td>
                    <td className="px-4 py-3 font-mono">
                      {pl.plan_type === 'discount'
                        ? `${pl.discount_percent}% off (${formatCurrency(pl.original_price)} → ${formatCurrency(pl.deal_price)})`
                        : pl.plan_type === 'donation'
                        ? `${pl.target_qty} units (~${pl.estimated_meals} meals)`
                        : 'Front-shelf FEFO rotation'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          pl.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : pl.status === 'rejected'
                            ? 'bg-slate-200 text-slate-600'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {pl.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(pl.created_at)}</td>
                    <td className="px-5 py-3 text-right">
                      {pl.status === 'proposed' ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => approvePlan(pl)}
                            disabled={busyId === pl.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                          </button>
                          <button
                            onClick={() => rejectPlan(pl)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">{pl.approved_by ? `By ${pl.approved_by}` : '—'}</span>
                      )}
                    </td>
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
