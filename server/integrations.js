import { fileURLToPath } from 'node:url';
// OTP login (MSG91), online payments (Razorpay), GPS tracking, the WhatsApp inbox and model photos.
// Each one works in a clearly marked test mode until its keys are entered in Admin Settings → Integrations.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, insert, update, tx, now, addDays, localDate, setting, setSetting, phone10, db, DATA } from './db.js';
import { bad, sign, staff, customer, customerView, hmac, limit, hasPerm } from './auth.js';
import { bookingRow, COVER_SQL, alerts } from './logic.js';
export { COVER_SQL };
import { whatsappStatus, sendWhatsApp, sendWhatsAppAny, canSendWhatsApp } from './whatsapp.js';
import { noteReply } from './wa-alerts.js';
import { pauseBot } from './bot.js';
import { checkCode, join } from './referrals.js';

db.exec(`
CREATE TABLE IF NOT EXISTS otps(id INTEGER PRIMARY KEY, phone TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS online_orders(id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL, customer_id INTEGER, purpose TEXT, amount INTEGER NOT NULL, order_id TEXT UNIQUE, status TEXT DEFAULT 'created', payment_id TEXT, demo INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS gps_positions(id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL, lat REAL, lng REAL, speed REAL, ignition INTEGER, at TEXT);
CREATE INDEX IF NOT EXISTS ix_gps_vehicle ON gps_positions(vehicle_id, at);
CREATE TABLE IF NOT EXISTS wa_messages(id INTEGER PRIMARY KEY, chat TEXT NOT NULL, name TEXT, from_me INTEGER DEFAULT 0, body TEXT, ext_id TEXT UNIQUE, at TEXT, seen INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_wa_chat ON wa_messages(chat, at);
CREATE TABLE IF NOT EXISTS booking_charges(id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, incurred_on TEXT, ref_no TEXT, note TEXT, file_id INTEGER, user_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS ix_charges_booking ON booking_charges(booking_id);
CREATE TABLE IF NOT EXISTS agreements(booking_id INTEGER PRIMARY KEY, signature TEXT NOT NULL, signed_name TEXT, signed_at TEXT, terms TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS vehicle_photos(id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL, file_id INTEGER NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS model_photos(id INTEGER PRIMARY KEY, brand TEXT NOT NULL, model TEXT NOT NULL, variant TEXT, file_id INTEGER NOT NULL, created_at TEXT);
`);
for (const t of ['model_photos', 'vehicle_photos']) if (!all(`PRAGMA table_info(${t})`).some((c) => c.name === 'angle')) db.exec(`ALTER TABLE ${t} ADD COLUMN angle TEXT`);
const vcols = all('PRAGMA table_info(vehicles)').map((c) => c.name);
for (const [c, t] of [['gps_lat', 'REAL'], ['gps_lng', 'REAL'], ['gps_speed', 'REAL'], ['gps_ignition', 'INTEGER'], ['gps_at', 'TEXT']]) if (!vcols.includes(c)) db.exec(`ALTER TABLE vehicles ADD COLUMN ${c} ${t}`);
if (!all('PRAGMA table_info(campaigns)').some((c) => c.name === 'run_by')) db.exec('ALTER TABLE campaigns ADD COLUMN run_by INTEGER');
if (!setting('agreement_terms')) setSetting('agreement_terms', [
  'The customer has received the vehicle in the condition recorded in the handover photos and inspection, and will return it in the same condition.',
  'Only the customer named here, holding a valid driving licence, may drive the vehicle. It must not be sub-rented, used for racing, towing, commercial carriage or any unlawful purpose.',
  'Rent is charged per day at the agreed rate until the vehicle is returned. Returning late or keeping the vehicle longer is billed for the extra days.',
  'Fuel is not included. The vehicle is returned with the same fuel level as at handover.',
  'Kilometres above the included limit are charged at the extra-km rate written above.',
  'Traffic challans, fines, tolls and parking charges incurred during the rental period are payable by the customer, even if they are notified after the vehicle is returned.',
  'The customer is responsible for damage, loss or theft during the rental. Repair costs and insurance excess are recovered from the security deposit, and any amount beyond it is payable by the customer.',
  'In case of an accident or breakdown the customer must inform the company immediately and must not carry out repairs without approval.',
  'The security deposit is refunded after the return inspection, less any rent, damage, challan or other dues.',
  'The company may track the vehicle by GPS and may take it back if these terms are broken or rent remains unpaid.',
].join('\n'));
if (!setting('gps_token')) setSetting('gps_token', crypto.randomBytes(12).toString('hex'));

export const INTEGRATION_KEYS = ['msg91_auth_key', 'msg91_template_id', 'razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret', 'gps_token', 'gps_speed_limit', 'alert_whatsapp_to', 'agreement_terms'];
export const TEST_OTP = '123456';
export const otpLive = () => !!(setting('msg91_auth_key') && setting('msg91_template_id'));
export const payMode = () => (!setting('razorpay_key_id') || !setting('razorpay_key_secret') ? 'demo' : setting('razorpay_key_id').startsWith('rzp_live') ? 'live' : 'test');
const int = (v) => Math.round(Number(v) || 0);
const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };

/* ───────── Rental agreement + challans / tolls ───────── */
export const CHARGE_KINDS = ['challan', 'toll', 'parking', 'other'];
export const bookingCharges = (id) => all('SELECT c.*, u.name user_name FROM booking_charges c LEFT JOIN users u ON u.id=c.user_id WHERE c.booking_id=? ORDER BY COALESCE(c.incurred_on,c.created_at), c.id', id);
export const bookingAgreement = (id) => get('SELECT a.*, u.name staff_name FROM agreements a LEFT JOIN users u ON u.id=a.user_id WHERE a.booking_id=?', id) || null;
export function saveAgreement(booking, body, staffId) {
  const signature = String(body?.signature || '');
  if (!signature.startsWith('data:image/png;base64,') || signature.length < 600) bad('The customer signature is missing.');
  if (signature.length > 400000) bad('The signature image is too large. Clear it and sign again.');
  if (get('SELECT 1 FROM agreements WHERE booking_id=?', booking.id)) bad('This booking already has a signed agreement.');
  const cust = get('SELECT name FROM customers WHERE id=?', booking.customer_id);
  db.prepare('INSERT INTO agreements(booking_id, signature, signed_name, signed_at, terms, user_id) VALUES(?,?,?,?,?,?)')
    .run(booking.id, signature, String(body.name || '').trim() || cust.name, now(), setting('agreement_terms'), staffId ?? null);
}

/* ───────── Daily backup ───────── */
// A full copy of the database is written once a day into data/backups (the last 14 are kept).
const BACKUPS = path.join(DATA, 'backups');
export function makeBackup() {
  fs.mkdirSync(BACKUPS, { recursive: true });
  const file = path.join(BACKUPS, `blackgold-${localDate()}.db`);
  fs.rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.db')).sort().reverse().slice(14);
  for (const f of old) fs.rmSync(path.join(BACKUPS, f), { force: true });
  return file;
}
export const lastBackup = () => { try { return fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.db')).sort().pop() || null; } catch { return null; } };

/* ───────── Daily alert summary on WhatsApp ───────── */
function alertDigest() {
  const list = alerts({ perms: ['*'] }).filter((a) => a.severity !== 'info');
  if (!list.length) return 'Black Gold — daily summary\nNothing needs attention today.';
  const lines = list.slice(0, 15).map((a) => `${a.severity === 'critical' ? '🔴' : '🟡'} ${a.title}${a.detail ? ' — ' + a.detail : ''}`);
  return `Black Gold — daily summary\n${list.filter((a) => a.severity === 'critical').length} urgent, ${list.filter((a) => a.severity === 'warning').length} to watch\n\n${lines.join('\n')}${list.length > 15 ? `\n…and ${list.length - 15} more in the Alerts page` : ''}`;
}
async function sendDigest() {
  const numbers = setting('alert_whatsapp_to').split(/[,\s]+/).map((n) => n.replace(/\D/g, '')).filter((n) => n.length >= 10);
  if (!numbers.length) bad('Enter the mobile number that should receive alerts, then save.');
  if (whatsappStatus().status !== 'connected') bad('WhatsApp is not linked. Link it in Admin Settings → WhatsApp.');
  const text = alertDigest();
  for (const n of numbers) await sendWhatsApp(n, text);
  return numbers.length;
}
// Runs every 30 minutes: makes today's backup if it is missing and sends the 9 AM summary once a day.
function dailyJobs() {
  const today = localDate();
  try { if (lastBackup() !== `blackgold-${today}.db`) makeBackup(); } catch (e) { console.error('backup', e.message); }
  if (new Date().getHours() >= 9 && setting('alert_digest_date') !== today && setting('alert_whatsapp_to') && whatsappStatus().status === 'connected') {
    setSetting('alert_digest_date', today);
    sendDigest().catch((e) => console.error('alert digest', e.message));
  }
}

/* ───────── Model photos (shared by every vehicle of a model) ───────── */
export const modelPhotos = (v) => all(`SELECT id, file_id, angle FROM model_photos WHERE brand=? AND model=? AND COALESCE(variant,'')=COALESCE(?,'') ORDER BY id`, v.brand, v.model, v.variant || null);

/* ───────── WhatsApp inbox storage ───────── */
// Every one-to-one message (both directions, including recent history after linking) is kept so the
// admin panel can show the chats the way WhatsApp Web does.
export function storeWhatsAppMessage({ id, from, name, text, fromMe, at }) {
  const chat = String(from || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1');
  if (chat.length < 10 || !text) return;
  if (id && get('SELECT 1 FROM wa_messages WHERE ext_id=?', id)) return;
  insert('wa_messages', { chat, name: fromMe ? null : name, from_me: fromMe ? 1 : 0, body: text, ext_id: id || null, at: at || now(), seen: fromMe ? 1 : 0 });
}

/* ───────── Razorpay helpers ───────── */
async function razorpay(path, body) {
  const auth = Buffer.from(`${setting('razorpay_key_id')}:${setting('razorpay_key_secret')}`).toString('base64');
  const r = await fetch('https://api.razorpay.com/v1' + path, { method: 'POST', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) bad('Razorpay: ' + (data.error?.description || r.status), 502);
  return data;
}
function settleOrder(order, paymentId) {
  if (order.status === 'paid') return;
  update('online_orders', order.id, { status: 'paid', payment_id: paymentId });
  insert('payments', { booking_id: order.booking_id, customer_id: order.customer_id, type: order.purpose, direction: 'in', amount: order.amount, mode: 'razorpay', txn_id: paymentId, paid_at: now(), note: order.demo ? 'Paid online (demo payment)' : 'Paid online' });
}

/* ───────── GPS helpers ───────── */
function savePosition(vehicle, p) {
  const lat = Number(p.lat), lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  const at = p.at ? new Date(p.at).toISOString() : now();
  const ignition = p.ignition === undefined || p.ignition === null ? null : p.ignition === true || p.ignition === 1 || p.ignition === '1' || p.ignition === 'true' ? 1 : 0;
  insert('gps_positions', { vehicle_id: vehicle.id, lat, lng, speed: Number(p.speed) || 0, ignition, at });
  if (!vehicle.gps_at || at >= vehicle.gps_at) update('vehicles', vehicle.id, { gps_lat: lat, gps_lng: lng, gps_speed: Number(p.speed) || 0, gps_ignition: ignition, gps_at: at });
  return true;
}
// Accepts our simple format and Traccar's "position forwarding" format.
function readPositions(body) {
  const list = Array.isArray(body) ? body : body.positions || [body];
  return list.map((b) => (b.position
    ? { device: b.device?.uniqueId || b.device?.name, lat: b.position.latitude, lng: b.position.longitude, speed: (Number(b.position.speed) || 0) * 1.852, ignition: b.position.attributes?.ignition, at: b.position.fixTime || b.position.deviceTime }
    : { device: b.device_id ?? b.deviceId ?? b.imei ?? b.id, reg_no: b.reg_no, lat: b.lat ?? b.latitude, lng: b.lng ?? b.lon ?? b.longitude, speed: b.speed, ignition: b.ignition, at: b.at || b.time || b.timestamp }));
}

export function mountIntegrations(app) {
  /* ── Agreement signed after handover (older bookings, or when it was skipped) ── */
  app.post('/api/bookings/:id/agreement', staff('bookings.edit'), h((req) => {
    const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
    if (!b || !['confirmed', 'active'].includes(b.status)) bad('An agreement can be signed for a confirmed or running booking.');
    saveAgreement(b, req.body, req.staff.id);
  }));
  /* ── Challans, tolls and other costs that belong on the customer's bill ── */
  // Operations (bookings) and Finance (payments) may both put a challan on a bill.
  const chargeStaff = (req, _res, next) => (req.staff && (hasPerm(req.staff, 'bookings.edit') || hasPerm(req.staff, 'payments.edit')) ? next() : next(Object.assign(new Error(req.staff ? 'Your role cannot add charges to a bill' : 'Please sign in'), { status: req.staff ? 403 : 401 })));
  // A challan arrives with a vehicle number and a date: this finds the vehicle and who had it that day.
  app.get('/api/challan/find', staff('bookings.view'), h((req) => {
    const reg = String(req.query.reg || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); const at = String(req.query.date || '').slice(0, 10);
    if (reg.length < 3) bad('Type at least the last 3-4 characters of the vehicle number'); if (!at) bad('Pick the date on the challan');
    return all(`SELECT id, reg_no, brand, model FROM vehicles WHERE reg_no LIKE ? ORDER BY reg_no LIMIT 8`, '%' + reg + '%').map((v) => ({ ...v,
      bookings: all(`SELECT b.id, b.code, b.status, COALESCE(b.actual_start_at,b.start_at) from_at, COALESCE(b.actual_end_at,b.end_at) to_at, c.name customer_name, c.phone customer_phone FROM bookings b JOIN customers c ON c.id=b.customer_id
        WHERE b.vehicle_id=? AND b.status IN('active','completed') AND substr(COALESCE(b.actual_start_at,b.start_at),1,10)<=? AND (b.status='active' OR substr(COALESCE(b.actual_end_at,b.end_at),1,10)>=?) ORDER BY b.id DESC`, v.id, at, at) }));
  }));
  app.post('/api/bookings/:id/charges', chargeStaff, h((req) => {
    const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
    if (!b || !['active', 'completed'].includes(b.status)) bad('Charges can be added once the vehicle has been handed over.');
    const amount = int(req.body.amount); if (amount < 1) bad('Enter the amount');
    const kind = CHARGE_KINDS.includes(req.body.kind) ? req.body.kind : 'other';
    return { id: insert('booking_charges', { booking_id: b.id, kind, amount, incurred_on: req.body.incurred_on || null, ref_no: req.body.ref_no, note: req.body.note, file_id: req.body.file_id || null, user_id: req.staff.id }) };
  }));
  app.delete('/api/booking-charges/:id', chargeStaff, h((req) => { run('DELETE FROM booking_charges WHERE id=?', req.params.id); }));
  // A challan arrives with a vehicle number and a date: this finds who had the car then.
  app.get('/api/vehicles/:id/renter-on', staff('bookings.view'), h((req) => {
    const at = String(req.query.date || '').slice(0, 10); if (!at) bad('Pick a date');
    return all(`SELECT b.id, b.code, b.status, b.start_at, b.actual_start_at, b.end_at, b.actual_end_at, c.name customer_name, c.phone customer_phone FROM bookings b JOIN customers c ON c.id=b.customer_id
      WHERE b.vehicle_id=? AND b.status IN('active','completed') AND substr(COALESCE(b.actual_start_at,b.start_at),1,10)<=? AND (b.status='active' OR substr(COALESCE(b.actual_end_at,b.end_at),1,10)>=?) ORDER BY b.id DESC`, req.params.id, at, at);
  }));

  setTimeout(dailyJobs, 20000).unref(); setInterval(dailyJobs, 30 * 60000).unref();
  app.get('/api/backup', staff('settings.edit'), (req, res, next) => { try { res.download(makeBackup()); } catch (e) { next(e); } });
  app.post('/api/alerts/whatsapp-now', staff('settings.edit'), h(async () => ({ sent: await sendDigest() })));

  /* ── OTP login ── */
  // Authors and licences of the stock model photos (Wikimedia Commons), shown on the site's credits page.
  app.get('/api/public/photo-credits', h(() => {
    try { return Object.values(JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fleet-photos', 'credits.json'), 'utf8'))); } catch { return []; }
  }));
  app.get('/api/public/otp-mode', h(() => ({ test: !otpLive() })));
  app.post('/api/auth/otp/send', h(async (req) => {
    const phone = phone10(req.body.phone);
    if (phone.length !== 10) bad('Enter a 10-digit mobile number');
    limit('otp:' + phone, 5, 10 * 60000); limit('otpip:' + req.ip, 20, 10 * 60000);
    const live = otpLive();
    const code = live ? String(crypto.randomInt(100000, 1000000)) : TEST_OTP;
    run('DELETE FROM otps WHERE phone=?', phone);
    insert('otps', { phone, code_hash: hmac(phone + ':' + code), expires_at: new Date(Date.now() + 5 * 60000).toISOString() });
    if (live) {
      const url = `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(setting('msg91_template_id'))}&mobile=91${phone}&otp=${code}&otp_expiry=5`;
      const r = await fetch(url, { method: 'POST', headers: { authkey: setting('msg91_auth_key'), 'Content-Type': 'application/json' }, body: '{}' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.type === 'error') { console.error('msg91', data); bad('Could not send the OTP right now. Please try again in a minute.', 502); }
      return { sent: true };
    }
    return { sent: true, test: true, test_code: TEST_OTP };
  }));
  app.post('/api/auth/otp/verify', h((req) => {
    const phone = phone10(req.body.phone); const code = String(req.body.code || '').trim();
    limit('otpv:' + phone, 12, 10 * 60000);
    const o = get('SELECT * FROM otps WHERE phone=? ORDER BY id DESC', phone);
    if (!o || o.expires_at < now()) bad('This OTP has expired. Request a new one.');
    if (o.attempts >= 5) bad('Too many wrong attempts. Request a new OTP.');
    if (o.code_hash !== hmac(phone + ':' + code)) { update('otps', o.id, { attempts: o.attempts + 1 }); bad('Wrong OTP. Please check and try again.'); }
    let c = get('SELECT * FROM customers WHERE phone=?', phone);
    if (!c) {
      const name = String(req.body.name || '').trim();
      if (!name) return { need_name: true }; // first visit: the app asks for the name and calls again with the same OTP
      const friend = req.body.ref ? checkCode(req.body.ref) : null;
      const id = tx(() => { const n = insert('customers', { name, phone }); if (friend) join(n, friend); return n; });
      c = get('SELECT * FROM customers WHERE id=?', id);
    }
    run('DELETE FROM otps WHERE phone=?', phone);
    return { token: sign({ sub: c.id, kind: 'customer' }), user: customerView(c) };
  }));

  /* ── Razorpay ── */
  app.get('/api/me/pay/config', customer, h(() => ({ mode: payMode(), key_id: payMode() === 'demo' ? null : setting('razorpay_key_id') })));
  app.post('/api/me/bookings/:id/pay/order', customer, h(async (req) => {
    const b = bookingRow(req.params.id);
    if (!b || b.customer_id !== req.customer.id) bad('Booking not found', 404);
    if (!['confirmed', 'active', 'completed'].includes(b.status)) bad('Online payment opens once the booking is confirmed.');
    const purpose = req.body.purpose === 'deposit' ? 'deposit' : 'rental'; const amount = int(req.body.amount);
    const max = purpose === 'deposit' ? b.deposit_amount - b.deposit_paid : b.balance;
    if (amount < 1 || amount > max) bad(max > 0 ? `You can pay up to ₹${max.toLocaleString('en-IN')} for this.` : 'Nothing is pending for this.');
    const demo = payMode() === 'demo';
    const order = demo ? { id: 'demo_' + crypto.randomBytes(8).toString('hex') } : await razorpay('/orders', { amount: amount * 100, currency: 'INR', receipt: `${b.code}-${Date.now()}`, notes: { booking: b.code, purpose } });
    insert('online_orders', { booking_id: b.id, customer_id: b.customer_id, purpose, amount, order_id: order.id, demo: demo ? 1 : 0 });
    return { order_id: order.id, amount, demo, key_id: demo ? null : setting('razorpay_key_id'), name: req.customer.name, phone: req.customer.phone, email: req.customer.email, description: `${b.code} · ${purpose === 'deposit' ? 'Security deposit' : 'Rent'}` };
  }));
  app.post('/api/me/pay/verify', customer, h((req) => {
    const o = get('SELECT * FROM online_orders WHERE order_id=? AND customer_id=?', req.body.order_id, req.customer.id);
    if (!o) bad('Payment not found', 404);
    if (o.demo) { if (payMode() !== 'demo') bad('Demo payments are switched off.'); settleOrder(o, 'demo_pay_' + crypto.randomBytes(5).toString('hex')); return; }
    const expected = crypto.createHmac('sha256', setting('razorpay_key_secret')).update(`${o.order_id}|${req.body.payment_id}`).digest('hex');
    if (expected !== req.body.signature) bad('Payment could not be verified. If money was deducted it will be updated shortly or refunded.');
    settleOrder(o, req.body.payment_id);
  }));
  // Safety net: Razorpay calls this even if the customer closes the app before we could verify.
  app.post('/api/webhooks/razorpay', (req, res) => {
    const secret = setting('razorpay_webhook_secret');
    const sig = crypto.createHmac('sha256', secret || 'unset').update(req.rawBody || '').digest('hex');
    if (!secret || sig !== req.headers['x-razorpay-signature']) return res.sendStatus(401);
    setSetting('razorpay_last_event', now());
    try {
      const p = req.body.payload?.payment?.entity;
      if (['payment.captured', 'order.paid'].includes(req.body.event) && p?.order_id) { const o = get('SELECT * FROM online_orders WHERE order_id=?', p.order_id); if (o) settleOrder(o, p.id); }
    } catch (e) { console.error('razorpay webhook', e); }
    res.sendStatus(200);
  });

  /* ── GPS tracking ── */
  app.post('/api/gps/ingest', h((req) => {
    if ((req.query.token || req.headers['x-gps-token']) !== setting('gps_token')) bad('Invalid GPS token', 401);
    let saved = 0;
    for (const p of readPositions(req.body || {})) {
      const v = (p.device != null && get('SELECT * FROM vehicles WHERE gps_id=?', String(p.device))) || (p.reg_no && get('SELECT * FROM vehicles WHERE reg_no=?', String(p.reg_no).toUpperCase().replace(/\s+/g, '')));
      if (v && savePosition(v, p)) saved++;
    }
    run('DELETE FROM gps_positions WHERE at<?', addDays(new Date(), -15).toISOString());
    return { saved };
  }));
  app.get('/api/gps/live', staff('fleet.view'), h(() => ({
    speed_limit: int(setting('gps_speed_limit')) || 100,
    vehicles: all(`SELECT v.id, v.reg_no, v.brand, v.model, v.status, v.color_hex, v.category, v.gps_id, v.gps_lat, v.gps_lng, v.gps_speed, v.gps_ignition, v.gps_at,
      (SELECT c.name FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.vehicle_id=v.id AND b.status='active' LIMIT 1) rented_to,
      (SELECT c.phone FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.vehicle_id=v.id AND b.status='active' LIMIT 1) rented_phone,
      (SELECT b.id FROM bookings b WHERE b.vehicle_id=v.id AND b.status='active' LIMIT 1) booking_id
      FROM vehicles v WHERE v.status!='inactive' ORDER BY v.brand, v.model`),
  })));
  app.get('/api/gps/trail/:id', staff('fleet.view'), h((req) => all('SELECT lat, lng, speed, ignition, at FROM gps_positions WHERE vehicle_id=? AND at>=? ORDER BY at', req.params.id,
    new Date(Date.now() - Math.min(168, int(req.query.hours) || 24) * 3600000).toISOString())));
  // Fills the map with made-up positions around Hyderabad so the screen can be tried before devices are fitted.
  app.post('/api/gps/demo', staff('settings.edit'), h(() => {
    const vs = all(`SELECT * FROM vehicles WHERE status!='inactive'`);
    for (const v of vs) {
      let lat = 17.36 + (Math.random() - 0.5) * 0.22, lng = 78.43 + (Math.random() - 0.5) * 0.28;
      const moving = v.status === 'rented' && Math.random() < 0.7;
      for (let i = 24; i >= 0; i--) {
        if (moving) { lat += (Math.random() - 0.45) * 0.004; lng += (Math.random() - 0.45) * 0.004; }
        savePosition(get('SELECT * FROM vehicles WHERE id=?', v.id), { lat, lng, speed: moving ? 20 + Math.random() * (Math.random() < 0.08 ? 110 : 60) : 0, ignition: moving, at: new Date(Date.now() - i * 60000) });
      }
    }
    setSetting('gps_demo', '1');
    return { vehicles: vs.length };
  }));
  app.post('/api/gps/clear', staff('settings.edit'), h(() => { run('DELETE FROM gps_positions'); run('UPDATE vehicles SET gps_lat=NULL, gps_lng=NULL, gps_speed=NULL, gps_ignition=NULL, gps_at=NULL'); setSetting('gps_demo', ''); }));

  /* ── WhatsApp inbox ── */
  const leadFor = (chat) => get('SELECT id, status, name FROM leads WHERE phone=? ORDER BY id DESC', phone10(chat));
  app.get('/api/whatsapp/chats', staff('leads.view'), h(() => all(`SELECT m.chat, m.body, m.at, m.from_me,
      (SELECT name FROM wa_messages n WHERE n.chat=m.chat AND n.name IS NOT NULL ORDER BY n.id DESC LIMIT 1) name,
      (SELECT COUNT(*) FROM wa_messages u WHERE u.chat=m.chat AND u.seen=0) unread
      FROM wa_messages m WHERE m.id=(SELECT x.id FROM wa_messages x WHERE x.chat=m.chat ORDER BY x.at DESC, x.id DESC LIMIT 1) ORDER BY m.at DESC LIMIT 300`)
    .map((c) => ({ ...c, lead: leadFor(c.chat), customer: get('SELECT id, name FROM customers WHERE phone=?', phone10(c.chat)) }))));
  app.get('/api/whatsapp/chats/:chat', staff('leads.view'), h((req) => {
    const chat = req.params.chat.replace(/\D/g, '');
    run('UPDATE wa_messages SET seen=1 WHERE chat=? AND seen=0', chat);
    return { chat, lead: leadFor(chat), customer: get('SELECT id, name FROM customers WHERE phone=?', phone10(chat)),
      messages: all('SELECT * FROM (SELECT id, from_me, body, at, name FROM wa_messages WHERE chat=? ORDER BY at DESC, id DESC LIMIT 400) ORDER BY at, id', chat) };
  }));
  app.post('/api/whatsapp/chats/:chat/send', staff('leads.edit'), h(async (req) => {
    const chat = req.params.chat.replace(/\D/g, ''); const text = String(req.body.text || '').trim();
    if (!text) bad('Type a message');
    if (!canSendWhatsApp()) bad('WhatsApp is not connected. Link a phone or add the WhatsApp API keys in the API Dashboard.');
    pauseBot(chat); // a person is answering: the booking assistant stays out of this chat
    const id = await sendWhatsAppAny(chat, text).catch((e) => bad('WhatsApp could not send the message: ' + e.message, 502));
    storeWhatsAppMessage({ id, from: chat, text, fromMe: true }); noteReply(chat, req.staff.id);
    const lead = leadFor(chat);
    if (lead) { insert('lead_events', { lead_id: lead.id, kind: 'message_out', body: text, user_id: req.staff.id, ext_id: id }); update('leads', lead.id, { updated_at: now() }); }
  }));
  app.post('/api/whatsapp/chats/:chat/lead', staff('leads.edit'), h((req) => {
    const chat = req.params.chat.replace(/\D/g, ''); const existing = leadFor(chat);
    if (existing && !['converted', 'lost'].includes(existing.status)) return { id: existing.id };
    const last = get('SELECT body, name FROM wa_messages WHERE chat=? AND from_me=0 ORDER BY id DESC', chat);
    const name = get('SELECT name FROM wa_messages WHERE chat=? AND name IS NOT NULL ORDER BY id DESC', chat)?.name;
    const id = insert('leads', { name: name || 'WhatsApp ' + chat.slice(-4), phone: phone10(chat), source: 'whatsapp', message: last?.body, wa_id: chat, updated_at: now() });
    insert('lead_events', { lead_id: id, kind: 'note', body: 'Lead created from the WhatsApp inbox', user_id: req.staff.id });
    return { id };
  }));

  /* ── Photos of one particular car (its own gallery; the first one is that car's cover) ── */
  app.post('/api/vehicles/:id/photos', staff('fleet.edit'), h((req) => {
    const v = get('SELECT id, image_file_id FROM vehicles WHERE id=?', req.params.id); if (!v) bad('Vehicle not found', 404);
    if (!req.body.file_id) bad('Missing photo');
    run(`UPDATE files SET visibility='public' WHERE id=?`, req.body.file_id);
    const id = insert('vehicle_photos', { vehicle_id: v.id, file_id: req.body.file_id, angle: req.body.angle || null });
    if (!v.image_file_id) run('UPDATE vehicles SET image_file_id=? WHERE id=?', req.body.file_id, v.id);
    return { id };
  }));
  app.post('/api/vehicle-photos/:id/cover', staff('fleet.edit'), h((req) => {
    const p = get('SELECT * FROM vehicle_photos WHERE id=?', req.params.id); if (!p) bad('Photo not found', 404);
    run('UPDATE vehicles SET image_file_id=? WHERE id=?', p.file_id, p.vehicle_id);
  }));
  app.put('/api/vehicle-photos/:id', staff('fleet.edit'), h((req) => { run('UPDATE vehicle_photos SET angle=? WHERE id=?', req.body.angle || null, req.params.id); }));
  app.put('/api/model-photos/:id', staff('fleet.edit'), h((req) => { run('UPDATE model_photos SET angle=? WHERE id=?', req.body.angle || null, req.params.id); }));
  app.delete('/api/vehicle-photos/:id', staff('fleet.edit'), h((req) => {
    const p = get('SELECT * FROM vehicle_photos WHERE id=?', req.params.id); if (!p) return;
    run('DELETE FROM vehicle_photos WHERE id=?', p.id);
    const next = get('SELECT file_id FROM vehicle_photos WHERE vehicle_id=? ORDER BY id LIMIT 1', p.vehicle_id);
    run('UPDATE vehicles SET image_file_id=? WHERE id=? AND image_file_id=?', next?.file_id ?? null, p.vehicle_id, p.file_id);
  }));

  /* ── Model photos ── */
  app.get('/api/model-photos', staff('fleet.view'), h(() => all('SELECT * FROM model_photos ORDER BY brand, model, id')));
  app.post('/api/model-photos', staff('fleet.edit'), h((req) => {
    const { brand, model, variant, file_id } = req.body; if (!brand || !model || !file_id) bad('Missing photo or model');
    run(`UPDATE files SET visibility='public' WHERE id=?`, file_id); // car photos are shown on the public site
    return { id: insert('model_photos', { brand, model, variant: variant || null, file_id, angle: req.body.angle || null }) };
  }));
  app.delete('/api/model-photos/:id', staff('fleet.edit'), h((req) => { run('DELETE FROM model_photos WHERE id=?', req.params.id); }));

  app.get('/api/integrations/status', staff('settings.view'), h(() => ({
    last_backup: lastBackup(), digilocker: !!(setting('digilocker_client_id') && setting('digilocker_client_secret') && setting('site_url')), whatsapp: whatsappStatus().status,
    otp: otpLive() ? 'live' : 'test', test_otp: TEST_OTP, pay: payMode(), gps_token: setting('gps_token'), gps_demo: !!setting('gps_demo'),
    gps_reporting: get(`SELECT COUNT(*) n FROM vehicles WHERE gps_at>=?`, new Date(Date.now() - 3600000).toISOString()).n, gps_fitted: get(`SELECT COUNT(*) n FROM vehicles WHERE gps_id IS NOT NULL AND gps_id!=''`).n,
  })));
}
