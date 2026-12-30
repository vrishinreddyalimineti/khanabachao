import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2, X, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

const EXAMPLES = {
  'en-IN': [
    'I have a budget of 2000 rupees. What should I buy?',
    'Sold 5 bread packets',
    'Show products expiring in three days',
    'Customer asked for 10 eggs but only 6 were available',
  ],
  'hi-IN': [
    'दूध के 20 पैकेट जोड़ो',
    'आज की बिक्री दिखाओ',
    '2000 रुपए का बजट है क्या खरीदें',
  ],
  'te-IN': [
    'ఇరవై పాల ప్యాకెట్లు జోడించు',
    'ఈరోజు అమ్మకాలు చూపించు',
    'రెండు వేల రూపాయల బడ్జెట్‌లో ఏమి కొనాలి?',
  ],
};

export default function VoiceAssistant({ open, onClose, onNavigate, onOpenProductForm, onToast }) {
  const [speechLang, setSpeechLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [result, setResult] = useState(null);
  const [speakBack, setSpeakBack] = useState(true);
  const recRef = useRef(null);

  useEffect(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = speechLang;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0].transcript).join('');
      setTranscript(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
  }, [speechLang]);

  const toggle = () => {
    if (!recRef.current) return;
    if (listening) {
      recRef.current.stop();
      setListening(false);
    } else {
      setResult(null);
      setTranscript('');
      try {
        recRef.current.lang = speechLang;
        recRef.current.start();
        setListening(true);
      } catch {
        setListening(false);
      }
    }
  };

  const runCommand = async (textOverride) => {
    const cmd = (textOverride ?? transcript).trim();
    if (!cmd) return;
    try {
      const res = await api.voiceMultilingual(cmd, speechLang);
      setResult(res);
      if (speakBack && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(res.reply);
        u.lang = speechLang;
        window.speechSynthesis.speak(u);
      }
      if (res.navigate_to) onNavigate?.(res.navigate_to);
      onToast?.({ type: 'info', title: 'Voice Assistant', message: res.reply });
    } catch (err) {
      setResult({ reply: err.message });
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#D6B77B]/30 bg-[#1F1F1F] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#191919] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[#D6B77B]" />
            <div>
              <h3 className="text-sm font-bold text-[#F5F1E8]">Multilingual Voice Entry</h3>
              <p className="text-[11px] text-[#A5A5A5]">English · हिन्दी · తెలుగు (Preview before saving)</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setSpeakBack((v) => !v)} className="rounded-lg px-2 py-1 text-[11px] text-[#D6B77B] bg-[#D6B77B]/10">
              <Volume2 className="inline h-3.5 w-3.5 mr-1" />{speakBack ? 'Audio On' : 'Muted'}
            </button>
            <button onClick={onClose} className="text-[#A5A5A5] hover:text-[#F5F1E8]"><X className="h-5 w-5" /></button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex gap-1.5 justify-center">
            {[['en-IN', 'English (IN)'], ['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు']].map(([code, label]) => (
              <button
                key={code}
                onClick={() => setSpeechLang(code)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${speechLang === code ? 'bg-[#D6B77B] text-[#101010]' : 'bg-[#242424] text-[#A5A5A5] hover:text-[#F5F1E8]'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col items-center py-2">
            <button
              onClick={toggle}
              className={`flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition ${
                listening ? 'bg-[#F87171] text-[#101010] animate-pulse' : 'bg-[#D6B77B] text-[#101010] hover:bg-[#E2C896]'
              }`}
            >
              {listening ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
            </button>
            <p className="mt-2 text-xs text-[#A5A5A5]">
              {listening ? 'Listening… tap to stop' : 'Tap mic or type below (never auto-modifies stock)'}
            </p>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); runCommand(); }} className="flex gap-2">
            <input value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder="Type or speak a command…" className="kb-input flex-1" />
            <button type="submit" className="kb-btn-gold inline-flex items-center gap-1.5 px-4 text-xs"><Send className="h-3.5 w-3.5" /> Confirm</button>
          </form>

          {result && (
            <div className="rounded-xl border border-[#D6B77B]/30 bg-[#D6B77B]/10 p-3.5 text-xs text-[#F5F1E8]">
              <p className="font-semibold text-[#D6B77B]">{result.intent || 'Response'}</p>
              <p className="mt-1">{result.reply}</p>
              {result.open_product_form && result.extracted && onOpenProductForm && (
                <button
                  type="button"
                  onClick={() => onOpenProductForm(result.extracted)}
                  className="kb-btn-gold mt-3 px-4 py-1.5 text-xs"
                >
                  Review in Add Product Form
                </button>
              )}
            </div>
          )}

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#A5A5A5]">Try examples</p>
            <div className="flex flex-wrap gap-1.5">
              {(EXAMPLES[speechLang] || EXAMPLES['en-IN']).map((ex) => (
                <button
                  key={ex}
                  onClick={() => { setTranscript(ex); runCommand(ex); }}
                  className="rounded-full border border-white/10 bg-[#242424] px-3 py-1.5 text-[11px] text-[#F5F1E8] hover:border-[#D6B77B]/50"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
