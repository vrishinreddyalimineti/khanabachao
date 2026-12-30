import React, { useMemo, useState } from 'react';
import {
  Plus, Search, Eye, Pencil, Trash2, ShoppingCart,
  Package, Upload, Barcode, Tag, PackagePlus, Percent,
} from 'lucide-react';
import { EmptyState, ConfirmModal, Modal, formatCurrency, formatDate } from '../components/ui';
import { api } from '../lib/api';

function getStatusInfo(p) {
  if (p.stock_qty <= 0) {
    return { label: 'Out of stock', cls: 'bg-white/10 text-[#A5A5A5] ring-white/20', dot: 'bg-[#A5A5A5]' };
  }
  if (p.is_expired) {
    return { label: 'Expired', cls: 'bg-[#F87171]/15 text-[#F87171] ring-[#F87171]/40', dot: 'bg-[#F87171]' };
  }
  if (p.days_to_cutoff <= 7) {
    return { label: 'Near expiry', cls: 'bg-orange-500/15 text-orange-400 ring-orange-400/40', dot: 'bg-orange-400' };
  }
  if (p.stock_qty <= (p.min_stock_level || 5)) {
    return { label: 'Low stock', cls: 'bg-[#FBBF24]/15 text-[#FBBF24] ring-[#FBBF24]/40', dot: 'bg-[#FBBF24]' };
  }
  return { label: 'Healthy', cls: 'bg-[#4ADE80]/15 text-[#4ADE80] ring-[#4ADE80]/35', dot: 'bg-[#4ADE80]' };
}

const FILTERS = [
  ['all', 'All products'],
  ['low', 'Low stock'],
  ['out', 'Out of stock'],
  ['near', 'Near expiry'],
  ['expired', 'Expired'],
  ['discounted', 'Discounted'],
  ['fast', 'High-demand'],
  ['slow', 'Slow-moving'],
];

export default function InventoryPage({
  products,
  onAddProduct,
  onScanBarcode,
  onImportDataset,
  onEditProduct,
  onViewProduct,
  onDeleteProduct,
  onRecordSale,
  onRefresh,
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [saleTarget, setSaleTarget] = useState(null);
  const [saleQty, setSaleQty] = useState('1');
  const [saleError, setSaleError] = useState('');

  const [restockTarget, setRestockTarget] = useState(null);
  const [restockQty, setRestockQty] = useState('10');
  const [restockError, setRestockError] = useState('');

  const [discountTarget, setDiscountTarget] = useState(null);
  const [discountVal, setDiscountVal] = useState('0');
  const [discountError, setDiscountError] = useState('');
  const [discountWarning, setDiscountWarning] = useState('');

  const filtered = useMemo(() => {
    let list = [...products];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q));
    }
    if (filter === 'low') list = list.filter((p) => p.stock_qty > 0 && p.stock_qty <= (p.min_stock_level || 5));
    if (filter === 'out') list = list.filter((p) => p.stock_qty <= 0);
    if (filter === 'near') list = list.filter((p) => !p.is_expired && p.stock_qty > 0 && p.days_to_cutoff <= 7);
    if (filter === 'expired') list = list.filter((p) => p.is_expired);
    if (filter === 'discounted') list = list.filter((p) => p.discount_percent > 0);
    if (filter === 'fast') list = list.filter((p) => p.has_sales_data && Number(p.avg_daily_sales || 0) >= 3);
    if (filter === 'slow') list = list.filter((p) => !p.is_expired && p.has_sales_data && Number(p.avg_daily_sales || 0) < 1);
    list.sort((a, b) => a.hours_to_cutoff - b.hours_to_cutoff);
    return list;
  }, [products, search, filter]);

  const submitSale = async (e) => {
    e.preventDefault();
    const q = Number(saleQty);
    if (Number.isNaN(q) || q <= 0) { setSaleError('Enter quantity > 0'); return; }
    if (q > saleTarget.stock_qty) { setSaleError(`Only ${saleTarget.stock_qty} available.`); return; }
    if (saleTarget.is_expired) { setSaleError('Cannot sell expired stock.'); return; }
    try {
      await onRecordSale({ product_id: saleTarget.id, quantity_sold: q });
      setSaleTarget(null);
    } catch (err) {
      setSaleError(err.message);
    }
  };

  const submitRestock = async (e) => {
    e.preventDefault();
    const q = Number(restockQty);
    if (Number.isNaN(q) || q <= 0) { setRestockError('Enter quantity > 0'); return; }
    try {
      await api.addStock(restockTarget.id, q, 'Quick restock from Inventory');
      await onRefresh?.();
      setRestockTarget(null);
    } catch (err) {
      setRestockError(err.message);
    }
  };

  const submitDiscount = async (e) => {
    e.preventDefault();
    const d = Number(discountVal);
    if (Number.isNaN(d) || d < 0 || d > 100) { setDiscountError('Discount must be between 0% and 100%.'); return; }
    try {
      const res = await api.applyDiscount(discountTarget.id, d, d === 0 ? 'Discount removed' : 'Manager discount');
      await onRefresh?.();
      if (res?.below_cost_warning) {
        setDiscountWarning(res.below_cost_warning);
      } else {
        setDiscountTarget(null);
      }
    } catch (err) {
      setDiscountError(err.message);
    }
  };

  if (products.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title="No products yet"
        description="Add products manually in 15 seconds, scan a barcode, use Voice Entry, or import a CSV/Excel dataset."
        action={
          <div className="flex flex-wrap justify-center gap-2.5">
            <button onClick={onAddProduct} className="kb-btn-gold inline-flex items-center gap-2 px-6 py-3 text-sm">
              <Plus className="h-4 w-4" /> Add your first product
            </button>
            {onScanBarcode && (
              <button onClick={onScanBarcode} className="kb-btn-ghost inline-flex items-center gap-2 px-5 py-3 text-sm">
                <Barcode className="h-4 w-4 text-[#D6B77B]" /> Scan barcode
              </button>
            )}
            {onImportDataset && (
              <button onClick={onImportDataset} className="kb-btn-ghost inline-flex items-center gap-2 px-5 py-3 text-sm">
                <Upload className="h-4 w-4 text-[#D6B77B]" /> Import Bulk
              </button>
            )}
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="kb-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product name or barcode…"
            className="kb-input pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {onScanBarcode && (
            <button onClick={onScanBarcode} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs text-[#D6B77B]">
              <Barcode className="h-3.5 w-3.5" /> Scan barcode
            </button>
          )}
          {onImportDataset && (
            <button onClick={onImportDataset} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
              <Upload className="h-3.5 w-3.5 text-[#D6B77B]" /> Import Bulk
            </button>
          )}
          <button onClick={onAddProduct} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
            <Plus className="h-4 w-4" /> Add Product
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map(([id, lbl]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === id ? 'bg-[#D6B77B] text-[#101010]' : 'border border-white/10 bg-[#191919] text-[#A5A5A5] hover:text-[#F5F1E8]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Clean 5-Column Inventory Table */}
      <div className="kb-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-[#191919] text-[11px] font-semibold uppercase tracking-wider text-[#A5A5A5]">
              <tr>
                <th className="px-5 py-3.5">Product Name</th>
                <th className="px-4 py-3.5">Cost per Unit</th>
                <th className="px-4 py-3.5">Expiry Date</th>
                <th className="px-4 py-3.5">Available Stock</th>
                <th className="px-4 py-3.5">Discount</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.map((p) => {
                const st = getStatusInfo(p);
                const noExp = String(p.expiry_date || '').startsWith('2099');
                return (
                  <tr key={p.id} className="transition hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#F5F1E8]">{p.name}</div>
                      <span className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${st.cls}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-sm font-bold text-[#F5F1E8]">
                      {formatCurrency(p.current_price)}
                      {p.discount_percent > 0 && (
                        <div className="text-[11px] font-normal text-[#A5A5A5] line-through">{formatCurrency(p.original_price)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#F5F1E8]">
                      {noExp ? <span className="text-[#A5A5A5]">No expiry</span> : formatDate(p.expiry_date)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-sm font-bold text-[#F5F1E8]">
                      {p.stock_qty} <span className="text-xs font-normal text-[#A5A5A5]">{p.unit}</span>
                    </td>
                    <td className="px-4 py-3.5">
                      {p.discount_percent > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#D6B77B] px-2.5 py-0.5 text-[11px] font-bold text-[#101010]">
                          <Tag className="h-3 w-3" /> {Math.round(p.discount_percent)}%
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[#707070]">0%</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => { setSaleTarget(p); setSaleQty('1'); setSaleError(''); }}
                          disabled={p.stock_qty <= 0 || p.is_expired}
                          title="Record Sale"
                          className="rounded-lg border border-[#D6B77B]/35 bg-[#D6B77B]/10 p-2 text-[#D6B77B] hover:bg-[#D6B77B] hover:text-[#101010] disabled:opacity-35"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => { setRestockTarget(p); setRestockQty('10'); setRestockError(''); }}
                          title="Restock"
                          className="rounded-lg border border-white/10 p-2 text-[#4ADE80] hover:bg-[#4ADE80]/10"
                        >
                          <PackagePlus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => { setDiscountTarget(p); setDiscountVal(String(Math.round(p.discount_percent || 0))); setDiscountError(''); setDiscountWarning(''); }}
                          disabled={p.is_expired}
                          title="Apply / Remove Discount"
                          className="rounded-lg border border-white/10 p-2 text-[#D6B77B] hover:bg-[#D6B77B]/10 disabled:opacity-35"
                        >
                          <Percent className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => onViewProduct(p.id)} title="View Batch" className="rounded-lg border border-white/10 p-2 text-[#A5A5A5] hover:text-[#F5F1E8]">
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => onEditProduct(p)} title="Edit" className="rounded-lg border border-white/10 p-2 text-[#A5A5A5] hover:text-[#F5F1E8]">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => setDeleteTarget(p)} title="Delete" className="rounded-lg border border-white/10 p-2 text-[#A5A5A5] hover:text-[#F87171]">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Sale Modal */}
      <Modal open={Boolean(saleTarget)} onClose={() => setSaleTarget(null)} title="Record Sale" subtitle={saleTarget?.name}>
        {saleTarget && (
          <form onSubmit={submitSale} className="space-y-4">
            <div className="rounded-xl bg-[#191919] p-3 text-xs flex justify-between">
              <span className="text-[#A5A5A5]">Available stock</span>
              <span className="font-mono font-bold text-[#F5F1E8]">{saleTarget.stock_qty} {saleTarget.unit}</span>
            </div>
            <input type="number" inputMode="decimal" step="any" value={saleQty} onChange={(e) => { setSaleQty(e.target.value); setSaleError(''); }} className="kb-input font-mono text-base" />
            {saleError && <p className="text-xs text-[#F87171]">{saleError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSaleTarget(null)} className="kb-btn-ghost px-4 py-2 text-xs">Cancel</button>
              <button type="submit" className="kb-btn-gold px-5 py-2 text-xs">Confirm Sale</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Restock Modal */}
      <Modal open={Boolean(restockTarget)} onClose={() => setRestockTarget(null)} title="Restock Product" subtitle={restockTarget?.name}>
        {restockTarget && (
          <form onSubmit={submitRestock} className="space-y-4">
            <div className="rounded-xl bg-[#191919] p-3 text-xs flex justify-between">
              <span className="text-[#A5A5A5]">Current stock (Batch {restockTarget.batch_number})</span>
              <span className="font-mono font-bold text-[#F5F1E8]">{restockTarget.stock_qty} {restockTarget.unit}</span>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Quantity to Add ({restockTarget.unit})</label>
              <input type="number" inputMode="decimal" step="any" value={restockQty} onChange={(e) => { setRestockQty(e.target.value); setRestockError(''); }} className="kb-input font-mono text-base" />
            </div>
            {restockError && <p className="text-xs text-[#F87171]">{restockError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRestockTarget(null)} className="kb-btn-ghost px-4 py-2 text-xs">Cancel</button>
              <button type="submit" className="kb-btn-gold px-5 py-2 text-xs">Add Stock</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Apply / Remove Discount Modal */}
      <Modal open={Boolean(discountTarget)} onClose={() => setDiscountTarget(null)} title="Apply / Remove Discount" subtitle={discountTarget?.name}>
        {discountTarget && (
          <form onSubmit={submitDiscount} className="space-y-4">
            <div className="rounded-xl bg-[#191919] p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#A5A5A5]">Selling Price</span>
                <span className="font-mono font-bold text-[#F5F1E8]">{formatCurrency(discountTarget.original_price)}</span>
              </div>
              {discountTarget.cost_price > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#A5A5A5]">Purchase Cost (internal)</span>
                  <span className="font-mono text-[#A5A5A5]">{formatCurrency(discountTarget.cost_price)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-white/10">
                <span className="text-[#D6B77B]">New Price Preview</span>
                <span className="font-mono font-bold text-[#D6B77B]">
                  {formatCurrency(Math.max(0, Number(discountTarget.original_price) * (1 - Math.min(100, Math.max(0, Number(discountVal) || 0)) / 100)))}
                </span>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Discount Percentage (0–100%)</label>
              <input type="number" inputMode="decimal" min="0" max="100" step="1" value={discountVal} onChange={(e) => { setDiscountVal(e.target.value); setDiscountError(''); setDiscountWarning(''); }} className="kb-input font-mono text-base" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[0, 10, 20, 30, 50].map((pct) => (
                  <button key={pct} type="button" onClick={() => setDiscountVal(String(pct))} className="rounded-full border border-white/10 bg-[#242424] px-3 py-1 text-[11px] font-semibold text-[#F5F1E8] hover:border-[#D6B77B]/50">
                    {pct === 0 ? 'Remove (0%)' : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>
            {discountTarget.cost_price > 0 && Number(discountTarget.original_price) * (1 - (Number(discountVal) || 0) / 100) < Number(discountTarget.cost_price) && Number(discountVal) > 0 && (
              <p className="rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-2.5 text-xs text-[#FBBF24]">
                Heads up: Discounted price falls below purchase cost ({formatCurrency(discountTarget.cost_price)}).
              </p>
            )}
            {discountWarning && (
              <p className="rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-2.5 text-xs text-[#FBBF24]">
                {discountWarning} (Discount saved.)
              </p>
            )}
            {discountError && <p className="text-xs text-[#F87171]">{discountError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDiscountTarget(null)} className="kb-btn-ghost px-4 py-2 text-xs">{discountWarning ? 'Done' : 'Cancel'}</button>
              <button type="submit" className="kb-btn-gold px-5 py-2 text-xs">Save Discount</button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete product?"
        message={deleteTarget ? `Permanently delete "${deleteTarget.name}" (Batch ${deleteTarget.batch_number})?` : ''}
        confirmLabel="Delete"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          setDeleting(true);
          try { await onDeleteProduct(deleteTarget.id); setDeleteTarget(null); } finally { setDeleting(false); }
        }}
      />
    </div>
  );
}
