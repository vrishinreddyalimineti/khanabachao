import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import Tesseract from 'tesseract.js';
import {
  Camera,
  CameraOff,
  Barcode,
  Loader2,
  Plus,
  Minus,
  Search,
  AlertCircle,
  CheckCircle2,
  Upload,
  Zap,
  SwitchCamera,
  Flashlight,
  Trash2,
  Volume2,
  VolumeX,
  ScanText,
  Sparkles,
  ArrowRight,
  Info,
} from 'lucide-react';
import { Modal, ExpiryPill, formatCurrency } from './ui';
import { api } from '../lib/api';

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

function playScanBeep(muted = false) {
  if (muted) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    setTimeout(() => ctx.close?.(), 220);
  } catch {
    // ignore audio errors
  }
}

function preprocessImageForOcr(imgDataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1400;
      const scale = img.width > maxW ? maxW / img.width : 1;
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = ctx.getImageData(0, 0, c.width, c.height);
      const px = data.data;
      // Grayscale + contrast boost for Indian packaging ink-dot expiry stamps
      for (let i = 0; i < px.length; i += 4) {
        const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        const v = g > 138 ? 255 : Math.max(0, (g - 38) * 1.45);
        px[i] = px[i + 1] = px[i + 2] = v;
      }
      ctx.putImageData(data, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => resolve(imgDataUrl);
    img.src = imgDataUrl;
  });
}

export default function ScanBarcodeModal({
  open,
  onClose,
  onSelectExistingBatch,
  onAddNewBatch,
  onBulkSaved,
  onToast,
}) {
  const [scanMode, setScanMode] = useState('single'); // single | ocr | rapid
  const [cameraOn, setCameraOn] = useState(false);
  const [facing, setFacing] = useState('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [flashOk, setFlashOk] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookup, setLookup] = useState(null);

  // Editable product preview (for Open Food Facts / store_catalog / GS1 before opening form)
  const [previewDraft, setPreviewDraft] = useState(null);
  const [carriedProduct, setCarriedProduct] = useState(null); // carries barcode metadata into OCR tab

  // Label OCR Camera + Engine State
  const [geminiEnabled, setGeminiEnabled] = useState(false);
  const [useGemini, setUseGemini] = useState(true);
  const [ocrCamOn, setOcrCamOn] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrEngineUsed, setOcrEngineUsed] = useState('');
  const [ocrNote, setOcrNote] = useState('');
  const [ocrResult, setOcrResult] = useState(null);
  const [ocrDraft, setOcrDraft] = useState(null);
  const ocrVideoRef = useRef(null);
  const ocrStreamRef = useRef(null);
  const ocrFileRef = useRef(null);

  // Rapid Scan Bulk Queue & Existing-Batch Prompt
  const [rapidQueue, setRapidQueue] = useState([]);
  const [rapidPrompt, setRapidPrompt] = useState(null); // { code, lookup }
  const [savingBulk, setSavingBulk] = useState(false);

  const scannerRef = useRef(null);
  const lockRef = useRef(false);
  const readerId = 'kb-inv-barcode-scanner';

  const triggerFeedback = () => {
    playScanBeep(muted);
    setFlashOk(true);
    setTimeout(() => setFlashOk(false), 380);
  };

  const stopBarcodeCamera = async () => {
    try {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      scannerRef.current?.clear?.();
    } catch {
      // ignore
    }
    setCameraOn(false);
    setTorchOn(false);
  };

  const stopOcrCamera = () => {
    try {
      ocrStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      ocrStreamRef.current = null;
      if (ocrVideoRef.current) ocrVideoRef.current.srcObject = null;
    } catch {
      // ignore
    }
    setOcrCamOn(false);
  };

  const stopAllCameras = async () => {
    await stopBarcodeCamera();
    stopOcrCamera();
  };

  useEffect(() => {
    if (!open) {
      stopAllCameras();
      setLookup(null);
      setPreviewDraft(null);
      setCarriedProduct(null);
      setManualCode('');
      setCameraError('');
      setOcrResult(null);
      setOcrDraft(null);
      setOcrNote('');
      setRapidPrompt(null);
      lockRef.current = false;
      return;
    }
    api.getOcrStatus()
      .then((s) => setGeminiEnabled(Boolean(s?.gemini_vision_enabled)))
      .catch(() => setGeminiEnabled(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    if (scanMode === 'ocr') {
      stopBarcodeCamera();
      return undefined;
    }
    stopOcrCamera();
    if (!lookup && !previewDraft) {
      const t = setTimeout(() => startBarcodeCamera(facing), 180);
      return () => { clearTimeout(t); stopBarcodeCamera(); };
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scanMode, facing, lookup, previewDraft]);

  const startBarcodeCamera = async (facingMode = 'environment') => {
    setCameraError('');
    lockRef.current = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera unavailable here. Open over HTTPS or localhost, or enter barcode manually below.');
        return;
      }
      await stopBarcodeCamera();
      scannerRef.current = new Html5Qrcode(readerId, { formatsToSupport: FORMATS, verbose: false });
      setCameraOn(true);
      await scannerRef.current.start(
        { facingMode },
        { fps: 12, qrbox: { width: 260, height: 145 } },
        async (decoded) => {
          if (lockRef.current) return;
          lockRef.current = true;
          triggerFeedback();
          if (scanMode === 'rapid') {
            await handleRapidScan(decoded);
            setTimeout(() => { lockRef.current = false; }, 1400);
          } else {
            await stopBarcodeCamera();
            await performLookup(decoded);
          }
        },
        () => {}
      );
    } catch (err) {
      setCameraOn(false);
      const msg = String(err?.message || '');
      if (/denied|permission|notallowed/i.test(msg)) {
        setCameraError('Camera permission denied. Allow camera access in browser site settings (HTTPS/localhost required), or type the barcode below.');
      } else {
        setCameraError(`Camera unavailable (${msg || 'no device found'}). Use manual barcode entry below.`);
      }
    }
  };

  const startOcrCamera = async () => {
    setCameraError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera unavailable. Upload a clear photo of the packaging label instead.');
        return;
      }
      stopOcrCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      ocrStreamRef.current = stream;
      setOcrCamOn(true);
      setTimeout(() => {
        if (ocrVideoRef.current) {
          ocrVideoRef.current.srcObject = stream;
          ocrVideoRef.current.play?.().catch(() => {});
        }
      }, 60);
    } catch (err) {
      const msg = String(err?.message || '');
      setCameraError(
        /denied|permission|notallowed/i.test(msg)
          ? 'Camera permission denied. Allow camera access or upload a label photo below.'
          : `Could not open camera (${msg || 'unavailable'}). Upload a photo instead.`
      );
    }
  };

  const toggleTorch = async () => {
    try {
      const next = !torchOn;
      await scannerRef.current?.applyVideoConstraints?.({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      onToast?.({ type: 'info', title: 'Flashlight not supported on this camera' });
    }
  };

  const runOcrOnImageDataUrl = async (dataUrl) => {
    setOcrBusy(true);
    setOcrProgress(8);
    setOcrResult(null);
    setOcrDraft(null);
    setOcrNote('');
    setOcrEngineUsed('');
    try {
      // Optional server-side Gemini Vision when configured (API key stays strictly on backend!)
      if (geminiEnabled && useGemini) {
        setOcrProgress(25);
        const vis = await api.parseOcrVision(dataUrl);
        if (vis && !vis.fallback_to_tesseract) {
          triggerFeedback();
          setOcrEngineUsed('Gemini Vision (Backend)');
          setOcrResult(vis);
          setOcrDraft({
            expiry_date: vis.expiry_date || '',
            manufacturing_date: vis.manufacturing_date || vis.packing_date || '',
            suggested_mrp: vis.suggested_mrp != null ? String(vis.suggested_mrp) : '',
            batch_number: vis.batch_number || '',
            net_weight: vis.net_weight || '',
          });
          setOcrProgress(100);
          setOcrBusy(false);
          return;
        }
        if (vis?.message) setOcrNote(vis.message);
      }

      // Built-in client-side Tesseract.js OCR with grayscale + contrast boost
      const processed = await preprocessImageForOcr(dataUrl);
      const r = await Tesseract.recognize(processed, 'eng', {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            setOcrProgress(Math.max(18, Math.round(m.progress * 100)));
          }
        },
      });
      const text = r?.data?.text || '';
      const parsed = await api.parseOcrLabel(text);
      triggerFeedback();
      setOcrEngineUsed('Tesseract.js + Indian Label Parser');
      setOcrResult(parsed);
      setOcrDraft({
        expiry_date: parsed.expiry_date || '',
        manufacturing_date: parsed.manufacturing_date || parsed.packing_date || '',
        suggested_mrp: parsed.suggested_mrp != null ? String(parsed.suggested_mrp) : '',
        batch_number: parsed.batch_number || '',
        net_weight: parsed.net_weight || '',
      });
    } catch (err) {
      setOcrNote(`OCR error: ${err.message}. You can enter dates manually.`);
      onToast?.({ type: 'error', title: 'OCR failed', message: err.message });
    } finally {
      setOcrBusy(false);
    }
  };

  const captureOcrFrame = async () => {
    const v = ocrVideoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.92);
    stopOcrCamera();
    await runOcrOnImageDataUrl(dataUrl);
  };

  const handleOcrUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => runOcrOnImageDataUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const pushRapidItem = (res, mergeBatch = null) => {
    const af = res.autofill || {};
    const code = res.barcode;
    setRapidQueue((prev) => {
      if (mergeBatch) {
        const idx = prev.findIndex((x) => x.merge_product_id === mergeBatch.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], stock_qty: next[idx].stock_qty + 1 };
          return next;
        }
        return [
          ...prev,
          {
            id: `${code}-${Date.now()}`,
            barcode: code,
            merge_product_id: mergeBatch.id,
            merge_label: `Adding to Batch ${mergeBatch.batch_number} (current: ${mergeBatch.stock_qty})`,
            name: af.name || mergeBatch.name,
            brand: af.brand || '',
            category: af.category || mergeBatch.category,
            unit: af.unit || mergeBatch.unit,
            package_size: af.package_size || '',
            image_url: af.image_url || '',
            stock_qty: 1,
            original_price: String(mergeBatch.original_price || ''),
            expiry_date: String(mergeBatch.expiry_date || '').startsWith('2099') ? '' : String(mergeBatch.expiry_date || '').slice(0, 10),
            batch_number: mergeBatch.batch_number,
            discount_percent: 0,
          },
        ];
      }
      // Group ONLY when barcode matches AND no merge_product_id AND same expiry date
      const targetExp = af.expiry_date || '';
      const existingIdx = prev.findIndex(
        (x) => !x.merge_product_id && x.barcode === code && (x.expiry_date || '') === targetExp
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = { ...next[existingIdx], stock_qty: next[existingIdx].stock_qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          id: `${code}-${Date.now()}`,
          barcode: code,
          merge_product_id: '',
          name: af.name || '',
          brand: af.brand || '',
          category: af.category || 'Packaged Goods',
          unit: af.unit || 'pieces',
          package_size: af.package_size || '',
          image_url: af.image_url || '',
          stock_qty: 1,
          original_price: '',
          expiry_date: targetExp,
          batch_number: af.batch_number || '',
          discount_percent: 0,
        },
      ];
    });
    onToast?.({ type: 'success', title: mergeBatch ? 'Queued batch increment' : 'Added to Rapid Queue', message: af.name || code });
  };

  const handleRapidScan = async (rawCode) => {
    const code = String(rawCode).trim();
    if (!code) return;
    try {
      const res = await api.lookupBarcodeSmart(code);
      if (res.source === 'store_inventory' && res.existing_batches?.length > 0) {
        // Ask user to confirm incrementing an existing batch vs adding a separate batch!
        setRapidPrompt({ code, lookup: res });
      } else {
        pushRapidItem(res, null);
      }
    } catch (err) {
      onToast?.({ type: 'error', title: 'Lookup failed', message: err.message });
    }
  };

  const saveRapidAll = async () => {
    const missing = rapidQueue.find((r) => !r.name.trim() || !r.original_price || Number(r.original_price) <= 0);
    if (missing) {
      onToast?.({
        type: 'error',
        title: 'Complete required fields',
        message: `Enter product name and price (₹) for "${missing.name || missing.barcode}".`,
      });
      return;
    }
    setSavingBulk(true);
    try {
      const res = await api.bulkSaveProducts(rapidQueue);
      onToast?.({ type: 'success', title: `Saved ${res.saved_count} item(s)!` });
      if (res.errors?.length) {
        onToast?.({ type: 'error', title: `${res.errors.length} row(s) skipped`, message: res.errors[0].error });
      }
      setRapidQueue([]);
      await onBulkSaved?.();
      onClose();
    } catch (err) {
      onToast?.({ type: 'error', title: 'Bulk save failed', message: err.message });
    } finally {
      setSavingBulk(false);
    }
  };

  const performLookup = async (rawCode) => {
    const code = String(rawCode ?? manualCode).trim();
    if (!code) return;
    setManualCode(code);
    setSearching(true);
    setLookup(null);
    setPreviewDraft(null);
    try {
      const res = await api.lookupBarcodeSmart(code);
      setLookup(res);
      if ((res.source === 'open_food_facts' || res.source === 'store_catalog') && res.autofill) {
        setPreviewDraft({
          ...res.autofill,
          nutrition: res.autofill.nutrition || null,
          gs1: res.gs1 || null,
        });
      }
    } catch {
      setLookup({
        source: 'catalog_unavailable',
        found: false,
        barcode: code,
        existing_batches: [],
        autofill: { barcode: code, name: '', brand: '', category: '', unit: 'pieces', package_size: '', image_url: '' },
        message: 'Public catalog unavailable. Enter details manually once — KhanaBachao will remember them next time.',
      });
    } finally {
      setSearching(false);
    }
  };

  const rapidTotalVal = rapidQueue.reduce((s, r) => s + (Number(r.stock_qty) || 0) * (Number(r.original_price) || 0), 0);

  return (
    <Modal
      open={open}
      onClose={async () => { await stopAllCameras(); onClose(); }}
      title="Smart Product Scanner"
      subtitle="EAN-13 · EAN-8 · UPC · Code-128 · GS1 · QR · Live Label OCR"
      wide={scanMode === 'rapid' || Boolean(previewDraft) || Boolean(ocrDraft)}
    >
      <div className={`space-y-4 transition ${flashOk ? 'ring-2 ring-[#4ADE80] rounded-2xl' : ''}`}>
        {/* Top Mode Switcher + Audio Toggle */}
        <div className="flex items-center gap-2">
          <div className="grid flex-1 grid-cols-3 gap-1.5 rounded-xl bg-[#101010] p-1 border border-white/[0.06]">
            {[
              ['single', 'Smart Scan'],
              ['ocr', 'Label OCR'],
              ['rapid', `Rapid (${rapidQueue.length})`],
            ].map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setScanMode(id); setLookup(null); setPreviewDraft(null); }}
                className={`rounded-lg py-2 text-xs font-bold transition ${scanMode === id ? 'bg-[#D6B77B] text-[#101010]' : 'text-[#A5A5A5] hover:text-[#F5F1E8]'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="rounded-xl border border-white/10 bg-[#191919] p-2.5 text-[#D6B77B]"
            title={muted ? 'Unmute scan beep' : 'Mute scan beep'}
          >
            {muted ? <VolumeX className="h-4 w-4 text-[#A5A5A5]" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* ===================== LABEL OCR MODE (LIVE CAMERA + UPLOAD) ===================== */}
        {scanMode === 'ocr' ? (
          <div className="space-y-4">
            {carriedProduct && (
              <div className="flex items-center justify-between rounded-xl border border-[#D6B77B]/35 bg-[#D6B77B]/10 px-3 py-2 text-xs">
                <span className="text-[#F5F1E8]">
                  Scanning expiry label for <strong className="text-[#D6B77B]">{carriedProduct.name || carriedProduct.barcode}</strong>
                </span>
                <button type="button" onClick={() => setCarriedProduct(null)} className="text-[#A5A5A5] hover:text-[#F5F1E8]">Clear</button>
              </div>
            )}

            {/* Optional Gemini Vision Server Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#191919] px-3 py-2 text-[11px] border border-white/[0.06]">
              <span className="inline-flex items-center gap-1.5 text-[#A5A5A5]">
                <Sparkles className="h-3.5 w-3.5 text-[#D6B77B]" />
                {geminiEnabled ? 'Gemini Vision (server-side) ready' : 'Built-in Tesseract.js OCR active (free, offline-safe)'}
              </span>
              {geminiEnabled && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#D6B77B] font-semibold">
                  <input type="checkbox" checked={useGemini} onChange={(e) => setUseGemini(e.target.checked)} className="accent-[#D6B77B]" />
                  Use Gemini Vision
                </label>
              )}
            </div>

            {/* Live Camera Preview for Printed Labels */}
            {ocrCamOn && (
              <div className="relative overflow-hidden rounded-2xl border border-[#D6B77B]/40 bg-black">
                <video ref={ocrVideoRef} playsInline muted className="w-full max-h-64 object-cover" />
                <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-[#D6B77B]/80" />
                <div className="pointer-events-none absolute left-8 right-8 h-0.5 bg-[#D6B77B] shadow-[0_0_12px_#D6B77B] animate-scanline" />
                <div className="flex justify-center gap-2 bg-[#101010]/90 p-3">
                  <button type="button" onClick={captureOcrFrame} className="kb-btn-gold inline-flex items-center gap-1.5 px-5 py-2 text-xs">
                    <ScanText className="h-4 w-4" /> Capture Label &amp; Scan
                  </button>
                  <button type="button" onClick={() => { setFacing((f) => (f === 'environment' ? 'user' : 'environment')); stopOcrCamera(); }} className="kb-btn-ghost px-3 py-2 text-xs">
                    <SwitchCamera className="h-4 w-4 text-[#D6B77B]" />
                  </button>
                  <button type="button" onClick={stopOcrCamera} className="rounded-xl bg-[#F87171]/20 px-3 py-2 text-xs font-bold text-[#F87171]">
                    Stop
                  </button>
                </div>
              </div>
            )}

            {!ocrCamOn && (
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={startOcrCamera}
                  disabled={ocrBusy}
                  className="flex flex-col items-center justify-center rounded-2xl border border-[#D6B77B]/40 bg-[#191919] py-7 text-center hover:border-[#D6B77B] transition"
                >
                  <Camera className="h-8 w-8 text-[#D6B77B]" />
                  <p className="mt-2 text-sm font-bold text-[#F5F1E8]">Open Label Camera</p>
                  <p className="mt-1 px-4 text-[11px] text-[#A5A5A5]">Point at MFG / PKD / EXP / MRP</p>
                </button>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/15 bg-[#191919] py-7 text-center hover:border-[#D6B77B]/60 transition">
                  {ocrBusy ? <Loader2 className="h-8 w-8 animate-spin text-[#D6B77B]" /> : <Upload className="h-8 w-8 text-[#D6B77B]" />}
                  <p className="mt-2 text-sm font-bold text-[#F5F1E8]">
                    {ocrBusy ? `Scanning label… ${ocrProgress}%` : 'Upload Label Photo'}
                  </p>
                  <p className="mt-1 px-4 text-[11px] text-[#A5A5A5]">Grayscale + contrast boost applied</p>
                  <input ref={ocrFileRef} type="file" accept="image/*" onChange={handleOcrUpload} className="hidden" />
                </label>
              </div>
            )}

            {cameraError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-3 text-xs text-[#FBBF24]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" /> <span>{cameraError}</span>
              </div>
            )}
            {ocrNote && (
              <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-[#191919] p-3 text-xs text-[#A5A5A5]">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#D6B77B]" /> <span>{ocrNote}</span>
              </div>
            )}

            {/* Editable OCR Result Confirmation */}
            {ocrResult && ocrDraft && (
              <div className="space-y-3 rounded-2xl border border-[#D6B77B]/35 bg-[#191919] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#D6B77B]">Verify Extracted Label Data ({ocrEngineUsed})</span>
                  <span className="font-mono text-[#A5A5A5]">Confidence: {Math.round((ocrResult.confidence || 0) * 100)}%</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 flex items-center justify-between text-[11px] text-[#A5A5A5]">
                      <span>Expiry Date (EXP / Use By)</span>
                      {(!ocrDraft.expiry_date || ocrResult.uncertain_fields?.includes('expiry_date')) && (
                        <span className="text-[#FBBF24] font-semibold">Confirm</span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={ocrDraft.expiry_date}
                      onChange={(e) => setOcrDraft({ ...ocrDraft, expiry_date: e.target.value })}
                      className={`kb-input font-mono ${!ocrDraft.expiry_date ? 'border-[#F87171]/60' : ocrResult.uncertain_fields?.includes('expiry_date') ? 'border-[#FBBF24]/60' : 'border-[#4ADE80]/50'}`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex items-center justify-between text-[11px] text-[#A5A5A5]">
                      <span>Suggested MRP ₹ (Selling Price Only)</span>
                      <span className="text-[#FBBF24] font-semibold">Verify</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Not detected"
                      value={ocrDraft.suggested_mrp}
                      onChange={(e) => setOcrDraft({ ...ocrDraft, suggested_mrp: e.target.value })}
                      className="kb-input font-mono border-[#FBBF24]/50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#A5A5A5]">MFG / PKD Date</label>
                    <input
                      type="date"
                      value={ocrDraft.manufacturing_date}
                      onChange={(e) => setOcrDraft({ ...ocrDraft, manufacturing_date: e.target.value })}
                      className="kb-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[#A5A5A5]">Batch / Lot No</label>
                    <input
                      value={ocrDraft.batch_number}
                      onChange={(e) => setOcrDraft({ ...ocrDraft, batch_number: e.target.value })}
                      placeholder="Optional"
                      className="kb-input font-mono"
                    />
                  </div>
                </div>

                {ocrResult.relative_note && <p className="text-[#FBBF24]">{ocrResult.relative_note}</p>}
                <button
                  type="button"
                  onClick={() => {
                    onAddNewBatch?.({
                      ...(carriedProduct || {}),
                      expiry_date: ocrDraft.expiry_date || '',
                      manufacturing_date: ocrDraft.manufacturing_date || '',
                      suggested_mrp: ocrDraft.suggested_mrp || '',
                      batch_number: ocrDraft.batch_number || carriedProduct?.batch_number || '',
                      package_size: carriedProduct?.package_size || ocrDraft.net_weight || '',
                    });
                    onClose();
                  }}
                  className="kb-btn-gold w-full py-2.5 text-xs"
                >
                  Confirm &amp; Open Add Product Form
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* ===================== BARCODE CAMERA VIEWPORT ===================== */}
            {!lookup && !previewDraft && (
              <div className="relative overflow-hidden rounded-2xl border border-[#D6B77B]/35 bg-[#101010] min-h-[215px] flex items-center justify-center">
                <div id={readerId} className="w-full" />
                {cameraOn && (
                  <div className="pointer-events-none absolute left-8 right-8 h-0.5 bg-[#D6B77B] shadow-[0_0_12px_#D6B77B] animate-scanline" />
                )}
                {!cameraOn && !searching && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                    <Barcode className="h-10 w-10 text-[#D6B77B]/70" />
                    <p className="mt-2 text-xs text-[#A5A5A5]">Tap Start Camera (auto-detects without pressing capture)</p>
                    <p className="mt-1 text-[10px] text-[#707070]">Requires HTTPS or localhost camera permission</p>
                  </div>
                )}
              </div>
            )}

            {/* Camera Controls */}
            {!previewDraft && (
              <div className="flex flex-wrap justify-center gap-2">
                {cameraOn ? (
                  <>
                    <button type="button" onClick={stopBarcodeCamera} className="inline-flex items-center gap-1 rounded-xl bg-[#F87171]/20 px-3.5 py-2 text-xs font-bold text-[#F87171]">
                      <CameraOff className="h-4 w-4" /> Stop
                    </button>
                    <button type="button" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} className="kb-btn-ghost inline-flex items-center gap-1 px-3 py-2 text-xs">
                      <SwitchCamera className="h-4 w-4 text-[#D6B77B]" /> Switch
                    </button>
                    <button type="button" onClick={toggleTorch} className="kb-btn-ghost inline-flex items-center gap-1 px-3 py-2 text-xs">
                      <Flashlight className={`h-4 w-4 ${torchOn ? 'text-[#FBBF24]' : 'text-[#A5A5A5]'}`} /> Flash
                    </button>
                  </>
                ) : !lookup && !searching ? (
                  <button type="button" onClick={() => startBarcodeCamera(facing)} className="kb-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs">
                    <Camera className="h-4 w-4" /> Start Camera
                  </button>
                ) : null}
              </div>
            )}

            {cameraError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-3 text-xs text-[#FBBF24]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" /> <span>{cameraError}</span>
              </div>
            )}

            {searching && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#D6B77B]/30 bg-[#D6B77B]/10 p-4 text-xs font-semibold text-[#D6B77B]">
                <Loader2 className="h-5 w-5 animate-spin" /> Searching store DB &amp; Open Food Facts…
              </div>
            )}

            {!previewDraft && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (scanMode === 'rapid') { handleRapidScan(manualCode); setManualCode(''); }
                  else { stopBarcodeCamera(); performLookup(manualCode); }
                }}
                className="flex gap-2"
              >
                <input value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="Type EAN / UPC / GS1 barcode or use USB scanner…" className="kb-input flex-1 font-mono" />
                <button type="submit" disabled={searching || !manualCode.trim()} className="kb-btn-gold inline-flex items-center gap-1 px-4 text-xs">
                  {scanMode === 'rapid' ? <Zap className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                  {scanMode === 'rapid' ? 'Add' : 'Lookup'}
                </button>
              </form>
            )}

            {/* ===================== EDITABLE PRODUCT PREVIEW (OFF / STORE CATALOG / GS1) ===================== */}
            {previewDraft && (
              <div className="space-y-4 rounded-2xl border border-[#4ADE80]/35 bg-[#191919] p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#4ADE80]">
                    <CheckCircle2 className="h-4 w-4" />
                    {lookup?.source === 'store_catalog' ? 'Recognized from your store catalog!' : 'Found on Open Food Facts!'}
                  </span>
                  <span className="font-mono text-[#A5A5A5]">{previewDraft.barcode}</span>
                </div>

                <div className="flex gap-3">
                  {previewDraft.image_url && (
                    <img src={previewDraft.image_url} alt={previewDraft.name} className="h-20 w-20 shrink-0 rounded-xl bg-white object-contain p-1" />
                  )}
                  <div className="flex-1 grid gap-2 sm:grid-cols-2 text-xs">
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-[#A5A5A5]">Product Name (editable)</label>
                      <input value={previewDraft.name} onChange={(e) => setPreviewDraft({ ...previewDraft, name: e.target.value })} className="kb-input mt-0.5 py-1.5 text-xs" />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#A5A5A5]">Brand</label>
                      <input value={previewDraft.brand} onChange={(e) => setPreviewDraft({ ...previewDraft, brand: e.target.value })} className="kb-input mt-0.5 py-1.5 text-xs" />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#A5A5A5]">Net Weight / Pack Size</label>
                      <input value={previewDraft.package_size} onChange={(e) => setPreviewDraft({ ...previewDraft, package_size: e.target.value })} className="kb-input mt-0.5 py-1.5 text-xs" />
                    </div>
                  </div>
                </div>

                {/* GS1 Encoded Expiry/Batch Badge */}
                {previewDraft.gs1 && (previewDraft.gs1.expiry_date || previewDraft.gs1.batch_number) && (
                  <div className="rounded-xl border border-[#D6B77B]/35 bg-[#D6B77B]/10 p-2.5 text-xs text-[#F5F1E8]">
                    <span className="font-bold text-[#D6B77B]">GS1 Auto-Extracted: </span>
                    {previewDraft.gs1.expiry_date && <>EXP <span className="font-mono">{previewDraft.gs1.expiry_date}</span> · </>}
                    {previewDraft.gs1.batch_number && <>Batch <span className="font-mono">{previewDraft.gs1.batch_number}</span></>}
                  </div>
                )}

                {/* Available Nutritional Info (only if present — never fabricated) */}
                {previewDraft.nutrition && (
                  <div className="rounded-xl bg-[#242424] p-3 text-[11px]">
                    <p className="mb-1.5 font-bold text-[#D6B77B]">
                      Nutrition (per 100g){previewDraft.nutrition.nutriscore ? ` · Nutri-Score ${previewDraft.nutrition.nutriscore}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-3 font-mono text-[#F5F1E8]">
                      {previewDraft.nutrition.energy_kcal != null && <span>{previewDraft.nutrition.energy_kcal} kcal</span>}
                      {previewDraft.nutrition.protein_g != null && <span>Protein {previewDraft.nutrition.protein_g}g</span>}
                      {previewDraft.nutrition.carbs_g != null && <span>Carbs {previewDraft.nutrition.carbs_g}g</span>}
                      {previewDraft.nutrition.fat_g != null && <span>Fat {previewDraft.nutrition.fat_g}g</span>}
                      {previewDraft.nutrition.sugars_g != null && <span>Sugar {previewDraft.nutrition.sugars_g}g</span>}
                    </div>
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCarriedProduct(previewDraft);
                      setPreviewDraft(null);
                      setLookup(null);
                      setScanMode('ocr');
                    }}
                    className="kb-btn-ghost inline-flex items-center justify-center gap-1.5 py-2.5 text-xs text-[#D6B77B]"
                  >
                    <ScanText className="h-4 w-4" /> Scan Expiry Label Next
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAddNewBatch?.(previewDraft);
                      onClose();
                    }}
                    className="kb-btn-gold inline-flex items-center justify-center gap-1.5 py-2.5 text-xs"
                  >
                    Continue to Add Form <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* ===================== RAPID SCAN EXISTING-BATCH PROMPT ===================== */}
            {scanMode === 'rapid' && rapidPrompt && (
              <div className="space-y-2.5 rounded-2xl border border-[#D6B77B]/45 bg-[#191919] p-4 text-xs">
                <p className="font-bold text-[#D6B77B]">Already in your store: {rapidPrompt.lookup.autofill.name}</p>
                <p className="text-[#A5A5A5]">Choose an existing batch to increment quantity, or add as a separate new batch:</p>
                <div className="flex flex-wrap gap-2">
                  {rapidPrompt.lookup.existing_batches.slice(0, 3).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => { pushRapidItem(rapidPrompt.lookup, b); setRapidPrompt(null); }}
                      className="rounded-xl border border-[#4ADE80]/40 bg-[#4ADE80]/10 px-3 py-2 font-semibold text-[#4ADE80] hover:bg-[#4ADE80]/20"
                    >
                      +1 Batch {b.batch_number} ({b.stock_qty} left)
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { pushRapidItem(rapidPrompt.lookup, null); setRapidPrompt(null); }}
                    className="kb-btn-ghost px-3 py-2 text-xs"
                  >
                    Add New Batch Instead
                  </button>
                </div>
              </div>
            )}

            {/* ===================== RAPID BULK QUEUE ===================== */}
            {scanMode === 'rapid' && (
              <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#191919] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#D6B77B]">{rapidQueue.length} item(s) queued</span>
                  <span className="font-mono font-bold text-[#4ADE80]">Est. Value: {formatCurrency(rapidTotalVal)}</span>
                </div>
                {rapidQueue.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#A5A5A5]">Scan multiple barcodes continuously to queue deliveries.</p>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto">
                    {rapidQueue.map((item, idx) => (
                      <div key={item.id} className="space-y-1 rounded-xl bg-[#242424] p-2.5 text-xs">
                        {item.merge_label && <p className="text-[10px] font-semibold text-[#4ADE80]">{item.merge_label}</p>}
                        <div className="grid gap-2 sm:grid-cols-12 sm:items-center">
                          <input value={item.name} placeholder="Product name" onChange={(e) => setRapidQueue((q) => q.map((r, i) => i === idx ? { ...r, name: e.target.value } : r))} className="sm:col-span-4 rounded-lg bg-[#191919] px-2 py-1.5 text-xs text-[#F5F1E8]" />
                          <input type="number" placeholder="₹ Price" value={item.original_price} onChange={(e) => setRapidQueue((q) => q.map((r, i) => i === idx ? { ...r, original_price: e.target.value } : r))} className="sm:col-span-2 rounded-lg bg-[#191919] px-2 py-1.5 font-mono text-xs text-[#F5F1E8]" />
                          <input type="date" value={item.expiry_date} disabled={Boolean(item.merge_product_id)} onChange={(e) => setRapidQueue((q) => q.map((r, i) => i === idx ? { ...r, expiry_date: e.target.value } : r))} className="sm:col-span-3 rounded-lg bg-[#191919] px-2 py-1.5 font-mono text-xs text-[#F5F1E8] disabled:opacity-50" />
                          <div className="sm:col-span-2 flex items-center gap-1">
                            <button type="button" onClick={() => setRapidQueue((q) => q.map((r, i) => i === idx ? { ...r, stock_qty: Math.max(1, r.stock_qty - 1) } : r))} className="rounded bg-[#191919] p-1"><Minus className="h-3 w-3" /></button>
                            <span className="w-7 text-center font-mono font-bold">{item.stock_qty}</span>
                            <button type="button" onClick={() => setRapidQueue((q) => q.map((r, i) => i === idx ? { ...r, stock_qty: r.stock_qty + 1 } : r))} className="rounded bg-[#191919] p-1"><Plus className="h-3 w-3" /></button>
                          </div>
                          <button type="button" onClick={() => setRapidQueue((q) => q.filter((_, i) => i !== idx))} className="sm:col-span-1 text-[#A5A5A5] hover:text-[#F87171]"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" disabled={!rapidQueue.length || savingBulk} onClick={saveRapidAll} className="kb-btn-gold w-full py-2.5 text-xs">
                  {savingBulk ? 'Saving All…' : 'Confirm & Save All Scanned Products'}
                </button>
              </div>
            )}

            {/* ===================== EXISTING STORE BATCH PICKER ===================== */}
            {lookup && lookup.source === 'store_inventory' && !previewDraft && (
              <div className="space-y-3 rounded-2xl border border-[#4ADE80]/35 bg-[#191919] p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-[#4ADE80]"><CheckCircle2 className="h-4 w-4" /> Already in your store!</div>
                <p className="text-sm font-extrabold text-[#F5F1E8]">{lookup.autofill.name}</p>
                {lookup.gs1?.expiry_date && (
                  <p className="text-xs text-[#D6B77B]">GS1 encoded expiry: <span className="font-mono font-bold">{lookup.gs1.expiry_date}</span></p>
                )}
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {lookup.existing_batches.map((b) => (
                    <button key={b.id} onClick={() => { onSelectExistingBatch?.(b.id); onClose(); }} className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#242424] px-3 py-2 text-left text-xs hover:border-[#D6B77B]">
                      <span>Batch {b.batch_number} · {b.stock_qty} {b.unit} · {formatCurrency(b.current_price)}</span>
                      <ExpiryPill days={b.days_to_expiry} hours={b.hours_to_cutoff} isExpired={b.is_expired} />
                    </button>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCarriedProduct(lookup.autofill);
                      setLookup(null);
                      setScanMode('ocr');
                    }}
                    className="kb-btn-ghost py-2.5 text-xs text-[#D6B77B]"
                  >
                    <ScanText className="inline h-3.5 w-3.5 mr-1" /> Scan New Batch Label
                  </button>
                  <button type="button" onClick={() => { onAddNewBatch?.(lookup.autofill); onClose(); }} className="kb-btn-gold py-2.5 text-xs">
                    <Plus className="inline h-3.5 w-3.5 mr-1" /> Add New Batch
                  </button>
                </div>
              </div>
            )}

            {/* ===================== NOT FOUND / UNAVAILABLE ===================== */}
            {lookup && (lookup.source === 'not_found' || lookup.source === 'catalog_unavailable') && !previewDraft && (
              <div className="space-y-3 rounded-2xl border border-[#FBBF24]/35 bg-[#FBBF24]/10 p-4 text-xs">
                <p className="font-bold text-[#FBBF24]">No catalog match found</p>
                <p className="text-[#F5F1E8]/85">{lookup.message}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCarriedProduct(lookup.autofill);
                      setLookup(null);
                      setScanMode('ocr');
                    }}
                    className="kb-btn-ghost py-2.5 text-xs text-[#D6B77B]"
                  >
                    <ScanText className="inline h-3.5 w-3.5 mr-1" /> Scan Label (OCR)
                  </button>
                  <button type="button" onClick={() => { onAddNewBatch?.(lookup.autofill); onClose(); }} className="kb-btn-gold py-2.5 text-xs">
                    Register Manually (Barcode Pre-Filled)
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
