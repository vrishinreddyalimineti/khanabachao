import React, { useEffect, useMemo, useState } from 'react';
import {
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  FileSpreadsheet,
  Loader2,
  Package,
} from 'lucide-react';
import { api } from '../lib/api';

const FIELD_DEFS = {
  inventory: [
    { key: 'name', label: 'Product Name', required: true, aliases: ['name', 'item_name', 'product_name', 'product', 'item', 'title'] },
    { key: 'quantity', label: 'Quantity / Stock', required: true, aliases: ['quantity', 'stock', 'stock_qty', 'qty', 'count', 'units'] },
    { key: 'selling_price', label: 'Selling Price / MRP (₹)', required: true, aliases: ['selling_price', 'mrp', 'price', 'original_price', 'rate', 'sp'] },
    { key: 'purchase_price', label: 'Purchase Price / Cost (₹)', required: false, aliases: ['purchase_price', 'cost', 'cost_price', 'cp', 'buying_price'] },
    { key: 'sku', label: 'SKU / Code', required: false, aliases: ['sku', 'code', 'item_code', 'product_id'] },
    { key: 'barcode', label: 'Barcode / EAN', required: false, aliases: ['barcode', 'ean', 'upc', 'gtin'] },
    { key: 'category', label: 'Category', required: false, aliases: ['category', 'dept', 'department', 'group'] },
    { key: 'brand', label: 'Brand', required: false, aliases: ['brand', 'manufacturer', 'company'] },
    { key: 'batch_number', label: 'Batch Number', required: false, aliases: ['batch_number', 'batch', 'lot', 'batch_no'] },
    { key: 'unit', label: 'Unit', required: false, aliases: ['unit', 'uom', 'measure'] },
    { key: 'expiry_date', label: 'Expiry / Cutoff Date', required: false, aliases: ['expiry_date', 'expiry', 'exp', 'exp_date', 'best_before', 'sale_cutoff_at'] },
    { key: 'supplier', label: 'Supplier', required: false, aliases: ['supplier', 'vendor', 'distributor'] },
  ],
  sales: [
    { key: 'product_name', label: 'Product Name / SKU', required: true, aliases: ['product_name', 'name', 'item_name', 'sku', 'product'] },
    { key: 'sale_date', label: 'Sale Date', required: true, aliases: ['sale_date', 'date', 'sold_date'] },
    { key: 'quantity_sold', label: 'Quantity Sold', required: true, aliases: ['quantity_sold', 'sold_quantity', 'qty', 'quantity', 'sold'] },
  ],
  suppliers: [
    { key: 'name', label: 'Supplier Name', required: true, aliases: ['name', 'supplier_name', 'vendor'] },
    { key: 'contact_number', label: 'Contact Number', required: false, aliases: ['contact_number', 'phone', 'mobile', 'contact'] },
    { key: 'address', label: 'Address', required: false, aliases: ['address', 'location', 'city'] },
    { key: 'lead_time_days', label: 'Lead Time (days)', required: false, aliases: ['lead_time_days', 'lead_time'] },
    { key: 'min_order_qty', label: 'Min Order Qty', required: false, aliases: ['min_order_qty', 'moq'] },
    { key: 'delivery_charge', label: 'Delivery Charge (₹)', required: false, aliases: ['delivery_charge', 'delivery_fee', 'shipping'] },
  ],
  requests: [
    { key: 'product_name', label: 'Product Name', required: true, aliases: ['product_name', 'name', 'item_name'] },
    { key: 'requested_qty', label: 'Requested Qty', required: true, aliases: ['requested_qty', 'requested', 'qty'] },
    { key: 'fulfilled_qty', label: 'Fulfilled Qty', required: false, aliases: ['fulfilled_qty', 'fulfilled'] },
    { key: 'unit_price', label: 'Est. Unit Price (₹)', required: false, aliases: ['unit_price', 'price', 'mrp'] },
    { key: 'reason', label: 'Reason', required: false, aliases: ['reason', 'note'] },
  ],
};

function autoMapHeaders(headers, datasetType) {
  const mapping = {};
  const defs = FIELD_DEFS[datasetType] || [];
  const lowerMap = headers.map((h) => ({ orig: h, low: h.toLowerCase().replace(/[^a-z0-9_]/g, '_') }));

  for (const def of defs) {
    const exact = lowerMap.find((h) => def.aliases.includes(h.low));
    if (exact) {
      mapping[def.key] = exact.orig;
      continue;
    }
    const partial = lowerMap.find((h) => def.aliases.some((a) => h.low.includes(a)));
    if (partial) {
      mapping[def.key] = partial.orig;
    } else {
      mapping[def.key] = '';
    }
  }
  return mapping;
}

export default function ImportDatasetPage({ onDataChanged, onGoToInventory, onToast }) {
  const [datasetType, setDatasetType] = useState('inventory');
  const [mode, setMode] = useState('append');
  const [dragActive, setDragActive] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState([]);
  const [rawRows, setRawRows] = useState([]);
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);

  const loadHistory = async () => setHistory((await api.listImports()).items);
  useEffect(() => { loadHistory(); }, []);

  useEffect(() => {
    if (headers.length > 0) {
      setMapping(autoMapHeaders(headers, datasetType));
    }
  }, [datasetType, headers]);

  const handleSelectedFile = async (file) => {
    if (!file) return;
    setParsing(true);
    setResult(null);
    try {
      const parsed = await api.parseImportFile(file);
      setFileName(parsed.file_name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapHeaders(parsed.headers, datasetType));
      onToast?.({
        type: 'success',
        title: `Loaded ${parsed.total_rows} row(s)`,
        message: `Auto-mapped columns from ${parsed.file_name}. Review preview and click Import.`,
      });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Could not read file', message: err.message });
    } finally {
      setParsing(false);
    }
  };

  const mappedRows = useMemo(() => {
    const defs = FIELD_DEFS[datasetType] || [];
    return rawRows.map((raw) => {
      const obj = {};
      defs.forEach((d) => {
        const col = mapping[d.key];
        obj[d.key] = col ? raw[col] ?? '' : '';
      });
      return obj;
    });
  }, [rawRows, mapping, datasetType]);

  const previewValidation = useMemo(() => {
    const defs = FIELD_DEFS[datasetType] || [];
    return mappedRows.slice(0, 20).map((row) => {
      const issues = [];
      for (const d of defs) {
        if (d.required && String(row[d.key] ?? '').trim() === '') {
          issues.push(`Missing ${d.label}`);
        }
      }
      if (datasetType === 'inventory') {
        const q = Number(String(row.quantity).replace(/[₹,]/g, ''));
        const sp = Number(String(row.selling_price).replace(/[₹,]/g, ''));
        if (row.quantity !== '' && (Number.isNaN(q) || q < 0)) issues.push('Invalid qty');
        if (row.selling_price !== '' && (Number.isNaN(sp) || sp <= 0)) issues.push('Invalid price');
      }
      return { row, valid: issues.length === 0, issues };
    });
  }, [mappedRows, datasetType]);

  const confirmImport = async () => {
    if (mappedRows.length === 0) return;
    setImporting(true);
    try {
      const res = await api.importDataset({
        dataset_type: datasetType,
        file_name: fileName || 'bulk_import.csv',
        mode,
        rows: mappedRows,
      });
      setResult(res);
      setRawRows([]);
      setHeaders([]);
      setFileName('');
      await loadHistory();
      await onDataChanged?.();
      onToast?.({
        type: 'success',
        title: `Bulk import complete!`,
        message: `${res.imported} record(s) saved into your store${datasetType === 'inventory' ? ' Inventory' : ''}.`,
      });
    } catch (err) {
      onToast?.({ type: 'error', title: 'Import blocked', message: err.message });
    } finally {
      setImporting(false);
    }
  };

  const downloadRejectedCsv = () => {
    if (!result?.rejected?.length) return;
    const header = 'Row,Error,RawData\n';
    const body = result.rejected
      .map((r) => `${r.row},"${String(r.error).replace(/"/g, '""')}","${JSON.stringify(r.data).replace(/"/g, '""')}"`)
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'khanabachao-rejected-rows.csv';
    a.click();
  };

  const downloadTemplate = (type) => {
    const map = {
      inventory:
        'name,sku,category,quantity,unit,purchase_price,selling_price,expiry_date,batch_number,supplier,barcode\n' +
        'Amul Taaza Milk 500ml,MILK-500,Dairy,20,packets,24,30,2027-01-05,AMUL-01,Amul Distributor,8901262150118\n' +
        'Modern White Bread 400g,BRD-400,Bakery,12,packets,28,38,2027-01-03,MOD-02,City Bakery,\n' +
        'Farm Fresh Eggs (Tray),EGG-12,Dairy,8,dozens,66,84,2027-01-12,EGG-03,Venky Poultry,\n' +
        'Sona Masoori Rice 1kg,RICE-1KG,Grains & Staples,40,kg,48,62,2027-06-30,RICE-04,Sri Laxmi Grains,\n' +
        'Aashirvaad Atta 5kg,ATTA-5KG,Grains & Staples,10,packets,215,255,2027-05-15,ATTA-05,ITC Wholesale,8901725121136\n' +
        'Fortune Sunflower Oil 1L,OIL-1L,Grains & Staples,18,litres,128,155,2027-07-01,OIL-06,Metro Cash & Carry,\n',
      sales:
        'product_name,sale_date,quantity_sold\nAmul Taaza Milk 500ml,2026-12-28,12\nAmul Taaza Milk 500ml,2026-12-29,15\nModern White Bread 400g,2026-12-29,7\n',
      suppliers:
        'name,contact_number,address,lead_time_days,min_order_qty,delivery_charge\nAmul Distributor,9876543210,Begum Bazar,1,5,40\nSri Laxmi Grains,9848011223,Malakpet,3,10,120\n',
    };
    const blob = new Blob([map[type]], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `khanabachao-template-${type}.csv`;
    a.click();
  };

  const activeDefs = FIELD_DEFS[datasetType] || [];

  return (
    <div className="space-y-6">
      <div className="kb-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#F5F1E8]">
              <FileSpreadsheet className="h-5 w-5 text-[#D6B77B]" />
              Bulk Import Dataset (CSV &amp; Excel .xlsx)
            </h2>
            <p className="mt-0.5 text-xs text-[#A5A5A5]">
              Upload hundreds or thousands of products in one click. Map columns visually, validate rows, and display them straight in Inventory.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/downloads/khanabachao_50_products.pdf"
              download="khanabachao_50_products.pdf"
              className="kb-btn-gold inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
            >
              <Download className="h-3.5 w-3.5" /> 50 Products (.pdf)
            </a>
            <a
              href="/downloads/khanabachao_50_products.csv"
              download="khanabachao_50_products.csv"
              className="kb-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
            >
              <Download className="h-3.5 w-3.5 text-[#D6B77B]" /> 50 Products (.csv)
            </a>
            {['inventory', 'sales', 'suppliers'].map((t) => (
              <button
                key={t}
                onClick={() => downloadTemplate(t)}
                className="kb-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
              >
                <Download className="h-3.5 w-3.5 text-[#D6B77B]" /> {t} template
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#A5A5A5]">Dataset Type</label>
            <select value={datasetType} onChange={(e) => setDatasetType(e.target.value)} className="kb-input">
              <option value="inventory">Product Inventory (Shows in Inventory)</option>
              <option value="sales">Historical Sales (Does NOT deduct stock)</option>
              <option value="suppliers">Supplier Data</option>
              <option value="requests">Customer Demand Requests</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#A5A5A5]">Duplicate SKU Handling</label>
            <select value={mode} onChange={(e) => setMode(e.target.value)} className="kb-input">
              <option value="append">Append new products (skip/reject duplicates)</option>
              <option value="update">Update existing SKUs with new values</option>
            </select>
          </div>
        </div>

        {/* Drag & Drop Zone */}
        <label
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed py-10 text-center transition ${
            dragActive ? 'border-[#D6B77B] bg-[#D6B77B]/10' : 'border-[#D6B77B]/35 bg-[#191919] hover:border-[#D6B77B]'
          }`}
        >
          {parsing ? (
            <Loader2 className="h-9 w-9 animate-spin text-[#D6B77B]" />
          ) : (
            <Upload className="h-9 w-9 text-[#D6B77B]" />
          )}
          <p className="mt-2.5 text-sm font-bold text-[#F5F1E8]">
            {parsing ? 'Reading spreadsheet…' : fileName || 'Drag & drop or click to upload .CSV or .XLSX'}
          </p>
          <p className="mt-1 text-xs text-[#A5A5A5]">
            Auto-maps flexible headers (Item_Name, Stock, MRP, Cost, Expiry, Batch, Barcode, Supplier, etc.)
          </p>
          <input
            type="file"
            accept=".csv,.xlsx,.xlsm,.tsv"
            onChange={(e) => handleSelectedFile(e.target.files?.[0])}
            className="hidden"
          />
        </label>

        {/* Visual Column Mapping */}
        {headers.length > 0 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#191919] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#D6B77B]">
                  Step 1 — Confirm Column Mapping ({rawRows.length} rows ready)
                </h3>
                <button
                  onClick={confirmImport}
                  disabled={importing}
                  className="kb-btn-gold inline-flex items-center gap-1.5 px-5 py-2 text-xs"
                >
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {importing ? 'Importing Bulk Data…' : `Import ${rawRows.length} Rows`}
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {activeDefs.map((def) => (
                  <div key={def.key}>
                    <label className="mb-1 block text-[10px] font-semibold text-[#A5A5A5]">
                      {def.label} {def.required && <span className="text-[#F87171]">*</span>}
                    </label>
                    <select
                      value={mapping[def.key] || ''}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [def.key]: e.target.value }))}
                      className="w-full rounded-lg border border-white/10 bg-[#242424] px-2.5 py-1.5 text-xs text-[#F5F1E8] outline-none focus:border-[#D6B77B]"
                    >
                      <option value="">— Not mapped —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            {/* Table Preview (first 20 rows) */}
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#191919]">
              <div className="border-b border-white/[0.07] px-4 py-2.5 text-xs font-bold text-[#F5F1E8]">
                Step 2 — Preview (First {previewValidation.length} of {rawRows.length} rows)
              </div>
              <div className="max-h-72 overflow-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="sticky top-0 bg-[#242424] text-[10px] uppercase text-[#A5A5A5]">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Status</th>
                      {activeDefs.slice(0, 6).map((d) => (
                        <th key={d.key} className="px-3 py-2">{d.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {previewValidation.map((item, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-mono text-[#A5A5A5]">{i + 1}</td>
                        <td className="px-3 py-2">
                          {item.valid ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#4ADE80]/15 px-2 py-0.5 text-[10px] font-bold text-[#4ADE80]">
                              <CheckCircle2 className="h-3 w-3" /> Valid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F87171]/15 px-2 py-0.5 text-[10px] font-bold text-[#F87171]" title={item.issues.join(', ')}>
                              <AlertCircle className="h-3 w-3" /> {item.issues[0]}
                            </span>
                          )}
                        </td>
                        {activeDefs.slice(0, 6).map((d) => (
                          <td key={d.key} className="px-3 py-2 font-mono text-[#F5F1E8]">
                            {String(item.row[d.key] ?? '') || <span className="text-[#666]">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Result Banner + Jump straight to Inventory */}
        {result && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#4ADE80]/40 bg-[#4ADE80]/10 p-5">
            <div className="text-sm text-[#F5F1E8]">
              <p className="font-extrabold text-[#4ADE80]">
                Imported {result.imported} row(s) successfully!
              </p>
              <p className="mt-0.5 text-xs text-[#A5A5A5]">
                Total rows: {result.summary.total_rows} · Updated: {result.updated || 0} · Rejected: {result.rejected_count}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {result.rejected_count > 0 && (
                <button onClick={downloadRejectedCsv} className="kb-btn-ghost inline-flex items-center gap-1.5 px-3.5 py-2 text-xs text-[#F87171]">
                  <Download className="h-3.5 w-3.5" /> Rejected Rows (.csv)
                </button>
              )}
              <button onClick={onGoToInventory} className="kb-btn-gold inline-flex items-center gap-1.5 px-5 py-2.5 text-xs">
                <Package className="h-4 w-4" /> View in Inventory <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Import History */}
      <div className="kb-card p-5">
        <h3 className="text-sm font-bold text-[#F5F1E8]">Import History ({history.length})</h3>
        <div className="mt-3 space-y-2 text-xs">
          {history.length === 0 ? (
            <p className="text-[#A5A5A5]">No datasets imported yet.</p>
          ) : (
            history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#191919] px-4 py-2.5">
                <span className="font-semibold text-[#F5F1E8]">
                  {h.file_name} <span className="ml-2 rounded bg-[#D6B77B]/15 px-2 py-0.5 text-[10px] uppercase text-[#D6B77B]">{h.dataset_type}</span>
                </span>
                <span className="font-mono text-[#4ADE80]">
                  {h.imported_rows}/{h.total_rows} imported
                  {h.rejected_rows > 0 && <span className="ml-2 text-[#F87171]">({h.rejected_rows} rejected)</span>}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
