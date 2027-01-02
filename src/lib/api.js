import { useCallback, useEffect, useState } from 'react';

// The admin area and the customer site keep separate sign-ins, so a staff member can test the customer app too.
const KEY = { staff: 'bg_staff_token', customer: 'bg_customer_token' };
export const area = () => (location.pathname.startsWith('/admin') ? 'staff' : 'customer');
export const token = {
  get: (k = area()) => localStorage.getItem(KEY[k]),
  set: (k, v) => (v ? localStorage.setItem(KEY[k], v) : localStorage.removeItem(KEY[k])),
};

// The staff app (a separate Android app for the yard team) opens straight into the admin area.
export const STAFF_APP = import.meta.env.VITE_APP_KIND === 'staff';
export const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

export async function api(url, { method = 'GET', body } = {}) {
  const kind = area();
  const t = token.get(kind);
  const res = await fetch(BASE + '/api' + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: 'Bearer ' + t } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && t && !url.startsWith('/auth/')) {
    token.set(kind, null);
    location.href = kind === 'staff' ? '/admin/login' : '/login';
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}
export const post = (url, body) => api(url, { method: 'POST', body: body || {} });
export const put = (url, body) => api(url, { method: 'PUT', body: body || {} });
export const del = (url) => api(url, { method: 'DELETE' });

// w = the width the picture is shown at: the server then sends a small WebP copy instead of the full photo.
export const fileUrl = (id, w) => (id ? `${BASE}/api/files/${id}?token=${token.get() || ''}${w ? '&w=' + w : ''}` : null);

// Phone photos are large; shrink them in the browser before upload.
async function shrink(file, max = 1600) {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name); // iPhone format that other phones and computers cannot show
  if (!heic && (!file.type.startsWith('image/') || file.size < 400 * 1024)) return file;
  try {
    const bmp = await createImageBitmap(file).catch(() => asImage(file));
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { if (heic) throw new Error('This photo could not be read. Take it again with the camera.'); return file; }
}
const asImage = (file) => new Promise((ok, fail) => { const i = new Image(); const url = URL.createObjectURL(file); i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(url), 5000); }; i.onerror = () => { URL.revokeObjectURL(url); fail(new Error('unreadable')); }; i.src = url; });
export async function uploadFile(file, visibility = 'private') {
  const fd = new FormData();
  fd.append('file', await shrink(file));
  const res = await fetch(BASE + '/api/upload?visibility=' + visibility, { method: 'POST', headers: { Authorization: 'Bearer ' + token.get() }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data.id;
}

// Damage videos (staff only). XMLHttpRequest because fetch cannot report how much has been sent.
export const uploadVideo = (file, onProgress) => new Promise((resolve, reject) => {
  const fd = new FormData(); fd.append('file', file);
  const x = new XMLHttpRequest(); x.open('POST', BASE + '/api/upload-video'); x.setRequestHeader('Authorization', 'Bearer ' + token.get());
  x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
  x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status === 200 && d.id) resolve(d.id); else reject(new Error(d.error || 'The video could not be uploaded')); };
  x.onerror = () => reject(new Error('No connection. The video was not uploaded.'));
  x.send(fd);
});

// Loads a URL and gives back { data, loading, error, reload }.
export function useData(url, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    if (!url) return Promise.resolve();
    return api(url).then((data) => setState({ data, loading: false, error: null })).catch((e) => setState((s) => ({ ...s, loading: false, error: e.message })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
