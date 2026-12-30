import React, { useState } from 'react';
import { MessageSquare, Send, X, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

const PROMPTS = [
  'What should I buy today?',
  'Which products are selling fastest?',
  'What is my remaining purchasing budget?',
  'Which products are likely to expire?',
  'What happens if I reduce my budget to ₹500?',
];

export default function KhanaBachaoAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: "Namaste! I'm KhanaBachao Assistant. Every answer comes directly from your store's real database records.",
    },
  ]);
  const [loading, setLoading] = useState(false);

  const ask = async (textOverride) => {
    const q = (textOverride ?? input).trim();
    if (!q) return;
    setMessages((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);
    try {
      const res = await api.askAssistant(q);
      setMessages((m) => [...m, { role: 'assistant', text: res.answer }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: `Error: ${err.message}` }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 rounded-full border border-[#D6B77B]/40 bg-[#191919] px-4 py-3 text-xs font-bold text-[#D6B77B] shadow-2xl transition hover:bg-[#242424]"
        >
          <Sparkles className="h-4 w-4" />
          KhanaBachao Assistant
        </button>
      )}

      {open && (
        <div className="fixed bottom-5 left-5 z-50 flex h-[460px] w-[360px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-[#D6B77B]/35 bg-[#191919] shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#242424] px-4 py-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#D6B77B]" />
              <span className="text-xs font-bold text-[#F5F1E8]">KhanaBachao Assistant</span>
            </div>
            <button onClick={() => setOpen(false)} className="text-[#A5A5A5] hover:text-[#F5F1E8]">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-xs">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`whitespace-pre-wrap rounded-xl px-3 py-2.5 leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-[#D6B77B] text-[#101010] font-semibold'
                    : 'mr-4 border border-white/[0.07] bg-[#242424] text-[#F5F1E8]'
                }`}
              >
                {m.text}
              </div>
            ))}
            {loading && <div className="text-[#A5A5A5] text-[11px]">Checking your store data…</div>}
          </div>

          <div className="border-t border-white/[0.06] px-3 pt-2 flex flex-wrap gap-1">
            {PROMPTS.slice(0, 3).map((p) => (
              <button key={p} onClick={() => ask(p)} className="rounded-full bg-[#242424] px-2.5 py-1 text-[10px] text-[#D6B77B] hover:bg-[#2C2C2C]">
                {p}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2 p-3">
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about stock, budget, profit…" className="kb-input flex-1 text-xs py-2" />
            <button type="submit" disabled={loading} className="kb-btn-gold px-3 py-2"><Send className="h-3.5 w-3.5" /></button>
          </form>
        </div>
      )}
    </>
  );
}
