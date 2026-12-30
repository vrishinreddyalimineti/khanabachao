import React, { useEffect, useState } from 'react';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import {
  Package, TrendingDown, AlertTriangle, Plus, ShoppingCart,
  Mic, Sparkles, ArrowRight, HeartHandshake, Wallet, Barcode, UserX,
} from 'lucide-react';
import { api } from '../lib/api';
import { KpiCard, RiskBadge, ExpiryPill, EmptyState, formatCurrency } from '../components/ui';

export default function DashboardPage({ data, onAddFirstProduct, onOpenSmartScan, onNavigate, onViewBatch, onOpenVoice }) {
  const [actions, setActions] = useState([]);
  const [budget, setBudget] = useState(null);

  useEffect(() => {
    api.getTodayActions().then((r) => setActions(r.actions || [])).catch(() => {});
    api.getBudget().then(setBudget).catch(() => {});
  }, [data]);

  if (!data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-[#242424]" />)}
      </div>
    );
  }

  const { kpis, risk_distribution, forecast_14d, sales_trend, high_risk_products } = data;

  return (
    <div className="space-y-6">
      {/* Quick Action Bar */}
      <div className="flex flex-wrap gap-2.5">
        <button onClick={onOpenSmartScan || (() => onNavigate('barcode'))} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
          <Barcode className="h-3.5 w-3.5" /> Smart Scan
        </button>
        <button onClick={onAddFirstProduct} className="kb-btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-xs border-[#D6B77B]/40 text-[#D6B77B]">
          <Plus className="h-3.5 w-3.5" /> Add Product / Stock
        </button>
        <button onClick={() => onNavigate('requests')} className="kb-btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-xs">
          <UserX className="h-3.5 w-3.5 text-[#FBBF24]" /> Log Missed Demand
        </button>
        <button onClick={() => onNavigate('sales')} className="kb-btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-xs">
          <ShoppingCart className="h-3.5 w-3.5 text-[#D6B77B]" /> Record Sale
        </button>
        <button onClick={onOpenVoice} className="kb-btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-xs">
          <Mic className="h-3.5 w-3.5 text-[#D6B77B]" /> Voice Entry
        </button>
        <button onClick={() => onNavigate('planner')} className="kb-btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-xs">
          <Wallet className="h-3.5 w-3.5 text-[#D6B77B]" /> Budget Planning
        </button>
      </div>

      {data.is_empty || kpis.total_products === 0 ? (
        <EmptyState
          icon={Package}
          title="No products yet"
          description="Your store starts completely clean with zero sample data. Add your first real product batch to unlock demand forecasts, budget allocation, and rescue plans."
          action={
            <button onClick={onAddFirstProduct} className="kb-btn-gold inline-flex items-center gap-2 px-6 py-3 text-sm">
              <Plus className="h-4 w-4" /> Add your first product
            </button>
          }
        />
      ) : null}

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Inventory Value" value={formatCurrency(kpis.total_stock_value)} subtext={`${kpis.total_stock_units} units · ${kpis.active_batches} active`} icon={Package} tone="gold" trend={`Sales logged: ${formatCurrency(kpis.total_sales_revenue)}`} />
        <KpiCard
          label="Est. Unsold Waste"
          value={kpis.has_forecast_data ? `${kpis.predicted_waste_units} units` : 'Not enough data'}
          subtext={kpis.has_forecast_data ? formatCurrency(kpis.predicted_waste_value) : `${kpis.insufficient_data_count} need sales history`}
          icon={TrendingDown}
          tone={kpis.has_forecast_data ? 'red' : 'slate'}
        />
        <KpiCard label="Budget Remaining" value={formatCurrency(budget?.remaining_amount ?? 0)} subtext={`Allocated: ${formatCurrency(budget?.allocated_amount ?? 0)}`} icon={Wallet} tone="gold" trend={`Reserved POs: ${formatCurrency(budget?.committed_amount ?? 0)}`} />
        <KpiCard label="Deals & Donations" value={`${kpis.discounted_count} / ${kpis.meals_donated} meals`} subtext={`${kpis.high_risk_count} high-risk · ${kpis.expired_count} expired`} icon={HeartHandshake} tone="emerald" />
      </div>

      {/* Today's Action Plan (Real DB Only) */}
      {actions.length > 0 && (
        <div className="kb-card p-5">
          <h3 className="text-sm font-bold text-[#D6B77B] uppercase tracking-wider mb-3">Today&apos;s Action Plan</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {actions.map((a, i) => (
              <button
                key={i}
                onClick={() => onNavigate(a.target)}
                className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#191919] p-3.5 text-left transition hover:border-[#D6B77B]/40"
              >
                <div>
                  <p className="text-xs font-bold text-[#F5F1E8]">{a.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#A5A5A5]">{a.detail}</p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#D6B77B]" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="kb-card p-5 lg:col-span-8">
          <h3 className="text-base font-bold text-[#F5F1E8]">14-Day Sales &amp; Unsold Forecast</h3>
          <p className="mb-3 text-xs text-[#A5A5A5]">Real recorded sales history only</p>
          {forecast_14d.length === 0 ? (
            <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#191919] text-xs text-[#A5A5A5]">
              Not enough sales data yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={forecast_14d}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#333333" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#191919', border: '1px solid #333', borderRadius: 10, color: '#F5F1E8', fontSize: 12 }} />
                  <Area type="monotone" dataKey="projected_sales_units" name="Projected Sales" stroke="#D6B77B" fill="#D6B77B26" strokeWidth={2} />
                  <Area type="monotone" dataKey="predicted_waste_units" name="Est. Unsold" stroke="#F87171" fill="#F8717126" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="kb-card p-5 lg:col-span-4">
          <h3 className="text-base font-bold text-[#F5F1E8]">Batch Risk Status</h3>
          {risk_distribution.length === 0 ? (
            <div className="flex h-60 items-center justify-center text-xs text-[#A5A5A5]">No batches yet.</div>
          ) : (
            <>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={risk_distribution} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={44} outerRadius={68} paddingAngle={3}>
                      {risk_distribution.map((e) => <Cell key={e.name} fill={e.color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: '#191919', border: '1px solid #333', borderRadius: 10, fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {risk_distribution.map((item) => (
                  <div key={item.name} className="flex justify-between rounded-lg bg-[#191919] px-2.5 py-1.5 text-xs">
                    <span className="text-[#A5A5A5]">{item.name}</span>
                    <span className="font-mono font-bold text-[#F5F1E8]">{item.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Recorded Sales & Watchlist */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="kb-card p-5 lg:col-span-5">
          <h3 className="text-base font-bold text-[#F5F1E8]">Recorded Sales (₹)</h3>
          <div className="mt-3 h-52">
            {sales_trend.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#191919] text-xs text-[#A5A5A5]">No sales recorded yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sales_trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#333333" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#A5A5A5' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => formatCurrency(v)} contentStyle={{ backgroundColor: '#191919', border: '1px solid #333', borderRadius: 10, fontSize: 12 }} />
                  <Bar dataKey="revenue" fill="#D6B77B" radius={[6, 6, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="kb-card overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
            <h3 className="text-sm font-bold text-[#F5F1E8]">Priority Watchlist</h3>
            <button onClick={() => onNavigate('inventory')} className="text-xs font-semibold text-[#D6B77B] hover:underline">Manage Inventory →</button>
          </div>
          {high_risk_products.length === 0 ? (
            <p className="py-12 text-center text-xs text-[#A5A5A5]">No active batches yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {high_risk_products.slice(0, 5).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#F5F1E8]">{p.name}</p>
                    <p className="font-mono text-[10px] text-[#A5A5A5]">{p.stock_qty} {p.unit} · {p.batch_number}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ExpiryPill days={p.days_to_expiry} hours={p.hours_to_cutoff} isExpired={p.is_expired} />
                    <RiskBadge level={p.risk_level} score={p.risk_score} />
                    <button onClick={() => onViewBatch(p.id)} className="text-[#D6B77B] hover:underline">View</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
