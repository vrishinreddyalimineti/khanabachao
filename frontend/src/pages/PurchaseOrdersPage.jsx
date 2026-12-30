import React, { useEffect, useState } from 'react';
import { PackageCheck, Truck, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { EmptyState, formatCurrency, formatDateTime } from '../components/ui';

export default function PurchaseOrdersPage({ onDataChanged, onToast }) {
  const [orders, setOrders] = useState(null);
  const [recQty, setRecQty] = useState({});

  const load = async () => {
    const r = await api.listPurchaseOrders();
    setOrders(r.items);
  };

  useEffect(() => {
    load();
  }, []);

  const receiveItem = async (orderId, item) => {
    const pending = item.ordered_qty - item.received_qty;
    const qty = Number(recQty[item.id] ?? pending);
    try {
      await api.receivePOItem(orderId, item.id, qty);
      await load();
      await onDataChanged?.();
      onToast?.({ type: 'success', title: 'Stock Received', message: `Added ${qty} units of ${item.product_name} to physical inventory.` });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Receipt failed', message: err.message });
    }
  };

  const cancel = async (orderId) => {
    await api.cancelPO(orderId);
    await load();
    await onDataChanged?.();
    onToast?.({ type: 'info', title: 'Order Cancelled', message: 'Reserved budget released.' });
  };

  if (!orders) return <div className="h-48 animate-pulse rounded-2xl bg-[#242424]" />;
  if (orders.length === 0) {
    return (
      <EmptyState
        icon={Truck}
        title="No purchase orders yet"
        description="Approve a plan in Smart Purchase Planner. Stock increases ONLY after you mark items as received."
      />
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((o) => (
        <div key={o.id} className="kb-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#191919] px-5 py-3.5 text-xs">
            <div>
              <span className="font-mono font-bold text-[#D6B77B]">PO #{o.id.slice(0, 8)}</span>
              <span className="ml-3 text-[#F5F1E8] font-semibold">{o.supplier_name}</span>
              <span className="ml-3 text-[#A5A5A5]">{formatDateTime(o.created_at)}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono font-bold text-[#F5F1E8]">{formatCurrency(o.total_cost)}</span>
              <span className="rounded-full bg-[#D6B77B]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#D6B77B]">{o.status.replace('_', ' ')}</span>
              {['approved', 'partially_received'].includes(o.status) && (
                <button onClick={() => cancel(o.id)} className="inline-flex items-center gap-1 text-[#F87171] hover:underline">
                  <XCircle className="h-3.5 w-3.5" /> Cancel
                </button>
              )}
            </div>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {o.items.map((it) => {
              const pending = Math.max(0, it.ordered_qty - it.received_qty);
              return (
                <div key={it.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#F5F1E8]">{it.product_name}</p>
                    <p className="font-mono text-[11px] text-[#A5A5A5]">
                      Ordered: {it.ordered_qty} · Received: {it.received_qty} · Pending: {pending} · {formatCurrency(it.unit_cost)}/unit
                    </p>
                  </div>
                  {pending > 0 && ['approved', 'partially_received'].includes(o.status) ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max={pending}
                        value={recQty[it.id] ?? pending}
                        onChange={(e) => setRecQty((prev) => ({ ...prev, [it.id]: e.target.value }))}
                        className="w-20 rounded-lg border border-white/15 bg-[#191919] px-2 py-1 font-mono text-xs text-[#F5F1E8]"
                      />
                      <button onClick={() => receiveItem(o.id, it)} className="kb-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-[11px]">
                        <PackageCheck className="h-3.5 w-3.5" /> Receive Stock
                      </button>
                    </div>
                  ) : (
                    <span className="text-[#4ADE80] font-semibold">Completed</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
