import React, { useEffect, useState } from 'react';
import { Sparkles, Download, CheckCircle2, AlertTriangle, Wallet, Ban } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, RiskBadge, KpiCard, EmptyState } from '../components/ui';

const PRESETS = [0, 500, 1000, 2000, 5000, 10000];

export default function SmartPurchasePlannerPage({ onOrderCreated, onToast }) {
  const [budgetStatus, setBudgetStatus] = useState(null);
  const [budgetInput, setBudgetInput] = useState('2000');
  const [periodType, setPeriodType] = useState('weekly');
  const [plan, setPlan] = useState(null);
  const [editedQty, setEditedQty] = useState({});
  const [loading, setLoading] = useState(false);
  const [approving, setApproving] = useState(false);

  const loadBudget = async () => {
    const b = await api.getBudget();
    setBudgetStatus(b);
    setBudgetInput(String(b.remaining_amount > 0 ? b.remaining_amount : b.allocated_amount));
    setPeriodType(b.period_type || 'weekly');
  };

  useEffect(() => {
    loadBudget();
  }, []);

  const generate = async (overrideBudget) => {
    const amt = Number(overrideBudget ?? budgetInput);
    if (Number.isNaN(amt) || amt < 0) {
      onToast?.({ type: 'error', title: 'Invalid budget', message: 'Budget cannot be negative.' });
      return;
    }
    setLoading(true);
    try {
      const res = await api.generatePurchasePlan(amt);
      setPlan(res);
      const map = {};
      res.purchase_now.forEach((i) => { map[i.product_id] = i.allocated_qty; });
      setEditedQty(map);
    } catch (err) {
      onToast?.({ type: 'error', title: 'Plan error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  const saveBudget = async () => {
    const amt = Number(budgetInput);
    if (amt < 0) return;
    const b = await api.setBudget(amt, periodType);
    setBudgetStatus(b);
    onToast?.({ type: 'success', title: 'Budget saved', message: `${periodType} budget set to ${formatCurrency(amt)}` });
  };

  const adjustedItems = (plan?.purchase_now || []).map((i) => {
    const q = Math.max(0, Number(editedQty[i.product_id] ?? i.allocated_qty));
    return { ...i, ordered_qty: q, line_total: Math.round(q * i.unit_cost * 100) / 100 };
  }).filter((i) => i.ordered_qty > 0);

  const adjustedTotal = Math.round(adjustedItems.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
  const budgetCap = Number(plan?.available_budget ?? budgetInput ?? 0);
  const exceedsBudget = adjustedTotal > budgetCap + 0.01;

  const approvePO = async () => {
    if (exceedsBudget || adjustedItems.length === 0) return;
    setApproving(true);
    try {
      await api.createPurchaseOrder({
        supplier_name: adjustedItems[0]?.supplier || 'General Supplier',
        budget_allocated: budgetCap,
        approve_immediately: true,
        notes: `Generated from KhanaBachao Smart Purchase Planner (₹${budgetCap})`,
        items: adjustedItems.map((i) => ({
          product_id: i.product_id,
          product_name: i.product_name,
          batch_number: i.batch_number,
          recommended_qty: i.recommended_qty,
          ordered_qty: i.ordered_qty,
          unit_cost: i.unit_cost,
          reason: i.bucket_reason,
        })),
      });
      await loadBudget();
      onOrderCreated?.();
      onToast?.({
        type: 'success',
        title: 'Purchase Order Approved!',
        message: `Reserved ${formatCurrency(adjustedTotal)}. Stock will increase ONLY when goods are received.`,
      });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Approval failed', message: err.message });
    } finally {
      setApproving(false);
    }
  };

  const exportCsv = () => {
    if (!adjustedItems.length) return;
    const header = 'Product,Current Stock,Daily Demand,Priority,Ordered Qty,Unit Cost (INR),Total (INR),Supplier,Reason\n';
    const body = adjustedItems.map((i) =>
      `"${i.product_name}",${i.current_stock},${i.forecast_daily_demand},${i.priority_score},${i.ordered_qty},${i.unit_cost},${i.line_total},"${i.supplier}","${i.bucket_reason}"`
    ).join('\n');
    const blob = new Blob([header + body], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'khanabachao-purchase-plan.csv';
    a.click();
  };

  return (
    <div className="space-y-6">
      {/* Budget Hero Card */}
      <div className="rounded-2xl border border-[#D6B77B]/30 bg-[#191919] p-6 shadow-obsidian">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#D6B77B]">Hero Feature · Budget Optimization</p>
            <h2 className="mt-1 text-xl font-extrabold text-[#F5F1E8]">Smart Purchase Planner</h2>
            <p className="mt-1 text-xs text-[#A5A5A5]">
              Enter your available purchasing budget. KhanaBachao ranks items using demand, stockout urgency, unmet demand, margin &amp; expiry risk — never exceeding your budget.
            </p>
          </div>
          <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} className="kb-input w-auto text-xs">
            <option value="daily">Daily Budget</option>
            <option value="weekly">Weekly Budget</option>
            <option value="monthly">Monthly Budget</option>
          </select>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {PRESETS.map((amt) => (
            <button
              key={amt}
              onClick={() => { setBudgetInput(String(amt)); generate(amt); }}
              className={`rounded-full px-4 py-1.5 font-mono text-xs font-bold transition ${
                Number(budgetInput) === amt ? 'bg-[#D6B77B] text-[#101010]' : 'border border-white/15 bg-[#242424] text-[#F5F1E8] hover:border-[#D6B77B]/50'
              }`}
            >
              ₹{amt.toLocaleString('en-IN')}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <span className="absolute left-3.5 top-2.5 text-sm font-bold text-[#D6B77B]">₹</span>
            <input
              type="number"
              min="0"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              className="kb-input pl-8 font-mono text-base font-bold"
              placeholder="Custom budget"
            />
          </div>
          <button onClick={() => generate()} disabled={loading} className="kb-btn-gold inline-flex items-center gap-2 px-5 py-2.5 text-xs">
            <Sparkles className="h-4 w-4" /> {loading ? 'Allocating…' : 'Generate Purchase Plan'}
          </button>
          <button onClick={saveBudget} className="kb-btn-ghost px-4 py-2.5 text-xs">Save Default Budget</button>
        </div>
      </div>

      {/* Budget KPIs */}
      {budgetStatus && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Allocated Budget" value={formatCurrency(budgetStatus.allocated_amount)} subtext={`${budgetStatus.period_type} limit`} icon={Wallet} tone="gold" />
          <KpiCard label="Spent (Received POs)" value={formatCurrency(budgetStatus.spent_amount)} subtext="Completed deliveries" icon={CheckCircle2} tone="emerald" />
          <KpiCard label="Committed (Pending POs)" value={formatCurrency(budgetStatus.committed_amount)} subtext="Reserved until received" icon={AlertTriangle} tone="amber" />
          <KpiCard label="Remaining Available" value={formatCurrency(budgetStatus.remaining_amount)} subtext="Safe to allocate" icon={Sparkles} tone="gold" />
        </div>
      )}

      {/* Generated Plan */}
      {!plan ? (
        <EmptyState
          icon={Sparkles}
          title="Enter a budget and generate your plan"
          description="Pick a quick preset (₹500, ₹1,000, ₹2,000, ₹5,000, ₹10,000) or enter a custom amount to see Purchase Now, Purchase Later, and Avoid Purchasing sections."
        />
      ) : (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#D6B77B]/30 bg-[#242424] p-4 text-sm text-[#F5F1E8]">
            <span className="font-bold text-[#D6B77B]">Recommendation:</span> {plan.explanation}
          </div>

          {/* A. Purchase Now */}
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#242424]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-[#4ADE80]">A. Purchase Now ({plan.purchase_now.length})</h3>
                <p className="text-xs text-[#A5A5A5]">Adjust quantities below — totals recalculate immediately.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`font-mono text-sm font-bold ${exceedsBudget ? 'text-[#F87171]' : 'text-[#D6B77B]'}`}>
                  Total: {formatCurrency(adjustedTotal)} / {formatCurrency(budgetCap)}
                </span>
                <button onClick={exportCsv} disabled={!adjustedItems.length} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <button
                  onClick={approvePO}
                  disabled={approving || exceedsBudget || adjustedItems.length === 0}
                  className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-1.5 text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {approving ? 'Approving…' : 'Approve Purchase Order'}
                </button>
              </div>
            </div>

            {exceedsBudget && (
              <div className="bg-[#F87171]/15 px-5 py-2 text-xs font-semibold text-[#F87171]">
                Adjusted total exceeds available budget by {formatCurrency(adjustedTotal - budgetCap)}. Reduce quantities to approve.
              </div>
            )}

            {plan.purchase_now.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#A5A5A5]">No items scheduled to purchase now for this budget.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-xs">
                  <thead className="bg-[#191919] text-[10px] font-semibold uppercase text-[#A5A5A5]">
                    <tr>
                      <th className="px-5 py-3">Product</th>
                      <th className="px-3 py-3">Stock / Demand</th>
                      <th className="px-3 py-3">Days Left</th>
                      <th className="px-3 py-3">Priority</th>
                      <th className="px-3 py-3">Order Qty</th>
                      <th className="px-3 py-3">Unit Cost</th>
                      <th className="px-3 py-3">Total (₹)</th>
                      <th className="px-5 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {plan.purchase_now.map((i) => {
                      const q = Number(editedQty[i.product_id] ?? i.allocated_qty);
                      return (
                        <tr key={i.product_id} className="hover:bg-white/[0.02]">
                          <td className="px-5 py-3">
                            <p className="font-bold text-[#F5F1E8]">{i.product_name}</p>
                            <p className="text-[10px] text-[#A5A5A5]">{i.supplier}</p>
                          </td>
                          <td className="px-3 py-3 font-mono">{i.current_stock} {i.unit} · {i.forecast_daily_demand}/d</td>
                          <td className="px-3 py-3 font-mono">{i.days_remaining !== null ? `${i.days_remaining}d` : '—'}</td>
                          <td className="px-3 py-3"><RiskBadge level={i.priority_category} score={i.priority_score} /></td>
                          <td className="px-3 py-3">
                            <input
                              type="number"
                              min="0"
                              value={q}
                              onChange={(e) => setEditedQty((prev) => ({ ...prev, [i.product_id]: e.target.value }))}
                              className="w-20 rounded-lg border border-white/15 bg-[#191919] px-2 py-1 font-mono text-xs text-[#F5F1E8]"
                            />
                          </td>
                          <td className="px-3 py-3 font-mono">{formatCurrency(i.unit_cost)}</td>
                          <td className="px-3 py-3 font-mono font-bold text-[#D6B77B]">{formatCurrency(q * i.unit_cost)}</td>
                          <td className="px-5 py-3 text-[#A5A5A5] max-w-[220px]">{i.bucket_reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* B. Purchase Later & C. Avoid Purchasing */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="kb-card p-5">
              <h3 className="text-sm font-bold text-[#FBBF24]">B. Purchase Later ({plan.purchase_later.length})</h3>
              <div className="mt-3 space-y-2 max-h-60 overflow-y-auto">
                {plan.purchase_later.length === 0 ? (
                  <p className="text-xs text-[#A5A5A5]">None.</p>
                ) : plan.purchase_later.map((i) => (
                  <div key={i.product_id} className="rounded-xl bg-[#191919] p-3 text-xs">
                    <div className="flex justify-between font-bold text-[#F5F1E8]">
                      <span>{i.product_name}</span>
                      <span className="font-mono text-[#FBBF24]">{i.priority_score}</span>
                    </div>
                    <p className="mt-1 text-[#A5A5A5]">{i.bucket_reason}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="kb-card p-5">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#F87171]">
                <Ban className="h-4 w-4" /> C. Avoid Purchasing ({plan.avoid_purchasing.length})
              </h3>
              <div className="mt-3 space-y-2 max-h-60 overflow-y-auto">
                {plan.avoid_purchasing.length === 0 ? (
                  <p className="text-xs text-[#A5A5A5]">None.</p>
                ) : plan.avoid_purchasing.map((i) => (
                  <div key={i.product_id} className="rounded-xl bg-[#191919] p-3 text-xs">
                    <p className="font-bold text-[#F5F1E8]">{i.product_name}</p>
                    <p className="mt-1 text-[#A5A5A5]">{i.bucket_reason}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
