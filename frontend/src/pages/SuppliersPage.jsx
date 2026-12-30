import React, { useEffect, useState } from 'react';
import { Truck, Trash2, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency } from '../components/ui';

export default function SuppliersPage({ onToast }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ name: '', contact_number: '', address: '', lead_time_days: 2, min_order_qty: 1, delivery_charge: 0 });

  const load = async () => setItems((await api.listSuppliers()).items);
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    await api.createSupplier({ ...form, lead_time_days: Number(form.lead_time_days), min_order_qty: Number(form.min_order_qty), delivery_charge: Number(form.delivery_charge) });
    setForm({ name: '', contact_number: '', address: '', lead_time_days: 2, min_order_qty: 1, delivery_charge: 0 });
    await load();
    onToast?.({ type: 'success', title: 'Supplier saved' });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <form onSubmit={add} className="kb-card p-5 space-y-3 lg:col-span-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#F5F1E8]"><Plus className="h-4 w-4 text-[#D6B77B]" /> Add Supplier</h3>
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Supplier name" className="kb-input" />
        <input value={form.contact_number} onChange={(e) => setForm({ ...form, contact_number: e.target.value })} placeholder="Phone number" className="kb-input" />
        <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address / Market" className="kb-input" />
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] text-[#A5A5A5]">Lead Time (d)</label>
            <input type="number" min="0" value={form.lead_time_days} onChange={(e) => setForm({ ...form, lead_time_days: e.target.value })} className="kb-input font-mono" />
          </div>
          <div>
            <label className="text-[10px] text-[#A5A5A5]">MOQ</label>
            <input type="number" min="0" value={form.min_order_qty} onChange={(e) => setForm({ ...form, min_order_qty: e.target.value })} className="kb-input font-mono" />
          </div>
          <div>
            <label className="text-[10px] text-[#A5A5A5]">Delivery (₹)</label>
            <input type="number" min="0" value={form.delivery_charge} onChange={(e) => setForm({ ...form, delivery_charge: e.target.value })} className="kb-input font-mono" />
          </div>
        </div>
        <button type="submit" className="kb-btn-gold w-full py-2.5 text-xs">Save Supplier</button>
      </form>

      <div className="kb-card p-5 lg:col-span-7">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#F5F1E8]"><Truck className="h-4 w-4 text-[#D6B77B]" /> Suppliers ({items.length})</h3>
        <div className="mt-4 space-y-2.5">
          {items.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#A5A5A5]">No suppliers added yet.</p>
          ) : items.map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-xl bg-[#191919] px-4 py-3 text-xs">
              <div>
                <p className="font-bold text-[#F5F1E8]">{s.name}</p>
                <p className="text-[#A5A5A5]">{s.contact_number || 'No phone'} · Lead: {s.lead_time_days}d · MOQ: {s.min_order_qty} · Delivery: {formatCurrency(s.delivery_charge)}</p>
              </div>
              <button onClick={async () => { await api.deleteSupplier(s.id); await load(); }} className="text-[#A5A5A5] hover:text-[#F87171]">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
