import React, { useEffect, useState } from 'react';
import { Calculator, AlertOctagon, TrendingDown, Save, Info } from 'lucide-react';
import { Modal, RiskBadge, ExpiryPill, DiscountBadge, formatCurrency, formatDate, formatDateTime } from './ui';
import { api } from '../lib/api';

function build7Days(existing = []) {
  const map = new Map();
  (existing || []).forEach((e) => map.set(String(e.date).slice(0, 10), e.units_sold));
  const out = [];
  const today = new Date();
  for (let i = 7; i >= 1; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({
      date: iso,
      label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      units_sold: map.has(iso) ? String(map.get(iso)) : '',
    });
  }
  return out;
}

export default function BatchDetailModal({ open, productId, onClose, onUpdated, onToast }) {
  const [detail, setDetail] = useState(null);
  const [sales7d, setSales7d] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingHist, setSavingHist] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open || !productId) return;
    setLoading(true);
    setErr('');
    api.getProduct(productId)
      .then((res) => {
        setDetail(res);
        setSales7d(build7Days(res.product.sales_history_7d || []));
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [open, productId]);

  const saveHistory = async () => {
    for (const r of sales7d) {
      if (r.units_sold !== '' && (Number.isNaN(Number(r.units_sold)) || Number(r.units_sold) < 0)) {
        setErr('Daily units sold cannot be negative.');
        return;
      }
    }
    setErr('');
    setSavingHist(true);
    try {
      const payload = sales7d
        .filter((r) => r.units_sold !== '')
        .map((r) => ({ date: r.date, units_sold: Number(r.units_sold) }));
      const res = await api.updateSalesHistory(productId, payload);
      setDetail((prev) => ({ ...prev, product: res.product }));
      await onUpdated?.();
      onToast?.({ type: 'success', title: 'Sales history updated', message: 'Forecast recalculated from real data.' });
    } catch (e) {
      setErr(e.message);
    } finally {
      setSavingHist(false);
    }
  };

  const p = detail?.product;
  const calc = p?.forecast_calculation;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={p ? p.name : 'Batch Details'}
      subtitle={p ? `Batch ${p.batch_number} · ${p.category}` : ''}
      wide
    >
      {loading && <div className="h-40 animate-pulse rounded-xl bg-slate-100" />}
      {err && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">{err}</div>}
      {p && !loading && (
        <div className="space-y-5">
          {/* Header Stats */}
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Stock Left</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">{p.stock_qty} <span className="text-xs font-normal text-slate-500">{p.unit}</span></p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Unit Price</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-emerald-700">{formatCurrency(p.current_price)}</p>
              {p.discount_percent > 0 && <DiscountBadge percent={p.discount_percent} />}
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Est. Unsold</p>
              {p.has_sales_data || p.is_expired ? (
                <p className="mt-1 font-mono text-lg font-extrabold text-red-700">
                  {p.predicted_waste_units} <span className="text-xs font-normal text-slate-500">{p.unit}</span>
                </p>
              ) : (
                <p className="mt-1 text-xs font-bold text-slate-500">Not enough sales data</p>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Risk Level</p>
              <div className="mt-1.5"><RiskBadge level={p.risk_level} score={p.risk_score} /></div>
            </div>
          </div>

          {/* Dates */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 px-4 py-3 text-xs">
            <span><strong className="text-slate-600">Manufactured:</strong> {formatDate(p.manufacturing_date)}</span>
            <span><strong className="text-slate-600">Sale Cutoff:</strong> {formatDateTime(p.sale_cutoff_at)}</span>
            <ExpiryPill days={p.days_to_expiry} hours={p.hours_to_cutoff} isExpired={p.is_expired} />
          </div>

          {/* Expired Warning (No Discount/Donation Recs!) */}
          {p.is_expired && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <AlertOctagon className="h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="font-bold">Past Sale Cutoff — Expired Batch</p>
                <p className="mt-0.5">No discount or donation recommendations are generated for expired stock. Remove from the sales floor.</p>
              </div>
            </div>
          )}

          {/* Real Forecast Calculation */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
              <Calculator className="h-4 w-4 text-emerald-600" />
              Forecast Calculation (Real Entries Only)
            </div>
            {calc?.has_data ? (
              <div className="mt-2.5 space-y-2 text-xs text-slate-700">
                <p className="font-mono text-[11px] leading-relaxed rounded-lg bg-white p-3 border border-emerald-100">
                  {calc.formula_text}
                </p>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div>
                    <p className="font-mono font-bold text-slate-900">{calc.total_units_sold}</p>
                    <p className="text-[10px] text-slate-500">Total Sold ({calc.days_with_data}d)</p>
                  </div>
                  <div>
                    <p className="font-mono font-bold text-emerald-700">{calc.avg_daily_sales}/day</p>
                    <p className="text-[10px] text-slate-500">Avg Daily Sales</p>
                  </div>
                  <div>
                    <p className="font-mono font-bold text-red-700">{calc.estimated_unsold} {p.unit}</p>
                    <p className="text-[10px] text-slate-500">Est. Unsold Qty</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-600">
                <Info className="h-4 w-4 text-slate-400 shrink-0" />
                Not enough sales data. Add last 7 days of sales below (or record sales) to unlock a real waste forecast.
              </div>
            )}
          </div>

          {/* Add / Update Missing Sales History */}
          <div className="rounded-2xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h4 className="text-xs font-bold text-slate-900">Last 7 Days Sales History</h4>
                <p className="text-[11px] text-slate-500">Add or edit missing daily units sold to recalculate the forecast.</p>
              </div>
              <button
                onClick={saveHistory}
                disabled={savingHist}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingHist ? 'Saving…' : 'Update History'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
              {sales7d.map((r, i) => (
                <div key={r.date}>
                  <label className="mb-1 block text-[10px] font-semibold text-slate-500">{r.label}</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="—"
                    value={r.units_sold}
                    onChange={(e) => {
                      const next = [...sales7d];
                      next[i] = { ...next[i], units_sold: e.target.value };
                      setSales7d(next);
                    }}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs outline-none focus:border-emerald-500"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Recorded Sales Ledger for this Batch */}
          <div>
            <h4 className="mb-2 text-xs font-bold text-slate-900">
              Recorded Sales for Batch ({detail.sales.length})
            </h4>
            {detail.sales.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-4 text-center text-xs text-slate-400">
                No POS sales recorded for this batch yet.
              </p>
            ) : (
              <div className="max-h-40 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Qty Sold</th>
                      <th className="px-3 py-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.sales.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2 font-mono text-slate-600">{formatDateTime(s.sold_at || s.sale_date)}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{s.quantity_sold} {p.unit}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">{formatCurrency(s.total_revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Smart Recommendations */}
          {!p.is_expired && (p.recommendations || []).length > 0 && (
            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <TrendingDown className="h-4 w-4 text-emerald-600" />
                Recommendations
              </h4>
              {p.recommendations.map((rec, i) => (
                <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="font-bold text-slate-900">{rec.title}</p>
                  <p className="mt-0.5 text-slate-600">{rec.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
