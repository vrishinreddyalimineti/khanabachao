import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Sliders, TrendingDown, Leaf, DollarSign, ShieldCheck, Zap, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import { KpiCard, RiskBadge, formatCurrency } from '../components/ui';

const PRESETS = [
  { label: '7-Day 50% Clearance', demand: 0, discount: 50, shelf: 0, promo: false },
  { label: 'Weekend Promo (+30% Demand)', demand: 30, discount: 35, shelf: 0, promo: true },
  { label: 'Cold-Chain +2 Days', demand: 10, discount: 25, shelf: 2, promo: false },
  { label: 'Slow Week (-30% Demand)', demand: -30, discount: 0, shelf: 0, promo: false },
];

export default function SimulatorPage({ initialDemand = 0, onRunSweep }) {
  const [demand, setDemand] = useState(initialDemand);
  const [discount, setDiscount] = useState(50);
  const [shelfDays, setShelfDays] = useState(0);
  const [promo, setPromo] = useState(false);
  const [sim, setSim] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setDemand(initialDemand);
  }, [initialDemand]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.runWhatIf({
          demand_change_percent: demand,
          discount_percent: discount,
          extra_shelf_days: shelfDays,
          promo_boost: promo,
          apply_discount_only_to_expiring: true,
        });
        setSim(res);
      } finally {
        setLoading(false);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [demand, discount, shelfDays, promo]);

  const chartData = sim
    ? [
        {
          metric: 'Waste Units',
          Baseline: sim.baseline.total_waste_units,
          Simulated: sim.simulated.total_waste_units,
        },
        {
          metric: 'High-Risk Batches',
          Baseline: sim.baseline.high_risk_count,
          Simulated: sim.simulated.high_risk_count,
        },
        {
          metric: 'CO₂ at Risk (kg)',
          Baseline: Math.round(sim.baseline.co2_at_risk_kg),
          Simulated: Math.round(sim.simulated.co2_at_risk_kg),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">What-If Waste Reduction Simulator</h2>
              <p className="text-xs text-slate-500">Adjust demand, discount elasticity, or shelf life to forecast live waste impact</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  setDemand(p.demand);
                  setDiscount(p.discount);
                  setShelfDays(p.shelf);
                  setPromo(p.promo);
                }}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-4">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-slate-600">Demand Change</span>
              <span className={`font-mono ${demand >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {demand > 0 ? `+${demand}%` : `${demand}%`}
              </span>
            </div>
            <input
              type="range"
              min="-60"
              max="100"
              step="5"
              value={demand}
              onChange={(e) => setDemand(Number(e.target.value))}
              className="accent-emerald mt-3 w-full"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
              <span>-60%</span><span>0%</span><span>+100%</span>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-4">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-slate-600">Expiring Discount</span>
              <span className="font-mono text-amber-700">{discount}% OFF</span>
            </div>
            <input
              type="range"
              min="0"
              max="70"
              step="5"
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value))}
              className="accent-amber mt-3 w-full"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
              <span>0%</span><span>50%</span><span>70%</span>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-4">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-slate-600">Cold-Chain Extension</span>
              <span className="font-mono text-sky-700">+{shelfDays} day(s)</span>
            </div>
            <input
              type="range"
              min="0"
              max="5"
              step="1"
              value={shelfDays}
              onChange={(e) => setShelfDays(Number(e.target.value))}
              className="accent-emerald mt-3 w-full"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
              <span>+0d</span><span>+2d</span><span>+5d</span>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl bg-slate-50 p-4">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-slate-700">
              <span>Flash Sale Signage (+22% lift)</span>
              <input
                type="checkbox"
                checked={promo}
                onChange={(e) => setPromo(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
            </label>
            <button
              onClick={onRunSweep}
              className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              <Zap className="h-3.5 w-3.5" /> Apply Real 50% Sweep
            </button>
          </div>
        </div>
      </div>

      {/* KPI Deltas */}
      {sim && !sim.has_data && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-card">
          <p className="text-base font-bold text-slate-800">Not enough sales data</p>
          <p className="mt-1 text-xs text-slate-500">
            Add non-expired products with last-7-days sales history (or record sales) to run What-If waste simulations.
          </p>
        </div>
      )}
      {sim && sim.has_data && (
        <>
          <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-4 transition ${loading ? 'opacity-70' : 'opacity-100'}`}>
            <KpiCard
              label="Waste Reduction"
              value={`${sim.impact.waste_units_reduced >= 0 ? '−' : '+'}${Math.abs(sim.impact.waste_units_reduced)} units`}
              subtext={`${sim.impact.waste_reduction_percent}% change vs baseline (${sim.baseline.total_waste_units} → ${sim.simulated.total_waste_units})`}
              icon={TrendingDown}
              tone={sim.impact.waste_units_reduced >= 0 ? 'emerald' : 'red'}
            />
            <KpiCard
              label="Waste Value Saved"
              value={formatCurrency(sim.impact.waste_value_saved)}
              subtext={`Baseline ${formatCurrency(sim.baseline.total_waste_value)} → Sim ${formatCurrency(sim.simulated.total_waste_value)}`}
              icon={DollarSign}
              tone="emerald"
            />
            <KpiCard
              label="CO₂e Avoided"
              value={`${sim.impact.co2_avoided_kg} kg`}
              subtext="Food waste carbon footprint impact"
              icon={Leaf}
              tone="sky"
            />
            <KpiCard
              label="High-Risk Batches Shifted"
              value={`${sim.baseline.high_risk_count} → ${sim.simulated.high_risk_count}`}
              subtext={`${sim.impact.high_risk_reduced} batch(es) moved out of High Risk`}
              icon={ShieldCheck}
              tone="amber"
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:col-span-5">
              <h3 className="text-base font-bold text-slate-900">Baseline vs Simulated Scenario</h3>
              <p className="mb-4 text-xs text-slate-500">Live elasticity model across non-expired inventory</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Baseline" fill="#94A3B8" radius={[8, 8, 0, 0]} maxBarSize={42} />
                    <Bar dataKey="Simulated" fill="#059669" radius={[8, 8, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card lg:col-span-7">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="text-base font-bold text-slate-900">Product-Level Impact Forecast</h3>
              </div>
              <div className="max-h-80 overflow-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-3 py-2.5">Waste Shift</th>
                      <th className="px-3 py-2.5">Risk Shift</th>
                      <th className="px-4 py-2.5 text-right">Units Saved</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sim.items.slice(0, 12).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="font-mono text-[10px] text-slate-500">{item.days_to_expiry}d left · {item.stock_qty} in stock</div>
                        </td>
                        <td className="px-3 py-3 font-mono font-semibold text-slate-700">
                          {item.baseline_waste_units} <ArrowRight className="inline h-3 w-3 text-slate-400" />{' '}
                          <span className="text-emerald-700">{item.simulated_waste_units}</span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1">
                            <RiskBadge level={item.baseline_risk} />
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <RiskBadge level={item.simulated_risk} />
                          </div>
                        </td>
                        <td className={`px-4 py-3 text-right font-mono font-bold ${item.units_saved > 0 ? 'text-emerald-700' : item.units_saved < 0 ? 'text-red-700' : 'text-slate-400'}`}>
                          {item.units_saved > 0 ? `+${item.units_saved}` : item.units_saved}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
