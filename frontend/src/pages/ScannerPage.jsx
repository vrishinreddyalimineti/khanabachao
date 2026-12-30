import React, { useEffect, useRef, useState } from 'react';
import Tesseract from 'tesseract.js';
import {
  Camera,
  CameraOff,
  Upload,
  ScanLine,
  Barcode,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Tag,
  Loader2,
  Search,
  Wand2,
} from 'lucide-react';
import { api } from '../lib/api';
import { ExpiryPill, DiscountBadge, RiskBadge, formatCurrency } from '../components/ui';

function futureIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const SAMPLE_LABELS = [
  {
    id: 'spinach',
    name: 'Fresh Baby Spinach Pack 250g',
    barcode: '8901234560050',
    batch: 'GL-512M',
    daysOffset: 4,
    price: 3.4,
    tagline: 'Expires in 4 days → Triggers 7d Alert + 50% OFF',
  },
  {
    id: 'chicken',
    name: 'Free-Range Chicken Breast 500g',
    barcode: '8901234560067',
    batch: 'MF-774P',
    daysOffset: 5,
    price: 9.4,
    tagline: 'Expires in 5 days → $9.40 → $4.70 (50% OFF)',
  },
  {
    id: 'wrap',
    name: "Chef's Avocado Chicken Wrap",
    barcode: '8901234560074',
    batch: 'FK-221D',
    daysOffset: 1,
    price: 6.8,
    tagline: 'Expires tomorrow → Urgent Alert + 50% OFF',
  },
  {
    id: 'expired',
    name: 'Cold-Pressed Orange Juice 750ml',
    barcode: '8901234560029',
    batch: 'SH-118C',
    daysOffset: -1,
    price: 4.99,
    tagline: 'Expired yesterday → Critical Removal Alert',
  },
];

function renderSampleLabelDataUrl(sample) {
  const expIso = futureIso(sample.daysOffset);
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');

  // Clean crisp grocery label background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  // Header band
  ctx.fillStyle = '#065F46';
  ctx.fillRect(20, 20, canvas.width - 40, 62);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText('SHELFLIFE FRESHMART LABEL', 42, 60);

  // Product info
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText(sample.name, 42, 130);

  ctx.font = '20px monospace';
  ctx.fillStyle = '#334155';
  ctx.fillText(`BATCH: ${sample.batch}    PRICE: $${sample.price.toFixed(2)}`, 42, 175);

  // Expiry box
  ctx.fillStyle = sample.daysOffset < 0 ? '#FEE2E2' : '#FEF3C7';
  ctx.fillRect(42, 202, canvas.width - 84, 62);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 30px monospace';
  ctx.fillText(`EXP: ${expIso}`, 62, 243);

  // Barcode text + faux bars
  ctx.fillStyle = '#0F172A';
  let x = 44;
  for (let i = 0; i < 48; i++) {
    const w = (i * 7 + sample.barcode.charCodeAt(i % sample.barcode.length)) % 3 === 0 ? 4 : 2;
    if (i % 2 === 0) ctx.fillRect(x, 282, w, 34);
    x += w + 3;
  }
  ctx.font = 'bold 20px monospace';
  ctx.fillText(`BARCODE: ${sample.barcode}`, 310, 306);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    text: `${sample.name}\nBATCH: ${sample.batch}\nEXP: ${expIso}\nPRICE: $${sample.price.toFixed(2)}\nBARCODE ${sample.barcode}`,
    expIso,
  };
}

export default function ScannerPage({ products, onDataChanged, onToast }) {
  const [mode, setMode] = useState('ocr'); // 'ocr' | 'camera' | 'barcode'
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [ocrText, setOcrText] = useState('');
  const [manualExpiry, setManualExpiry] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('8901234560050');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [autoDiscount, setAutoDiscount] = useState(true);
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [result, setResult] = useState(null);
  const [barcodeResult, setBarcodeResult] = useState(null);
  const [barcodeError, setBarcodeError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  };

  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraOn(true);
    } catch (err) {
      setCameraError(
        `Camera access unavailable (${err.message}). Use Upload Label Photo or Demo Label Presets instead.`
      );
    }
  };

  const runTesseractAndParse = async (imageSrc, extra = {}) => {
    setScanning(true);
    setOcrProgress(5);
    setResult(null);
    try {
      const workerResult = await Tesseract.recognize(imageSrc, 'eng', {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            setOcrProgress(Math.max(10, Math.round(m.progress * 100)));
          }
        },
      });
      const extracted = workerResult?.data?.text?.trim() || extra.fallbackText || '';
      setOcrText(extracted);
      setOcrProgress(100);
      await sendToBackendParser(extracted, extra);
    } catch (err) {
      if (extra.fallbackText) {
        setOcrText(extra.fallbackText);
        await sendToBackendParser(extra.fallbackText, extra);
      } else {
        onToast?.({ type: 'error', title: 'OCR Failed', message: err.message });
      }
    } finally {
      setScanning(false);
    }
  };

  const sendToBackendParser = async (textToParse, extra = {}) => {
    try {
      const res = await api.parseScannerExpiry({
        ocr_text: textToParse,
        barcode: extra.barcode || undefined,
        product_id: selectedProductId || undefined,
        product_name: extra.productName || undefined,
        expiry_date_override: manualExpiry || undefined,
        auto_apply_discount: autoDiscount,
        create_if_missing: createIfMissing,
        original_price: extra.price || undefined,
      });
      setResult(res);
      await onDataChanged?.();

      if (res.action_taken === 'auto_discounted_50' || res.action_taken === 'created_and_discounted_50') {
        onToast?.({
          type: 'warning',
          title: '7-Day Expiry Alert — 50% Discount Applied!',
          message: `${res.product.name}: ${formatCurrency(res.product.original_price)} → ${formatCurrency(res.product.current_price)} (${res.parsed.days_to_expiry}d left)`,
        });
      } else if (res.action_taken === 'flagged_expired') {
        onToast?.({
          type: 'error',
          title: 'EXPIRED Product Detected!',
          message: `${res.product.name} is past expiry. Remove immediately.`,
        });
      } else {
        onToast?.({
          type: 'success',
          title: 'Label Scanned Successfully',
          message: res.parsed.detected_expiry_date
            ? `Detected expiry: ${res.parsed.detected_expiry_date}`
            : 'Processed OCR text.',
        });
      }
    } catch (err) {
      onToast?.({ type: 'error', title: 'Parser Error', message: err.message });
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPreviewUrl(reader.result);
      runTesseractAndParse(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCaptureCamera = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 360;
    canvas.getContext('2d').drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    setPreviewUrl(dataUrl);
    runTesseractAndParse(dataUrl);
  };

  const handleSampleLabel = (sample) => {
    const generated = renderSampleLabelDataUrl(sample);
    setPreviewUrl(generated.dataUrl);
    setManualExpiry('');
    setSelectedProductId('');
    setBarcodeInput(sample.barcode);
    runTesseractAndParse(generated.dataUrl, {
      barcode: sample.barcode,
      productName: sample.name,
      price: sample.price,
      fallbackText: generated.text,
    });
  };

  const handleBarcodeLookup = async (codeOverride) => {
    const code = (codeOverride ?? barcodeInput).trim();
    if (!code) return;
    setBarcodeError('');
    setBarcodeResult(null);
    try {
      const res = await api.lookupBarcode(code);
      setBarcodeResult(res.product);
    } catch (err) {
      setBarcodeError(err.message);
    }
  };

  const handleApply50Barcode = async (prod) => {
    await api.applyDiscount(prod.id, 50, 'Barcode Scanner 7-day markdown');
    const refreshed = await api.lookupBarcode(prod.barcode);
    setBarcodeResult(refreshed.product);
    await onDataChanged?.();
    onToast?.({
      type: 'warning',
      title: '50% Discount Applied via Barcode Scanner',
      message: `${prod.name}: ${formatCurrency(prod.original_price)} → ${formatCurrency(prod.original_price * 0.5)}`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-card">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'ocr', label: 'OCR Label Scanner & Presets', icon: ScanLine },
            { id: 'camera', label: 'Live Camera Scan', icon: Camera },
            { id: 'barcode', label: 'Barcode Quick Lookup', icon: Barcode },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => {
                if (id !== 'camera') stopCamera();
                setMode(id);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                mode === id
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pr-2 text-xs">
          <label className="flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={autoDiscount}
              onChange={(e) => setAutoDiscount(e.target.checked)}
              className="h-4 w-4 accent-emerald-600"
            />
            Auto 50% OFF if ≤ 7 days
          </label>
        </div>
      </div>

      {/* BARCODE MODE */}
      {mode === 'barcode' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card lg:col-span-6">
            <h3 className="text-base font-bold text-slate-900">Instant Barcode Lookup</h3>
            <p className="mt-1 text-xs text-slate-500">
              Scan with a USB barcode gun or enter an EAN-13/UPC code to retrieve live product details, expiry risk &amp; pricing.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeLookup();
              }}
              className="mt-4 flex gap-2"
            >
              <input
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="8901234560050"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-sm outline-none focus:border-emerald-500 focus:bg-white"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Search className="h-4 w-4" /> Lookup
              </button>
            </form>

            {barcodeError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {barcodeError}
              </div>
            )}

            <div className="mt-5">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Quick Test Barcodes (Click to Lookup)
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {products.slice(0, 6).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setBarcodeInput(p.barcode);
                      handleBarcodeLookup(p.barcode);
                    }}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-emerald-400 hover:bg-emerald-50"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-semibold text-slate-800">{p.name}</p>
                      <p className="font-mono text-[10px] text-slate-500">{p.barcode}</p>
                    </div>
                    <ExpiryPill days={p.days_to_expiry} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card lg:col-span-6">
            <h3 className="text-base font-bold text-slate-900">Retrieved Product Info</h3>
            {barcodeResult ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-lg font-extrabold text-slate-900">{barcodeResult.name}</p>
                    <p className="font-mono text-xs text-slate-500">
                      {barcodeResult.sku} · Batch {barcodeResult.batch_number} · {barcodeResult.barcode}
                    </p>
                  </div>
                  <RiskBadge level={barcodeResult.risk_level} score={barcodeResult.risk_score} />
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-4 text-center">
                  <div>
                    <p className="font-mono text-xl font-extrabold text-slate-900">{barcodeResult.stock_qty}</p>
                    <p className="text-[11px] text-slate-500">{barcodeResult.unit} left</p>
                  </div>
                  <div>
                    <p className="font-mono text-xl font-extrabold text-emerald-700">
                      {formatCurrency(barcodeResult.current_price)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {barcodeResult.discount_percent > 0 ? (
                        <span className="line-through">{formatCurrency(barcodeResult.original_price)}</span>
                      ) : (
                        'Retail Price'
                      )}
                    </p>
                  </div>
                  <div>
                    <ExpiryPill days={barcodeResult.days_to_expiry} />
                    <p className="mt-1 text-[11px] text-slate-500">{barcodeResult.expiry_date}</p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <strong>AI Recommendation:</strong> {barcodeResult.primary_recommendation}
                </div>

                {barcodeResult.days_to_expiry >= 0 && barcodeResult.discount_percent < 50 ? (
                  <button
                    onClick={() => handleApply50Barcode(barcodeResult)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Tag className="h-4 w-4" />
                    Apply 50% Half-Price Discount ({formatCurrency(barcodeResult.original_price)} → {formatCurrency(barcodeResult.original_price * 0.5)})
                  </button>
                ) : barcodeResult.discount_percent >= 50 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-center text-xs font-bold text-emerald-800">
                    50% Half-Price Discount Already Active!
                  </div>
                ) : (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-center text-xs font-bold text-rose-800">
                    EXPIRED — Remove from sales floor immediately
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-10 text-center text-xs text-slate-400">
                Enter or click a barcode on the left to inspect product details.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* OCR & CAMERA MODES */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Capture / Upload / Sample Labels */}
          <div className="space-y-5 lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              {mode === 'camera' ? (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-base font-bold text-slate-900">Live Camera Expiry Scanner</h3>
                    {cameraOn ? (
                      <button
                        onClick={stopCamera}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                      >
                        <CameraOff className="h-4 w-4" /> Stop
                      </button>
                    ) : (
                      <button
                        onClick={startCamera}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Camera className="h-4 w-4" /> Start Camera
                      </button>
                    )}
                  </div>

                  <div className="relative overflow-hidden rounded-2xl bg-slate-900 aspect-video flex items-center justify-center">
                    <video ref={videoRef} autoPlay playsInline muted className={`h-full w-full object-cover ${cameraOn ? 'block' : 'hidden'}`} />
                    {cameraOn && (
                      <>
                        <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-emerald-400/80" />
                        <div className="pointer-events-none absolute left-8 right-8 h-0.5 bg-emerald-400 shadow-[0_0_12px_#34d399] animate-scanline" />
                      </>
                    )}
                    {!cameraOn && (
                      <div className="px-6 text-center text-slate-300">
                        <Camera className="mx-auto mb-2 h-10 w-10 text-emerald-400" />
                        <p className="text-sm font-semibold">Click &ldquo;Start Camera&rdquo; to scan a printed expiry label</p>
                        <p className="mt-1 text-xs text-slate-400">Runs Tesseract.js OCR right in your browser</p>
                      </div>
                    )}
                  </div>

                  {cameraError && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                      {cameraError}
                    </div>
                  )}

                  {cameraOn && (
                    <button
                      onClick={handleCaptureCamera}
                      disabled={scanning}
                      className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <ScanLine className="h-4 w-4" />
                      Capture Frame &amp; Scan Expiry Date
                    </button>
                  )}
                </div>
              ) : (
                <div>
                  <h3 className="text-base font-bold text-slate-900">Upload Product Label Photo (OCR)</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Upload any photo showing <code>EXP</code>, <code>BB</code>, or <code>USE BY</code> date. We extract the date with Tesseract.js OCR, alert if ≤ 7 days, and apply 50% off!
                  </p>

                  <div
                    onClick={() => fileRef.current?.click()}
                    className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 px-6 py-8 text-center transition hover:bg-emerald-50"
                  >
                    <Upload className="h-8 w-8 text-emerald-600" />
                    <p className="mt-2 text-sm font-bold text-slate-800">Click to upload grocery label photo</p>
                    <p className="text-xs text-slate-500">PNG, JPG, or WEBP · Processed with live OCR</p>
                    <input ref={fileRef} type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                  </div>
                </div>
              )}

              {/* Preview + Progress */}
              {previewUrl && (
                <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 relative">
                  <img src={previewUrl} alt="Scanned product label" className="max-h-56 w-full object-contain bg-white" />
                  {scanning && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/75 text-white">
                      <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
                      <p className="mt-2 text-xs font-bold">Running Tesseract OCR… {ocrProgress}%</p>
                      <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-white/20">
                        <div className="h-full bg-emerald-400 transition-all" style={{ width: `${ocrProgress}%` }} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Instant Demo Sample Labels */}
              <div className="mt-5">
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Wand2 className="h-4 w-4 text-emerald-600" />
                  Judge Live Demo — Click a Sample Grocery Label to Run Real OCR &amp; Auto-50% Off
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {SAMPLE_LABELS.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => handleSampleLabel(s)}
                      disabled={scanning}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50/70 disabled:opacity-50"
                    >
                      <p className="text-xs font-bold text-slate-900">{s.name}</p>
                      <p className="mt-0.5 text-[11px] font-medium text-emerald-700">{s.tagline}</p>
                      <p className="mt-1 font-mono text-[10px] text-slate-400">Barcode: {s.barcode}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Extracted OCR Text & Manual Re-Parse */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <h4 className="text-sm font-bold text-slate-900">OCR Text Inspector / Manual Override</h4>
              <textarea
                rows={3}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder="Paste or edit label text e.g.: ORGANIC MILK  EXP: 2027-01-03  BARCODE 8901234560050"
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs outline-none focus:border-emerald-500 focus:bg-white"
              />
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-emerald-500"
                >
                  <option value="">Auto-match by barcode/name</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.barcode})</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={manualExpiry}
                  onChange={(e) => setManualExpiry(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-emerald-500"
                  title="Optional expiry date override"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={createIfMissing}
                    onChange={(e) => setCreateIfMissing(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  Auto-add product if barcode not in inventory
                </label>
                <button
                  onClick={() => sendToBackendParser(ocrText)}
                  disabled={scanning || (!ocrText.trim() && !manualExpiry)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  Analyze &amp; Trigger Alert Rule
                </button>
              </div>
            </div>
          </div>

          {/* Right: Live Scan Result */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-6 shadow-card">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">Expiry Detection Result</h3>
              </div>

              {!result ? (
                <div className="py-16 text-center text-xs text-slate-400">
                  <ScanLine className="mx-auto mb-3 h-10 w-10 text-slate-300" />
                  Scan a label photo, use your camera, or click a sample label preset to see live expiry detection &amp; automatic 50% discounting.
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {/* Status Banner */}
                  {result.parsed.is_expired ? (
                    <div className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-rose-900">
                      <AlertOctagon className="h-6 w-6 shrink-0 text-rose-600" />
                      <div>
                        <p className="text-sm font-extrabold">CRITICAL: Product Already Expired!</p>
                        <p className="mt-0.5 text-xs">
                          Expired {Math.abs(result.parsed.days_to_expiry)} day(s) ago ({result.parsed.detected_expiry_date}). Manager alert raised for immediate removal.
                        </p>
                      </div>
                    </div>
                  ) : result.parsed.triggers_7d_alert ? (
                    <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
                      <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600" />
                      <div>
                        <p className="text-sm font-extrabold">7-Day Alert Triggered → 50% OFF Applied!</p>
                        <p className="mt-0.5 text-xs">
                          Only <strong>{result.parsed.days_to_expiry} day(s)</strong> left before expiry ({result.parsed.detected_expiry_date}). Half-price markdown activated automatically.
                        </p>
                      </div>
                    </div>
                  ) : result.parsed.detected_expiry_date ? (
                    <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
                      <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                      <div>
                        <p className="text-sm font-extrabold">Healthy Shelf Life Detected</p>
                        <p className="mt-0.5 text-xs">
                          {result.parsed.days_to_expiry} days left ({result.parsed.detected_expiry_date}). Outside the 7-day discount window.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                      Could not confidently parse a date from the text. Try editing the OCR text or picking a date override.
                    </div>
                  )}

                  {/* Parsed Metadata */}
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[10px] font-semibold uppercase text-slate-400">Detected Expiry</p>
                      <p className="mt-1 font-mono font-bold text-slate-900">
                        {result.parsed.detected_expiry_date || 'Not found'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[10px] font-semibold uppercase text-slate-400">Confidence</p>
                      <p className="mt-1 font-mono font-bold text-emerald-700">
                        {Math.round((result.parsed.confidence || 0) * 100)}%
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[10px] font-semibold uppercase text-slate-400">Barcode Found</p>
                      <p className="mt-1 font-mono font-bold text-slate-800">
                        {result.parsed.detected_barcode || '—'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[10px] font-semibold uppercase text-slate-400">Action Taken</p>
                      <p className="mt-1 font-mono font-bold text-slate-800 capitalize">
                        {result.action_taken.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>

                  {/* Updated Product Price Card */}
                  {result.product && (
                    <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-50/40 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900">{result.product.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {result.product.sku} · {result.product.stock_qty} {result.product.unit}
                          </p>
                        </div>
                        <DiscountBadge percent={result.product.discount_percent} />
                      </div>
                      <div className="mt-3 flex items-baseline justify-between border-t border-emerald-200/60 pt-3">
                        <span className="text-xs font-semibold text-slate-600">Store Shelf Price</span>
                        <div className="text-right">
                          {result.product.discount_percent > 0 && (
                            <span className="mr-2 font-mono text-sm text-slate-400 line-through">
                              {formatCurrency(result.product.original_price)}
                            </span>
                          )}
                          <span className="font-mono text-2xl font-extrabold text-emerald-700">
                            {formatCurrency(result.product.current_price)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
