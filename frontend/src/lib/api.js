const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'kb_access_token';
const USER_KEY = 'kb_user';

// Also support legacy token keys transparently so existing sessions survive rename!
export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('shelflife_access_token') || '';
}

export function setStoredAuth(token, user) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('shelflife_access_token');
  localStorage.removeItem('shelflife_user');
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY) || localStorage.getItem('shelflife_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      detail = Array.isArray(body.detail) ? body.detail.map((e) => e.msg || String(e)).join('; ') : body.detail || detail;
    } catch {
      // ignore
    }
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const api = {
  health: () => request('/api/health'),
  login: (email, password) => request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (payload) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => request('/api/auth/me'),
  updateStore: (payload) => request('/api/store', { method: 'PUT', body: JSON.stringify(payload) }),

  getDashboard: () => request('/api/dashboard'),
  getTodayActions: () => request('/api/today-actions'),
  getActivity: () => request('/api/activity'),

  listProducts: (params = {}) => {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.category && params.category !== 'All') q.set('category', params.category);
    if (params.risk && params.risk !== 'All') q.set('risk', params.risk);
    if (params.sort) q.set('sort', params.sort);
    return request(`/api/products${q.toString() ? `?${q}` : ''}`);
  },
  getProduct: (id) => request(`/api/products/${id}`),
  createProduct: (payload) => request('/api/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateProduct: (id, payload) => request(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  addStock: (id, quantity, reason = 'Stock replenishment') =>
    request(`/api/products/${id}/add-stock`, { method: 'POST', body: JSON.stringify({ quantity, reason }) }),
  updateSalesHistory: (id, sales_history_7d) =>
    request(`/api/products/${id}/sales-history`, { method: 'POST', body: JSON.stringify({ sales_history_7d }) }),
  deleteProduct: (id) => request(`/api/products/${id}`, { method: 'DELETE' }),
  applyDiscount: (id, discount_percent = 50, reason = 'Manager deal') =>
    request(`/api/products/${id}/apply-discount`, { method: 'POST', body: JSON.stringify({ discount_percent, reason }) }),
  donateProduct: (id, payload = {}) => request(`/api/products/${id}/donate`, { method: 'POST', body: JSON.stringify(payload) }),

  listSales: () => request('/api/sales'),
  recordSale: (payload) => request('/api/sales', { method: 'POST', body: JSON.stringify(payload) }),
  checkoutSales: (items) => request('/api/sales/checkout', { method: 'POST', body: JSON.stringify({ items }) }),

  listRequests: () => request('/api/requests'),
  createRequest: (payload) => request('/api/requests', { method: 'POST', body: JSON.stringify(payload) }),
  deleteRequest: (id) => request(`/api/requests/${id}`, { method: 'DELETE' }),
  lookupBarcodeSmart: (barcode) => request(`/api/barcode/lookup/${encodeURIComponent(barcode)}`),
  getOcrStatus: () => request('/api/ocr/status'),
  parseOcrLabel: (raw_text) => request('/api/ocr/parse-label', { method: 'POST', body: JSON.stringify({ raw_text }) }),
  parseOcrVision: (image_base64, mime_type = 'image/jpeg') =>
    request('/api/ocr/vision', { method: 'POST', body: JSON.stringify({ image_base64, mime_type }) }),
  suggestProducts: (q = '') => request(`/api/products/suggest?q=${encodeURIComponent(q)}`),
  bulkSaveProducts: (items) => request('/api/products/bulk-save', { method: 'POST', body: JSON.stringify({ items }) }),

  listSuppliers: () => request('/api/suppliers'),
  createSupplier: (payload) => request('/api/suppliers', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSupplier: (id) => request(`/api/suppliers/${id}`, { method: 'DELETE' }),

  getForecasts: () => request('/api/forecasts'),
  getBudget: () => request('/api/budget'),
  setBudget: (allocated_amount, period_type = 'weekly') =>
    request('/api/budget', { method: 'PUT', body: JSON.stringify({ allocated_amount, period_type }) }),
  generatePurchasePlan: (available_budget) =>
    request('/api/planner/generate', { method: 'POST', body: JSON.stringify({ available_budget }) }),

  listPurchaseOrders: () => request('/api/purchase-orders'),
  createPurchaseOrder: (payload) => request('/api/purchase-orders', { method: 'POST', body: JSON.stringify(payload) }),
  receivePOItem: (orderId, item_id, quantity_received) =>
    request(`/api/purchase-orders/${orderId}/receive`, { method: 'POST', body: JSON.stringify({ item_id, quantity_received }) }),
  cancelPO: (orderId) => request(`/api/purchase-orders/${orderId}/cancel`, { method: 'POST' }),

  listVerifications: () => request('/api/verifications'),
  createVerification: (payload) => request('/api/verifications', { method: 'POST', body: JSON.stringify(payload) }),

  listWasteRecords: () => request('/api/waste-records'),
  createWasteRecord: (payload) => request('/api/waste-records', { method: 'POST', body: JSON.stringify(payload) }),

  listImports: () => request('/api/imports'),
  parseImportFile: async (file) => {
    const token = getStoredToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`${API_BASE}/api/imports/parse-file`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!res.ok) {
      let detail = `Failed to parse file (${res.status})`;
      try {
        const b = await res.json();
        detail = b.detail || detail;
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    return res.json();
  },
  importDataset: (payload) => request('/api/imports', { method: 'POST', body: JSON.stringify(payload) }),

  getRescuePlans: () => request('/api/rescue-plans'),
  createRescuePlan: (payload) => request('/api/rescue-plans', { method: 'POST', body: JSON.stringify(payload) }),
  approveRescuePlan: (id) => request(`/api/rescue-plans/${id}/approve`, { method: 'POST' }),
  rejectRescuePlan: (id) => request(`/api/rescue-plans/${id}/reject`, { method: 'POST' }),
  listDeals: () => request('/api/deals'),
  listDonations: () => request('/api/donations'),

  getExpiry: () => request('/api/expiry'),
  listAlerts: () => request('/api/alerts'),
  getAlertSettings: () => request('/api/alerts/settings'),
  checkAndNotifyAlerts: () => request('/api/alerts/check-and-notify', { method: 'POST' }),
  testAlertDelivery: () => request('/api/alerts/test-delivery', { method: 'POST' }),
  markAlertRead: (id) => request(`/api/alerts/${id}/read`, { method: 'POST' }),
  markAllAlertsRead: () => request('/api/alerts/read-all', { method: 'POST' }),
  runExpirySweep: () => request('/api/alerts/run-sweep', { method: 'POST' }),

  askAssistant: (question) => request('/api/assistant/query', { method: 'POST', body: JSON.stringify({ question }) }),
  voiceMultilingual: (transcript, language = 'en-IN') =>
    request('/api/voice/multilingual', { method: 'POST', body: JSON.stringify({ transcript, language }) }),
};
