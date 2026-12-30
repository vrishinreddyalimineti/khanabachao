import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard, Package, ShoppingCart, ClipboardCheck, Tag,
  HeartHandshake, Clock, Bell, Mic, Menu, X, Database, LogOut,
  Store, Plus, Wallet, UserX, Truck, Upload, Globe, Activity, Barcode,
} from 'lucide-react';
import { api, clearStoredAuth, getStoredToken, getStoredUser, setStoredAuth } from './lib/api';
import { useI18n } from './lib/i18n';
import { Toast, Modal } from './components/ui';
import KhanaBachaoLogo from './components/KhanaBachaoLogo';
import VoiceAssistant from './components/VoiceAssistant';
import KhanaBachaoAssistant from './components/KhanaBachaoAssistant';
import AuthModal from './components/AuthModal';
import ProductFormModal from './components/ProductFormModal';
import ScanBarcodeModal from './components/ScanBarcodeModal';
import BatchDetailModal from './components/BatchDetailModal';
import LandingPage from './pages/LandingPage';
import DashboardPage from './pages/DashboardPage';
import InventoryPage from './pages/InventoryPage';
import SalesPage from './pages/SalesPage';
import CustomerRequestsPage from './pages/CustomerRequestsPage';
import BarcodeScannerPage from './pages/BarcodeScannerPage';
import StockVerificationPage from './pages/StockVerificationPage';
import SmartPurchasePlannerPage from './pages/SmartPurchasePlannerPage';
import PurchaseOrdersPage from './pages/PurchaseOrdersPage';
import SuppliersPage from './pages/SuppliersPage';
import ImportDatasetPage from './pages/ImportDatasetPage';
import RescuePlannerPage from './pages/RescuePlannerPage';
import DealsPage from './pages/DealsPage';
import DonationsPage from './pages/DonationsPage';
import ExpiryPage from './pages/ExpiryPage';
import AlertsPage from './pages/AlertsPage';

const NAV_GROUPS = [
  {
    labelKey: 'overview',
    items: [
      { id: 'dashboard', labelKey: 'dashboard', icon: LayoutDashboard },
    ],
  },
  {
    labelKey: 'operations',
    items: [
      { id: 'inventory', labelKey: 'inventory', icon: Package },
      { id: 'barcode', labelKey: 'barcode', icon: Barcode },
      { id: 'sales', labelKey: 'sales', icon: ShoppingCart },
      { id: 'requests', labelKey: 'requests', icon: UserX },
      { id: 'verification', labelKey: 'verification', icon: ClipboardCheck },
    ],
  },
  {
    labelKey: 'intelligence',
    items: [
      { id: 'planner', labelKey: 'planner', icon: Wallet },
      { id: 'rescue', labelKey: 'rescue', icon: ClipboardCheck },
      { id: 'deals', labelKey: 'deals', icon: Tag },
      { id: 'donations', labelKey: 'donations', icon: HeartHandshake },
      { id: 'expiry', labelKey: 'expiry', icon: Clock },
    ],
  },
  {
    labelKey: 'management',
    items: [
      { id: 'suppliers', labelKey: 'suppliers', icon: Truck },
      { id: 'orders', labelKey: 'orders', icon: Truck },
      { id: 'imports', labelKey: 'imports', icon: Upload },
      { id: 'alerts', labelKey: 'alerts', icon: Bell },
    ],
  },
];

export default function App() {
  const { lang, setLang, t } = useI18n();
  const [view, setView] = useState(() => (getStoredToken() ? 'dashboard' : 'landing'));
  const [mobileMenu, setMobileMenu] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [storeForm, setStoreForm] = useState({
    name: '', city: '', default_budget: 2000, default_lead_time_days: 2, review_period_days: 7,
    alert_email: '', alert_phone: '', alert_expiry_days: 7, alert_low_stock_threshold: 5,
    email_alerts_enabled: true, sms_alerts_enabled: true,
  });

  const [user, setUser] = useState(getStoredUser);
  const [health, setHealth] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState({ items: [], total_revenue: 0, total_units: 0 });
  const [expiryData, setExpiryData] = useState(null);
  const [alerts, setAlerts] = useState([]);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [prefillProduct, setPrefillProduct] = useState(null);
  const [prefillDemandName, setPrefillDemandName] = useState('');
  const [viewBatchId, setViewBatchId] = useState(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const showToast = useCallback((tObj) => {
    setToast(tObj);
    setTimeout(() => setToast(null), 5000);
  }, []);

  const resetSessionData = useCallback(() => {
    setDashboard(null);
    setProducts([]);
    setSales({ items: [], total_revenue: 0, total_units: 0 });
    setExpiryData(null);
    setAlerts([]);
    setViewBatchId(null);
    setEditingProduct(null);
    setPrefillProduct(null);
    setPrefillDemandName('');
  }, []);

  const handleLogout = useCallback(() => {
    clearStoredAuth();
    resetSessionData();
    setUser(null);
    setView('landing');
  }, [resetSessionData]);

  const refreshAll = useCallback(async () => {
    api.health().then(setHealth).catch(() => {});
    const token = getStoredToken();
    if (!token) return;
    try {
      const [meRes, d, p, s, e, a] = await Promise.all([
        api.me(),
        api.getDashboard(),
        api.listProducts({ sort: 'fefo' }),
        api.listSales(),
        api.getExpiry(),
        api.listAlerts(),
      ]);
      setUser(meRes.user);
      setStoredAuth(token, meRes.user);
      setStoreForm({
        name: meRes.user?.store?.name || meRes.user?.store_name || '',
        city: meRes.user?.store?.city || '',
        default_budget: meRes.user?.store?.default_budget ?? 2000,
        default_lead_time_days: meRes.user?.store?.default_lead_time_days ?? 2,
        review_period_days: meRes.user?.store?.review_period_days ?? 7,
        alert_email: meRes.user?.store?.alert_email || meRes.user?.email || '',
        alert_phone: meRes.user?.store?.alert_phone || '',
        alert_expiry_days: meRes.user?.store?.alert_expiry_days ?? 7,
        alert_low_stock_threshold: meRes.user?.store?.alert_low_stock_threshold ?? 5,
        email_alerts_enabled: meRes.user?.store?.email_alerts_enabled ?? true,
        sms_alerts_enabled: meRes.user?.store?.sms_alerts_enabled ?? true,
      });
      setDashboard(d);
      setProducts(p.items);
      setSales(s);
      setExpiryData(e);
      setAlerts(a.items);
    } catch (err) {
      if (err.status === 401) {
        handleLogout();
      } else {
        showToast({ type: 'error', title: 'Could not load your account data', message: err.message });
      }
    }
  }, [handleLogout, showToast]);

  useEffect(() => { refreshAll(); }, [refreshAll]);

  const handleOpenWorkspace = (target = 'dashboard') => {
    if (!getStoredToken()) { setAuthOpen(true); return; }
    setView(target);
  };

  const handleSaveProduct = async (payload) => {
    if (editingProduct) {
      await api.updateProduct(editingProduct.id, payload);
      showToast({ type: 'success', title: 'Batch updated' });
    } else {
      await api.createProduct(payload);
      showToast({ type: 'success', title: 'Product saved' });
    }
    setEditingProduct(null);
    await refreshAll();
  };

  const handleRecordSale = async (payload) => {
    const res = await api.recordSale(payload);
    await refreshAll();
    showToast({ type: 'success', title: 'Sale recorded', message: `${res.sale.quantity_sold} sold · Stock left: ${res.product.stock_qty}` });
  };

  const unreadAlerts = alerts.filter((a) => !a.is_read).length;

  if (view === 'landing' || !user) {
    return (
      <>
        <LandingPage onLaunch={handleOpenWorkspace} onOpenAuth={() => setAuthOpen(true)} />
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={async (u) => {
            resetSessionData();
            setUser(u);
            setView('dashboard');
            await refreshAll();
            showToast({ type: 'success', title: `Welcome to KhanaBachao, ${u.full_name}` });
          }}
        />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#101010] text-[#F5F1E8]">
      {/* Obsidian Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.07] bg-[#191919] transition-transform lg:static lg:translate-x-0 ${
          mobileMenu ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-4">
          <KhanaBachaoLogo size={36} subtitle={user.store_name || 'My Store'} />
          <button onClick={() => setMobileMenu(false)} className="text-[#A5A5A5] lg:hidden"><X className="h-5 w-5" /></button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((grp) => (
            <div key={grp.labelKey}>
              <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-widest text-[#707070]">{t(grp.labelKey)}</p>
              <div className="space-y-0.5">
                {grp.items.map(({ id, labelKey, icon: Icon }) => {
                  const active = view === id;
                  return (
                    <button
                      key={id}
                      onClick={() => { setView(id); setMobileMenu(false); }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                        active
                          ? 'bg-[#D6B77B]/15 text-[#D6B77B] ring-1 ring-[#D6B77B]/30'
                          : 'text-[#A5A5A5] hover:bg-white/[0.05] hover:text-[#F5F1E8]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`h-4 w-4 ${active ? 'text-[#D6B77B]' : 'text-[#707070]'}`} />
                        {t(labelKey)}
                      </span>
                      {id === 'alerts' && unreadAlerts > 0 && (
                        <span className="rounded-full bg-[#F87171] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#101010]">{unreadAlerts}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/[0.07] p-3 space-y-2">
          <button onClick={() => setProfileOpen(true)} className="flex w-full items-center gap-2 rounded-xl bg-[#242424] px-3 py-2 text-xs font-semibold text-[#F5F1E8] hover:border-[#D6B77B]/40">
            <Store className="h-4 w-4 text-[#D6B77B]" />
            <span className="truncate">{t('settings')}</span>
          </button>
          <div className="flex items-center gap-1.5 px-2 text-[10px] text-[#A5A5A5]">
            <Database className="h-3.5 w-3.5 text-[#D6B77B]" />
            {health?.database || 'SQLite'} · INR (₹)
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-white/[0.07] bg-[#101010]/90 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileMenu(true)} className="rounded-lg border border-white/10 p-2 text-[#F5F1E8] lg:hidden">
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-base font-extrabold text-[#F5F1E8] sm:text-lg">{t(view) === view ? t('dashboard') : t(view)}</h1>
              <p className="hidden text-[11px] text-[#A5A5A5] sm:block">{user.store_name} · {t('tagline')}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Switcher EN / HI / TE */}
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#191919] px-2 py-1.5 text-xs">
              <Globe className="h-3.5 w-3.5 text-[#D6B77B]" />
              <select value={lang} onChange={(e) => setLang(e.target.value)} className="bg-transparent text-xs font-semibold text-[#F5F1E8] outline-none">
                <option value="en">EN</option>
                <option value="hi">हिन्दी</option>
                <option value="te">తెలుగు</option>
              </select>
            </div>

            <button onClick={() => { setEditingProduct(null); setProductModalOpen(true); }} className="kb-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs">
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t('addProduct')}</span>
            </button>
            <button onClick={() => setVoiceOpen(true)} className="rounded-xl border border-[#D6B77B]/35 bg-[#191919] p-2 text-[#D6B77B] hover:bg-[#242424]" title={t('voiceEntry')}>
              <Mic className="h-4 w-4" />
            </button>
            <button
              onClick={handleLogout}
              className="rounded-xl border border-white/10 bg-[#191919] p-2 text-[#A5A5A5] hover:text-[#F87171]"
              title={t('logout')}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 pb-20">
          {view === 'dashboard' && (
            <DashboardPage
              data={dashboard}
              onAddFirstProduct={() => { setEditingProduct(null); setProductModalOpen(true); }}
              onOpenSmartScan={() => setScanModalOpen(true)}
              onNavigate={setView}
              onViewBatch={(id) => setViewBatchId(id)}
              onOpenVoice={() => setVoiceOpen(true)}
            />
          )}
          {view === 'inventory' && (
            <InventoryPage
              products={products}
              onAddProduct={() => { setEditingProduct(null); setPrefillProduct(null); setProductModalOpen(true); }}
              onScanBarcode={() => setScanModalOpen(true)}
              onImportDataset={() => setView('imports')}
              onEditProduct={(p) => { setEditingProduct(p); setProductModalOpen(true); }}
              onViewProduct={(id) => setViewBatchId(id)}
              onDeleteProduct={async (id) => { await api.deleteProduct(id); await refreshAll(); showToast({ type: 'info', title: 'Batch deleted' }); }}
              onRecordSale={handleRecordSale}
              onRefresh={refreshAll}
            />
          )}
          {view === 'sales' && (
            <SalesPage products={products} sales={sales} salesTrend={dashboard?.sales_trend || []} onRecordSale={handleRecordSale} onAddProduct={() => { setEditingProduct(null); setProductModalOpen(true); }} />
          )}
          {view === 'barcode' && (
            <BarcodeScannerPage
              onAddWithPrefill={(autofill) => {
                setEditingProduct(null);
                setPrefillProduct(autofill);
                setProductModalOpen(true);
              }}
              onDataChanged={refreshAll}
              onNavigate={setView}
              onLogUnmetDemand={(name) => {
                setPrefillDemandName(name);
                setView('requests');
              }}
              onToast={showToast}
            />
          )}
          {view === 'requests' && (
            <CustomerRequestsPage
              products={products}
              prefillProductName={prefillDemandName}
              onToast={showToast}
            />
          )}
          {view === 'verification' && <StockVerificationPage products={products} onDataChanged={refreshAll} onToast={showToast} />}
          {view === 'planner' && <SmartPurchasePlannerPage onOrderCreated={refreshAll} onToast={showToast} />}
          {view === 'orders' && <PurchaseOrdersPage onDataChanged={refreshAll} onToast={showToast} />}
          {view === 'suppliers' && <SuppliersPage onToast={showToast} />}
          {view === 'imports' && (
            <ImportDatasetPage
              onDataChanged={refreshAll}
              onGoToInventory={() => setView('inventory')}
              onToast={showToast}
            />
          )}
          {view === 'rescue' && <RescuePlannerPage onDataChanged={refreshAll} onToast={showToast} onAddProduct={() => { setEditingProduct(null); setProductModalOpen(true); }} />}
          {view === 'deals' && <DealsPage onGoToRescue={() => setView('rescue')} />}
          {view === 'donations' && <DonationsPage products={products} onDataChanged={refreshAll} onToast={showToast} />}
          {view === 'expiry' && (
            <ExpiryPage
              expiryData={expiryData}
              onRunSweep={async () => { setBusy(true); try { const r = await api.runExpirySweep(); await refreshAll(); showToast({ type: 'success', title: `Discounted ${r.newly_discounted_count} eligible batch(es)` }); } finally { setBusy(false); } }}
              onApplyDiscount={async (id, pct) => { try { await api.applyDiscount(id, pct); await refreshAll(); showToast({ type: 'success', title: 'Deal activated' }); } catch (e) { showToast({ type: 'error', title: e.message }); } }}
              busy={busy}
            />
          )}
          {view === 'alerts' && (
            <AlertsPage
              alerts={alerts}
              onMarkRead={async (id) => { await api.markAlertRead(id); await refreshAll(); }}
              onMarkAllRead={async () => { await api.markAllAlertsRead(); await refreshAll(); }}
              onRunSweep={async () => { await api.runExpirySweep(); await refreshAll(); }}
              onApplyDiscount={async (id, pct) => { await api.applyDiscount(id, pct); await refreshAll(); }}
              onOpenSettings={() => setProfileOpen(true)}
              onRefresh={refreshAll}
              onToast={showToast}
              busy={busy}
            />
          )}
        </main>
      </div>

      {mobileMenu && <div onClick={() => setMobileMenu(false)} className="fixed inset-0 z-30 bg-black/60 lg:hidden" />}

      <ScanBarcodeModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        onSelectExistingBatch={(batchId) => setViewBatchId(batchId)}
        onAddNewBatch={(autofill) => {
          setEditingProduct(null);
          setPrefillProduct(autofill);
          setProductModalOpen(true);
        }}
        onBulkSaved={refreshAll}
        onToast={showToast}
      />

      <ProductFormModal
        open={productModalOpen}
        editingProduct={editingProduct}
        prefillData={prefillProduct}
        onOpenScanner={() => setScanModalOpen(true)}
        onClose={() => { setProductModalOpen(false); setEditingProduct(null); setPrefillProduct(null); }}
        onSave={handleSaveProduct}
      />
      <BatchDetailModal open={Boolean(viewBatchId)} productId={viewBatchId} onClose={() => setViewBatchId(null)} onUpdated={refreshAll} onToast={showToast} />

      <Modal open={profileOpen} onClose={() => setProfileOpen(false)} title="Store Settings" subtitle="Defaults & Email/Mobile Expiry + Stock Alerts">
        <form onSubmit={async (e) => {
          e.preventDefault();
          await api.updateStore({
            ...storeForm,
            default_budget: Number(storeForm.default_budget),
            default_lead_time_days: Number(storeForm.default_lead_time_days),
            review_period_days: Number(storeForm.review_period_days),
            alert_expiry_days: Number(storeForm.alert_expiry_days),
            alert_low_stock_threshold: Number(storeForm.alert_low_stock_threshold),
          });
          await refreshAll();
          setProfileOpen(false);
          showToast({ type: 'success', title: 'Store & alert settings saved' });
        }} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Store Name</label>
            <input required value={storeForm.name} onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })} className="kb-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">City</label>
              <input value={storeForm.city} onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })} className="kb-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Default Budget (₹)</label>
              <input type="number" min="0" value={storeForm.default_budget} onChange={(e) => setStoreForm({ ...storeForm, default_budget: e.target.value })} className="kb-input font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Default Lead Time (days)</label>
              <input type="number" min="0" value={storeForm.default_lead_time_days} onChange={(e) => setStoreForm({ ...storeForm, default_lead_time_days: e.target.value })} className="kb-input font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Coverage Period (days)</label>
              <input type="number" min="1" value={storeForm.review_period_days} onChange={(e) => setStoreForm({ ...storeForm, review_period_days: e.target.value })} className="kb-input font-mono" />
            </div>
          </div>

          <div className="border-t border-white/10 pt-3 space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#D6B77B]">Expiry &amp; Low-Stock Alert Recipients</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Alert Email</label>
                <input type="email" placeholder="owner@example.com" value={storeForm.alert_email} onChange={(e) => setStoreForm({ ...storeForm, alert_email: e.target.value })} className="kb-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Mobile Number (with +91)</label>
                <input type="tel" placeholder="+919876543210" value={storeForm.alert_phone} onChange={(e) => setStoreForm({ ...storeForm, alert_phone: e.target.value })} className="kb-input font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Alert Days Before Expiry</label>
                <input type="number" min="1" max="60" value={storeForm.alert_expiry_days} onChange={(e) => setStoreForm({ ...storeForm, alert_expiry_days: e.target.value })} className="kb-input font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A5A5A5]">Low-Stock Threshold</label>
                <input type="number" min="0" value={storeForm.alert_low_stock_threshold} onChange={(e) => setStoreForm({ ...storeForm, alert_low_stock_threshold: e.target.value })} className="kb-input font-mono" />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-[#F5F1E8]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={storeForm.email_alerts_enabled} onChange={(e) => setStoreForm({ ...storeForm, email_alerts_enabled: e.target.checked })} className="accent-[#D6B77B]" />
                Send Email Alerts
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={storeForm.sms_alerts_enabled} onChange={(e) => setStoreForm({ ...storeForm, sms_alerts_enabled: e.target.checked })} className="accent-[#D6B77B]" />
                Send Mobile SMS Alerts
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProfileOpen(false)} className="kb-btn-ghost px-4 py-2 text-xs">Cancel</button>
            <button type="submit" className="kb-btn-gold px-5 py-2 text-xs">Save Settings</button>
          </div>
        </form>
      </Modal>

      <VoiceAssistant
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onNavigate={setView}
        onOpenProductForm={(extracted) => {
          setEditingProduct(null);
          setPrefillProduct(extracted);
          setVoiceOpen(false);
          setProductModalOpen(true);
        }}
        onToast={showToast}
      />
      <KhanaBachaoAssistant />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
