import React, { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { UserX, TrendingUp, AlertCircle, Trash2, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { KpiCard, formatCurrency, formatDateTime } from '../components/ui';

export default function CustomerRequestsPage({ products, prefillProductName = '', onToast }) {
  const [data, setData] = useState(null);
  const [productName, setProductName] = useState(prefillProductName);
  const [productId, setProductId] = useState('');
  const [requestedQty, setRequestedQty] = useState('');
  const [fulfilledQty, setFulfilledQty] = useState('0');
  const [unitPrice, setUnitPrice] = useState('');
  const [reason, setReason] = useState('Out of stock');

  useEffect(() => {
    if (prefillProductName) setProductName(prefillProductName);
  }, [prefillProductName]);

  const load = async () => setData(await api.listRequests());
  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.createRequest({
        product_id: productId || null,
        product_name: productName,
        requested_qty: Number(requestedQty),
        fulfilled_qty: Number(fulfilledQty || 0),
        estimated_unit_price: Number(unitPrice || 0),
        reason,
      });
      setProductName(''); setProductId(''); setRequestedQty(''); setFulfilledQty('0'); setUnitPrice('');
      await load();
      onToast?.({ type: 'success', title: 'Invisible demand recorded!', message: 'Unfulfilled units now improve demand forecasts & purchase priorities.' });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Could not save request', message: err.message });
    }
  };

  const handleDelete = async (id) => {
    await api.deleteRequest(id);
    await load();
    onToast?.({ type: 'info', title: 'Request removed' });
  };

  const newOpportunities = (data?.items || []).filter((r) => !r.product_id);

  return (
    <div className="space-y-6">
      <div className="kb-card border-[#D6B77B]/25 bg-gradient-to-r from-[#191919] to-[#242424] p-5">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[#D6B77B]">Key Innovation · Invisible Demand Tracking</p>
        <h2 className="mt-1 text-lg font-extrabold text-[#F5F1E8]">Capture products customers wanted but couldn&apos;t purchase</h2>
        <p className="mt-1 text-xs text-[#A5A5A5]">
          When stock runs out, normal sales data hides real customer demand. Logging unfulfilled requests prevents missed revenue and guides smarter reordering.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Unmet Demand" value={`${data?.total_unmet_units ?? 0} units`} subtext="Unfulfilled across requests" icon={UserX} tone="amber" />
        <KpiCard label="Est. Missed Revenue" value={formatCurrency(data?.estimated_missed_revenue ?? 0)} subtext="Estimate (distinct from actual loss)" icon={TrendingUp} tone="gold" />
        <KpiCard label="New Product Opportunities" value={newOpportunities.length} subtext="Requested items not yet stocked" icon={Sparkles} tone="emerald" />
      </div>

      {/* Top Unavailable Chart */}
      {(data?.top_unavailable || []).length > 0 && (
        <div className="kb-card p-5">
          <h3 className="text-sm font-bold text-[#F5F1E8]">Most Requested Unavailable Products</h3>
          <p className="mb-3 text-xs text-[#A5A5A5]">Unfulfilled units per product — prioritized in Smart Purchase Planner</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.top_unavailable}>
                <CartesianGrid strokeDasharray="3 3" stroke="#333333" vertical={false} />
                <XAxis dataKey="product_name" tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#191919', border: '1px solid #333', borderRadius: 10, color: '#F5F1E8', fontSize: 12 }} />
                <Bar dataKey="unfulfilled_qty" name="Unfulfilled Units" fill="#D6B77B" radius={[6, 6, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <form onSubmit={submit} className="kb-card p-5 space-y-3.5 lg:col-span-5">
          <h3 className="flex items-center gap-2 text-base font-bold text-[#F5F1E8]">
            <AlertCircle className="h-4 w-4 text-[#D6B77B]" /> Log Customer Request
          </h3>
          <p className="text-xs text-[#A5A5A5]">Example: Customer asked for 5 milk packets, only 2 available → 3 recorded as unmet demand.</p>
          <select
            value={productId}
            onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value);
              setProductId(e.target.value);
              if (p) { setProductName(p.name); setUnitPrice(String(p.original_price)); }
            }}
            className="kb-input"
          >
            <option value="">Not in inventory (new product opportunity)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock_qty} left)</option>)}
          </select>
          <input required value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Product name" className="kb-input" />
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="any" min="0.1" value={requestedQty} onChange={(e) => setRequestedQty(e.target.value)} placeholder="Requested qty" className="kb-input font-mono" />
            <input type="number" step="any" min="0" value={fulfilledQty} onChange={(e) => setFulfilledQty(e.target.value)} placeholder="Fulfilled qty" className="kb-input font-mono" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.01" min="0" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} placeholder="Est. price per unit (₹)" className="kb-input font-mono" />
            <select value={reason} onChange={(e) => setReason(e.target.value)} className="kb-input">
              <option>Out of stock</option>
              <option>Insufficient quantity</option>
              <option>Product not carried</option>
              <option>Expired / removed</option>
            </select>
          </div>
          <button type="submit" className="kb-btn-gold w-full py-2.5 text-xs">Save Unmet Demand</button>
        </form>

        <div className="kb-card p-5 lg:col-span-7">
          <h3 className="text-base font-bold text-[#F5F1E8]">Recorded Missed Demand ({data?.items?.length ?? 0})</h3>
          <div className="mt-4 max-h-96 space-y-2 overflow-y-auto pr-1">
            {(data?.items || []).length === 0 ? (
              <p className="py-12 text-center text-xs text-[#A5A5A5]">No customer requests logged yet.</p>
            ) : data.items.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#191919] px-4 py-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-[#F5F1E8]">{r.product_name}</p>
                    {!r.product_id && (
                      <span className="rounded-full bg-[#D6B77B]/15 px-2 py-0.5 text-[10px] font-bold text-[#D6B77B]">New Opportunity</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[#A5A5A5]">{r.reason} · {formatDateTime(r.requested_at)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right font-mono">
                    <p className="font-bold text-[#FBBF24]">-{r.unfulfilled_qty} unmet ({r.fulfilled_qty}/{r.requested_qty})</p>
                    <p className="text-[#A5A5A5]">Est. missed: {formatCurrency(r.estimated_missed_revenue)}</p>
                  </div>
                  <button onClick={() => handleDelete(r.id)} className="text-[#A5A5A5] hover:text-[#F87171]" title="Remove">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
