import React from 'react';
import { X, AlertTriangle, CheckCircle2, Info, AlertOctagon, Clock, Tag } from 'lucide-react';

export function formatCurrency(value) {
  const num = Number(value || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function RiskBadge({ level, score }) {
  const map = {
    Expired: 'bg-[#F87171]/15 text-[#F87171] ring-[#F87171]/40',
    High: 'bg-[#F87171]/15 text-[#F87171] ring-[#F87171]/35',
    Critical: 'bg-[#F87171]/20 text-[#F87171] ring-[#F87171]/50',
    Medium: 'bg-[#FBBF24]/15 text-[#FBBF24] ring-[#FBBF24]/35',
    Low: 'bg-[#4ADE80]/15 text-[#4ADE80] ring-[#4ADE80]/35',
    'Insufficient Data': 'bg-white/5 text-[#A5A5A5] ring-white/15',
    'No immediate purchase': 'bg-white/5 text-[#A5A5A5] ring-white/15',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${map[level] || map.Low}`}>
      {level}
      {typeof score === 'number' && level !== 'Insufficient Data' && (
        <span className="font-mono text-[10px] opacity-80">{score}</span>
      )}
    </span>
  );
}

export function ExpiryPill({ days, hours, isExpired }) {
  if (isExpired || (typeof hours === 'number' && hours <= 0) || days < 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#F87171]/15 px-2 py-0.5 font-mono text-xs font-semibold text-[#F87171]">
        <AlertOctagon className="h-3 w-3" /> Expired
      </span>
    );
  }
  if (typeof hours === 'number' && hours < 24) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#F87171]/15 px-2 py-0.5 font-mono text-xs font-semibold text-[#F87171]">
        <Clock className="h-3 w-3" /> {Math.max(1, Math.round(hours))}h left
      </span>
    );
  }
  if (days <= 7) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#FBBF24]/15 px-2 py-0.5 font-mono text-xs font-semibold text-[#FBBF24]">
        <Clock className="h-3 w-3" /> {days}d left
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 font-mono text-xs font-medium text-[#A5A5A5]">
      {days}d left
    </span>
  );
}

export function DiscountBadge({ percent }) {
  if (!percent || percent <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#D6B77B] px-2 py-0.5 text-[10px] font-bold text-[#101010]">
      <Tag className="h-2.5 w-2.5" /> {Math.round(percent)}% OFF
    </span>
  );
}

export function KpiCard({ label, value, subtext, icon: Icon, tone = 'gold', trend }) {
  const tones = {
    gold: 'bg-[#D6B77B]/15 text-[#D6B77B] border-[#D6B77B]/30',
    emerald: 'bg-[#4ADE80]/15 text-[#4ADE80] border-[#4ADE80]/30',
    amber: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/30',
    red: 'bg-[#F87171]/15 text-[#F87171] border-[#F87171]/30',
    slate: 'bg-white/5 text-[#A5A5A5] border-white/10',
    sky: 'bg-[#D6B77B]/15 text-[#D6B77B] border-[#D6B77B]/30',
  };
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#242424] p-5 shadow-obsidian transition hover:border-[#D6B77B]/30">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A5A5A5]">{label}</p>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#F5F1E8]">{value}</p>
          {subtext && <p className="mt-1 text-xs text-[#A5A5A5]">{subtext}</p>}
        </div>
        {Icon && (
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${tones[tone] || tones.gold}`}>
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
      {trend && (
        <div className="mt-3 border-t border-white/[0.06] pt-2.5 text-xs text-[#A5A5A5]">{trend}</div>
      )}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, wide = false }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-white/10 bg-[#1F1F1F] shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-white/[0.07] bg-[#1F1F1F]/95 px-6 py-4 backdrop-blur">
          <div>
            <h3 className="text-lg font-bold text-[#F5F1E8]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-[#A5A5A5]">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-[#A5A5A5] hover:bg-white/10 hover:text-[#F5F1E8]">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, message, confirmLabel = 'Confirm Delete', onConfirm, onCancel, danger = true, busy = false }) {
  if (!open) return null;
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <p className="text-sm leading-relaxed text-[#A5A5A5]">{message}</p>
      <div className="mt-6 flex justify-end gap-2.5">
        <button onClick={onCancel} disabled={busy} className="kb-btn-ghost px-4 py-2 text-xs">Cancel</button>
        <button
          onClick={onConfirm}
          disabled={busy}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
            danger ? 'bg-[#F87171] text-[#101010] hover:bg-[#fca5a5]' : 'kb-btn-gold'
          }`}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Toast({ toast, onDismiss }) {
  if (!toast) return null;
  const styles = {
    success: 'border-[#4ADE80]/40 bg-[#191919] text-[#F5F1E8]',
    warning: 'border-[#FBBF24]/40 bg-[#191919] text-[#F5F1E8]',
    error: 'border-[#F87171]/40 bg-[#191919] text-[#F5F1E8]',
    info: 'border-[#D6B77B]/40 bg-[#191919] text-[#F5F1E8]',
  };
  const icons = {
    success: <CheckCircle2 className="h-5 w-5 text-[#4ADE80] shrink-0" />,
    warning: <AlertTriangle className="h-5 w-5 text-[#FBBF24] shrink-0" />,
    error: <AlertOctagon className="h-5 w-5 text-[#F87171] shrink-0" />,
    info: <Info className="h-5 w-5 text-[#D6B77B] shrink-0" />,
  };
  return (
    <div className="fixed bottom-5 right-5 z-[70] max-w-md">
      <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl ${styles[toast.type] || styles.info}`}>
        {icons[toast.type] || icons.info}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#F5F1E8]">{toast.title}</p>
          {toast.message && <p className="mt-0.5 text-xs text-[#A5A5A5]">{toast.message}</p>}
        </div>
        <button onClick={onDismiss} className="rounded p-0.5 text-[#A5A5A5] hover:text-[#F5F1E8]">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6B77B]/30 bg-[#242424] px-6 py-14 text-center">
      {Icon && (
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D6B77B]/10 text-[#D6B77B] ring-1 ring-[#D6B77B]/25">
          <Icon className="h-7 w-7" />
        </div>
      )}
      <h4 className="text-base font-bold text-[#F5F1E8]">{title}</h4>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#A5A5A5]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
