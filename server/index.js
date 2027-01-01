import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, UPLOADS, forgetCols, all, get, run, insert, update, tx, now, localDate, setting, setSetting, phone10, MODULES } from './db.js';
import { HttpError, bad, hashPassword, checkPassword, sign, identify, staff, customer, staffView, customerView, hasPerm, limit, passwordTries } from './auth.js';
import { mountHr, workDetails, giveEmpCode, giveMissingEmpCodes } from './hr.js';
import { mountCarMoney } from './car-money.js';
import { mountRevenue } from './revenue.js';
import { mountScope } from './scope.js';
import { mountCorrections, correctionsOf, checkKm } from './corrections.js';
import { mountStaffWork } from './staff-work.js';
import { mountStaffNotices, noteStaff } from './staff-notices.js';
import { mountReferrals, checkCode, join, publicProgram, referralBrief, creditBalance, useCredit, releaseCredit, trimCredit, rewardReferral } from './referrals.js';
import { mountStaffSms, SMS_KEYS } from './staff-sms.js';
import { mountAds, ADS_KEYS, ADS_SECRETS, ADS_SHAPE } from './ads.js';
import { bookingRows, bookingRow, busyVehicleIds, alerts, dashboard, analytics, campaignStats } from './logic.js';
import { rentalDays, quote, pickTier, tierRate } from '../shared/pricing.js';
import { ensureBase } from './seed.js';
import { mountIntegrations, otpLive, payMode, lastBackup, storeWhatsAppMessage, modelPhotos, COVER_SQL, INTEGRATION_KEYS, bookingCharges, bookingAgreement, saveAgreement } from './integrations.js';
import { mountConnections } from './connections.js';
import { initWhatsApp, whatsappStatus, connectWhatsApp, logoutWhatsApp, sendWhatsAppAny, sendWhatsApp, sendWhatsAppApi, canSendWhatsApp, waApiReady } from './whatsapp.js';
import { mountWaAlerts, noteMessage, noteProgress, noteBooking, noteFailed, noteReply } from './wa-alerts.js';
import { makeBot, pauseBot } from './bot.js';
import { mountHappyDays, happyDays, happyByCustomer } from './happy.js';
import { mountDigilocker, digilockerLink, digilockerReady, maskedAadhaar, DL_KEYS } from './digilocker.js';
// Photo resizing (optional: without it the original photo is sent)
const sharp = await import('sharp').then((m) => m.default).catch(() => null);
const THUMBS = path.join(UPLOADS, '.thumbs'); const THUMB_W = [320, 480, 640, 800, 960, 1280];

ensureBase();
giveMissingEmpCodes();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // Caddy runs on this machine: use the visitor's own address, or everyone shares one sign-in limit
const APP_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost', ...(process.env.APP_ORIGINS || '').split(',').filter(Boolean)];
app.use('/api', (req, res, next) => {
  const o = req.headers.origin;
  if (o && APP_ORIGINS.includes(o)) {
    res.set({ 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Max-Age': '86400' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(identify);
app.use((req, res, next) => {
  if (req.staff && req.method !== 'GET') {
    res.on('finish', () => { if (res.statusCode < 400) try { insert('audit', { user_id: req.staff.id, user_name: req.staff.name, method: req.method, path: req.path }); } catch (e) { console.error('Audit entry not saved:', e.message); } });
  }
  next();
});

// Handlers are synchronous (SQLite is in-process): return a value to send it as JSON.
const h = (fn) => async (req, res, next) => {
  try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); }
};
const need = (obj, ...keys) => { for (const k of keys) if (obj[k] === undefined || obj[k] === null || obj[k] === '') bad(`${k.replace(/_/g, ' ')} is required`); };
const int = (v) => Math.round(Number(v) || 0);
const tiers = () => all('SELECT * FROM tiers ORDER BY min_days');
const TRACK_KEYS = ['ga4_id', 'google_ads_id', 'google_ads_label', 'meta_pixel_id']; // public by nature: they are part of the web page
const PUBLIC_SETTINGS = ['company_name', 'phone', 'phone2', 'website', 'whatsapp_number', 'email', 'address', 'city', 'tagline'];
const companyInfo = () => Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, setting(k)]));

/* ───────── Auth ───────── */
// Staff sign in with their email or their mobile number. Both arrive in `email`, so apps already installed keep working.
const staffByPhone = (p) => all('SELECT * FROM users WHERE active=1 AND phone IS NOT NULL').filter((u) => phone10(u.phone) === p);
app.post('/api/auth/staff/login', h((req) => {
  const id = String(req.body.email || '').trim(); const p = phone10(id);
  const found = id.includes('@') ? all('SELECT * FROM users WHERE lower(email)=lower(?) AND active=1', id) : /^[+\d\s()-]+$/.test(id) && p.length === 10 ? staffByPhone(p) : [];
  const tries = passwordTries('s', req.ip, id.includes('@') ? id : p || id, found.map((x) => x.id));
  const u = found.find((x) => checkPassword(req.body.password, x.password_hash));
  if (!u) { tries.wrong(); bad('Wrong email, mobile number or password', 401); }
  tries.right();
  if (found.length > 1) bad('This mobile number is on more than one staff account. Please sign in with your email.', 409);
  return { token: sign({ sub: u.id, kind: 'staff' }), user: staffView(u) };
}));
app.post('/api/auth/customer/register', h((req) => {
  limit('r:' + req.ip, 20);
  const { name, password, email } = req.body; const phone = phone10(req.body.phone);
  if (!name || phone.length !== 10) bad('Enter your name and a 10-digit mobile number');
  if (String(password || '').length < 6) bad('Password must be at least 6 characters');
  const existing = get('SELECT * FROM customers WHERE phone=?', phone);
  if (existing?.password_hash) bad('This mobile number is already registered. Please sign in.');
  let id = existing?.id;
  if (existing) bad('This mobile number already has an account. Sign in with OTP.');
  const friend = req.body.ref ? checkCode(req.body.ref) : null;
  tx(() => { id = insert('customers', { name, phone, email, password_hash: hashPassword(password) }); if (friend) join(id, friend); });
  return { token: sign({ sub: id, kind: 'customer' }), user: customerView(get('SELECT * FROM customers WHERE id=?', id)) };
}));
app.post('/api/auth/customer/login', h((req) => {
  const phone = phone10(req.body.phone); const c = get('SELECT * FROM customers WHERE phone=?', phone);
  const tries = passwordTries('c', req.ip, phone, c ? [c.id] : []);
  if (!c || !checkPassword(req.body.password, c.password_hash)) { tries.wrong(); bad('Wrong mobile number or password', 401); }
  tries.right();
  return { token: sign({ sub: c.id, kind: 'customer' }), user: customerView(c) };
}));
app.get('/api/auth/staff/me', staff(), h((req) => req.staff));
// My profile: each person sees only their own details. The Owner or the Manager changes them in Team & Roles.
app.get('/api/auth/staff/profile', staff(), h((req) => get('SELECT u.name,u.phone,u.photo_file_id,u.joined_on,p.emp_code FROM users u LEFT JOIN hr_profiles p ON p.user_id=u.id WHERE u.id=?', req.staff.id)));
app.put('/api/auth/staff/password', staff(), h((req) => {
  const u = get('SELECT * FROM users WHERE id=?', req.staff.id);
  const tries = passwordTries('change', req.ip, u.id);
  if (!checkPassword(req.body.current, u.password_hash)) { tries.wrong(); bad('Current password is wrong'); }
  tries.right();
  if (String(req.body.next || '').length < 8) bad('New password must be at least 8 characters');
  update('users', u.id, { password_hash: hashPassword(req.body.next) });
}));

/* ───────── Files ───────── */
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (_r, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase().slice(0, 6)) }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => cb(null, /^image\/|^application\/pdf$/.test(f.mimetype)),
});
app.post('/api/upload', (req, _res, next) => (req.staff || req.customer ? next() : next(new HttpError(401, 'Please sign in'))), upload.single('file'), h((req) => {
  if (!req.file) bad('Only images and PDF files up to 10 MB are accepted');
  const visibility = req.staff && ['public', 'hr'].includes(req.query.visibility) ? req.query.visibility : 'private';
  const id = insert('files', { path: req.file.filename, mime: req.file.mimetype, name: req.file.originalname, size: req.file.size, visibility,
    owner_kind: req.staff ? 'staff' : 'customer', owner_id: (req.staff || req.customer).id });
  return { id };
}));
// Damage videos at handover and return. Clips recorded in the app are about 10 MB; ones from the phone's own camera are larger.
const uploadVideo = multer({
  storage: upload.storage, limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => cb(null, /^video\/(mp4|webm|quicktime|3gpp2?|x-m4v|x-matroska)$/.test(f.mimetype)),
});
app.post('/api/upload-video', staff('bookings.edit'), uploadVideo.single('file'), h((req) => {
  if (!req.file) bad('Only video files up to 150 MB are accepted');
  return { id: insert('files', { path: req.file.filename, mime: req.file.mimetype, name: req.file.originalname, size: req.file.size, visibility: 'private', owner_kind: 'staff', owner_id: req.staff.id }) };
}));
app.get('/api/files/:id', h(async (req, res) => {
  const f = get('SELECT * FROM files WHERE id=?', req.params.id);
  if (!f) bad('Not found', 404);
  // Attendance photos and HR papers: only the employee and people with HR access.
  if (f.visibility === 'hr' && !(req.staff && (hasPerm(req.staff, 'hr.view') || (f.owner_kind === 'staff' && f.owner_id === req.staff.id)))) bad('Not allowed', 403);
  if (f.visibility !== 'public' && !req.staff) {
    const c = req.customer;
    // A customer may see their own uploads and the inspection photos and videos of their own bookings.
    const ok = c && ((f.owner_kind === 'customer' && f.owner_id === c.id) || get(
      `SELECT 1 FROM bookings b WHERE b.customer_id=? AND (b.id IN(SELECT i.booking_id FROM inspections i JOIN inspection_photos p ON p.inspection_id=i.id WHERE p.file_id=?) OR b.id IN(SELECT i.booking_id FROM inspections i JOIN inspection_videos p ON p.inspection_id=i.id WHERE p.file_id=?) OR b.id IN(SELECT booking_id FROM damages WHERE file_id=?))`, c.id, f.id, f.id, f.id));
    if (!ok) bad('Not allowed', 403);
  }
  // A photo never changes once uploaded (a new upload gets a new number), so browsers may keep public ones for a month.
  res.setHeader('Cache-Control', f.visibility === 'public' ? 'public, max-age=2592000, immutable' : 'private, max-age=3600');
  const send = (file, mime) => new Promise((resolve, reject) => res.type(mime || 'application/octet-stream').sendFile(file, (err) => (err && !res.headersSent ? reject(err) : resolve()))); // video players often stop a download halfway: not an error
  // ?w=640 asks for a smaller copy: made once, kept in uploads/.thumbs, and sent as WebP. Phones then load a few KB instead of the full photo.
  const w = THUMB_W.find((x) => x >= Number(req.query.w));
  if (w && sharp && /^image\/(jpe?g|png|webp)$/.test(f.mime || '')) {
    const small = path.join(THUMBS, `${f.id}-${w}.webp`);
    try {
      if (!fs.existsSync(small)) {
        fs.mkdirSync(THUMBS, { recursive: true }); const tmp = small + '.' + crypto.randomBytes(4).toString('hex');
        await sharp(path.join(UPLOADS, f.path)).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 70, effort: 5 }).toFile(tmp); fs.renameSync(tmp, small);
      }
      return await send(small, 'image/webp');
    } catch (e) { if (res.headersSent) throw e; }
  }
  // Wait until the file has gone out, otherwise the wrapper above would answer with JSON first.
  return send(path.join(UPLOADS, f.path), f.mime);
}));

/* ───────── Public site ───────── */
function publicFleet(start, end) {
  const busy = start && end ? busyVehicleIds(start, end) : null;
  const groups = new Map();
  for (const v of all(`SELECT v.*, ${COVER_SQL} cover FROM vehicles v WHERE v.status!='inactive' ORDER BY v.featured DESC, v.daily_rate`)) {
    // Cars are shown together only when the customer gets the same thing for the same price:
    // same model year, gearbox, fuel, seats, price and branch. Only the colour may differ.
    const key = [v.brand, v.model, v.variant, v.year, v.transmission, v.fuel, v.seats, v.daily_rate, v.location].join('|');
    const free = v.status !== 'maintenance' && (busy ? !busy.has(v.id) : v.status === 'available');
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { id: v.id, brand: v.brand, model: v.model, variant: v.variant, category: v.category, year: v.year, color: v.color, color_hex: v.color_hex, transmission: v.transmission, fuel: v.fuel, seats: v.seats,
        daily_rate: v.daily_rate, deposit: v.deposit, km_per_day: v.km_per_day, extra_km_rate: v.extra_km_rate, image_file_id: v.cover, featured: v.featured, location: v.location, description: v.description,
        total: 1, available: free ? 1 : 0, ids: [v.id], colors: v.color ? [v.color] : [] });
    } else {
      g.total++; g.ids.push(v.id); if (free) g.available++; if (v.color && !g.colors.includes(v.color)) g.colors.push(v.color);
      g.featured = g.featured || v.featured; g.image_file_id = g.image_file_id || v.cover;
    }
  }
  return [...groups.values()];
}
/* ───────── Pickup locations (branches) ───────── */
run(`CREATE TABLE IF NOT EXISTS locations(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, address TEXT, phone TEXT, hours TEXT, map_url TEXT, active INTEGER DEFAULT 1, created_at TEXT)`);
// every place a vehicle is kept is a location, so nothing has to be typed twice
for (const r of all(`SELECT DISTINCT location FROM vehicles WHERE location IS NOT NULL AND TRIM(location)!=''`)) if (!get('SELECT 1 FROM locations WHERE name=?', r.location)) insert('locations', { name: r.location, address: r.location === setting('city') || r.location === 'Hyderabad' ? setting('address') : '', phone: setting('phone'), created_at: now() });
// A car can be saved with a new branch name: that branch then shows up in Locations at once, not only after a restart.
const knownPlace = (name) => { const n = String(name || '').trim(); if (n && !get('SELECT 1 FROM locations WHERE name=?', n)) insert('locations', { name: n, address: n === setting('city') ? setting('address') : '', phone: setting('phone') }); };
// Where a car stands when it is not with a customer: in the workshop while a job is still open, otherwise free to rent.
const carIsOut = (id) => !!get(`SELECT 1 FROM bookings WHERE vehicle_id=? AND status='active'`, id);
const yardStatus = (id) => (get(`SELECT 1 FROM maintenance WHERE vehicle_id=? AND status='in_progress'`, id) ? 'maintenance' : 'available');
const locationRows = (where = '') => all(`SELECT l.*, (SELECT COUNT(*) FROM vehicles v WHERE v.location=l.name AND v.status!='inactive') vehicles, (SELECT COUNT(*) FROM vehicles v WHERE v.location=l.name AND v.status='available') available FROM locations l ${where} ORDER BY vehicles DESC, l.name`);
const locationBody = (b) => { const name = String(b.name || '').trim(); if (!name) bad('Give the location a name'); const map_url = String(b.map_url || '').trim(); if (map_url && !/^https?:\/\//.test(map_url)) bad('The Google Maps link must start with https://');
  return { name, address: String(b.address || '').trim(), phone: String(b.phone || '').trim(), hours: String(b.hours || '').trim(), map_url, active: String(b.active ?? '1') === '0' ? 0 : 1 }; };
app.get('/api/locations', staff(), h(() => locationRows()));
app.post('/api/locations', staff('fleet.edit'), h((req) => { const b = locationBody(req.body); if (get('SELECT 1 FROM locations WHERE name=? COLLATE NOCASE', b.name)) bad('A location with this name already exists'); return { id: insert('locations', { ...b, created_at: now() }) }; }));
app.put('/api/locations/:id', staff('fleet.edit'), h((req) => {
  const l = get('SELECT * FROM locations WHERE id=?', req.params.id); if (!l) bad('Location not found', 404);
  const b = locationBody(req.body); if (get('SELECT 1 FROM locations WHERE name=? COLLATE NOCASE AND id!=?', b.name, l.id)) bad('A location with this name already exists');
  tx(() => { update('locations', l.id, b); if (b.name !== l.name) { run('UPDATE vehicles SET location=? WHERE location=?', b.name, l.name); run('UPDATE bookings SET pickup_location=? WHERE pickup_location=?', b.name, l.name); } });
}));
app.delete('/api/locations/:id', staff('fleet.edit'), h((req) => {
  const l = get('SELECT * FROM locations WHERE id=?', req.params.id); if (!l) return;
  if (get('SELECT 1 FROM vehicles WHERE location=?', l.name)) bad('Vehicles are still kept at this location. Move them to another location first.');
  run('DELETE FROM locations WHERE id=?', l.id);
}));

app.get('/api/public/config', h(() => ({ locations: locationRows('WHERE l.active=1').filter((l) => l.vehicles > 0).map(({ id, name, address, phone, hours, map_url, vehicles }) => ({ id, name, address, phone, hours, map_url, vehicles })), company: companyInfo(), referral: publicProgram(), tiers: tiers().filter((t) => t.active), tracking: Object.fromEntries(TRACK_KEYS.map((k) => [k, setting(k)])) })));
app.get('/api/public/vehicles', h((req) => publicFleet(req.query.start, req.query.end).map(({ ids, ...g }) => g)));
app.get('/api/public/vehicles/:id', h((req) => {
  const g = publicFleet(req.query.start, req.query.end).find((x) => x.ids.includes(Number(req.params.id)));
  if (!g) bad('Car not found', 404);
  const { ids, ...rest } = g;
  const own = [...all(`SELECT image_file_id FROM vehicles WHERE id IN(${ids.join(',')}) AND image_file_id IS NOT NULL`).map((x) => x.image_file_id), ...all(`SELECT file_id FROM vehicle_photos WHERE vehicle_id IN(${ids.join(',')}) ORDER BY id`).map((x) => x.file_id)];
  // For the walk-around viewer: this car's own photos when it has them, otherwise the photos of its model.
  // The 360° frames (photos without a side) come from one car only, so two cars of the same kind never mix into one spin.
  const rows = all(`SELECT vehicle_id, file_id, angle FROM vehicle_photos WHERE vehicle_id IN(${ids.join(',')}) ORDER BY id`);
  const loose = (id) => rows.filter((p) => p.vehicle_id === id && !p.angle); const spinOf = ids.find((id) => loose(id).length >= 8) ?? ids.find((id) => loose(id).length);
  const sides = rows.filter((p) => p.angle); const fromModel = modelPhotos(g).map(({ file_id, angle }) => ({ file_id, angle }));
  const mine = [...(spinOf ? loose(spinOf) : []), ...(sides.length ? sides : rows.length && loose(spinOf).length >= 8 ? fromModel.filter((p) => p.angle) : [])];
  const seen = new Set(); const views = (mine.length ? mine : fromModel).map(({ file_id, angle }) => ({ file_id, angle })).filter((p) => !seen.has(p.file_id) && seen.add(p.file_id));
  return { ...rest, views, photos: [...new Set([...modelPhotos(g).map((p) => p.file_id), ...own])] };
}));
app.post('/api/public/enquiry', h((req) => {
  limit('e:' + req.ip, 8);
  const phone = phone10(req.body.phone);
  if (!req.body.name || phone.length !== 10) bad('Enter your name and a 10-digit mobile number');
  const id = insert('leads', { name: req.body.name, phone, source: 'website', message: String(req.body.message || '').slice(0, 1000), interest: req.body.interest, updated_at: now() });
  insert('lead_events', { lead_id: id, kind: 'message_in', body: req.body.message || 'Website enquiry' });
}));

/* ───────── WhatsApp Business (Meta Cloud API) webhook → leads ───────── */
app.get('/api/webhooks/whatsapp', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] && req.query['hub.verify_token'] === setting('wa_verify_token');
  ok ? res.send(req.query['hub.challenge']) : res.sendStatus(403);
});
export function ingestWhatsApp({ from, name, text, referral, id: extId, jid, at, via = 'link', noBot = false }) {
  const phone = phone10(from);
  if (phone.length !== 10) return null;
  storeWhatsAppMessage({ id: extId, from, name, text }); // keeps the chat for the WhatsApp page (no-op when already stored)
  if (extId && get('SELECT 1 FROM lead_events WHERE ext_id=?', extId)) return null; // WhatsApp can deliver a message twice after a reconnect
  const cust = get('SELECT id,name FROM customers WHERE phone=?', phone);
  let lead = get(`SELECT * FROM leads WHERE phone=? AND status NOT IN('converted','lost') ORDER BY id DESC`, phone);
  if (!lead) {
    let source = 'whatsapp', campaign = null;
    if (referral) {
      source = /instagram/i.test(referral.source_url || '') ? 'instagram' : 'facebook';
      campaign = get('SELECT id FROM campaigns WHERE ad_ref IS NOT NULL AND ad_ref IN(?,?)', referral.source_id || '', referral.headline || '')
        || get(`SELECT id FROM campaigns WHERE platform=? AND status='running' ORDER BY id DESC`, source);
    }
    const id = insert('leads', { name: name || cust?.name || 'WhatsApp ' + phone.slice(-4), phone, source, campaign_id: campaign?.id, message: text, wa_id: from, customer_id: cust?.id, updated_at: now() });
    if (referral?.headline) insert('lead_events', { lead_id: id, kind: 'note', body: `Came from ad: ${referral.headline}` });
    if (cust) insert('lead_events', { lead_id: id, kind: 'note', body: `Existing customer: ${cust.name}` });
    lead = { id };
  } else update('leads', lead.id, { updated_at: now(), message: text });
  insert('lead_events', { lead_id: lead.id, kind: 'message_in', body: text, ext_id: extId });
  setSetting('wa_last_event', now());
  // the booking assistant answers fresh messages only (not ones that arrive late after a reconnect)
  const assistant = !noBot && setting('wa_bot') === '1' && (!at || Date.now() - new Date(at) < 180000);
  noteMessage({ from, name: cust?.name || name, text, leadId: lead.id, answering: assistant && !!bot.progress(from) });
  if (assistant) {
    botReply({ from, jid, name, text, via, leadId: lead.id }).catch((e) => console.error('booking assistant', e.message));
    noteProgress(from, bot.progress(from)); // the answer is worked out at once, only the sending takes time
  }
  return lead.id;
}
// The booking assistant's answers go out the same way the customer's message came in.
const botSent = new Set(); // "phone|text" of what the assistant just sent, so its own messages are not mistaken for a person's reply
async function botReply({ from, jid, name, text, via, leadId }) {
  const replies = bot.handle(from, name, text);
  for (const body of replies) {
    const mark = phone10(from) + '|' + body; botSent.add(mark); setTimeout(() => botSent.delete(mark), 120000);
    let sentId;
    sentId = via === 'cloud' ? await sendWhatsAppApi(from, body) : await sendWhatsApp(jid || from, body);
    storeWhatsAppMessage({ id: sentId, from, text: body, fromMe: true });
    insert('lead_events', { lead_id: leadId, kind: 'message_out', body, ext_id: sentId });
    await new Promise((r) => setTimeout(r, 700));
  }
}
// A reply typed on the phone itself: keep it in the lead's conversation so the team sees both sides.
function logWhatsAppReply({ from, text, id: extId }) {
  if (botSent.has(phone10(from) + '|' + text)) return; // the assistant's own message, already logged
  pauseBot(from); // a person answered: the assistant stays out of this chat
  noteReply(from);
  const lead = get('SELECT id FROM leads WHERE phone=? ORDER BY id DESC', phone10(from));
  if (!lead || (extId && get('SELECT 1 FROM lead_events WHERE ext_id=?', extId))) return;
  const last = get("SELECT body, created_at FROM lead_events WHERE lead_id=? AND kind='message_out' ORDER BY id DESC", lead.id);
  if (last && last.body === text && Date.now() - new Date(last.created_at) < 120000) return; // already logged when sent from this app
  insert('lead_events', { lead_id: lead.id, kind: 'message_out', body: text, ext_id: extId });
  update('leads', lead.id, { updated_at: now() });
}
app.post('/api/webhooks/whatsapp', (req, res) => {
  const secret = setting('wa_app_secret');
  if (secret) {
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody || '').digest('hex');
    if (req.headers['x-hub-signature-256'] !== expected) return res.sendStatus(401);
  }
  try {
    for (const entry of req.body.entry || []) for (const change of entry.changes || []) {
      const v = change.value || {};
      for (const m of v.messages || []) {
        const text = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || `[${m.type || 'message'}]`;
        if (m.type === 'reaction') continue;
        ingestWhatsApp({ via: 'cloud', id: m.id, at: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : undefined, from: m.from, name: v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name || v.contacts?.[0]?.profile?.name, text, referral: m.referral });
      }
      for (const st of v.statuses || []) if (st.status === 'failed') noteFailed({ to: st.recipient_id, reason: st.errors?.[0]?.error_data?.details || st.errors?.[0]?.title });
    }
    setSetting('wa_last_event', now());
  } catch (e) { console.error('whatsapp webhook', e); }
  res.sendStatus(200);
});

/* ───────── WhatsApp link (QR, like WhatsApp Web) ───────── */
app.get('/api/whatsapp/status', staff(), h((req) => { const s = whatsappStatus(); return hasPerm(req.staff, 'settings.view') ? { ...s, api: waApiReady() } : { status: s.status, api: waApiReady() }; }));
app.post('/api/whatsapp/connect', staff('settings.edit'), h(() => { connectWhatsApp(); return whatsappStatus(); }));
app.post('/api/whatsapp/logout', staff('settings.edit'), h(async () => { await logoutWhatsApp(); return whatsappStatus(); }));

/* ───────── Customer app ───────── */
const myDocs = (id) => all('SELECT d.id, d.kind, d.file_id FROM customer_docs d WHERE d.customer_id=? ORDER BY d.id', id);
app.get('/api/me', customer, h((req) => ({ ...req.customer, referral: referralBrief(req.customer.id), docs: myDocs(req.customer.id), happy_days: happyDays(req.customer.id), digilocker: { enabled: digilockerReady(), link: digilockerLink(req.customer.id) } })));
app.put('/api/me', customer, h((req) => {
  const { name, email, address, city, dob, emergency_name, emergency_phone } = req.body;
  update('customers', req.customer.id, { name: name || req.customer.name, email, address, city, dob, emergency_name, emergency_phone });
}));
const KYC_KINDS = ['dl_front', 'dl_back', 'aadhaar_front', 'aadhaar_back', 'selfie'];
function saveKyc(customerId, body) {
  const { dl_number, dl_expiry, aadhaar_number, docs } = body;
  update('customers', customerId, { dl_number, dl_expiry, aadhaar_number: aadhaar_number ? String(aadhaar_number).replace(/\D/g, '') : undefined });
  for (const [kind, fileId] of Object.entries(docs || {})) {
    if (!fileId || !KYC_KINDS.includes(kind)) continue; // DigiLocker documents are only ever written by the DigiLocker step itself
    run('DELETE FROM customer_docs WHERE customer_id=? AND kind=?', customerId, kind);
    insert('customer_docs', { customer_id: customerId, kind, file_id: fileId });
  }
}
// Is there enough to check? Each document counts as a photo, or as the record that came straight from DigiLocker.
function kycMissing(customerId) {
  const kinds = myDocs(customerId).map((d) => d.kind); const link = digilockerLink(customerId); const c = get('SELECT dl_number, aadhaar_number FROM customers WHERE id=?', customerId);
  return [!(kinds.includes('dl_front') || (link?.dl_number && link.dl_number === c.dl_number)) && 'driving licence', !(kinds.includes('aadhaar_front') || (link?.aadhaar_last4 && String(c.aadhaar_number).endsWith(link.aadhaar_last4))) && 'Aadhaar'].filter(Boolean);
}
app.post('/api/me/kyc', customer, h((req) => {
  need(req.body, 'dl_number', 'aadhaar_number');
  const masked = maskedAadhaar(digilockerLink(req.customer.id)); // DigiLocker gives only the last 4 digits: keep that as it is
  if (masked && req.body.aadhaar_number === masked) delete req.body.aadhaar_number;
  else if (String(req.body.aadhaar_number).replace(/\D/g, '').length !== 12) bad('Aadhaar number must be 12 digits');
  saveKyc(req.customer.id, req.body);
  const missing = kycMissing(req.customer.id);
  if (missing.length) bad(`Upload a photo of your ${missing.join(' and ')} (front side)`);
  if (req.customer.kyc_status !== 'verified') update('customers', req.customer.id, { kyc_status: 'submitted', kyc_note: null });
}));
const bookingDetail = (id) => {
  const b = bookingRow(id);
  if (!b) bad('Booking not found', 404);
  b.payments = all('SELECT p.*, u.name user_name FROM payments p LEFT JOIN users u ON u.id=p.user_id WHERE booking_id=? ORDER BY paid_at', id);
  b.inspections = all('SELECT i.*, u.name user_name FROM inspections i LEFT JOIN users u ON u.id=i.user_id WHERE booking_id=? ORDER BY i.id', id).map((i) => ({
    ...i, checklist: JSON.parse(i.checklist || '{}'), photos: all('SELECT angle, file_id FROM inspection_photos WHERE inspection_id=?', i.id), videos: all('SELECT label, file_id FROM inspection_videos WHERE inspection_id=? ORDER BY id', i.id), damages: all('SELECT * FROM damages WHERE inspection_id=?', i.id) }));
  b.charges = bookingCharges(id);
  b.credit_available = creditBalance(b.customer_id);
  b.agreement = bookingAgreement(id);
  return b;
};
app.get('/api/me/bookings', customer, h((req) => bookingRows('WHERE b.customer_id=? ORDER BY b.id DESC', req.customer.id)));
app.get('/api/me/bookings/:id', customer, h((req) => {
  const b = bookingDetail(req.params.id);
  if (b.customer_id !== req.customer.id) bad('Booking not found', 404);
  return { ...b, company: companyInfo() };
}));
app.post('/api/me/bookings', customer, h((req) => {
  if (req.customer.blacklisted) bad('Bookings are disabled for this account. Please contact us.', 403);
  need(req.body, 'vehicle_id', 'start_at', 'end_at');
  const { start_at, end_at } = req.body;
  if (new Date(end_at) <= new Date(start_at)) bad('Return time must be after pickup time');
  if (new Date(start_at) < new Date(Date.now() - 3600000)) bad('Pickup time cannot be in the past');
  const group = publicFleet(start_at, end_at).find((x) => x.ids.includes(Number(req.body.vehicle_id)));
  if (!group) bad('Car not found', 404);
  const busy = busyVehicleIds(start_at, end_at);
  const v = all(`SELECT * FROM vehicles WHERE id IN(${group.ids.join(',')}) AND status NOT IN('maintenance','inactive')`).find((x) => !busy.has(x.id));
  if (!v) bad('Sorry, this car is fully booked for those dates. Try other dates or another car.');
  // A free car is booked on the spot: no waiting for the office to confirm.
  return tx(() => {
    // The customer arrived from one of our ads: count this booking for that campaign.
    const camp = req.body.campaign_id && get('SELECT id, platform FROM campaigns WHERE id=?', int(req.body.campaign_id));
    if (camp && !get(`SELECT 1 FROM leads WHERE phone=? AND status NOT IN('converted','lost')`, req.customer.phone))
      insert('leads', { name: req.customer.name || 'Website visitor', phone: req.customer.phone, source: camp.platform, campaign_id: camp.id, message: 'Booked on the website after clicking the ad', customer_id: req.customer.id, updated_at: now() });
    const id = createBooking({ customer_id: req.customer.id, vehicle: v, start_at, end_at, open_ended: req.body.open_ended ? 1 : 0, notes: req.body.notes, status: 'confirmed', source: 'app' });
    if (req.body.use_credit && creditBalance(req.customer.id) > 0) useCredit(id, ['confirmed']);
    const lead = get(`SELECT id FROM leads WHERE phone=? AND status NOT IN('converted','lost')`, req.customer.phone);
    if (lead) { update('leads', lead.id, { status: 'converted', customer_id: req.customer.id, updated_at: now() }); update('bookings', id, { lead_id: lead.id }); }
    return { id, status: 'confirmed' };
  });
}));
app.post('/api/me/bookings/:id/cancel', customer, h((req) => {
  const b = get('SELECT * FROM bookings WHERE id=? AND customer_id=?', req.params.id, req.customer.id);
  if (!b || !['requested', 'confirmed'].includes(b.status)) bad('This booking can no longer be cancelled here. Please call us.');
  tx(() => { update('bookings', b.id, { status: 'cancelled', cancelled_reason: 'Cancelled by customer' }); releaseCredit(b.id); });
}));

function createBooking({ customer_id, vehicle, start_at, end_at, open_ended = 0, rate_per_day, deposit_amount, km_per_day, extra_km_rate, notes, status, source, lead_id, created_by, pickup_location }) {
  const days = rentalDays(start_at, end_at);
  const q = quote(vehicle, tiers(), days, rate_per_day);
  const cust = get('SELECT * FROM customers WHERE id=?', customer_id);
  // A lead with the same phone that is still open becomes a conversion automatically.
  const lead = lead_id ? { id: lead_id } : get(`SELECT id FROM leads WHERE phone=? AND status NOT IN('converted','lost') ORDER BY id DESC`, cust.phone);
  const id = insert('bookings', { customer_id, vehicle_id: vehicle.id, lead_id: lead?.id, status, source, start_at, end_at, open_ended, tier_name: q.tier_name, list_rate: q.list_rate, rate_per_day: q.rate_per_day,
    discount_pct: q.discount_pct, days, deposit_amount: deposit_amount ?? q.deposit, km_per_day: km_per_day ?? q.km_per_day, extra_km_rate: extra_km_rate ?? q.extra_km_rate, notes, created_by, pickup_location: pickup_location || vehicle.location });
  update('bookings', id, { code: 'BG' + String(id).padStart(5, '0') });
  noteStaff('booking', id, created_by);
  if (lead && status !== 'requested') { update('leads', lead.id, { status: 'converted', customer_id, updated_at: now() }); insert('lead_events', { lead_id: lead.id, kind: 'status', body: 'Converted — booking created', user_id: created_by }); }
  return id;
}

/* ───────── Staff: overview ───────── */
app.get('/api/dashboard', staff(), h((req) => dashboard(req.staff)));
app.get('/api/alerts', staff(), h((req) => alerts(req.staff)));
mountCarMoney(app);
mountRevenue(app);
mountScope(app);
mountCorrections(app);
mountStaffWork(app);
mountStaffNotices(app);
mountReferrals(app);
mountStaffSms(app);
app.get('/api/analytics', staff('analytics.view'), h((req) => analytics(Math.min(24, Math.max(1, int(req.query.months) || 6)))));
app.get('/api/staff-lite', staff(), h(() => all('SELECT u.id, u.name, r.name role FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.active=1 ORDER BY u.name')));
app.get('/api/meta', staff(), h(() => ({ tiers: tiers(), company: companyInfo(), modules: MODULES })));

/* ───────── Leads ───────── */
app.get('/api/leads', staff('leads.view'), h((req) => {
  const { q, status, source } = req.query; const w = ['1=1']; const p = [];
  if (status) { w.push('l.status=?'); p.push(status); }
  if (source) { w.push('l.source=?'); p.push(source); }
  if (q) { w.push('(l.name LIKE ? OR l.phone LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
  return all(`SELECT l.*, u.name assignee, c.name campaign FROM leads l LEFT JOIN users u ON u.id=l.assigned_to LEFT JOIN campaigns c ON c.id=l.campaign_id WHERE ${w.join(' AND ')} ORDER BY COALESCE(l.updated_at,l.created_at) DESC LIMIT 600`, ...p);
}));
app.get('/api/leads/:id', staff('leads.view'), h((req) => {
  const l = get('SELECT l.*, u.name assignee, c.name campaign FROM leads l LEFT JOIN users u ON u.id=l.assigned_to LEFT JOIN campaigns c ON c.id=l.campaign_id WHERE l.id=?', req.params.id);
  if (!l) bad('Lead not found', 404);
  l.events = all('SELECT e.*, u.name user_name FROM lead_events e LEFT JOIN users u ON u.id=e.user_id WHERE lead_id=? ORDER BY e.id DESC', l.id);
  return l;
}));
app.post('/api/leads', staff('leads.edit'), h((req) => {
  need(req.body, 'name', 'phone');
  const id = insert('leads', { ...req.body, phone: phone10(req.body.phone), updated_at: now() });
  if (req.body.message) insert('lead_events', { lead_id: id, kind: 'note', body: req.body.message, user_id: req.staff.id });
  return { id };
}));
app.put('/api/leads/:id', staff('leads.edit'), h((req) => {
  const l = get('SELECT * FROM leads WHERE id=?', req.params.id); if (!l) bad('Lead not found', 404);
  const body = { ...req.body, updated_at: now() }; if (body.phone) body.phone = phone10(body.phone);
  update('leads', l.id, body);
  if (body.status && body.status !== l.status) insert('lead_events', { lead_id: l.id, kind: 'status', body: `Status: ${l.status} → ${body.status}${body.lost_reason ? ' (' + body.lost_reason + ')' : ''}`, user_id: req.staff.id });
}));
app.post('/api/leads/:id/events', staff('leads.edit'), h((req) => {
  need(req.body, 'body');
  insert('lead_events', { lead_id: req.params.id, kind: req.body.kind || 'note', body: req.body.body, user_id: req.staff.id });
  update('leads', req.params.id, { updated_at: now() });
}));
// Sends a WhatsApp reply from the linked phone, or through the official API when no phone is linked.
app.post('/api/leads/:id/whatsapp', staff('leads.edit'), h(async (req) => {
  const l = get('SELECT * FROM leads WHERE id=?', req.params.id); need(req.body, 'text');
  pauseBot(l.phone); // a person is answering this customer
  if (!canSendWhatsApp()) bad('WhatsApp is not connected. Link a phone or add the WhatsApp API keys in the API Dashboard.');
  const to = l.wa_id || l.phone;
  const sentId = await sendWhatsAppAny(to, req.body.text).catch((e) => bad('WhatsApp could not send the message: ' + e.message, 502));
  storeWhatsAppMessage({ id: sentId, from: to, text: req.body.text, fromMe: true }); noteReply(to, req.staff.id);
  insert('lead_events', { lead_id: l.id, kind: 'message_out', body: req.body.text, user_id: req.staff.id, ext_id: sentId });
  update('leads', l.id, { updated_at: now() });
}));
app.post('/api/leads/:id/convert', staff('leads.edit'), h((req) => {
  const l = get('SELECT * FROM leads WHERE id=?', req.params.id); if (!l) bad('Lead not found', 404);
  let c = get('SELECT id FROM customers WHERE phone=?', l.phone);
  if (!c) c = { id: insert('customers', { name: l.name, phone: l.phone, email: l.email }) };
  update('leads', l.id, { customer_id: c.id, updated_at: now() });
  return { customer_id: c.id };
}));
app.delete('/api/leads/:id', staff('leads.edit'), h((req) => { run('DELETE FROM leads WHERE id=?', req.params.id); }));
app.post('/api/leads/simulate-whatsapp', staff('settings.edit'), h((req) => ({ id: ingestWhatsApp({ noBot: true, from: '91' + phone10(req.body.phone), name: req.body.name, text: req.body.text || 'Hi, I want to rent a car', referral: req.body.ad ? { source_url: 'https://instagram.com/p/demo', headline: req.body.ad } : undefined }) })));

/* ───────── Customers & KYC ───────── */
const maskAadhaar = (c, staffUser) => (hasPerm(staffUser, 'customers.edit') || !c.aadhaar_number ? c : { ...c, aadhaar_number: 'XXXX XXXX ' + c.aadhaar_number.slice(-4) });
app.get('/api/customers', staff('customers.view'), h((req) => {
  const { q, kyc } = req.query; const w = ['1=1']; const p = [];
  // with dates: only customers who had a car in that period
  const range = period(req.query.from, req.query.to); if (range) { w.push(`EXISTS(SELECT 1 FROM bookings b WHERE b.customer_id=c.id AND b.status!='cancelled' AND ${IN_PERIOD})`); p.push(...range); }
  if (kyc) { w.push('c.kyc_status=?'); p.push(kyc); }
  if (q) { w.push('(c.name LIKE ? OR c.phone LIKE ? OR c.dl_number LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const happy = happyByCustomer();
  return all(`SELECT c.id,c.name,c.phone,c.email,c.city,c.kyc_status,c.blacklisted,c.created_at,
    (SELECT COUNT(*) FROM bookings b WHERE b.customer_id=c.id AND b.status!='cancelled') bookings,
    (SELECT MAX(COALESCE(b.actual_start_at,b.start_at)) FROM bookings b WHERE b.customer_id=c.id AND b.status!='cancelled') last_booking_at,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.customer_id=c.id AND p.type='rental') spent
    FROM customers c WHERE ${w.join(' AND ')} ORDER BY c.id DESC LIMIT 800`, ...p).map((c) => ({ ...c, happy: happy.get(c.id) || null }));
}));
app.get('/api/customers/:id', staff('customers.view'), h((req) => {
  const c = get('SELECT * FROM customers WHERE id=?', req.params.id); if (!c) bad('Customer not found', 404);
  return { ...maskAadhaar(customerView(c), req.staff), has_login: !!c.password_hash, docs: myDocs(c.id), happy_days: happyDays(c.id), digilocker: digilockerLink(c.id), bookings: bookingRows('WHERE b.customer_id=? ORDER BY b.id DESC', c.id) };
}));
app.post('/api/customers', staff('customers.edit'), h((req) => {
  need(req.body, 'name', 'phone'); const phone = phone10(req.body.phone);
  if (phone.length !== 10) bad('Enter a 10-digit mobile number');
  if (get('SELECT 1 FROM customers WHERE phone=?', phone)) bad('A customer with this mobile number already exists');
  const { password_hash, kyc_status, ...body } = req.body;
  return { id: insert('customers', { ...body, phone }) };
}));
app.put('/api/customers/:id', staff('customers.edit'), h((req) => {
  const { password_hash, kyc_status, phone, docs, ...body } = req.body;
  if (phone) body.phone = phone10(phone);
  update('customers', req.params.id, body);
  if (docs) saveKyc(req.params.id, { docs });
}));
// Remove one KYC photo of a customer (licence front/back, Aadhaar front/back, customer photo). The picture itself is
// erased from the server too, with its small copies, since it is a personal document.
function eraseDoc(customerId, kind) {
  const d = get('SELECT * FROM customer_docs WHERE customer_id=? AND kind=?', customerId, kind);
  if (!d) return false;
  run('DELETE FROM customer_docs WHERE id=?', d.id);
  if (!get('SELECT 1 FROM customer_docs WHERE file_id=?', d.file_id)) {
    const f = get('SELECT * FROM files WHERE id=?', d.file_id);
    if (f) {
      run('DELETE FROM files WHERE id=?', f.id);
      try { fs.unlinkSync(path.join(UPLOADS, f.path)); } catch { /* already gone */ }
      for (const w of THUMB_W) { try { fs.unlinkSync(path.join(THUMBS, `${f.id}-${w}.webp`)); } catch { /* none made */ } }
    }
  }
  return true;
}
app.delete('/api/customers/:id/docs/:kind', staff('customers.edit'), h((req) => { if (!eraseDoc(req.params.id, req.params.kind)) bad('This photo is not there any more', 404); }));
app.post('/api/customers/:id/kyc', staff('customers.edit'), h((req) => {
  const { status, note } = req.body;
  if (!['verified', 'rejected', 'pending'].includes(status)) bad('Invalid status');
  update('customers', req.params.id, { kyc_status: status, kyc_note: note || null, kyc_verified_by: req.staff.id, kyc_verified_at: now() });
}));

/* ───────── Fleet ───────── */
app.get('/api/vehicles', staff('fleet.view'), h(() => all(`SELECT v.*, ${COVER_SQL} cover_file_id,
  (SELECT b.id FROM bookings b WHERE b.vehicle_id=v.id AND b.status='active' LIMIT 1) active_booking_id,
  (SELECT c.name FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.vehicle_id=v.id AND b.status='active' LIMIT 1) rented_to,
  (SELECT COUNT(*) FROM damages d WHERE d.vehicle_id=v.id AND d.status='open') open_damages,
  (SELECT GROUP_CONCAT(DISTINCT d.type) FROM vehicle_docs d WHERE d.vehicle_id=v.id) doc_types,
  (SELECT COUNT(*) FROM loans l WHERE l.vehicle_id=v.id) loan_count,
  (SELECT COUNT(*) FROM vehicle_photos p WHERE p.vehicle_id=v.id) photo_count
  FROM vehicles v ORDER BY v.brand, v.model, v.reg_no`)));
app.get('/api/vehicles/available', staff('bookings.view'), h((req) => {
  need(req.query, 'start', 'end');
  const busy = busyVehicleIds(req.query.start, req.query.end, int(req.query.except));
  return all(`SELECT id,reg_no,brand,model,variant,category,color,color_hex,daily_rate,deposit,km_per_day,extra_km_rate,odometer,location,transmission,fuel,${COVER_SQL} image_file_id FROM vehicles v WHERE status NOT IN('maintenance','inactive') ORDER BY daily_rate, brand, model`)
    .filter((v) => !busy.has(v.id));
}));
app.get('/api/vehicles/:id', staff('fleet.view'), h((req) => {
  const v = get('SELECT * FROM vehicles WHERE id=?', req.params.id); if (!v) bad('Vehicle not found', 404);
  const loans = hasPerm(req.staff, 'loans.view') ? all('SELECT * FROM loans WHERE vehicle_id=?', v.id).map(loanView) : [];
  return { ...v, photos: all('SELECT id, file_id, angle FROM vehicle_photos WHERE vehicle_id=? ORDER BY id', v.id), model_photos: modelPhotos(v), cover_file_id: v.image_file_id || modelPhotos(v)[0]?.file_id || null, docs: all('SELECT * FROM vehicle_docs WHERE vehicle_id=? ORDER BY expiry_date DESC', v.id), loans,
    maintenance: all('SELECT * FROM maintenance WHERE vehicle_id=? ORDER BY COALESCE(done_date,scheduled_date) DESC', v.id),
    damages: all('SELECT d.*, b.code FROM damages d LEFT JOIN bookings b ON b.id=d.booking_id WHERE d.vehicle_id=? ORDER BY d.id DESC', v.id),
    bookings: bookingRows('WHERE b.vehicle_id=? ORDER BY b.id DESC LIMIT 50', v.id),
    revenue: get(`SELECT COALESCE(SUM(CASE WHEN p.type='refund' THEN -p.amount ELSE p.amount END),0) v FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE b.vehicle_id=? AND p.type IN('rental','refund')`, v.id).v,
    expenses: get('SELECT COALESCE(SUM(amount),0) v FROM expenses WHERE vehicle_id=?', v.id).v };
}));
// An attached car must say whose it is. `old` is the saved car when only some boxes are sent.
const checkOwner = (body, old = {}) => {
  if (body.ownership === undefined && body.owner_name === undefined) return;
  if (body.ownership && !['own', 'attached'].includes(body.ownership)) bad('Choose own car or attached car');
  const v = { ...old, ...body };
  if (v.ownership === 'attached' && !String(v.owner_name || '').trim()) bad('Enter the owner name of the attached car');
};
app.post('/api/vehicles/mark-rest-own', staff('fleet.edit'), h(() => { run(`UPDATE vehicles SET ownership='own' WHERE COALESCE(ownership,'')=''`); }));
app.post('/api/vehicles', staff('fleet.edit'), h((req) => {
  need(req.body, 'reg_no', 'brand', 'model', 'daily_rate');
  const reg_no = String(req.body.reg_no).toUpperCase().replace(/\s+/g, '');
  if (get('SELECT 1 FROM vehicles WHERE reg_no=?', reg_no)) bad('This registration number is already in the fleet');
  const body = { ...req.body, reg_no }; if (!['available', 'maintenance', 'inactive'].includes(body.status)) body.status = 'available'; // only a handover makes a car "rented"
  knownPlace(body.location); checkOwner(body);
  return { id: insert('vehicles', body) };
}));
app.delete('/api/vehicles/:id', staff('fleet.edit'), h((req) => tx(() => {
  const id = Number(req.params.id);
  if (get('SELECT 1 FROM bookings WHERE vehicle_id=?', id)) bad('This vehicle has bookings, so its history must be kept. Set its status to Inactive instead — it will disappear from the customer site.');
  for (const t of ['vehicle_docs', 'maintenance', 'damages', 'vehicle_photos', 'gps_positions']) run(`DELETE FROM ${t} WHERE vehicle_id=?`, id);
  run('UPDATE expenses SET vehicle_id=NULL WHERE vehicle_id=?', id); run('DELETE FROM loans WHERE vehicle_id=?', id);
  run('DELETE FROM vehicles WHERE id=?', id);
})));
app.put('/api/vehicles/:id', staff('fleet.edit'), h((req) => {
  const body = { ...req.body }; if (body.reg_no) body.reg_no = String(body.reg_no).toUpperCase().replace(/\s+/g, '');
  // A car that is with a customer stays "rented" until the return is done; without a trip nobody can call it rented.
  if (body.status !== undefined) {
    if (carIsOut(req.params.id)) { if (!['available', 'rented'].includes(body.status)) bad('This car is with a customer. Take the return first, then change its status.'); body.status = 'rented'; }
    else if (!['available', 'maintenance', 'inactive'].includes(body.status)) delete body.status;
  }
  knownPlace(body.location); checkOwner(body, get('SELECT ownership, owner_name FROM vehicles WHERE id=?', req.params.id));
  update('vehicles', req.params.id, body);
}));
app.put('/api/damages/:id', staff('fleet.edit'), h((req) => { update('damages', req.params.id, { status: req.body.status, cost: req.body.cost, note: req.body.note }); }));

app.post('/api/vehicle-docs', staff('documents.edit'), h((req) => {
  need(req.body, 'vehicle_id', 'type');
  return tx(() => {
    const id = insert('vehicle_docs', req.body);
    if (int(req.body.amount) > 0 && req.body.record_expense !== false) {
      const expense_id = insert('expenses', { date: req.body.issue_date || localDate(), category: req.body.type === 'Insurance' ? 'insurance' : 'documents', vehicle_id: req.body.vehicle_id, amount: int(req.body.amount),
        vendor: req.body.provider, note: `${req.body.type} ${req.body.number || ''}`.trim(), ref_type: 'vehicle_doc', ref_id: id, user_id: req.staff.id });
      update('vehicle_docs', id, { expense_id });
    }
    return { id };
  });
}));
app.put('/api/vehicle-docs/:id', staff('documents.edit'), h((req) => { update('vehicle_docs', req.params.id, req.body); }));
app.delete('/api/vehicle-docs/:id', staff('documents.edit'), h((req) => { run('DELETE FROM vehicle_docs WHERE id=?', req.params.id); }));
app.get('/api/vehicle-docs', staff('documents.view'), h(() => all(`SELECT d.*, v.reg_no, v.brand, v.model FROM vehicle_docs d JOIN vehicles v ON v.id=d.vehicle_id
  WHERE v.status!='inactive' AND NOT EXISTS(SELECT 1 FROM vehicle_docs n WHERE n.vehicle_id=d.vehicle_id AND n.type=d.type AND COALESCE(n.expiry_date,'')>COALESCE(d.expiry_date,'')) ORDER BY d.expiry_date IS NULL, d.expiry_date`)));

/* ───────── Loans & EMI ───────── */
function loanView(l) {
  const payments = all('SELECT * FROM loan_payments WHERE loan_id=? ORDER BY installment_no', l.id);
  const paid = payments.filter((p) => p.status === 'paid');
  return { ...l, payments, paid_count: paid.length, paid_amount: paid.reduce((s, p) => s + p.amount, 0), pending_amount: payments.filter((p) => p.status !== 'paid').reduce((s, p) => s + p.amount, 0),
    next_due: payments.find((p) => p.status !== 'paid') || null };
}
function buildSchedule(loanId, l, paidThrough = 0) {
  const start = new Date(l.start_date + 'T00:00:00');
  for (let i = 0; i < l.tenure_months; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, Math.min(28, l.emi_day || start.getDate()));
    const paid = i < paidThrough;
    insert('loan_payments', { loan_id: loanId, installment_no: i + 1, due_date: localDate(d), amount: l.emi_amount, status: paid ? 'paid' : 'pending', paid_on: paid ? localDate(d) : null });
  }
}
app.get('/api/loans', staff('loans.view'), h(() => all('SELECT l.*, v.reg_no, v.brand, v.model FROM loans l LEFT JOIN vehicles v ON v.id=l.vehicle_id ORDER BY l.status, l.id DESC').map(loanView)));
app.post('/api/loans', staff('loans.edit'), h((req) => {
  need(req.body, 'lender', 'emi_amount', 'tenure_months', 'start_date');
  return tx(() => { const id = insert('loans', req.body); buildSchedule(id, { ...req.body, emi_amount: int(req.body.emi_amount), tenure_months: int(req.body.tenure_months), emi_day: int(req.body.emi_day) }, int(req.body.already_paid)); return { id }; });
}));
app.put('/api/loans/:id', staff('loans.edit'), h((req) => { const { lender, account_no, status, notes, interest_rate, principal, vehicle_id } = req.body; update('loans', req.params.id, { lender, account_no, status, notes, interest_rate, principal, vehicle_id }); }));
app.delete('/api/loans/:id', staff('loans.edit'), h((req) => { run('DELETE FROM loans WHERE id=?', req.params.id); }));
app.post('/api/loan-payments/:id/pay', staff('loans.edit'), h((req) => tx(() => {
  const p = get('SELECT p.*, l.lender, l.vehicle_id FROM loan_payments p JOIN loans l ON l.id=p.loan_id WHERE p.id=?', req.params.id);
  if (!p || p.status === 'paid') bad('This EMI is already marked paid');
  const amount = int(req.body.amount) || p.amount; const paid_on = req.body.paid_on || localDate();
  const expense_id = insert('expenses', { date: paid_on, category: 'emi', vehicle_id: p.vehicle_id, amount, vendor: p.lender, mode: req.body.mode, txn_id: req.body.txn_id, note: `EMI #${p.installment_no}`, ref_type: 'loan_payment', ref_id: p.id, user_id: req.staff.id });
  update('loan_payments', p.id, { status: 'paid', paid_on, amount, mode: req.body.mode, txn_id: req.body.txn_id, expense_id });
  if (!get(`SELECT 1 FROM loan_payments WHERE loan_id=? AND status='pending'`, p.loan_id)) update('loans', p.loan_id, { status: 'closed' });
})));

/* ───────── Maintenance ───────── */
app.get('/api/maintenance', staff('maintenance.view'), h(() => all(`SELECT m.*, v.reg_no, v.brand, v.model FROM maintenance m JOIN vehicles v ON v.id=m.vehicle_id ORDER BY m.status='done', COALESCE(m.done_date,m.scheduled_date) DESC LIMIT 600`)));
function finishMaintenance(id, staffId) {
  const m = get('SELECT * FROM maintenance WHERE id=?', id);
  if (m.status !== 'done') return;
  const done = m.done_date || localDate();
  if (!m.done_date) update('maintenance', id, { done_date: done });
  if (int(m.cost) > 0) {
    const e = { date: done, category: 'maintenance', vehicle_id: m.vehicle_id, amount: int(m.cost), vendor: m.vendor, note: m.title || m.type, ref_type: 'maintenance', ref_id: id, user_id: staffId };
    if (m.expense_id) update('expenses', m.expense_id, e); else update('maintenance', id, { expense_id: insert('expenses', e) });
  }
  const v = get('SELECT * FROM vehicles WHERE id=?', m.vehicle_id);
  const patch = {};
  if (m.type === 'service') { patch.last_service_date = done; patch.last_service_km = m.odometer || v.odometer; }
  if (v.status === 'maintenance') patch.status = carIsOut(v.id) ? 'rented' : yardStatus(v.id); // another job may still be open
  update('vehicles', v.id, patch);
}
app.post('/api/maintenance', staff('maintenance.edit'), h((req) => tx(() => {
  need(req.body, 'vehicle_id', 'type');
  const id = insert('maintenance', req.body);
  if (req.body.status === 'in_progress' && !get(`SELECT 1 FROM bookings WHERE vehicle_id=? AND status='active'`, req.body.vehicle_id)) update('vehicles', req.body.vehicle_id, { status: 'maintenance' });
  finishMaintenance(id, req.staff.id);
  return { id };
})));
app.put('/api/maintenance/:id', staff('maintenance.edit'), h((req) => tx(() => {
  update('maintenance', req.params.id, req.body);
  const m = get('SELECT * FROM maintenance WHERE id=?', req.params.id);
  if (m.status === 'in_progress' && !get(`SELECT 1 FROM bookings WHERE vehicle_id=? AND status='active'`, m.vehicle_id)) update('vehicles', m.vehicle_id, { status: 'maintenance' });
  finishMaintenance(m.id, req.staff.id);
})));
app.delete('/api/maintenance/:id', staff('maintenance.edit'), h((req) => tx(() => {
  const m = get('SELECT * FROM maintenance WHERE id=?', req.params.id); if (!m) return;
  run('DELETE FROM maintenance WHERE id=?', m.id);
  if (m.status === 'in_progress') run(`UPDATE vehicles SET status=? WHERE id=? AND status='maintenance'`, yardStatus(m.vehicle_id), m.vehicle_id); // the car leaves the workshop with its job
})));

/* ───────── Bookings ───────── */
// Calendar dates are Indian days (the business runs on IST), whatever clock the server uses.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayStart = (d) => new Date(d + 'T00:00:00+05:30').toISOString();
const dayEnd = (d) => new Date(new Date(d + 'T00:00:00+05:30').getTime() + 86400000).toISOString();
// a booking belongs to a period when the car was out (or due out) on any day of it
const IN_PERIOD = 'COALESCE(b.actual_start_at,b.start_at) < ? AND COALESCE(b.actual_end_at,b.end_at) >= ?';
const period = (from, to) => { const f = DAY.test(from) ? from : DAY.test(to) ? to : null; if (!f) return null; const t = DAY.test(to) && to >= f ? to : f; return [dayEnd(t), dayStart(f)]; };
// bookings running on each day of a month, for the calendar on the Bookings and Customers pages
app.get('/api/bookings/calendar', staff('bookings.view'), h((req) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : new Date().toISOString().slice(0, 7);
  const [y, m] = month.split('-').map(Number); const days = new Date(y, m, 0).getDate(); const pad = (n) => String(n).padStart(2, '0');
  const status = req.query.status;
  const rows = all(`SELECT COALESCE(b.actual_start_at,b.start_at) s, COALESCE(b.actual_end_at,b.end_at) e FROM bookings b WHERE ${status ? 'b.status=?' : "b.status!='cancelled'"} AND ${IN_PERIOD}`, ...(status ? [status] : []), dayEnd(`${month}-${pad(days)}`), dayStart(`${month}-01`));
  const out = {};
  for (let d = 1; d <= days; d++) { const key = `${month}-${pad(d)}`; const a = dayStart(key), z = dayEnd(key); const n = rows.filter((r) => r.s < z && r.e >= a).length; if (n) out[key] = n; }
  return out;
}));
app.get('/api/bookings', staff('bookings.view'), h((req) => {
  const { status, q } = req.query; const w = ['1=1']; const p = [];
  const range = period(req.query.from, req.query.to); if (range) { w.push(IN_PERIOD); p.push(...range); }
  if (status) { w.push('b.status=?'); p.push(status); }
  if (q) { w.push('(c.name LIKE ? OR c.phone LIKE ? OR v.reg_no LIKE ? OR b.code LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  return bookingRows(`WHERE ${w.join(' AND ')} ORDER BY b.id DESC LIMIT 500`, ...p);
}));
app.get('/api/bookings/:id', staff('bookings.view'), h((req) => {
  const b = bookingDetail(req.params.id);
  return { ...b, vehicle: get(`SELECT v.*, ${COVER_SQL} cover_file_id FROM vehicles v WHERE v.id=?`, b.vehicle_id), customer: maskAadhaar(customerView(get('SELECT * FROM customers WHERE id=?', b.customer_id)), req.staff),
    agreement_terms: setting('agreement_terms'), corrections: correctionsOf(b.id),
    open_damages: all(`SELECT * FROM damages WHERE vehicle_id=? AND status='open'`, b.vehicle_id), company: { ...companyInfo(), gstin: setting('gstin') }, tiers: tiers() };
}));
app.post('/api/bookings', staff('bookings.edit'), h((req) => tx(() => {
  need(req.body, 'customer_id', 'vehicle_id', 'start_at', 'end_at');
  const { start_at, end_at } = req.body;
  if (new Date(end_at) <= new Date(start_at)) bad('Return time must be after pickup time');
  const vehicle = get('SELECT * FROM vehicles WHERE id=?', req.body.vehicle_id);
  if (!vehicle || ['maintenance', 'inactive'].includes(vehicle.status)) bad('This vehicle is not available');
  if (busyVehicleIds(start_at, end_at).has(vehicle.id)) bad('This vehicle already has a booking in that period');
  if (get('SELECT blacklisted FROM customers WHERE id=?', req.body.customer_id)?.blacklisted) bad('This customer is blocked');
  const num = (k) => (req.body[k] === '' || req.body[k] == null ? undefined : int(req.body[k]));
  return { id: createBooking({ ...req.body, vehicle, open_ended: req.body.open_ended ? 1 : 0, rate_per_day: num('rate_per_day'), deposit_amount: num('deposit_amount'), km_per_day: num('km_per_day'), extra_km_rate: num('extra_km_rate'),
    status: 'confirmed', source: req.body.source || 'admin', created_by: req.staff.id }) };
})));
// Edit terms: dates (extend / shorten), negotiated rate, deposit, vehicle swap.
app.put('/api/bookings/:id', staff('bookings.edit'), h((req) => tx(() => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id); if (!b) bad('Booking not found', 404);
  const patch = {}; const body = req.body;
  if (b.status === 'cancelled') bad('This booking is cancelled. Restore it first to change it.');
  if (b.status === 'completed') { // after the return only the bill can be corrected
    for (const k of ['late_charge', 'damage_charge', 'fuel_charge', 'other_charge', 'discount_amount', 'extra_km_charge']) if (body[k] !== undefined && body[k] !== '') patch[k] = Math.max(0, int(body[k]));
    for (const k of ['other_charge_note', 'notes']) if (body[k] !== undefined) patch[k] = body[k];
    if (Object.keys(patch).length) { update('bookings', b.id, patch); trimCredit(b.id, req.staff.id); }
    return;
  }
  for (const k of ['notes', 'pickup_location']) if (body[k] !== undefined) patch[k] = body[k];
  for (const k of ['deposit_amount', 'km_per_day', 'extra_km_rate']) if (body[k] !== undefined && body[k] !== '') patch[k] = int(body[k]);
  if (body.open_ended !== undefined) patch.open_ended = body.open_ended ? 1 : 0;
  const start = body.start_at && b.status !== 'active' ? body.start_at : b.start_at; const end = body.end_at || b.end_at;
  if (new Date(end) <= new Date(b.actual_start_at || start)) bad('Return time must be after pickup time');
  const vehicleId = body.vehicle_id && b.status !== 'active' ? int(body.vehicle_id) : b.vehicle_id;
  if ((start !== b.start_at || end !== b.end_at || vehicleId !== b.vehicle_id) && busyVehicleIds(start, end, b.id).has(vehicleId)) bad('The vehicle has another booking in that period');
  const vehicle = get('SELECT * FROM vehicles WHERE id=?', vehicleId);
  const days = rentalDays(b.actual_start_at || start, end);
  Object.assign(patch, { start_at: start, end_at: end, days, vehicle_id: vehicleId });
  if (body.rate_per_day !== undefined && body.rate_per_day !== '') {
    patch.rate_per_day = int(body.rate_per_day);
    patch.list_rate = vehicle.daily_rate;
    patch.discount_pct = vehicle.daily_rate ? Math.round((1 - patch.rate_per_day / vehicle.daily_rate) * 1000) / 10 : 0;
    patch.tier_name = body.tier_name || pickTier(tiers(), days)?.name || b.tier_name;
  }
  update('bookings', b.id, patch);
  trimCredit(b.id, req.staff.id);
})));
app.post('/api/bookings/:id/confirm', staff('bookings.edit'), h((req) => tx(() => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
  if (b?.status !== 'requested') bad('Only a requested booking can be confirmed');
  if (busyVehicleIds(b.start_at, b.end_at, b.id).has(b.vehicle_id)) bad('The vehicle got booked for this period. Assign another vehicle first (Edit terms).');
  update('bookings', b.id, { status: 'confirmed' });
  const cust = get('SELECT phone FROM customers WHERE id=?', b.customer_id);
  const lead = get(`SELECT id FROM leads WHERE phone=? AND status NOT IN('converted','lost')`, cust.phone);
  if (lead) { update('leads', lead.id, { status: 'converted', customer_id: b.customer_id, updated_at: now() }); update('bookings', b.id, { lead_id: lead.id }); }
})));
app.post('/api/bookings/:id/cancel', staff('bookings.edit'), h((req) => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
  if (!['requested', 'confirmed', 'active'].includes(b?.status)) bad('A finished booking cannot be cancelled');
  tx(() => {
    update('bookings', b.id, { status: 'cancelled', cancelled_reason: req.body.reason || 'Cancelled by staff' });
    releaseCredit(b.id, req.staff.id);
    if (b.status === 'active') run(`UPDATE vehicles SET status=? WHERE id=? AND status='rented'`, yardStatus(b.vehicle_id), b.vehicle_id); // the car is back in the yard
  });
}));
app.post('/api/bookings/:id/restore', staff('bookings.edit'), h((req) => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
  if (b?.status !== 'cancelled') bad('Only a cancelled booking can be restored');
  if (busyVehicleIds(b.start_at, b.end_at, b.id).has(b.vehicle_id)) bad('The vehicle now has another booking in that period');
  update('bookings', b.id, { status: 'confirmed', cancelled_reason: null, actual_start_at: null });
}));

// FASTag and challan columns were added later; older databases get them here.
{ const have = all('PRAGMA table_info(inspections)').map((c) => c.name);
  for (const [c, t] of [['fastag_ok', 'INTEGER'], ['fastag_balance', 'INTEGER'], ['fastag_used', 'INTEGER'], ['challan_checked', 'INTEGER'], ['challan_count', 'INTEGER'], ['challan_amount', 'INTEGER'], ['challan_note', 'TEXT']]) if (!have.includes(c)) run(`ALTER TABLE inspections ADD COLUMN ${c} ${t}`);
  const uhave = all('PRAGMA table_info(users)').map((c) => c.name);
  for (const [c, t] of [['id_type', 'TEXT'], ['id_number', 'TEXT'], ['id_front_file_id', 'INTEGER'], ['id_back_file_id', 'INTEGER'], ['photo_file_id', 'INTEGER'], ['address', 'TEXT'], ['joined_on', 'TEXT'], ['emergency_phone', 'TEXT']]) if (!uhave.includes(c)) run(`ALTER TABLE users ADD COLUMN ${c} ${t}`);
  forgetCols('inspections'); forgetCols('users'); }
const blankNum = (v) => (v === '' || v === undefined || v === null ? null : int(v));
function saveInspection(b, type, body, staffId) {
  if (!body.challan_checked) bad('Check the pending challans for this vehicle and tick the box before you continue.');
  if (body.fastag_ok === undefined || body.fastag_ok === null || body.fastag_ok === '') bad('Mark whether the FASTag is on the windscreen and working.');
  const videos = (Array.isArray(body.videos) ? body.videos : []).filter((v) => v?.file_id);
  if (videos.length > 5) bad('Add up to 5 damage videos');
  for (const v of videos) if (!get(`SELECT 1 FROM files WHERE id=? AND mime LIKE 'video/%'`, v.file_id)) bad('A damage video was not uploaded. Remove it and record it again.');
  const id = insert('inspections', { booking_id: b.id, vehicle_id: b.vehicle_id, type, odometer: int(body.odometer), fuel_level: int(body.fuel_level), checklist: body.checklist || {}, notes: body.notes, user_id: staffId,
    fastag_ok: body.fastag_ok ? 1 : 0, fastag_balance: blankNum(body.fastag_balance), fastag_used: type === 'return' ? blankNum(body.fastag_used) : null,
    challan_checked: 1, challan_count: int(body.challan_count), challan_amount: int(body.challan_amount), challan_note: body.challan_note });
  for (const p of body.photos || []) if (p.file_id) insert('inspection_photos', { inspection_id: id, angle: p.angle, file_id: p.file_id });
  for (const v of videos) insert('inspection_videos', { inspection_id: id, label: v.label, file_id: v.file_id });
  for (const d of body.damages || []) insert('damages', { vehicle_id: b.vehicle_id, booking_id: b.id, inspection_id: id, x: d.x, y: d.y, type: d.type, severity: d.severity, note: d.note, file_id: d.file_id, cost: int(d.cost) });
  return id;
}
function recordPayment(b, staffId, p) {
  if (!(int(p.amount) > 0)) return;
  insert('payments', { booking_id: b.id, customer_id: b.customer_id, direction: 'in', paid_at: now(), user_id: staffId, ...p, amount: int(p.amount) });
}
app.post('/api/bookings/:id/handover', staff('bookings.edit'), h((req) => tx(() => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
  if (b?.status !== 'confirmed') bad('Only a confirmed booking can be handed over');
  const cust = get('SELECT * FROM customers WHERE id=?', b.customer_id);
  if (cust.kyc_status !== 'verified') bad('KYC is not verified for this customer. Verify licence and Aadhaar first.');
  if (carIsOut(b.vehicle_id)) bad('This vehicle is still out on another booking');
  const vs = get('SELECT status FROM vehicles WHERE id=?', b.vehicle_id).status;
  if (['maintenance', 'inactive'].includes(vs)) bad(vs === 'maintenance' ? 'This vehicle is in the workshop. Finish the job or give the customer another vehicle (Edit terms).' : 'This vehicle is inactive. Give the customer another vehicle (Edit terms).');
  need(req.body, 'odometer');
  const at = req.body.at || now();
  if (req.body.agreement?.signature) saveAgreement(b, req.body.agreement, req.staff.id);
  saveInspection(b, 'pickup', req.body, req.staff.id);
  const days = rentalDays(at, b.end_at);
  update('bookings', b.id, { status: 'active', actual_start_at: at, start_km: int(req.body.odometer), days });
  update('vehicles', b.vehicle_id, { status: 'rented', odometer: int(req.body.odometer) });
  recordPayment(b, req.staff.id, { type: 'deposit', ...req.body.deposit, paid_at: at });
  recordPayment(b, req.staff.id, { type: 'rental', ...req.body.advance, paid_at: at, note: 'Advance rent' });
  noteStaff('handover', b.id, req.staff.id);
})));
// What the bill would be if the car came back now — used by the return screen.
app.get('/api/bookings/:id/settlement', staff('bookings.view'), h((req) => {
  const b = bookingRow(req.params.id); if (b?.status !== 'active') bad('Booking is not active');
  const at = req.query.return_at || now();
  const days = rentalDays(b.actual_start_at || b.start_at, at);
  const vehicle = get('SELECT * FROM vehicles WHERE id=?', b.vehicle_id);
  const tier = pickTier(tiers(), days);
  const end_km = int(req.query.end_km); if (end_km) checkKm(b.start_km || 0, end_km, days);
  const allowed = b.km_per_day * days;
  const extraKm = end_km ? Math.max(0, end_km - b.start_km - allowed) : 0;
  return { days, planned_days: b.days, tier_name: tier?.name || 'Daily', tier_rate: tierRate(vehicle, tier), agreed_rate: b.rate_per_day, km_allowed: allowed, km_driven: end_km ? end_km - b.start_km : 0,
    extra_km: extraKm, extra_km_charge: extraKm * b.extra_km_rate, paid: b.paid_amount, deposit_held: b.deposit_held };
}));
app.post('/api/bookings/:id/return', staff('bookings.edit'), h((req) => tx(() => {
  const b = get('SELECT * FROM bookings WHERE id=?', req.params.id);
  if (b?.status !== 'active') bad('Only a running booking can be returned');
  need(req.body, 'odometer');
  const body = req.body; const at = body.at || now(); const end_km = int(body.odometer);
  checkKm(b.start_km || 0, end_km, rentalDays(b.actual_start_at, at));
  saveInspection(b, 'return', body, req.staff.id);
  // Tolls paid from our FASTag and challans raised during the trip go on the customer's bill.
  if (int(body.fastag_used) > 0) insert('booking_charges', { booking_id: b.id, kind: 'toll', amount: int(body.fastag_used), incurred_on: at.slice(0, 10), note: 'FASTag tolls used during the trip (return check)', user_id: req.staff.id });
  if (int(body.challan_amount) > 0) insert('booking_charges', { booking_id: b.id, kind: 'challan', amount: int(body.challan_amount), incurred_on: at.slice(0, 10), ref_no: body.challan_note, note: `${int(body.challan_count) || 1} challan(s) found at return check`, user_id: req.staff.id });
  const days = int(body.days) || rentalDays(b.actual_start_at, at);
  const rate = int(body.rate_per_day) || b.rate_per_day;
  const autoExtra = Math.max(0, end_km - b.start_km - b.km_per_day * days) * b.extra_km_rate;
  update('bookings', b.id, { status: 'completed', actual_end_at: at, end_km, days, rate_per_day: rate, tier_name: body.tier_name || b.tier_name,
    discount_pct: b.list_rate ? Math.round((1 - rate / b.list_rate) * 1000) / 10 : 0,
    extra_km_charge: body.extra_km_charge === undefined || body.extra_km_charge === '' ? autoExtra : int(body.extra_km_charge),
    damage_charge: int(body.damage_charge), fuel_charge: int(body.fuel_charge), late_charge: int(body.late_charge), other_charge: int(body.other_charge), other_charge_note: body.other_charge_note, discount_amount: int(body.discount_amount) });
  update('vehicles', b.vehicle_id, { status: yardStatus(b.vehicle_id), odometer: end_km });
  // Settlement: optionally take the balance out of the deposit, collect the rest, refund what is left.
  trimCredit(b.id, req.staff.id);
  let d = bookingRow(b.id); const s = body.settlement || {};
  if (s.adjust_deposit && d.balance > 0 && d.deposit_held > 0) recordPayment(b, req.staff.id, { type: 'rental', amount: Math.min(d.balance, d.deposit_held), mode: 'deposit_adjust', paid_at: at, note: 'Adjusted from deposit' });
  if (s.collect?.amount) recordPayment(b, req.staff.id, { type: 'rental', ...s.collect, paid_at: at, note: 'Final settlement' });
  trimCredit(b.id, req.staff.id);
  d = bookingRow(b.id);
  if (s.refund_deposit && d.deposit_held > 0) insert('payments', { booking_id: b.id, customer_id: b.customer_id, type: 'deposit_refund', direction: 'out', amount: d.deposit_held, mode: s.refund?.mode, txn_id: s.refund?.txn_id, paid_at: at, user_id: req.staff.id, note: 'Deposit refund' });
  rewardReferral(b); // the friend's first rental is finished: the customer who referred them gets the bonus
})));

/* ───────── Payments & expenses ───────── */
app.get('/api/payments', staff('payments.view'), h((req) => {
  const { from, to, type } = req.query; const w = ['1=1']; const p = [];
  if (from) { w.push('p.paid_at>=?'); p.push(from); }
  if (to) { w.push('p.paid_at<=?'); p.push(to + 'T23:59:59'); }
  if (type) { w.push('p.type=?'); p.push(type); }
  return all(`SELECT p.*, b.code, c.name customer_name, u.name user_name FROM payments p LEFT JOIN bookings b ON b.id=p.booking_id LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=p.user_id
    WHERE ${w.join(' AND ')} ORDER BY p.paid_at DESC LIMIT 1000`, ...p);
}));
app.post('/api/payments', staff('payments.edit'), h((req) => {
  need(req.body, 'booking_id', 'type', 'amount');
  const b = get('SELECT * FROM bookings WHERE id=?', req.body.booking_id); if (!b) bad('Booking not found', 404);
  if (!(int(req.body.amount) > 0)) bad('Enter an amount');
  const out = ['deposit_refund', 'refund'].includes(req.body.type);
  return { id: insert('payments', { booking_id: b.id, customer_id: b.customer_id, type: req.body.type, direction: out ? 'out' : 'in', amount: int(req.body.amount), mode: req.body.mode, txn_id: req.body.txn_id,
    paid_at: req.body.paid_at || now(), note: req.body.note, user_id: req.staff.id }) };
}));
app.delete('/api/payments/:id', staff('settings.edit'), h((req) => { run('DELETE FROM payments WHERE id=?', req.params.id); }));

app.get('/api/expenses', staff('expenses.view'), h((req) => {
  const { from, to, category } = req.query; const w = ['1=1']; const p = [];
  if (from) { w.push('e.date>=?'); p.push(from); }
  if (to) { w.push('e.date<=?'); p.push(to); }
  if (category) { w.push('e.category=?'); p.push(category); }
  return all(`SELECT e.*, v.reg_no, c.name campaign FROM expenses e LEFT JOIN vehicles v ON v.id=e.vehicle_id LEFT JOIN campaigns c ON c.id=e.campaign_id WHERE ${w.join(' AND ')} ORDER BY e.date DESC, e.id DESC LIMIT 1000`, ...p);
}));
const expensePerm = (req) => (req.body.category === 'ads' && hasPerm(req.staff, 'marketing.edit')) || hasPerm(req.staff, 'expenses.edit') || bad('Your role cannot record this expense', 403);
app.post('/api/expenses', staff(), h((req) => { expensePerm(req); need(req.body, 'date', 'category', 'amount'); return { id: insert('expenses', { ...req.body, amount: int(req.body.amount), user_id: req.staff.id }) }; }));
app.put('/api/expenses/:id', staff('expenses.edit'), h((req) => { update('expenses', req.params.id, req.body); }));
app.delete('/api/expenses/:id', staff('expenses.edit'), h((req) => { run('DELETE FROM expenses WHERE id=?', req.params.id); }));

/* ───────── Marketing ───────── */
app.get('/api/campaigns', staff('marketing.view'), h(() => campaignStats()));
app.post('/api/campaigns', staff('marketing.edit'), h((req) => { need(req.body, 'name', 'platform'); return { id: insert('campaigns', req.body) }; }));
app.put('/api/campaigns/:id', staff('marketing.edit'), h((req) => { update('campaigns', req.params.id, req.body); }));
app.delete('/api/campaigns/:id', staff('marketing.edit'), h((req) => {
  const c = get('SELECT * FROM campaigns WHERE id=?', req.params.id);
  if (c?.auto && c.ext && c.status === 'running') bad('This ad is still running on the ad platform. Pause it first, then delete it.'); run('UPDATE leads SET campaign_id=NULL WHERE campaign_id=?', req.params.id); run('DELETE FROM campaigns WHERE id=?', req.params.id); }));

/* ───────── Tasks ───────── */
app.get('/api/tasks', staff(), h((req) => {
  const mine = !hasPerm(req.staff, 'tasks.edit');
  return all(`SELECT t.*, a.name assignee, c.name creator FROM tasks t LEFT JOIN users a ON a.id=t.assigned_to LEFT JOIN users c ON c.id=t.created_by ${mine ? 'WHERE t.assigned_to=?' : ''} ORDER BY t.status='done', t.due_date IS NULL, t.due_date LIMIT 500`, ...(mine ? [req.staff.id] : []));
}));
app.post('/api/tasks', staff('tasks.edit'), h((req) => { need(req.body, 'title'); return { id: insert('tasks', { ...req.body, created_by: req.staff.id }) }; }));
app.put('/api/tasks/:id', staff(), h((req) => {
  const t = get('SELECT * FROM tasks WHERE id=?', req.params.id); if (!t) bad('Task not found', 404);
  const manager = hasPerm(req.staff, 'tasks.edit');
  if (!manager && t.assigned_to !== req.staff.id) bad('This task is not assigned to you', 403);
  const body = manager ? { ...req.body } : { status: req.body.status };
  if (body.status === 'done' && t.status !== 'done') body.done_at = now();
  update('tasks', t.id, body);
}));
app.delete('/api/tasks/:id', staff('tasks.edit'), h((req) => { run('DELETE FROM tasks WHERE id=?', req.params.id); }));

/* ───────── Team, roles, pricing, settings ───────── */
app.get('/api/users', staff('team.view'), h(() => all('SELECT u.id,u.name,u.email,u.phone,u.role_id,u.active,u.created_at,u.id_type,u.id_number,u.id_front_file_id,u.id_back_file_id,u.photo_file_id,u.address,u.joined_on,u.emergency_phone, hp.emp_code,hp.shift_start,hp.shift_end,hp.work_address,hp.work_site_id, r.name role FROM users u LEFT JOIN roles r ON r.id=u.role_id LEFT JOIN hr_profiles hp ON hp.user_id=u.id ORDER BY u.active DESC, u.name')));
// The mobile number is a sign-in name too, so it must be complete and belong to one active person only.
function staffMobile(value, id = 0) {
  if (!String(value || '').trim()) return null;
  const d = String(value).replace(/\D/g, '').replace(/^(0091|091|91|0)(?=\d{10}$)/, '');
  if (d.length !== 10) bad('Enter a 10-digit mobile number');
  const other = staffByPhone(d).find((u) => u.id !== id);
  if (other) bad(`${other.name} already uses this mobile number. Each person needs their own to sign in.`);
  return d;
}
app.post('/api/users', staff('team.edit'), h((req) => {
  need(req.body, 'name', 'email', 'password', 'role_id');
  if (String(req.body.password).length < 8) bad('Password must be at least 8 characters');
  if (get('SELECT 1 FROM users WHERE lower(email)=lower(?)', req.body.email.trim())) bad('This email is already in use');
  const phone = staffMobile(req.body.phone);
  const saveWork = workDetails(req);
  return tx(() => {
    const id = insert('users', { name: req.body.name, email: req.body.email.trim(), phone, role_id: req.body.role_id, password_hash: hashPassword(req.body.password), ...staffProof(req.body) });
    saveWork(id); return { id, emp_code: giveEmpCode(id) };
  });
}));
const staffProof = (v) => ({ id_type: v.id_type, id_number: v.id_number, id_front_file_id: v.id_front_file_id, id_back_file_id: v.id_back_file_id, photo_file_id: v.photo_file_id, address: v.address, joined_on: v.joined_on, emergency_phone: v.emergency_phone });
const ownerRoleId = () => get(`SELECT id FROM roles WHERE name='Owner'`)?.id;
app.put('/api/users/:id', staff('team.edit'), h((req) => {
  const { name, role_id, active, password } = req.body; const id = Number(req.params.id);
  const u = get('SELECT * FROM users WHERE id=?', id); if (!u) bad('User not found', 404);
  const losingOwner = u.role_id === ownerRoleId() && ((role_id && Number(role_id) !== u.role_id) || active === 0 || active === false);
  if (losingOwner && get('SELECT COUNT(*) n FROM users WHERE role_id=? AND active=1', u.role_id).n <= 1) bad('At least one active owner is needed');
  if (password && String(password).length < 8) bad('Password must be at least 8 characters');
  const email = req.body.email === undefined ? undefined : String(req.body.email || '').trim();
  if (email === '') bad('Email is needed');
  if (email && get('SELECT 1 FROM users WHERE lower(email)=lower(?) AND id<>?', email, id)) bad('This email is already in use');
  // An old number is left alone until someone changes it, or the person is allowed to sign in again.
  const typed = req.body.phone; const back = !u.active && active !== undefined && active;
  const phone = (typed !== undefined && String(typed || '') !== String(u.phone || '')) || back ? staffMobile(typed === undefined ? u.phone : typed, id) : undefined;
  const saveWork = workDetails(req, id);
  tx(() => { saveWork(id); update('users', id, { name, email, phone, role_id, active: active === undefined ? undefined : active ? 1 : 0, password_hash: password ? hashPassword(password) : undefined, ...staffProof(req.body) }); });
}));
app.get('/api/roles', staff('team.view'), h(() => all('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id=r.id AND u.active=1) members FROM roles r ORDER BY r.id').map((r) => ({ ...r, permissions: JSON.parse(r.permissions) }))));
const cleanPerms = (p) => (Array.isArray(p) ? p.filter((x) => typeof x === 'string' && /^[a-z]+\.(view|edit)$/.test(x)) : []);
app.post('/api/roles', staff('team.edit'), h((req) => { need(req.body, 'name'); return { id: insert('roles', { name: req.body.name, permissions: cleanPerms(req.body.permissions) }) }; }));
app.put('/api/roles/:id', staff('team.edit'), h((req) => {
  if (get(`SELECT 1 FROM roles WHERE id=? AND permissions LIKE '%"*"%'`, req.params.id)) bad('The Owner and Manager roles always have full access');
  update('roles', req.params.id, { name: req.body.name, permissions: cleanPerms(req.body.permissions) });
}));
app.delete('/api/roles/:id', staff('team.edit'), h((req) => {
  if (get('SELECT 1 FROM users WHERE role_id=?', req.params.id)) bad('Move the team members to another role first');
  run('DELETE FROM roles WHERE id=? AND system=0', req.params.id);
}));

app.get('/api/tiers', staff(), h(() => tiers()));
app.post('/api/tiers', staff('pricing.edit'), h((req) => { need(req.body, 'name', 'min_days'); return { id: insert('tiers', req.body) }; }));
app.put('/api/tiers/:id', staff('pricing.edit'), h((req) => { update('tiers', req.params.id, req.body); }));
app.delete('/api/tiers/:id', staff('pricing.edit'), h((req) => { run('DELETE FROM tiers WHERE id=?', req.params.id); }));
app.post('/api/vehicles/bulk-rate', staff('pricing.edit'), h((req) => {
  const { brand, model, variant, daily_rate, deposit, km_per_day, extra_km_rate } = req.body; need(req.body, 'brand', 'model');
  const sets = Object.entries({ daily_rate, deposit, km_per_day, extra_km_rate }).filter(([, v]) => v !== undefined && v !== '' && v !== null);
  if (!sets.length) bad('Nothing to change');
  run(`UPDATE vehicles SET ${sets.map(([k]) => k + '=?').join(',')} WHERE brand=? AND model=? AND COALESCE(variant,'')=COALESCE(?,'')`, ...sets.map(([, v]) => int(v)), brand, model, variant || null);
}));

const SETTING_KEYS = [...PUBLIC_SETTINGS, 'gstin', 'wa_verify_token', 'wa_app_secret', 'wa_access_token', 'wa_phone_number_id', 'invoice_terms', ...INTEGRATION_KEYS, ...TRACK_KEYS, 'wa_bot', 'wa_bot_mode', 'google_maps_key', 'google_site_verification', 'site_url', ...ADS_KEYS, ...DL_KEYS, ...SMS_KEYS];
// Secret keys never travel back to the browser in full: the admin sees dots and the last 4 characters.
// Saving a value that still starts with a dot means "unchanged".
const SECRET_KEYS = new Set(['msg91_auth_key', 'razorpay_key_secret', 'razorpay_webhook_secret', 'wa_app_secret', 'wa_access_token', 'digilocker_client_secret', ...ADS_SECRETS]);
const mask = (v) => (v ? '••••••••' + String(v).slice(-4) : '');
// What each ID must look like, so a wrong paste is caught when saving instead of silently not working.
const SMS_ID = [/^(?!\d{19}$)[\w-]{10,}$/, 'Use the Template ID shown in MSG91 (letters and numbers), not the 19-digit DLT number'];
const KEY_SHAPE = { ...ADS_SHAPE, ...Object.fromEntries(SMS_KEYS.map((k) => [k, SMS_ID])), ga4_id: [/^G-[A-Z0-9]{4,}$/, 'The Google Analytics ID looks like G-XXXXXXXXXX'], google_ads_id: [/^AW-\d{6,}$/, 'The Google Ads ID looks like AW-123456789'], google_ads_label: [/^[\w-]{4,}$/, 'The conversion label is the part after the "/" in AW-123456789/AbCdEfGh'],
  meta_pixel_id: [/^\d{8,}$/, 'The Meta Pixel ID is a number of about 15 digits'], razorpay_key_id: [/^rzp_(test|live)_\w+$/, 'The Razorpay Key ID starts with rzp_test_ or rzp_live_'], site_url: [/^https?:\/\/[^\s/]+$/, 'Website address like https://www.example.com (no slash at the end)'] };
app.get('/api/settings', staff('settings.view'), h(() => ({ ...Object.fromEntries(SETTING_KEYS.map((k) => [k, SECRET_KEYS.has(k) ? mask(setting(k)) : setting(k)])), wa_last_event: setting('wa_last_event') })));
app.put('/api/settings', staff('settings.edit'), h((req) => {
  const next = {};
  for (const k of SETTING_KEYS) {
    if (req.body[k] === undefined) continue;
    let v = typeof req.body[k] === 'string' ? req.body[k].trim() : req.body[k];
    if (SECRET_KEYS.has(k) && String(v).startsWith('•')) continue;
    if (k === 'google_site_verification') v = (String(v).match(/content=["']([^"']+)["']/)?.[1] || String(v)).replace(/[^\w-]/g, ''); // accepts the whole <meta> tag or just the code
    if (k === 'meta_ad_account_id') v = String(v).replace(/^act_/, '');
    if (k === 'google_ads_customer_id' || k === 'google_ads_login_customer_id') v = String(v).replace(/[^0-9]/g, '');
    if (k === 'site_url') v = String(v).replace(/\/+$/, '');
    if (v && KEY_SHAPE[k] && !KEY_SHAPE[k][0].test(v)) bad(KEY_SHAPE[k][1]);
    next[k] = v;
  }
  for (const [k, v] of Object.entries(next)) setSetting(k, v);
}));
app.get('/api/audit', staff('settings.view'), h(() => all('SELECT * FROM audit ORDER BY id DESC LIMIT 200')));

mountIntegrations(app);
mountHappyDays(app, { storeMessage: storeWhatsAppMessage });
mountDigilocker(app, { eraseDoc, kycComplete: (id) => !kycMissing(id).length });
mountHr(app);
mountWaAlerts(app);
mountConnections(app, { otpLive, payMode, lastBackup });
mountAds(app, { publicFleet, locationRows, companyInfo });

/* ───────── WhatsApp booking assistant ───────── */
const bot = makeBot({ publicFleet, createBooking, tiers, companyInfo, onBooked: noteBooking });
// The "try it" box in Admin Settings → WhatsApp: the real conversation, but nothing is sent and no booking is saved.
app.post('/api/whatsapp/bot/test', staff('settings.view'), h((req) => ({ replies: bot.handle(req.body.phone || '9000000099', req.body.name || '', req.body.text || '', { dry: true }) })));

/* ───────── Static app + errors ───────── */
const dist = path.join(ROOT, 'dist');
app.use('/apps', express.static(path.join(ROOT, 'apps'), { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') })); // the Android apps and their QR codes
if (fs.existsSync(dist)) {
  // Files under /assets have a fingerprint in their name, so they can be kept for a year; the rest for a day (never the service worker).
  app.use(express.static(dist, { index: false, setHeaders: (res, file) => res.setHeader('Cache-Control', file.split(path.sep).includes('assets') ? 'public, max-age=31536000, immutable' : file.endsWith('sw.js') || file.split(path.sep).includes('apps') ? 'no-cache' : 'public, max-age=86400') }));
  // The page itself: Google's site-verification tag (Admin → Settings → API keys) is added to it when set.
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    const code = setting('google_site_verification'); let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    if (code) html = html.replace('</head>', `  <meta name="google-site-verification" content="${code}" />\n  </head>`);
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  });
}
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));
app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  const ours = err instanceof HttpError; // worded for the person at the screen; anything else stays in the log
  if (status >= 500) console.error(ours ? err.message : err);
  res.status(status).json({ error: status >= 500 && !ours ? 'Something went wrong on the server' : err.message });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Black Gold API running on http://localhost:${PORT}`);
  initWhatsApp({ onMessage: ingestWhatsApp, onSent: logWhatsAppReply, onStore: storeWhatsAppMessage });
});
// A dropped WhatsApp connection must never take the whole server down.
process.on('unhandledRejection', (e) => console.error('unhandled', e?.message || e));
