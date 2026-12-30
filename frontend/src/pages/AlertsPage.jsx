import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell, CheckCheck, AlertOctagon, AlertTriangle, Info, CheckCircle2,
  Zap, Tag, Mail, Smartphone, Send, Settings, RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api';

function StatusBadge({ status }) {
  if (status === 'sent') {
    return <span className="rounded-full bg-[#4ADE80]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#4ADE80] ring-1 ring-[#4ADE80]/40">Sent</span>;
  }
  if (status === 'failed') {
    return <span className="rounded-full bg-[#F87171]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#F87171] ring-1 ring-[#F87171]/40">Failed</span>;
  }
  return <span className="rounded-full bg-[#FBBF24]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#FBBF24] ring-1 ring-[#FBBF24]/40">Not configured</span>;
}

export default function AlertsPage({
  alerts,
  onMarkRead,
  onMarkAllRead,
  onRunSweep,
  onApplyDiscount,
  onOpenSettings,
  onRefresh,
  onToast,
  busy,
}) {
  const [filter, setFilter] = useState('all');
  const [alertMeta, setAlertMeta] = useState(null);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);

  const loadMeta = useCallback(() => {
    api.getAlertSettings().then(setAlertMeta).catch(() => {});
  }, []);

  useEffect(() => { loadMeta(); }, [loadMeta, alerts.length]);

  const handleCheckAndNotify = async () => {
    setChecking(true);
    try {
      const res = await api.checkAndNotifyAlerts();
      await onRefresh?.();
      loadMeta();
      const sent = (res.deliveries || []).filter((d) => d.status === 'sent').length;
      const skipped = (res.deliveries || []).filter((d) => d.status !== 'sent').length;
      if (res.flagged_count === 0) {
        onToast?.({ type: 'success', title: 'All stock healthy', message: res.message });
      } else {
        onToast?.({
          type: sent > 0 ? 'success' : 'info',
          title: `Found ${res.flagged_count} expiry/stock alert(s)`,
          message: sent > 0 ? `Sent ${sent} email/SMS alert(s).` : skipped > 0 ? 'Logged in Delivery History (configure SMTP/Twilio for live send).' : 'Add email/mobile in Store Settings to deliver.',
        });
      }
    } catch (err) {
      onToast?.({ type: 'error', title: err.message });
    } finally {
      setChecking(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await api.testAlertDelivery();
      loadMeta();
      if (!res.deliveries?.length) {
        onToast?.({ type: 'info', title: 'No recipient set', message: res.message || 'Add email/mobile in Store Settings first.' });
      } else {
        const summary = res.deliveries.map((d) => `${d.channel.toUpperCase()}: ${d.status}`).join(' · ');
        onToast?.({ type: res.deliveries.some((d) => d.status === 'sent') ? 'success' : 'info', title: 'Test Delivery Result', message: summary });
      }
    } catch (err) {
      onToast?.({ type: 'error', title: err.message });
    } finally {
      setTesting(false);
    }
  };

  const filtered = alerts.filter((a) => {
    if (filter === 'unread') return !a.is_read;
    if (filter === 'critical') return a.severity === 'critical';
    if (filter === 'discount') return a.alert_type === 'expiry_7d_discount' || a.alert_type === 'scanner_detection';
    if (filter === 'stock') return a.alert_type === 'low_stock' || a.alert_type === 'expiry_stock_digest';
    return true;
  });

  const sevIcon = {
    critical: <AlertOctagon className="h-5 w-5 text-[#F87171] shrink-0" />,
    warning: <AlertTriangle className="h-5 w-5 text-[#FBBF24] shrink-0" />,
    success: <CheckCircle2 className="h-5 w-5 text-[#4ADE80] shrink-0" />,
    info: <Info className="h-5 w-5 text-[#D6B77B] shrink-0" />,
  };

  const store = alertMeta?.store;
  const providers = alertMeta?.providers;
  const deliveries = alertMeta?.deliveries || [];

  return (
    <div className="space-y-5">
      {/* Email & Mobile Alert Channel Card */}
      <div className="kb-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#F5F1E8]">Email &amp; Mobile Expiry / Stock Alerts</h3>
            <p className="text-xs text-[#A5A5A5]">
              Automatically notifies when stock hits threshold ({store?.alert_low_stock_threshold ?? 5} units) or expiry is within {store?.alert_expiry_days ?? 7} days.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenSettings && (
              <button onClick={onOpenSettings} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
                <Settings className="h-3.5 w-3.5 text-[#D6B77B]" /> Alert Settings
              </button>
            )}
            <button onClick={handleTest} disabled={testing} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
              <Send className="h-3.5 w-3.5 text-[#D6B77B]" /> {testing ? 'Sending…' : 'Send Test'}
            </button>
            <button onClick={handleCheckAndNotify} disabled={checking} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} /> Check &amp; Send Alerts
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#191919] p-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Mail className="h-4 w-4 shrink-0 text-[#D6B77B]" />
              <div className="truncate">
                <p className="font-semibold text-[#F5F1E8] truncate">{store?.alert_email || 'No alert email set'}</p>
                <p className="text-[11px] text-[#A5A5A5] truncate">{providers?.email_provider || 'Checking SMTP…'}</p>
              </div>
            </div>
            <StatusBadge status={providers?.email_configured ? 'sent' : 'skipped_unconfigured'} />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#191919] p-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Smartphone className="h-4 w-4 shrink-0 text-[#D6B77B]" />
              <div className="truncate">
                <p className="font-semibold text-[#F5F1E8] truncate">{store?.alert_phone || 'No mobile number set'}</p>
                <p className="text-[11px] text-[#A5A5A5] truncate">{providers?.sms_provider || 'Checking Twilio…'}</p>
              </div>
            </div>
            <StatusBadge status={providers?.sms_configured ? 'sent' : 'skipped_unconfigured'} />
          </div>
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="kb-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['all', `All (${alerts.length})`],
            ['unread', `Unread (${alerts.filter((a) => !a.is_read).length})`],
            ['critical', 'Critical / Expired'],
            ['stock', 'Low Stock & Digests'],
            ['discount', '7-Day & Scanner'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === id ? 'bg-[#D6B77B] text-[#101010]' : 'bg-[#191919] text-[#A5A5A5] hover:text-[#F5F1E8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button onClick={onMarkAllRead} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
            <CheckCheck className="h-4 w-4 text-[#D6B77B]" /> Mark All Read
          </button>
          <button onClick={onRunSweep} disabled={busy} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
            <Zap className="h-4 w-4" /> Run 7-Day Auto-50% Sweep
          </button>
        </div>
      </div>

      {/* Alerts List */}
      <div className="space-y-3">
        {filtered.map((a) => (
          <div
            key={a.id}
            className={`kb-card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-start ${!a.is_read ? 'border-[#D6B77B]/35' : 'opacity-75'}`}
          >
            <div className="flex items-start gap-3">
              {sevIcon[a.severity] || sevIcon.info}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-bold text-[#F5F1E8]">{a.title}</h4>
                  {!a.is_read && <span className="rounded-full bg-[#F87171]/20 px-2 py-0.5 text-[10px] font-bold text-[#F87171]">NEW</span>}
                </div>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#A5A5A5]">{a.message}</p>
                {a.recommended_action && (
                  <p className="mt-1.5 text-[11px] font-semibold text-[#D6B77B]">Recommended: {a.recommended_action}</p>
                )}
                <p className="mt-1 font-mono text-[10px] text-[#707070]">{new Date(a.created_at).toLocaleString()}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {a.product_id && a.alert_type === 'high_waste_risk' && (
                <button onClick={() => onApplyDiscount(a.product_id, 50)} className="kb-btn-gold inline-flex items-center gap-1 px-3 py-1.5 text-xs">
                  <Tag className="h-3 w-3" /> Apply 50% Off
                </button>
              )}
              {!a.is_read && (
                <button onClick={() => onMarkRead(a.id)} className="kb-btn-ghost px-3 py-1.5 text-xs">Dismiss</button>
              )}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#191919] py-12 text-center text-sm text-[#A5A5A5]">
            <Bell className="mx-auto mb-2 h-8 w-8 text-[#707070]" />
            All clear — no alerts match this filter.
          </div>
        )}
      </div>

      {/* Email & SMS Delivery Log */}
      {deliveries.length > 0 && (
        <div className="kb-card p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#D6B77B]">Recent Email &amp; SMS Delivery Log</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {deliveries.map((d) => (
              <div key={d.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-[#191919] p-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[#F5F1E8]">
                    [{d.channel.toUpperCase()}] {d.recipient} — {d.subject}
                  </p>
                  {d.error && <p className="mt-0.5 text-[11px] text-[#FBBF24]">{d.error}</p>}
                  <p className="mt-0.5 font-mono text-[10px] text-[#707070]">{new Date(d.created_at).toLocaleString()}</p>
                </div>
                <StatusBadge status={d.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
