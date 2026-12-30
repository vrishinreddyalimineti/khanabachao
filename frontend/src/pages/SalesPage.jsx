import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { ShoppingCart, IndianRupee, PackageCheck, PlusCircle } from 'lucide-react';
import { KpiCard, DiscountBadge, EmptyState, formatCurrency, formatDateTime } from '../components/ui';

export default function SalesPage({ products, sales, salesTrend, onRecordSale, onAddProduct }) {
  const sellable = useMemo(
    () => products.filter((p) => p.stock_qty > 0 && !p.is_expired),
    [products]
  );
  const [productId, setProductId] = useState(sellable[0]?.id || '');
  const [qty, setQty] = useState('1');
  const [err, setErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedProduct = sellable.find((p) => p.id === productId) || sellable[0];

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedProduct) return;
    const n = Number(qty);
    if (Number.isNaN(n) || n <= 0) {
      setErr('Quantity must be greater than 0.');
      return;
    }
    if (n > selectedProduct.stock_qty) {
      setErr(`Cannot sell ${n} ${selectedProduct.unit} — only ${selectedProduct.stock_qty} available.`);
      return;
    }
    setErr('');
    setSubmitting(true);
    try {
      await onRecordSale({ product_id: selectedProduct.id, quantity_sold: n });
      setQty('1');
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (products.length === 0) {
    return (
      <EmptyState
        icon={ShoppingCart}
        title="No products yet"
        description="Add a product batch first so you can record sales and update forecasts."
        action={
          <button onClick={onAddProduct} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700">
            Add your first product
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Sales Revenue" value={formatCurrency(sales.total_revenue)} subtext="From real recorded sales" icon={IndianRupee} tone="emerald" />
        <KpiCard label="Units Sold" value={sales.total_units} subtext="Deducted from batch stock" icon={PackageCheck} tone="sky" />
        <KpiCard label="Transactions" value={sales.items.length} subtext="Scoped to your store" icon={ShoppingCart} tone="slate" />
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:col-span-5">
          <div className="flex items-center gap-2">
            <PlusCircle className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900">Record Sale</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Prevents sales exceeding available stock or after sale cutoff.</p>

          {sellable.length === 0 ? (
            <p className="mt-6 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No active non-expired batches with remaining stock.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Select Batch</label>
                <select
                  value={selectedProduct?.id || ''}
                  onChange={(e) => { setProductId(e.target.value); setErr(''); }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
                >
                  {sellable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.batch_number}) — {p.stock_qty} {p.unit} left · {formatCurrency(p.current_price)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Quantity Sold ({selectedProduct?.unit})</label>
                <input
                  type="number"
                  step="any"
                  value={qty}
                  onChange={(e) => { setQty(e.target.value); setErr(''); }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-mono text-sm outline-none focus:border-emerald-500"
                />
                {err && <p className="mt-1 text-xs font-medium text-red-600">{err}</p>}
              </div>
              <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-emerald-900">Total Amount</span>
                <span className="font-mono text-base font-extrabold text-emerald-700">
                  {formatCurrency(Math.max(0, Number(qty || 0)) * (selectedProduct?.current_price || 0))}
                </span>
              </div>
              <button type="submit" disabled={submitting} className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                {submitting ? 'Recording…' : 'Record Sale'}
              </button>
            </form>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:col-span-7">
          <h3 className="text-base font-bold text-slate-900">Daily Revenue Trend (₹)</h3>
          <div className="mt-4 h-64">
            {salesTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400">
                No sales history yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => formatCurrency(v)} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                  <Bar dataKey="revenue" name="Revenue (₹)" fill="#059669" radius={[8, 8, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">Sales Ledger</h3>
        </div>
        {sales.items.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">No sales recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Date / Time</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Batch</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Unit Price</th>
                  <th className="px-5 py-3 text-right">Total (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.items.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600">{formatDateTime(s.sold_at || s.sale_date)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{s.product_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{s.batch_number}</td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{s.quantity_sold}</td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {formatCurrency(s.unit_price)} {s.discount_percent > 0 && <DiscountBadge percent={s.discount_percent} />}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-bold text-emerald-700">{formatCurrency(s.total_revenue)}</td>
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
