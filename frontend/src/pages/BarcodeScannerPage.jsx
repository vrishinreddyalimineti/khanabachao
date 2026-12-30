import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  Barcode,
  Upload,
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  PackagePlus,
  UserX,
  CheckCircle2,
  Loader2,
  Sparkles,
  AlertCircle,
  Wallet,
  ReceiptText,
  ArrowDownToLine,
  ArrowUpFromLine,
} from 'lucide-react';
import { api } from '../lib/api';
import { ExpiryPill, RiskBadge, formatCurrency } from '../components/ui';

const FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.QR_CODE,
];

const TEST_BARCODES = [
  { code: '5449000000996', label: 'Coca-Cola Original' },
  { code: '8901491101837', label: 'Lays India Magic Masala' },
  { code: '8901058852429', label: 'Maggi 2-Minute Noodles' },
  { code: '8901725121136', label: 'Aashirvaad Atta' },
];

function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 980;
    g.gain.setValueAtTime(0.07, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.13);
    setTimeout(() => ctx.close?.(), 200);
  } catch {
    // ignore
  }
}

export default function BarcodeScannerPage({
  onAddWithPrefill,
  onDataChanged,
  onLogUnmetDemand,
  onNavigate,
  onToast,
}) {
  const [mode, setMode] = useState('input'); // 'input' (Stock Input) | 'output' (Stock Output / Sales)
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [loading, setLoading] = useState(false);

  // Stock Input state
  const [scanResult, setScanResult] = useState(null);
  const [addQty, setAddQty] = useState('1');
  const [stockInLog, setStockInLog] = useState([]);

  // Stock Output (Customer Purchasing / Live Sales Calculation) state
  const [cart, setCart] = useState([]);
  const [checkingOut, setCheckingOut] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);

  const scannerRef = useRef(null);
  const lockRef = useRef(false);
  const fileRef = useRef(null);
  const readerId = 'kb-barcode-reader';

  const stopCamera = async () => {
    try {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      scannerRef.current?.clear?.();
    } catch {
      // ignore
    }
    setCameraOn(false);
  };

  useEffect(() => () => { stopCamera(); }, []);

  const addProductToOutputCart = (batch) => {
    if (batch.is_expired) {
      onToast?.({ type: 'error', title: 'Blocked — Expired Batch', message: `${batch.name} cannot be sold.` });
      return;
    }
    if (Number(batch.stock_qty) <= 0) {
      onToast?.({ type: 'error', title: 'Out of stock', message: `${batch.name} has 0 stock left.` });
      return;
    }
    setLastReceipt(null);
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.product_id === batch.id);
      if (idx >= 0) {
        const cur = prev[idx];
        if (cur.quantity_sold + 1 > Number(batch.stock_qty)) {
          onToast?.({ type: 'warning', title: 'Max stock reached', message: `Only ${batch.stock_qty} ${batch.unit} available.` });
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...cur, quantity_sold: cur.quantity_sold + 1 };
        return next;
      }
      return [
        ...prev,
        {
          product_id: batch.id,
          name: batch.name,
          barcode: batch.barcode,
          batch_number: batch.batch_number,
          unit: batch.unit,
          max_stock: Number(batch.stock_qty),
          original_price: Number(batch.original_price || 0),
          unit_price: Number(batch.current_price || 0),
          cost_price: Number(batch.cost_price || 0),
          discount_percent: Number(batch.discount_percent || 0),
          quantity_sold: 1,
        },
      ];
    });
    beep();
    onToast?.({ type: 'success', title: 'Added to Customer Bill', message: `${batch.name} · ${formatCurrency(batch.current_price)}` });
  };

  const handleLookup = async (rawCode) => {
    const code = String(rawCode ?? barcodeInput).trim();
    if (!code) return;
    setBarcodeInput('');
    setLoading(true);
    try {
      const res = await api.lookupBarcodeSmart(code);
      if (mode === 'output') {
        if (res.source === 'store_inventory' && res.existing_batches?.length > 0) {
          // Pick earliest-expiry non-expired batch with stock (FEFO!)
          const eligible = res.existing_batches.find((b) => !b.is_expired && Number(b.stock_qty) > 0);
          if (eligible) {
            addProductToOutputCart(eligible);
          } else {
            onToast?.({ type: 'error', title: 'Unavailable for sale', message: `${res.autofill.name} is expired or out of stock.` });
            setScanResult(res);
          }
        } else {
          setScanResult(res);
          onToast?.({ type: 'warning', title: 'Not in store inventory', message: 'Add it via Stock Input or log Missed Demand.' });
        }
      } else {
        beep();
        setScanResult(res);
        setAddQty('1');
        if (res.source === 'store_inventory') {
          onToast?.({ type: 'success', title: 'Found in your store', message: 'Add stock to a batch or create a new batch.' });
        } else if (res.source === 'open_food_facts' || res.source === 'store_catalog') {
          onToast?.({ type: 'success', title: 'Product metadata fetched!', message: res.autofill.name });
        } else {
          onToast?.({ type: 'info', title: 'Barcode not found', message: 'Register it manually once — we will remember it.' });
        }
      }
    } catch (err) {
      onToast?.({ type: 'error', title: 'Barcode lookup failed', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    lockRef.current = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera unavailable. Open via HTTPS/localhost, upload a photo, or type barcode below.');
        return;
      }
      await stopCamera();
      scannerRef.current = new Html5Qrcode(readerId, { formatsToSupport: FORMATS, verbose: false });
      setCameraOn(true);
      await scannerRef.current.start(
        { facingMode: 'environment' },
        { fps: 12, qrbox: { width: 260, height: 145 } },
        async (decoded) => {
          if (lockRef.current) return;
          lockRef.current = true;
          if (mode === 'output') {
            // Stay open continuously for rapid customer checkout scanning!
            await handleLookup(decoded);
            setTimeout(() => { lockRef.current = false; }, 1200);
          } else {
            await stopCamera();
            await handleLookup(decoded);
          }
        },
        () => {}
      );
    } catch (err) {
      setCameraOn(false);
      setCameraError(`Camera unavailable (${err?.message || err}). Upload a barcode photo or use manual/USB entry below.`);
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await stopCamera();
    try {
      const tempScanner = new Html5Qrcode('kb-barcode-file-tmp');
      const decoded = await tempScanner.scanFile(file, true);
      await tempScanner.clear();
      await handleLookup(decoded);
    } catch {
      onToast?.({ type: 'error', title: 'Could not read barcode from image', message: 'Try a clearer photo or type digits manually.' });
    }
  };

  const handleStockInExisting = async (batch) => {
    const q = Number(addQty);
    if (Number.isNaN(q) || q <= 0) {
      onToast?.({ type: 'error', title: 'Enter quantity > 0' });
      return;
    }
    try {
      const res = await api.addStock(batch.id, q, 'Barcode Stock Input');
      setStockInLog((prev) => [{
        id: `${batch.id}-${Date.now()}`,
        name: batch.name,
        batch: batch.batch_number,
        qty: q,
        unit: batch.unit,
        newTotal: res.product.stock_qty,
        time: new Date().toLocaleTimeString(),
      }, ...prev]);
      onToast?.({ type: 'success', title: 'Stock Added!', message: `+${q} ${batch.unit} → ${res.product.stock_qty} total for ${batch.name}` });
      await onDataChanged?.();
      await handleLookup(batch.barcode);
    } catch (err) {
      onToast?.({ type: 'error', title: 'Stock Input failed', message: err.message });
    }
  };

  // Live parallel sales calculations for Stock Output cart
  const totalUnits = cart.reduce((s, c) => s + Number(c.quantity_sold || 0), 0);
  const totalAmount = Math.round(cart.reduce((s, c) => s + c.quantity_sold * c.unit_price, 0) * 100) / 100;
  const totalOriginal = Math.round(cart.reduce((s, c) => s + c.quantity_sold * c.original_price, 0) * 100) / 100;
  const totalSavings = Math.round(Math.max(0, totalOriginal - totalAmount) * 100) / 100;
  const estProfit = Math.round(cart.reduce((s, c) => s + c.quantity_sold * (c.unit_price - c.cost_price), 0) * 100) / 100;

  const completeOutputSale = async () => {
    if (!cart.length) return;
    setCheckingOut(true);
    try {
      const res = await api.checkoutSales(cart.map((c) => ({ product_id: c.product_id, quantity_sold: c.quantity_sold })));
      setLastReceipt(res.receipt);
      setCart([]);
      setScanResult(null);
      await onDataChanged?.();
      onToast?.({
        type: 'success',
        title: `Sale Completed — ${formatCurrency(res.receipt.total_revenue)}`,
        message: `${res.receipt.total_units} unit(s) deducted · Profit: ${formatCurrency(res.receipt.estimated_gross_profit)}`,
      });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Checkout failed', message: err.message });
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Bold Mode Switcher: STOCK INPUT vs STOCK OUTPUT */}
      <div className="kb-card p-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid flex-1 grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => { setMode('input'); setScanResult(null); }}
            className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition ${
              mode === 'input'
                ? 'bg-[#4ADE80] text-[#101010] shadow-lg'
                : 'bg-[#191919] text-[#A5A5A5] border border-white/10 hover:text-[#F5F1E8]'
            }`}
          >
            <ArrowDownToLine className="h-4 w-4" /> Stock Input (Add Stock)
          </button>
          <button
            type="button"
            onClick={() => { setMode('output'); setScanResult(null); }}
            className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition ${
              mode === 'output'
                ? 'bg-[#D6B77B] text-[#101010] shadow-lg'
                : 'bg-[#191919] text-[#A5A5A5] border border-white/10 hover:text-[#F5F1E8]'
            }`}
          >
            <ArrowUpFromLine className="h-4 w-4" /> Stock Output (Customer Sale)
          </button>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('planner')}
            className="kb-btn-ghost inline-flex items-center justify-center gap-1.5 px-4 py-3 text-xs text-[#D6B77B] shrink-0"
          >
            <Wallet className="h-4 w-4" /> Budget Planning
          </button>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Camera / Photo / USB Barcode Scanner */}
        <div className="kb-card p-5 space-y-4 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#F5F1E8]">
                <Barcode className={`h-5 w-5 ${mode === 'input' ? 'text-[#4ADE80]' : 'text-[#D6B77B]'}`} />
                {mode === 'input' ? 'Scan to Add Stock (Input)' : 'Scan for Customer Purchase (Output)'}
              </h2>
              <p className="text-xs text-[#A5A5A5]">
                {mode === 'input'
                  ? 'Adds stock to an existing batch or registers a new product.'
                  : 'Stays open continuously — scans add directly to the live sales bill.'}
              </p>
            </div>
            <div className="flex gap-2">
              {cameraOn ? (
                <button onClick={stopCamera} className="inline-flex items-center gap-1.5 rounded-xl bg-[#F87171]/20 px-3.5 py-2 text-xs font-bold text-[#F87171]">
                  <CameraOff className="h-4 w-4" /> Stop
                </button>
              ) : (
                <button onClick={startCamera} className="kb-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
                  <Camera className="h-4 w-4" /> Start Camera
                </button>
              )}
              <button onClick={() => fileRef.current?.click()} className="kb-btn-ghost inline-flex items-center gap-1 px-3 py-2 text-xs">
                <Upload className="h-4 w-4 text-[#D6B77B]" /> Photo
              </button>
              <input ref={fileRef} type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </div>
          </div>

          <div className={`relative overflow-hidden rounded-2xl border bg-[#101010] min-h-[225px] flex items-center justify-center ${mode === 'input' ? 'border-[#4ADE80]/35' : 'border-[#D6B77B]/40'}`}>
            <div id={readerId} className="w-full" />
            <div id="kb-barcode-file-tmp" className="hidden" />
            {cameraOn && (
              <div className={`pointer-events-none absolute left-8 right-8 h-0.5 animate-scanline ${mode === 'input' ? 'bg-[#4ADE80] shadow-[0_0_12px_#4ADE80]' : 'bg-[#D6B77B] shadow-[0_0_12px_#D6B77B]'}`} />
            )}
            {!cameraOn && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <Barcode className={`h-10 w-10 ${mode === 'input' ? 'text-[#4ADE80]/60' : 'text-[#D6B77B]/60'}`} />
                <p className="mt-2 text-xs text-[#A5A5A5]">Tap Start Camera, upload photo, or use USB scanner below</p>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-3 text-xs text-[#FBBF24]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" /> <span>{cameraError}</span>
            </div>
          )}

          <form onSubmit={(e) => { e.preventDefault(); handleLookup(); }} className="flex gap-2">
            <input
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder={mode === 'input' ? 'Scan/type barcode to ADD stock…' : 'Scan/type barcode to SELL item…'}
              className="kb-input flex-1 font-mono"
            />
            <button type="submit" disabled={loading || !barcodeInput.trim()} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 text-xs">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {mode === 'input' ? 'Scan In' : 'Add to Bill'}
            </button>
          </form>

          <div>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#A5A5A5]">Quick Sample Barcodes</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {TEST_BARCODES.map((b) => (
                <button key={b.code} onClick={() => handleLookup(b.code)} className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#191919] px-3 py-2 text-left text-xs hover:border-[#D6B77B]/45">
                  <span className="truncate font-semibold text-[#F5F1E8]">{b.label}</span>
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D6B77B]" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel: Context-aware STOCK INPUT or LIVE SALES BILL */}
        <div className="kb-card p-5 lg:col-span-6">
          {mode === 'output' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-base font-extrabold text-[#F5F1E8]">
                  <ShoppingCart className="h-5 w-5 text-[#D6B77B]" /> Live Customer Bill (Stock Output)
                </h3>
                {cart.length > 0 && (
                  <button onClick={() => setCart([])} className="text-xs font-semibold text-[#F87171] hover:underline">Clear</button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#191919] py-10 text-center text-xs text-[#A5A5A5]">
                  <ShoppingCart className="mx-auto mb-2 h-8 w-8 text-white/15" />
                  Scan a product barcode to deduct stock and calculate bill total + profit in parallel.
                </div>
              ) : (
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {cart.map((item, idx) => (
                    <div key={item.product_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#191919] p-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[#F5F1E8] truncate">{item.name}</p>
                        <p className="font-mono text-[10px] text-[#A5A5A5]">
                          Batch {item.batch_number} · {formatCurrency(item.unit_price)}/{item.unit}
                          {item.discount_percent > 0 && ` (${Math.round(item.discount_percent)}% off)`} · {item.max_stock} left
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => setCart((c) => c.map((r, i) => i === idx ? { ...r, quantity_sold: Math.max(1, r.quantity_sold - 1) } : r))} className="rounded-lg bg-[#242424] p-1.5"><Minus className="h-3 w-3" /></button>
                        <span className="w-7 text-center font-mono font-bold text-[#F5F1E8]">{item.quantity_sold}</span>
                        <button onClick={() => setCart((c) => c.map((r, i) => i === idx ? { ...r, quantity_sold: Math.min(r.max_stock, r.quantity_sold + 1) } : r))} className="rounded-lg bg-[#242424] p-1.5"><Plus className="h-3 w-3" /></button>
                      </div>
                      <div className="w-20 text-right font-mono font-bold text-[#D6B77B]">{formatCurrency(item.quantity_sold * item.unit_price)}</div>
                      <button onClick={() => setCart((c) => c.filter((_, i) => i !== idx))} className="text-[#A5A5A5] hover:text-[#F87171]"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}

              {/* Parallel Live Sales Calculation Strip */}
              <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[#D6B77B]/30 bg-[#191919] p-4 sm:grid-cols-4 text-center">
                <div>
                  <p className="text-[10px] uppercase text-[#A5A5A5]">Units Out</p>
                  <p className="font-mono text-lg font-extrabold text-[#F5F1E8]">{totalUnits}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#A5A5A5]">Savings</p>
                  <p className="font-mono text-lg font-extrabold text-[#4ADE80]">{formatCurrency(totalSavings)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#A5A5A5]">Est. Profit</p>
                  <p className="font-mono text-lg font-extrabold text-[#FBBF24]">{formatCurrency(estProfit)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#D6B77B]">Total Bill</p>
                  <p className="font-mono text-xl font-extrabold text-[#D6B77B]">{formatCurrency(totalAmount)}</p>
                </div>
              </div>

              <button
                type="button"
                disabled={!cart.length || checkingOut}
                onClick={completeOutputSale}
                className="kb-btn-gold w-full py-3 text-sm"
              >
                {checkingOut ? 'Processing Sale…' : `Complete Sale & Deduct Stock (${formatCurrency(totalAmount)})`}
              </button>

              {lastReceipt && (
                <div className="rounded-xl border border-[#4ADE80]/40 bg-[#4ADE80]/10 p-3.5 text-xs space-y-1">
                  <p className="flex items-center gap-1.5 font-bold text-[#4ADE80]">
                    <ReceiptText className="h-4 w-4" /> Receipt {lastReceipt.receipt_id} Saved!
                  </p>
                  <p className="text-[#F5F1E8]">
                    Revenue: <strong className="font-mono">{formatCurrency(lastReceipt.total_revenue)}</strong> · Units deducted: <strong className="font-mono">{lastReceipt.total_units}</strong> · Est. Profit: <strong className="font-mono">{formatCurrency(lastReceipt.estimated_gross_profit)}</strong>
                  </p>
                </div>
              )}

              {scanResult && scanResult.source !== 'store_inventory' && (
                <div className="rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#FBBF24]">Item <strong>{scanResult.autofill?.name || scanResult.barcode}</strong> not in stock.</span>
                  <button onClick={() => onLogUnmetDemand?.(scanResult.autofill?.name || scanResult.barcode)} className="kb-btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-[11px]">
                    <UserX className="h-3.5 w-3.5 text-[#FBBF24]" /> Log Missed Demand
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* STOCK INPUT PANEL */
            <div className="space-y-4">
              <h3 className="flex items-center gap-2 text-base font-extrabold text-[#F5F1E8]">
                <PackagePlus className="h-5 w-5 text-[#4ADE80]" /> Stock Input Details
              </h3>

              {!scanResult ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#191919] py-12 text-center text-xs text-[#A5A5A5]">
                  <PackagePlus className="mx-auto mb-2 h-8 w-8 text-white/15" />
                  Scan a product barcode to increment existing stock or register a new product.
                </div>
              ) : scanResult.source === 'store_inventory' ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#4ADE80]">
                    <CheckCircle2 className="h-4 w-4" /> Found in Your Store — {scanResult.autofill.name}
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-[#191919] p-3 text-xs">
                    <span className="text-[#A5A5A5]">Qty to Add:</span>
                    <input type="number" min="1" step="any" value={addQty} onChange={(e) => setAddQty(e.target.value)} className="w-24 kb-input py-1.5 font-mono font-bold" />
                  </div>
                  <div className="max-h-48 space-y-2 overflow-y-auto">
                    {scanResult.existing_batches.map((b) => (
                      <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#191919] p-3 text-xs">
                        <div>
                          <p className="font-bold text-[#F5F1E8]">Batch {b.batch_number} · {b.stock_qty} {b.unit}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <ExpiryPill days={b.days_to_expiry} hours={b.hours_to_cutoff} isExpired={b.is_expired} />
                            <RiskBadge level={b.risk_level} score={b.risk_score} />
                          </div>
                        </div>
                        <button onClick={() => handleStockInExisting(b)} className="rounded-xl bg-[#4ADE80] px-3.5 py-2 text-xs font-bold text-[#101010] hover:opacity-90">
                          + Add {addQty || 1}
                        </button>
                      </div>
                    ))}
                  </div>
                  <button onClick={() => onAddWithPrefill?.(scanResult.autofill)} className="kb-btn-gold w-full py-2.5 text-xs">
                    <Plus className="inline h-3.5 w-3.5 mr-1" /> Register New Batch (Different Expiry)
                  </button>
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-[#D6B77B]/35 bg-[#191919] p-4 text-xs">
                  {scanResult.autofill?.image_url && (
                    <img src={scanResult.autofill.image_url} alt={scanResult.autofill.name} className="h-20 w-20 rounded-xl bg-white object-contain p-1" />
                  )}
                  <p className="text-sm font-extrabold text-[#F5F1E8]">{scanResult.autofill?.name || `New Barcode ${scanResult.barcode}`}</p>
                  {scanResult.autofill?.brand && <p className="text-[#A5A5A5]">Brand: {scanResult.autofill.brand} · {scanResult.autofill.package_size}</p>}
                  <p className="text-[#A5A5A5]">{scanResult.message || 'Ready to register into your inventory.'}</p>
                  <button onClick={() => onAddWithPrefill?.(scanResult.autofill)} className="kb-btn-gold w-full py-2.5 text-xs">
                    <Plus className="inline h-3.5 w-3.5 mr-1" /> Add Product to Inventory (Stock Input)
                  </button>
                </div>
              )}

              {stockInLog.length > 0 && (
                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#4ADE80]">Session Stock Input Log</p>
                  <div className="max-h-32 space-y-1 overflow-y-auto text-[11px]">
                    {stockInLog.map((l) => (
                      <div key={l.id} className="flex justify-between rounded-lg bg-[#191919] px-3 py-1.5">
                        <span className="text-[#F5F1E8]">{l.name} ({l.batch})</span>
                        <span className="font-mono text-[#4ADE80]">+{l.qty} {l.unit} (total {l.newTotal})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
