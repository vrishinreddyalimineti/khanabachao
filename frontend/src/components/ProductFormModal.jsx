import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Minus,
  Mic,
  MicOff,
  Barcode,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { Modal, formatCurrency } from './ui';
import { api } from '../lib/api';

const CATEGORIES = [
  'Dairy', 'Bakery', 'Fresh Produce', 'Fruits & Vegetables',
  'Meat & Poultry', 'Beverages', 'Deli & Ready Meals',
  'Packaged Goods', 'Grains & Staples', 'Snacks & Confectionery',
];

const UNITS = ['pieces', 'packets', 'kg', 'g', 'litres', 'ml', 'bottles', 'cartons', 'boxes', 'dozens'];

export default function ProductFormModal({
  open,
  onClose,
  onSave,
  onOpenScanner,
  editingProduct = null,
  prefillData = null,
}) {
  const [entryMode, setEntryMode] = useState('manual'); // manual | voice
  const [showAdvanced, setShowAdvanced] = useState(false);

  // ONLY 5 DEFAULT VISIBLE FIELDS
  const [name, setName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [noExpiry, setNoExpiry] = useState(false);
  const [stockQty, setStockQty] = useState('');
  const [discountPercent, setDiscountPercent] = useState('0');

  // Internal / Optional Advanced Fields
  const [brand, setBrand] = useState('');
  const [packageSize, setPackageSize] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [category, setCategory] = useState('Packaged Goods');
  const [unit, setUnit] = useState('pieces');
  const [batchNumber, setBatchNumber] = useState('');
  const [barcode, setBarcode] = useState('');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [storageLocation, setStorageLocation] = useState('');

  // Autocomplete & Voice states
  const [suggestions, setSuggestions] = useState([]);
  const [showSug, setShowSug] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [listening, setListening] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const [voiceLoading, setVoiceLoading] = useState(false);
  const recRef = useRef(null);

  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const resetForNext = () => {
    setName(''); setSellingPrice(''); setExpiryDate(''); setNoExpiry(false);
    setStockQty(''); setDiscountPercent('0'); setBrand(''); setPackageSize('');
    setImageUrl(''); setBatchNumber(''); setBarcode(''); setPurchaseCost('');
    setMfgDate(''); setStorageLocation(''); setErrors({}); setVoiceText(''); setVoiceFeedback('');
  };

  useEffect(() => {
    if (!open) {
      try { recRef.current?.stop?.(); } catch { /* ignore */ }
      setListening(false);
      return;
    }
    setSavedNotice('');
    setEntryMode('manual');
    setShowAdvanced(false);

    if (editingProduct) {
      setName(editingProduct.name || '');
      setSellingPrice(String(editingProduct.original_price ?? ''));
      const exp = (editingProduct.sale_cutoff_at || editingProduct.expiry_date || '').slice(0, 10);
      if (exp.startsWith('2099')) { setNoExpiry(true); setExpiryDate(''); } else { setNoExpiry(false); setExpiryDate(exp); }
      setStockQty(String(editingProduct.stock_qty ?? ''));
      setDiscountPercent(String(editingProduct.discount_percent ?? 0));
      setBrand(editingProduct.brand || '');
      setPackageSize(editingProduct.package_size || '');
      setImageUrl(editingProduct.image_url || '');
      setCategory(editingProduct.category || 'Packaged Goods');
      setUnit(editingProduct.unit || 'pieces');
      setBatchNumber(editingProduct.batch_number || '');
      setBarcode(editingProduct.barcode || '');
      setPurchaseCost(editingProduct.cost_price ? String(editingProduct.cost_price) : '');
      setMfgDate(editingProduct.manufacturing_date || '');
      setStorageLocation(editingProduct.storage_location || '');
    } else if (prefillData) {
      // Strictly fill permanent fields + OCR verified suggestions; leave unknown qty/price/batch blank!
      setName(prefillData.name || '');
      setSellingPrice(prefillData.suggested_mrp ? String(prefillData.suggested_mrp) : (prefillData.original_price ? String(prefillData.original_price) : ''));
      setExpiryDate(prefillData.expiry_date || '');
      setNoExpiry(false);
      setStockQty(prefillData.stock_qty != null ? String(prefillData.stock_qty) : '');
      setDiscountPercent(prefillData.discount_percent != null ? String(prefillData.discount_percent) : '0');
      setBrand(prefillData.brand || '');
      setPackageSize(prefillData.package_size || '');
      setImageUrl(prefillData.image_url || '');
      setCategory(prefillData.category || 'Packaged Goods');
      setUnit(prefillData.unit || 'pieces');
      setBatchNumber(prefillData.batch_number || '');
      setBarcode(prefillData.barcode || '');
      setPurchaseCost('');
      setMfgDate(prefillData.manufacturing_date || '');
      setStorageLocation('');
    } else {
      resetForNext();
    }
    setErrors({});
  }, [open, editingProduct, prefillData]);

  // Autocomplete suggestions as owner types Product Name
  useEffect(() => {
    if (!open || editingProduct || name.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      api.suggestProducts(name.trim()).then((r) => setSuggestions(r.items || [])).catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [name, open, editingProduct]);

  const applySuggestion = (s) => {
    setName(s.name);
    setCategory(s.category || 'Packaged Goods');
    setBrand(s.brand || '');
    setUnit(s.unit || 'pieces');
    setBarcode(s.barcode || '');
    setPackageSize(s.package_size || '');
    setImageUrl(s.image_url || '');
    // NOTE: NEVER auto-reuse old expiry date for a new batch!
    setShowSug(false);
  };

  // Voice Entry (EN / HI / TE) -> fills EXACT same 5-field form!
  const toggleVoice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setVoiceFeedback('Speech recognition unavailable in this browser. Type your command below instead.');
      return;
    }
    if (listening) {
      recRef.current?.stop?.();
      setListening(false);
      return;
    }
    const rec = new SR();
    rec.lang = voiceLang;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      const txt = Array.from(ev.results).map((r) => r[0].transcript).join('');
      setVoiceText(txt);
    };
    rec.onerror = (ev) => {
      setListening(false);
      setVoiceFeedback(`Microphone error (${ev.error}). You can type your command below.`);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      setVoiceText(''); setVoiceFeedback('');
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const applyVoiceCommand = async (e) => {
    e?.preventDefault?.();
    if (!voiceText.trim()) return;
    setVoiceLoading(true);
    try {
      const res = await api.voiceMultilingual(voiceText.trim(), voiceLang);
      const ex = res.extracted || {};
      if (ex.name) setName(ex.name);
      if (ex.original_price != null) setSellingPrice(String(ex.original_price));
      if (ex.stock_qty != null) setStockQty(String(ex.stock_qty));
      if (ex.unit) setUnit(ex.unit);
      if (ex.expiry_date) { setExpiryDate(ex.expiry_date); setNoExpiry(false); }
      if (ex.discount_percent != null) setDiscountPercent(String(ex.discount_percent));
      setVoiceFeedback(res.reply);
      setEntryMode('manual'); // Show filled 5-field form for editable confirmation!
    } catch (err) {
      setVoiceFeedback(err.message);
    } finally {
      setVoiceLoading(false);
    }
  };

  // Live preview calculations
  const priceNum = Number(sellingPrice) || 0;
  const qtyNum = Number(stockQty) || 0;
  const discNum = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const discountedPrice = Math.round(priceNum * (1 - discNum / 100) * 100) / 100;
  const inventoryValue = Math.round(discountedPrice * qtyNum * 100) / 100;
  const isExpiredInput = !noExpiry && expiryDate && new Date(`${expiryDate}T23:59:59`) < new Date();
  const belowCostWarn = purchaseCost !== '' && Number(purchaseCost) > 0 && discountedPrice < Number(purchaseCost);

  const validate = () => {
    const e = {};
    if (!name.trim()) e.name = 'Product name is required.';
    if (sellingPrice === '' || Number.isNaN(Number(sellingPrice)) || Number(sellingPrice) <= 0) {
      e.sellingPrice = 'Enter a price greater than ₹0.';
    }
    if (!noExpiry && !expiryDate) {
      e.expiryDate = 'Select an expiry date (or check No expiry).';
    }
    if (stockQty === '' || Number.isNaN(Number(stockQty)) || Number(stockQty) < 0) {
      e.stockQty = 'Enter a stock quantity (0 or more).';
    }
    const d = Number(discountPercent || 0);
    if (Number.isNaN(d) || d < 0 || d > 100) {
      e.discountPercent = 'Discount must be between 0% and 100%.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submitForm = async (addAnother = false) => {
    if (!validate()) return;
    setSubmitting(true);
    setSavedNotice('');
    try {
      const cutoff = noExpiry ? '2099-12-31T23:59' : `${expiryDate}T23:59`;
      const autoBatch = batchNumber.trim() || `KB-${(expiryDate || 'NOEXP').replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;
      const payload = {
        name: name.trim(),
        category: category || 'Packaged Goods',
        brand: brand.trim(),
        package_size: packageSize.trim(),
        image_url: imageUrl.trim(),
        batch_number: autoBatch,
        stock_qty: Number(stockQty),
        unit: unit || 'pieces',
        original_price: Number(sellingPrice),
        cost_price: purchaseCost !== '' ? Number(purchaseCost) : undefined,
        discount_percent: Number(discountPercent || 0),
        manufacturing_date: mfgDate || null,
        sale_cutoff_at: cutoff,
        barcode: barcode.trim(),
        storage_location: storageLocation.trim(),
      };
      await onSave(payload);
      if (addAnother) {
        setSavedNotice(`Saved "${payload.name}"! Ready for next product.`);
        resetForNext();
      } else {
        onClose();
      }
    } catch (err) {
      setErrors({ form: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingProduct ? 'Edit Product' : 'Add Product (15-Second Entry)'}
      subtitle="Just 5 simple fields — choose Manual Entry, Smart Scan, or Voice Entry."
    >
      {/* 3 Clear Entry Method Tabs */}
      {!editingProduct && (
        <div className="mb-5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setEntryMode('manual')}
            className={`rounded-xl py-2.5 text-xs font-bold transition ${entryMode === 'manual' ? 'bg-[#D6B77B] text-[#101010]' : 'bg-[#191919] text-[#A5A5A5] border border-white/10 hover:text-[#F5F1E8]'}`}
          >
            Manual Entry
          </button>
          <button
            type="button"
            onClick={() => { onClose(); onOpenScanner?.(); }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D6B77B]/35 bg-[#191919] py-2.5 text-xs font-bold text-[#D6B77B] hover:bg-[#242424]"
          >
            <Barcode className="h-3.5 w-3.5" /> Smart Scan
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('voice')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${entryMode === 'voice' ? 'bg-[#D6B77B] text-[#101010]' : 'bg-[#191919] text-[#A5A5A5] border border-white/10 hover:text-[#F5F1E8]'}`}
          >
            <Mic className="h-3.5 w-3.5" /> Voice Entry
          </button>
        </div>
      )}

      {/* Voice Tab */}
      {entryMode === 'voice' ? (
        <div className="space-y-4 py-2">
          <div className="flex justify-center gap-2">
            {[['en-IN', 'English'], ['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు']].map(([code, lbl]) => (
              <button key={code} type="button" onClick={() => setVoiceLang(code)} className={`rounded-full px-3.5 py-1 text-xs font-bold ${voiceLang === code ? 'bg-[#D6B77B] text-[#101010]' : 'bg-[#242424] text-[#A5A5A5]'}`}>
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={toggleVoice}
              className={`flex h-16 w-16 items-center justify-center rounded-full transition ${listening ? 'bg-[#F87171] text-[#101010] animate-pulse' : 'bg-[#D6B77B] text-[#101010]'}`}
            >
              {listening ? <MicOff className="h-7 w-7" /> : <Mic className="h-7 w-7" />}
            </button>
            <p className="mt-2 text-center text-[11px] text-[#A5A5A5]">
              Say: &ldquo;Add 20 packets of Amul Milk, 30 rupees each, expiry 5th January 2027, discount 10 percent&rdquo;
            </p>
          </div>
          <form onSubmit={applyVoiceCommand} className="flex gap-2">
            <input value={voiceText} onChange={(e) => setVoiceText(e.target.value)} placeholder="Transcript appears here (or type command)…" className="kb-input flex-1 text-xs" />
            <button type="submit" disabled={voiceLoading || !voiceText.trim()} className="kb-btn-gold px-4 text-xs">
              {voiceLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Fill Form'}
            </button>
          </form>
          {voiceFeedback && <p className="rounded-xl bg-[#D6B77B]/10 p-3 text-xs text-[#D6B77B]">{voiceFeedback}</p>}
        </div>
      ) : (
        /* 5-FIELD SIMPLE FORM */
        <form onSubmit={(e) => { e.preventDefault(); submitForm(false); }} noValidate className="space-y-4">
          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-[#4ADE80]/35 bg-[#4ADE80]/10 px-3.5 py-2 text-xs font-semibold text-[#4ADE80]">
              <CheckCircle2 className="h-4 w-4" /> {savedNotice}
            </div>
          )}
          {errors.form && (
            <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3.5 py-2 text-xs text-[#F87171]">
              {errors.form}
            </div>
          )}
          {voiceFeedback && (
            <div className="rounded-xl border border-[#D6B77B]/30 bg-[#D6B77B]/10 px-3.5 py-2 text-xs text-[#D6B77B]">
              <Sparkles className="inline h-3.5 w-3.5 mr-1" /> {voiceFeedback}
            </div>
          )}
          {imageUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-[#D6B77B]/25 bg-[#191919] p-2.5">
              <img src={imageUrl} alt={name} className="h-12 w-12 rounded-lg bg-white object-contain p-1" />
              <div className="text-xs">
                <p className="font-bold text-[#F5F1E8]">{brand || 'Product Detected'}</p>
                <p className="text-[#A5A5A5]">{packageSize || unit} · Confirm price, expiry &amp; quantity below</p>
              </div>
            </div>
          )}

          {/* FIELD 1: Product Name with autocomplete */}
          <div className="relative">
            <label className="mb-1 block text-xs font-bold text-[#F5F1E8]">
              1. Product Name <span className="text-[#F87171]">*</span>
            </label>
            <input
              value={name}
              onFocus={() => setShowSug(true)}
              onBlur={() => setTimeout(() => setShowSug(false), 180)}
              onChange={(e) => { setName(e.target.value); setShowSug(true); }}
              placeholder="e.g., Amul Milk 500ml"
              className="kb-input py-3 text-base"
              autoFocus
            />
            {showSug && suggestions.length > 0 && (
              <div className="absolute z-20 mt-1 max-h-44 w-full overflow-auto rounded-xl border border-white/15 bg-[#191919] shadow-2xl">
                {suggestions.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onMouseDown={() => applySuggestion(s)}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-[#242424]"
                  >
                    <span className="font-semibold text-[#F5F1E8]">{s.name}</span>
                    <span className="text-[10px] text-[#D6B77B]">{s.brand || s.category}</span>
                  </button>
                ))}
              </div>
            )}
            {errors.name && <p className="mt-1 text-xs text-[#F87171]">{errors.name}</p>}
          </div>

          {/* FIELD 2: Cost per Unit (₹) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-[#F5F1E8]">
              2. Cost per Unit (₹) <span className="font-normal text-[#A5A5A5]">(Selling price)</span> <span className="text-[#F87171]">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-3 text-base font-bold text-[#D6B77B]">₹</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="30"
                className="kb-input py-3 pl-9 font-mono text-base font-bold"
              />
            </div>
            {errors.sellingPrice && <p className="mt-1 text-xs text-[#F87171]">{errors.sellingPrice}</p>}
          </div>

          {/* FIELD 3: Expiry Date */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-bold text-[#F5F1E8]">
                3. Expiry Date {!noExpiry && <span className="text-[#F87171]">*</span>}
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[#A5A5A5] cursor-pointer">
                <input type="checkbox" checked={noExpiry} onChange={(e) => { setNoExpiry(e.target.checked); if (e.target.checked) setExpiryDate(''); }} className="accent-[#D6B77B]" />
                No expiry date
              </label>
            </div>
            <input
              type="date"
              disabled={noExpiry}
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="kb-input py-3 font-mono text-sm disabled:opacity-40"
            />
            {errors.expiryDate && <p className="mt-1 text-xs text-[#F87171]">{errors.expiryDate}</p>}
            {isExpiredInput && (
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[#F87171]">
                <AlertTriangle className="h-3.5 w-3.5" /> Expired — will be saved for waste tracking and blocked from selling.
              </p>
            )}
          </div>

          {/* FIELD 4: Available Stock Quantity with Big +/- buttons */}
          <div>
            <label className="mb-1 block text-xs font-bold text-[#F5F1E8]">
              4. Available Stock Quantity <span className="text-[#F87171]">*</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStockQty(String(Math.max(0, (Number(stockQty) || 0) - 1)))}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#191919] text-[#F5F1E8] hover:border-[#D6B77B]"
              >
                <Minus className="h-5 w-5" />
              </button>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                placeholder="20"
                className="kb-input h-12 text-center font-mono text-lg font-bold"
              />
              <button
                type="button"
                onClick={() => setStockQty(String((Number(stockQty) || 0) + 1))}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#D6B77B]/40 bg-[#D6B77B]/15 text-[#D6B77B] hover:bg-[#D6B77B]/25"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
            {errors.stockQty && <p className="mt-1 text-xs text-[#F87171]">{errors.stockQty}</p>}
          </div>

          {/* FIELD 5: Discount Percentage (Optional, defaults to 0%) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-[#F5F1E8]">
              5. Discount Percentage <span className="font-normal text-[#A5A5A5]">(optional, default 0%)</span>
            </label>
            <div className="relative">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                className="kb-input py-3 pr-10 font-mono text-base"
              />
              <span className="absolute right-3.5 top-3 text-base font-bold text-[#A5A5A5]">%</span>
            </div>
            {errors.discountPercent && <p className="mt-1 text-xs text-[#F87171]">{errors.discountPercent}</p>}
          </div>

          {/* Live Calculated Strip */}
          {priceNum > 0 && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#D6B77B]/25 bg-[#191919] px-4 py-3 text-xs">
              <div>
                <p className="text-[#A5A5A5]">Discounted Price</p>
                <p className="font-mono text-base font-extrabold text-[#D6B77B]">{formatCurrency(discountedPrice)}</p>
              </div>
              <div className="text-right">
                <p className="text-[#A5A5A5]">Total Stock Value</p>
                <p className="font-mono text-base font-extrabold text-[#4ADE80]">{formatCurrency(inventoryValue)}</p>
              </div>
              {belowCostWarn && (
                <p className="col-span-2 text-[11px] font-semibold text-[#FBBF24]">
                  Warning: Selling below wholesale purchase cost ({formatCurrency(purchaseCost)}).
                </p>
              )}
            </div>
          )}

          {/* Optional Advanced Details (collapsed by default!) */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl border border-white/[0.08] bg-[#191919] px-4 py-2.5 text-xs font-semibold text-[#A5A5A5] hover:text-[#F5F1E8]"
          >
            <span>Advanced Details (optional — batch, barcode, wholesale cost, unit)</span>
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showAdvanced && (
            <div className="grid gap-3 rounded-xl border border-white/[0.08] bg-[#191919] p-4 sm:grid-cols-2 text-xs">
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Batch Number</label>
                <input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Auto-generated if blank" className="kb-input font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Barcode</label>
                <input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN-13 / UPC-A" className="kb-input font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className="kb-input text-xs">
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Unit</label>
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className="kb-input text-xs">
                  {UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Purchase Cost / Unit (₹, for profit)</label>
                <input type="number" step="0.01" min="0" value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} placeholder="Wholesale cost" className="kb-input font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Brand</label>
                <input value={brand} onChange={(e) => setBrand(e.target.value)} className="kb-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Manufacturing Date</label>
                <input type="date" value={mfgDate} onChange={(e) => setMfgDate(e.target.value)} className="kb-input font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[#A5A5A5]">Shelf / Location</label>
                <input value={storageLocation} onChange={(e) => setStorageLocation(e.target.value)} placeholder="e.g., Dairy Chiller" className="kb-input text-xs" />
              </div>
            </div>
          )}

          {/* Save Buttons */}
          <div className="flex flex-wrap justify-end gap-2.5 border-t border-white/[0.07] pt-4">
            <button type="button" onClick={onClose} className="kb-btn-ghost px-4 py-2.5 text-xs">Cancel</button>
            {!editingProduct && (
              <button type="button" disabled={submitting} onClick={() => submitForm(true)} className="kb-btn-ghost px-4 py-2.5 text-xs text-[#D6B77B]">
                Save &amp; Add Another
              </button>
            )}
            <button type="submit" disabled={submitting} className="kb-btn-gold px-6 py-2.5 text-xs">
              {submitting ? 'Saving…' : 'Save Product'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
