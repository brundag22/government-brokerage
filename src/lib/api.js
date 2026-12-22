import { demoRequest, resetDemoDb } from './demoApi.js';
import { generateQrSvg } from './qr.js';

let _runtimeDemoMode = false;
let _probed = false;

/** Convert any "/api/..." path into relative "./api/..." so hosting under subpaths (e.g. GitHub Pages) works cleanly. */
function toRelativeApiUrl(apiPath) {
  if (apiPath.startsWith('./')) return apiPath;
  if (apiPath.startsWith('/')) return `.${apiPath}`;
  return `./${apiPath}`;
}

export function isDemoMode() {
  return _runtimeDemoMode;
}

/**
 * Probe `./api/health` on app load.
 * If a live GovBridge backend responds with HTTP 200 JSON `{ ok: true }`, run in live mode.
 * Otherwise (GitHub Pages, Wasmer Edge static host, etc.), fall back cleanly to the localStorage demo emulator.
 */
export async function probeBackendHealth({ timeoutMs = 2500 } = {}) {
  if (_probed) return !_runtimeDemoMode;
  _probed = true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('./api/health', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = await res.json();
      if (data && data.ok === true) {
        _runtimeDemoMode = false;
        return true;
      }
    }
    _runtimeDemoMode = true;
    return false;
  } catch {
    _runtimeDemoMode = true;
    return false;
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
  return resetDemoDb();
}

export async function apiRequest(path, { method = 'GET', body = null, isFormData = false } = {}) {
  const token = getToken();

  if (_runtimeDemoMode) {
    return demoRequest(method, path, { body, token, isFormData });
  }

  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!isFormData && body !== null) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(toRelativeApiUrl(path), {
    method,
    headers,
    body: isFormData ? body : body !== null ? JSON.stringify(body) : undefined,
  });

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
  if (_runtimeDemoMode) {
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
  if (_runtimeDemoMode) {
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
  if (_runtimeDemoMode) {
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
  if (_runtimeDemoMode) {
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
