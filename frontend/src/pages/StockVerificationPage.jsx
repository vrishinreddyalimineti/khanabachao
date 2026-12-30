import React, { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../components/ui';

export default function StockVerificationPage({ products, onDataChanged, onToast }) {
  const [history, setHistory] = useState([]);
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [physicalQty, setPhysicalQty] = useState('');
  const [reason, setReason] = useState('Counting error');

  const load = async () => setHistory((await api.listVerifications()).items);
  useEffect(() => { load(); }, []);

  const selected = products.find((p) => p.id === productId) || products[0];

  const submit = async (e) => {
    e.preventDefault();
    if (!selected) return;
    await api.createVerification({ product_id: selected.id, physical_qty: Number(physicalQty), reason });
    setPhysicalQty('');
    await load();
    await onDataChanged?.();
    onToast?.({ type: 'success', title: 'Stock verified & adjusted', message: 'Audit entry logged in stock movements.' });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <form onSubmit={submit} className="kb-card p-5 space-y-4 lg:col-span-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#F5F1E8]"><ClipboardCheck className="h-4 w-4 text-[#D6B77B]" /> Verify Physical Stock</h3>
        <select value={selected?.id || ''} onChange={(e) => setProductId(e.target.value)} className="kb-input">
          {products.map((p) => <option key={p.id} value={p.id}>{p.name} — System: {p.stock_qty} {p.unit}</option>)}
        </select>
        {selected && (
          <div className="rounded-xl bg-[#191919] p-3 text-xs flex justify-between">
            <span className="text-[#A5A5A5]">System Stock</span>
            <span className="font-mono font-bold text-[#D6B77B]">{selected.stock_qty} {selected.unit}</span>
          </div>
        )}
        <input required type="number" step="any" min="0" value={physicalQty} onChange={(e) => setPhysicalQty(e.target.value)} placeholder="Actual physical count" className="kb-input font-mono" />
        <select value={reason} onChange={(e) => setReason(e.target.value)} className="kb-input">
          <option>Counting error</option><option>Damage</option><option>Expiry</option><option>Theft</option><option>Unrecorded sale</option><option>Unknown</option>
        </select>
        <button type="submit" disabled={!selected} className="kb-btn-gold w-full py-2.5 text-xs">Confirm Adjustment</button>
      </form>

      <div className="kb-card p-5 lg:col-span-7">
        <h3 className="text-base font-bold text-[#F5F1E8]">Verification History ({history.length})</h3>
        <div className="mt-4 space-y-2">
          {history.length === 0 ? <p className="py-10 text-center text-xs text-[#A5A5A5]">No verifications yet.</p> : history.map((h) => (
            <div key={h.id} className="flex items-center justify-between rounded-xl bg-[#191919] px-4 py-3 text-xs">
              <div>
                <p className="font-bold text-[#F5F1E8]">{h.product_name}</p>
                <p className="text-[#A5A5A5]">{h.reason} · {formatDateTime(h.confirmed_at)}</p>
              </div>
              <div className="text-right font-mono">
                <p className="text-[#A5A5A5]">{h.system_qty} → {h.physical_qty}</p>
                <p className={`font-bold ${h.difference < 0 ? 'text-[#F87171]' : 'text-[#4ADE80]'}`}>
                  {h.difference > 0 ? `+${h.difference}` : h.difference}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
