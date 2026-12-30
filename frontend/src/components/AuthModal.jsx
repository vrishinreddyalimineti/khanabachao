import React, { useState } from 'react';
import { Lock, Mail, User, Store, MapPin } from 'lucide-react';
import { Modal } from './ui';
import KhanaBachaoLogo from './KhanaBachaoLogo';
import { api, setStoredAuth } from '../lib/api';

export default function AuthModal({ open, onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeType, setStoreType] = useState('Kirana / Grocery');
  const [city, setCity] = useState('');
  const [defaultBudget, setDefaultBudget] = useState('2000');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res =
        mode === 'login'
          ? await api.login(cleanEmail, password)
          : await api.register({
              email: cleanEmail,
              password,
              full_name: fullName.trim(),
              store_name: storeName.trim(),
              store_type: storeType,
              city: city.trim(),
              default_budget: Number(defaultBudget || 2000),
            });
      setStoredAuth(res.access_token, res.user);
      onAuthenticated?.(res.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'login' ? 'Sign in to KhanaBachao' : 'Register Your Store'}
      subtitle="Every store has isolated inventory, sales history, budgets, and rescue plans."
    >
      <div className="mb-4 flex justify-center">
        <KhanaBachaoLogo size={44} subtitle="Smarter Stock. Less Waste. Better Business." />
      </div>

      <div className="mb-5 flex gap-1 rounded-xl bg-[#101010] p-1 border border-white/[0.06]">
        <button
          onClick={() => { setMode('login'); setError(''); }}
          className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'login' ? 'bg-[#D6B77B] text-[#101010]' : 'text-[#A5A5A5] hover:text-[#F5F1E8]'}`}
        >
          Sign In
        </button>
        <button
          onClick={() => { setMode('register'); setError(''); }}
          className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'register' ? 'bg-[#D6B77B] text-[#101010]' : 'text-[#A5A5A5] hover:text-[#F5F1E8]'}`}
        >
          Create Store Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {mode === 'register' && (
          <>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Owner Full Name</label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" className="kb-input pl-9" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Store Name</label>
                <div className="relative">
                  <Store className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
                  <input required value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g., Ratnadeep Fresh" className="kb-input pl-9" />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">City</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
                  <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Hyderabad" className="kb-input pl-9" />
                </div>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Store Type</label>
                <select value={storeType} onChange={(e) => setStoreType(e.target.value)} className="kb-input">
                  <option>Kirana / Grocery</option>
                  <option>Supermarket</option>
                  <option>Mini-Mart</option>
                  <option>Dairy &amp; Bakery</option>
                  <option>Organic Store</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Default Budget (₹)</label>
                <input type="number" min="0" value={defaultBudget} onChange={(e) => setDefaultBudget(e.target.value)} className="kb-input font-mono" />
              </div>
            </div>
          </>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Email</label>
          <div className="relative">
            <Mail className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@store.com" className="kb-input pl-9" />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Password</label>
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 h-4 w-4 text-[#A5A5A5]" />
            <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min. 6 characters" className="kb-input pl-9" />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
            {error}
          </div>
        )}

        <button type="submit" disabled={loading} className="kb-btn-gold w-full py-2.5 text-sm">
          {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Store & Start Clean'}
        </button>
      </form>
    </Modal>
  );
}
