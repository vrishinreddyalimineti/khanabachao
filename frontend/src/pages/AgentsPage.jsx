import React, { useEffect, useState } from 'react';
import {
  Bot,
  Sparkles,
  Zap,
  Globe2,
  TrendingUp,
  Copy,
  Check,
  HeartHandshake,
  Activity,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency } from '../components/ui';

export default function AgentsPage({ onDataChanged, onToast }) {
  const [overview, setOverview] = useState(null);
  const [campaign, setCampaign] = useState(null);
  const [campaignTab, setCampaignTab] = useState('in_store_poster');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState('');

  const load = async () => {
    const res = await api.getAgentsOverview();
    setOverview(res);
  };

  useEffect(() => {
    load();
  }, []);

  const runPredictive = async () => {
    setBusy('predictive');
    try {
      const res = await api.runPredictiveAgent();
      await load();
      onToast?.({
        type: 'info',
        title: 'Predictive Agent Refreshed',
        message: `${res.predicted_waste_units} units (${formatCurrency(res.predicted_waste_value)}) flagged across ${res.analyzed_count} batches.`,
      });
    } finally {
      setBusy('');
    }
  };

  const runGenerative = async () => {
    setBusy('generative');
    try {
      const res = await api.generateCampaign('all');
      setCampaign(res);
      await load();
      onToast?.({
        type: 'success',
        title: 'Clearance Campaigns Drafted',
        message: `Generated poster, SMS, social & donation copy for ${res.featured_count} expiring items.`,
      });
    } finally {
      setBusy('');
    }
  };

  const runAutonomous = async () => {
    setBusy('autonomous');
    try {
      const res = await api.runAutonomousAgent();
      await load();
      await onDataChanged?.();
      onToast?.({
        type: 'warning',
        title: 'Autonomous 7-Day Sweep Complete',
        message: `Applied 50% off to ${res.newly_discounted_count} new batch(es); ${res.already_discounted_count} already protected.`,
      });
    } finally {
      setBusy('');
    }
  };

  const handleDonate = async (id, name) => {
    await api.donateProduct(id);
    await load();
    await onDataChanged?.();
    onToast?.({ type: 'success', title: 'Donation Dispatched', message: `${name} matched with FreshBridge Food Bank.` });
  };

  const copyText = (text) => {
    navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!overview) {
    return <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70" />;
  }

  const icons = {
    'Predictive Agent': TrendingUp,
    'Generative Agent': Sparkles,
    'Autonomous Agent': Zap,
    'Ecosystem Agent': Globe2,
  };
  const colors = {
    'Predictive Agent': 'from-emerald-600 to-teal-700',
    'Generative Agent': 'from-sky-600 to-indigo-700',
    'Autonomous Agent': 'from-amber-500 to-orange-600',
    'Ecosystem Agent': 'from-teal-600 to-emerald-800',
  };

  return (
    <div className="space-y-6">
      {/* Agent Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {overview.agents.map((a) => {
          const Icon = icons[a.name] || Bot;
          return (
            <div key={a.name} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <div>
                <div className="flex items-start justify-between">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${colors[a.name]} text-white shadow-sm`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    {a.status}
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-slate-900">{a.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{a.role}</p>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-[11px] font-medium text-slate-500">{a.metric_label}</span>
                  <span className="font-mono text-lg font-extrabold text-slate-900">{a.metric_value}</span>
                </div>
                <p className="text-[11px] text-slate-400">{a.secondary_metric}</p>

                {a.name === 'Predictive Agent' && (
                  <button
                    onClick={runPredictive}
                    disabled={busy === 'predictive'}
                    className="mt-3 w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busy === 'predictive' ? 'Forecasting…' : 'Refresh AI Forecast'}
                  </button>
                )}
                {a.name === 'Generative Agent' && (
                  <button
                    onClick={runGenerative}
                    disabled={busy === 'generative'}
                    className="mt-3 w-full rounded-lg bg-sky-600 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                  >
                    {busy === 'generative' ? 'Drafting…' : 'Generate Clearance Copy'}
                  </button>
                )}
                {a.name === 'Autonomous Agent' && (
                  <button
                    onClick={runAutonomous}
                    disabled={busy === 'autonomous'}
                    className="mt-3 w-full rounded-lg bg-amber-600 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {busy === 'autonomous' ? 'Executing…' : 'Run Auto-50% Sweep'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Generative Campaign Studio */}
      {campaign && (
        <div className="rounded-2xl border border-sky-200 bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">FutureGuard Generative Campaign Studio</h3>
              <p className="text-xs text-slate-500">
                Mode: <span className="font-mono">{campaign.mode}</span> · Featuring {campaign.featured_count} expiring items ({formatCurrency(campaign.estimated_savings_offered)} savings)
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                ['in_store_poster', 'In-Store Poster'],
                ['sms_flash_alert', 'SMS Flash Alert'],
                ['social_post', 'Social Post'],
                ['donation_manifest', 'Donation Manifest'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setCampaignTab(id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${campaignTab === id ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
            {campaign.campaigns[campaignTab]}
            <button
              onClick={() => copyText(campaign.campaigns[campaignTab])}
              className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-sans font-semibold text-slate-700 hover:bg-slate-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      {/* Ecosystem Partners & Audit Log */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:col-span-6">
          <div className="flex items-center gap-2">
            <HeartHandshake className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900">Ecosystem Donation Matching</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Local food banks &amp; surplus candidates within 5 days of expiry</p>

          <div className="mt-4 space-y-2.5">
            {overview.food_bank_partners.map((p) => (
              <div key={p.name} className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{p.name}</p>
                  <p className="text-[11px] text-slate-500">{p.pickup_window} · {p.accepts}</p>
                </div>
                <span className="font-mono font-semibold text-emerald-700">{p.distance_km} km</span>
              </div>
            ))}
          </div>

          {overview.donation_candidates.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Ready to Donate</p>
              <div className="space-y-2">
                {overview.donation_candidates.slice(0, 4).map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{item.name}</p>
                      <p className="text-[11px] text-emerald-800">{item.days_to_expiry}d left · ~{item.estimated_meals} meals · {item.co2_at_risk_kg} kg CO₂e</p>
                    </div>
                    <button
                      onClick={() => handleDonate(item.id, item.name)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      Donate
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card lg:col-span-6">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-slate-700" />
            <h3 className="text-base font-bold text-slate-900">Autonomous Agent Audit Log</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Explainable record of every FutureGuard AI decision</p>
          <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
            {overview.audit_log.map((log) => (
              <div key={log.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-800">{log.agent_name}</span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{log.summary}</p>
                {log.impact_value > 0 && (
                  <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-700">
                    Est. Impact: {formatCurrency(log.impact_value)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Reorder Optimization */}
      {overview.reorder_suggestions.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
          <div className="border-b border-slate-100 px-5 py-4">
            <h3 className="text-base font-bold text-slate-900">Supplier Reorder Optimization (Prevent Repeat Overstock)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Product</th>
                  <th className="px-4 py-3">Current Stock</th>
                  <th className="px-4 py-3">Daily Demand</th>
                  <th className="px-4 py-3">Waste Ratio</th>
                  <th className="px-4 py-3">Suggested Next Order</th>
                  <th className="px-5 py-3">Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.reorder_suggestions.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-3 font-semibold text-slate-900">{r.name}</td>
                    <td className="px-4 py-3 font-mono">{r.current_stock}</td>
                    <td className="px-4 py-3 font-mono">{r.daily_demand}/day</td>
                    <td className="px-4 py-3 font-mono font-bold text-amber-700">{r.waste_ratio_pct}%</td>
                    <td className="px-4 py-3 font-mono font-bold text-emerald-700">{r.suggested_next_order} units</td>
                    <td className="px-5 py-3 text-slate-600">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
