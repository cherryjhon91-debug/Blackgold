export const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const inrShort = (n) => {
  const v = Number(n) || 0; const a = Math.abs(v);
  if (a >= 1e7) return '₹' + (v / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
  if (a >= 1e5) return '₹' + (v / 1e5).toFixed(2).replace(/\.?0+$/, '') + ' L';
  if (a >= 1e3) return '₹' + (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return '₹' + Math.round(v);
};
export const reached = (got, scope) => (scope > 0 ? num(Math.round((got / scope) * 100)) + '%' : '—');
export const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
const asDate = (d) => (typeof d === 'string' && d.length === 10 ? new Date(d + 'T00:00:00') : new Date(d));
export const fmtDate = (d) => (d ? asDate(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDay = (d) => (d ? asDate(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
export const fmtMonth = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
export const monthDays = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
export const ago = (d) => {
  if (!d) return '';
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
  return fmtDate(d);
};
export const daysUntil = (d) => (d ? Math.round((asDate(d) - new Date(new Date().toDateString())) / 86400000) : null);
const pad = (n) => String(n).padStart(2, '0');
// <input type="datetime-local"> works in local time; the server stores ISO.
export const toLocalInput = (d) => { if (!d) return ''; const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`; };
export const toISO = (local) => (local ? new Date(local).toISOString() : null);
export const today = () => toLocalInput(new Date()).slice(0, 10);
export const cap = (s) => String(s || '').replace(/[_-]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export const waLink = (phone, text = '') => `https://wa.me/${String(phone).replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}${text ? '?text=' + encodeURIComponent(text) : ''}`;
export const initials = (name) => String(name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export const STATUS_TONE = {
  available: 'good', rented: 'gold', maintenance: 'warn', inactive: '', requested: 'warn', confirmed: 'info', active: 'gold', completed: 'good', cancelled: 'crit',
  verified: 'good', submitted: 'warn', pending: '', rejected: 'crit', new: 'info', contacted: '', interested: 'gold', negotiating: 'warn', converted: 'good', lost: 'crit',
  paid: 'good', scheduled: 'info', in_progress: 'warn', done: 'good', todo: '', doing: 'warn', running: 'good', paused: 'warn', ended: '', closed: '', open: 'crit', repaired: 'good',
  high: 'crit', normal: '', low: '',
};
export const STATUS_LABEL = { active: 'On trip', requested: 'Requested', in_progress: 'In progress', todo: 'To do', doing: 'In progress' };
export const PAY_MODES = [{ value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cheque', label: 'Cheque' }, { value: 'razorpay', label: 'Online (Razorpay)' }];
export const CATEGORIES = [{ value: 'hatchback', label: 'Hatchback' }, { value: 'sedan', label: 'Sedan' }, { value: 'suv', label: 'SUV' }, { value: 'muv', label: 'MUV · 6–8 seater' }, { value: 'luxury', label: 'Premium Luxury' }];
// Sides a car photo can show, in walk-around order (used by the 360° viewer and the photo uploaders).
export const ANGLES = [{ value: 'front', label: 'Front' }, { value: 'front-left', label: 'Front left' }, { value: 'left', label: 'Side' }, { value: 'rear-left', label: 'Rear left' }, { value: 'rear', label: 'Rear' },
  { value: 'rear-right', label: 'Rear right' }, { value: 'right', label: 'Right side' }, { value: 'front-right', label: 'Front right' }, { value: 'interior', label: 'Interior' }];
export const LEAD_SOURCES = ['whatsapp', 'instagram', 'facebook', 'google', 'website', 'walk-in', 'referral', 'call'];
export const LEAD_STATUSES = ['new', 'contacted', 'interested', 'negotiating', 'converted', 'lost'];
export const EXPENSE_CATEGORIES = ['maintenance', 'insurance', 'documents', 'emi', 'ads', 'fuel', 'salary', 'rent', 'other'];
export const DOC_TYPES = ['Insurance', 'Pollution (PUC)', 'RC', 'Fitness', 'Permit', 'Road tax', 'Other'];
