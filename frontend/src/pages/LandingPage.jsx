import React from 'react';
import {
  ArrowRight,
  Wallet,
  Mic,
  TrendingDown,
  UserX,
  Upload,
  ShieldCheck,
  Languages,
  Truck,
  Sparkles,
} from 'lucide-react';
import KhanaBachaoLogo from '../components/KhanaBachaoLogo';

const FEATURES = [
  { icon: Wallet, title: 'Smart Purchase Planner', desc: 'Enter ₹500, ₹1,000, ₹2,000 or any budget and get prioritized Purchase Now, Later & Avoid lists.' },
  { icon: UserX, title: 'Invisible Demand Tracking', desc: 'Capture customer requests that went unfulfilled so stockouts never hide real demand.' },
  { icon: TrendingDown, title: 'Explainable Waste & Expiry', desc: 'Real sales-history forecasting with FEFO tracking, rescue deals, and safe donation workflows.' },
  { icon: Mic, title: 'Multilingual Voice Entry', desc: 'Speak in English, Hindi (हिन्दी), or Telugu (తెలుగు) with editable confirmation preview.' },
  { icon: Upload, title: 'CSV Dataset Import', desc: 'Flexible column mapping, duplicate protection, and downloadable templates for testing.' },
  { icon: Truck, title: 'Purchase Orders & Suppliers', desc: 'PO approval reserves budget; stock increases only when physical goods are received.' },
  { icon: Languages, title: 'Full EN / HI / TE Interface', desc: 'Built specifically for kirana shops, mini-marts, and supermarkets across India.' },
  { icon: ShieldCheck, title: 'Isolated Multi-Store Data', desc: 'Every store starts clean with zero fake data and strict tenant isolation.' },
];

export default function LandingPage({ onLaunch, onOpenAuth }) {
  return (
    <div className="min-h-screen bg-[#101010] text-[#F5F1E8]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#101010]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3.5 sm:px-8">
          <KhanaBachaoLogo size={38} subtitle="Smarter Stock. Less Waste." />
          <div className="flex items-center gap-2.5">
            <button onClick={onOpenAuth} className="kb-btn-ghost px-4 py-2 text-xs">Sign In</button>
            <button onClick={() => onLaunch('dashboard')} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
              Open App <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:py-24">
        <div className="lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D6B77B]/35 bg-[#D6B77B]/10 px-3.5 py-1 text-xs font-semibold text-[#D6B77B]">
            <Sparkles className="h-3.5 w-3.5" />
            Built for Indian Kirana Shops &amp; Supermarkets
          </div>
          <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight text-[#F5F1E8] sm:text-5xl lg:text-[54px]">
            Smarter Stock. <span className="text-[#D6B77B]">Less Waste.</span> Better Business.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#A5A5A5]">
            KhanaBachao helps grocery owners track real inventory, capture missed customer demand,
            prevent food expiry, allocate tight purchasing budgets, and record stock using
            English, Hindi, or Telugu voice commands.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={onOpenAuth} className="kb-btn-gold inline-flex items-center gap-2 px-6 py-3.5 text-sm">
              Register Your Store <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={() => onLaunch('dashboard')} className="kb-btn-ghost px-6 py-3.5 text-sm">
              Sign In to Dashboard
            </button>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-[#D6B77B]/25 bg-[#191919] p-6 shadow-obsidian space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <span className="text-xs font-bold text-[#D6B77B]">SMART BUDGET PREVIEW</span>
              <span className="rounded-full bg-[#242424] px-2.5 py-0.5 font-mono text-[11px] text-[#F5F1E8]">₹2,000 Budget</span>
            </div>
            <p className="text-xs leading-relaxed text-[#A5A5A5]">
              &ldquo;With your ₹2,000 budget, prioritize milk, bread and eggs. Rice already has enough stock for 10 days and can be purchased later.&rdquo;
            </p>
            <div className="grid grid-cols-3 gap-2.5 text-center font-mono">
              <div className="rounded-xl bg-[#242424] p-3">
                <p className="text-base font-bold text-[#4ADE80]">₹0</p>
                <p className="mt-0.5 font-sans text-[10px] text-[#A5A5A5]">Fake Data</p>
              </div>
              <div className="rounded-xl bg-[#242424] p-3">
                <p className="text-base font-bold text-[#D6B77B]">3</p>
                <p className="mt-0.5 font-sans text-[10px] text-[#A5A5A5]">Languages</p>
              </div>
              <div className="rounded-xl bg-[#242424] p-3">
                <p className="text-base font-bold text-[#F5F1E8]">22</p>
                <p className="mt-0.5 font-sans text-[10px] text-[#A5A5A5]">SQL Tables</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-20 sm:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="kb-card p-5 transition hover:border-[#D6B77B]/35">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D6B77B]/12 text-[#D6B77B]">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-[#F5F1E8]">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A5A5A5]">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-white/[0.07] bg-[#191919]">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-[#A5A5A5] sm:flex-row sm:px-8">
          <KhanaBachaoLogo size={28} subtitle="" />
          <span>Smarter Stock. Less Waste. Better Business. · Built for Indian Retail</span>
        </div>
      </footer>
    </div>
  );
}
