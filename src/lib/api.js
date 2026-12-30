import { demoRequest, resetDemoDb } from './demoApi.js';
import { generateQrSvg } from './qr.js';

// Explicit opt-in DEMO flag injected by Vite (false by default in production live builds).
// Can also be read from process.env during Node tests.
function readInitialDemoFlag() {
  if (typeof __DEMO_FLAG__ !== 'undefined') {
    return Boolean(__DEMO_FLAG__);
  }
  return false;
}

const DEMO_FLAG_ENABLED = readInitialDemoFlag();
let _demoOverrideForTests = null;

/** Internal helper for deterministic tests; never used by app UI. */
export function __setDemoModeForTests(flag) {
  _demoOverrideForTests = flag === null ? null : Boolean(flag);
}

/** True ONLY when built/started with the explicit DEMO flag (never via silent fallback). */
export function isDemoMode() {
  if (_demoOverrideForTests !== null) return _demoOverrideForTests;
  return DEMO_FLAG_ENABLED;
}

/** Convert any "/api/..." path into relative "./api/..." so subpath hosting works cleanly. */
function toRelativeApiUrl(apiPath) {
  if (apiPath.startsWith('./')) return apiPath;
  if (apiPath.startsWith('/')) return `.${apiPath}`;
  return `./${apiPath}`;
}

/**
 * Probe `./api/health` on app load.
 * - If the explicit DEMO flag is ON, returns `{ ok: true, mode: 'demo' }` without calling the server.
 * - Otherwise (production live mode), checks `./api/health` and returns `{ ok: false, mode: 'live', error }`
 *   on any network error, timeout, or non-JSON / non-ok response. NEVER silently falls back to demo mode.
 */
export async function probeBackendHealth({ timeoutMs = 4000, fetchImpl = globalThis.fetch } = {}) {
  if (isDemoMode()) {
    return { ok: true, mode: 'demo', error: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl('./api/health', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const ct = res.headers?.get?.('content-type') || '';
    if (!res.ok) {
      return {
        ok: false,
        mode: 'live',
        error: `The GovBridge server returned HTTP ${res.status}. Please try again shortly.`,
      };
    }
    if (!ct.includes('application/json')) {
      return {
        ok: false,
        mode: 'live',
        error: 'The GovBridge API is not responding with JSON at ./api/health. Ensure the Node server is running.',
      };
    }
    const data = await res.json();
    if (data && data.ok === true) {
      return { ok: true, mode: 'live', error: null };
    }
    return {
      ok: false,
      mode: 'live',
      error: 'The GovBridge server reported an unhealthy status.',
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      mode: 'live',
      error: isTimeout
        ? 'Timed out while connecting to the GovBridge server. Please check that the server is running and retry.'
        : 'Cannot reach the GovBridge server. Please check your connection or make sure the backend is running.',
    };
  } finally {
    clearTimeout(timer);
  }
}

const TOKEN_KEY = 'govbridge_token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function resetDemoData() {
  if (!isDemoMode()) {
    throw new Error('Demo reset is disabled in live mode.');
  }
  return resetDemoDb();
}

export async function apiRequest(path, { method = 'GET', body = null, isFormData = false, headers: additionalHeaders = {} } = {}) {
  const token = getToken();

  if (isDemoMode()) {
    return demoRequest(method, path, { body, token, isFormData });
  }

  const headers = { ...additionalHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!isFormData && body !== null) {
    headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(toRelativeApiUrl(path), {
      method,
      headers,
      body: isFormData ? body : body !== null ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('Cannot reach the GovBridge server. Please check that the server is running and try again.');
    err.status = 0;
    err.isNetworkError = true;
    throw err;
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore non-json error
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  return res;
}

export async function fetchQrSvg(refId) {
  if (isDemoMode()) {
    return generateQrSvg(`GOVBRIDGE:${refId}`, 156);
  }
  try {
    const res = await fetch(toRelativeApiUrl(`/api/public/qr/${encodeURIComponent(refId)}`));
    if (!res.ok) throw new Error('QR unavailable');
    return res.text();
  } catch {
    return generateQrSvg(`GOVBRIDGE:${refId}`, 156);
  }
}

export async function fetchDocumentPreviewUrl(doc) {
  if (isDemoMode()) {
    if (doc.data_url) return doc.data_url;
    const res = await apiRequest(`/api/documents/${doc.id}/file`);
    return res.dataUrl || '';
  }
  const token = getToken();
  const res = await fetch(toRelativeApiUrl(`/api/documents/${doc.id}/file`), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Failed to load document preview');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchCertificatePreviewUrl(request) {
  if (isDemoMode()) {
    if (request.certificate_data_url) return request.certificate_data_url;
    const res = await apiRequest(`/api/documents/certificate/${request.id}`);
    return res.dataUrl || '';
  }
  const token = getToken();
  const res = await fetch(toRelativeApiUrl(`/api/documents/certificate/${request.id}`), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Certificate unavailable');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadAdminExport() {
  if (isDemoMode()) {
    const res = await apiRequest('/api/admin/export/xlsx');
    const blob = new Blob([res.demoExportCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { mode: 'demo', filename: res.filename };
  }

  const token = getToken();
  const res = await fetch(toRelativeApiUrl('/api/admin/export/xlsx'), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Failed to export Excel report');
  const blob = await res.blob();
  const filename = `govbridge-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { mode: 'live', filename };
}
