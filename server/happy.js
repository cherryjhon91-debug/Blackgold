// Happy Days: the special dates a customer shares (birthday, anniversary…). On these days the team can send a greeting,
// and a few hours before them a discount offer, by hand or automatically on the linked WhatsApp.
import { all, get, run, insert, now, setting, setSetting, db } from './db.js';
import { bad, staff, customer, limit } from './auth.js';
import { whatsappStatus, sendWhatsApp } from './whatsapp.js';

db.exec(`
CREATE TABLE IF NOT EXISTS happy_days(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), label TEXT NOT NULL, date TEXT NOT NULL, yearly INTEGER DEFAULT 1, created_at TEXT);
CREATE INDEX IF NOT EXISTS ix_happy_customer ON happy_days(customer_id);
CREATE TABLE IF NOT EXISTS happy_sends(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, label TEXT NOT NULL COLLATE NOCASE, occurs_on TEXT NOT NULL, kind TEXT NOT NULL, body TEXT, user_id INTEGER, created_at TEXT, UNIQUE(customer_id, label, occurs_on, kind));
`);
// happy_sends is kept apart from happy_days on purpose: removing a date and adding it again must not send the same message twice.

const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };
const MAX_DAYS = 20;
const HOUR = 3600000;

/* ───────── Dates (always Indian time, whatever clock the server runs on) ───────── */
const ist = (t = Date.now()) => new Date(t + 5.5 * HOUR); // read it with the UTC getters
export const istToday = (t) => ist(t).toISOString().slice(0, 10);
const istMidnight = (date) => Date.parse(date + 'T00:00:00+05:30');
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const inYear = (date, y) => `${y}-${date.slice(5) === '02-29' && !leap(y) ? '02-28' : date.slice(5)}`;
// The next time this day comes round, counting from `from`. A one-time day in the past gives null.
export function nextOccurrence(day, from = istToday()) {
  if (day.date >= from) return day.date;
  if (!day.yearly) return null;
  const y = Number(from.slice(0, 4)); const d = inYear(day.date, y);
  return d >= from ? d : inYear(day.date, y + 1);
}
const gap = (date, from = istToday()) => Math.round((Date.parse(date) - Date.parse(from)) / 86400000);
const nice = (date) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/* ───────── Reading ───────── */
const view = (d) => { const next = nextOccurrence(d); return { ...d, next, in_days: next ? gap(next) : null }; };
const byNext = (a, b) => (a.next || '9999').localeCompare(b.next || '9999');
export const happyDays = (customerId) => all('SELECT id, label, date, yearly FROM happy_days WHERE customer_id=?', customerId).map(view).sort(byNext);
// customer id → { count, label, next } for the column in the customer list
export function happyByCustomer() {
  const m = new Map();
  for (const d of all('SELECT * FROM happy_days').map(view).sort(byNext)) { const x = m.get(d.customer_id); if (x) x.count++; else m.set(d.customer_id, { count: 1, label: d.label, next: d.next, in_days: d.in_days }); }
  return m;
}
const sentKinds = (d) => Object.fromEntries(all('SELECT kind, created_at FROM happy_sends WHERE customer_id=? AND label=? AND occurs_on=?', d.customer_id, d.label, d.next).map((s) => [s.kind, s.created_at]));
const rows = () => all('SELECT d.*, c.name customer_name, c.phone customer_phone FROM happy_days d JOIN customers c ON c.id=d.customer_id WHERE COALESCE(c.blacklisted,0)=0').map(view).filter((d) => d.next);
export const upcomingHappyDays = (days = 30) => rows().filter((d) => d.in_days <= days).sort(byNext).map((d) => ({ ...d, sent: sentKinds(d) }));

/* ───────── Writing ───────── */
function addDay(customerId, body) {
  const label = String(body.label || '').trim().replace(/\s+/g, ' ').slice(0, 60); const date = String(body.date || '');
  if (!label) bad('Give this day a name, for example Birthday');
  const t = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(+t) || t.toISOString().slice(0, 10) !== date || date < '1900-01-01' || date > '2100-12-31') bad('Pick a valid date');
  const yearly = body.yearly === undefined || Number(body.yearly) ? 1 : 0;
  if (!yearly && date < istToday()) bad('This date has already passed. Choose "Every year" or pick a coming date.');
  const mine = all('SELECT label, date FROM happy_days WHERE customer_id=?', customerId);
  if (mine.length >= MAX_DAYS) bad(`You can save up to ${MAX_DAYS} days`);
  if (mine.some((d) => d.date === date && d.label.toLowerCase() === label.toLowerCase())) bad('This day is already saved');
  return { id: insert('happy_days', { customer_id: customerId, label, date, yearly }) };
}

/* ───────── Messages ───────── */
const GREETING = 'Hi {name}, wishing you a very happy {occasion}! 🎉\nWarm wishes from all of us at {company}.';
const settings = () => ({ auto: setting('happy_auto') === '1', greet_time: setting('happy_greet_time') || '09:00', offer_hours: Number(setting('happy_offer_hours')) || 6, greeting: setting('happy_greeting') || GREETING, offer: setting('happy_offer') });
const fill = (text, d) => text.replace(/\{(name|occasion|date|company)\}/g, (_m, k) => ({ name: d.customer_name.trim().split(/\s+/)[0], occasion: d.label, date: nice(d.next), company: setting('company_name') || 'Black Gold' }[k]));

let store = () => {};
// The row is written before sending, so two runs can never send the same message; it is taken back if sending fails.
async function deliver(d, kind, text, userId) {
  const r = run('INSERT OR IGNORE INTO happy_sends(customer_id,label,occurs_on,kind,body,user_id,created_at) VALUES(?,?,?,?,?,?,?)', d.customer_id, d.label, d.next, kind, text, userId ?? null, now());
  if (!r.changes) return false;
  try { store({ id: await sendWhatsApp(d.customer_phone, text), from: d.customer_phone, text, fromMe: true }); } catch (e) { run('DELETE FROM happy_sends WHERE id=?', Number(r.lastInsertRowid)); throw e; }
  return true;
}
// What is due right now. Messages only go out between 9 AM and 9 PM Indian time.
export function dueNow(t = Date.now()) {
  const s = settings(); const clock = ist(t).toISOString().slice(11, 16); const today = istToday(t);
  if (clock < '09:00' || clock >= '21:00') return [];
  const out = [];
  for (const row of rows()) {
    const d = { ...row, next: nextOccurrence(row, today) }; if (!d.next) continue;
    if (d.next === today && clock >= s.greet_time) out.push([d, 'greeting', fill(s.greeting, d)]);
    const start = istMidnight(d.next);
    if (s.offer && t < start && t >= start - s.offer_hours * HOUR) out.push([d, 'offer', fill(s.offer, d)]);
  }
  return out;
}
let running = false;
async function autoSend() {
  if (running || setting('happy_auto') !== '1' || whatsappStatus().status !== 'connected') return;
  running = true;
  try {
    for (const [d, kind, text] of dueNow()) if (await deliver(d, kind, text)) await new Promise((r) => setTimeout(r, 4000 + Math.random() * 4000)); // spaced out, like a person typing
  } catch (e) { console.error('happy days', e.message); } finally { running = false; }
}

export function mountHappyDays(app, { storeMessage }) {
  store = storeMessage;
  /* customer */
  app.post('/api/me/happy-days', customer, h((req) => { limit('hd:' + req.customer.id, 60); return addDay(req.customer.id, req.body); }));
  app.delete('/api/me/happy-days/:id', customer, h((req) => { run('DELETE FROM happy_days WHERE id=? AND customer_id=?', req.params.id, req.customer.id); }));
  /* team */
  app.post('/api/customers/:id/happy-days', staff('customers.edit'), h((req) => { if (!get('SELECT 1 FROM customers WHERE id=?', req.params.id)) bad('Customer not found', 404); return addDay(req.params.id, req.body); }));
  app.delete('/api/happy-days/:id', staff('customers.edit'), h((req) => { run('DELETE FROM happy_days WHERE id=?', req.params.id); }));
  app.get('/api/happy-days', staff('customers.view'), h((req) => {
    const s = settings();
    return { settings: s, whatsapp: whatsappStatus().status === 'connected', days: upcomingHappyDays(Math.min(366, Number(req.query.days) || 30)).map((d) => ({ ...d, greeting: fill(s.greeting, d), offer: fill(s.offer, d) })) };
  }));
  app.put('/api/happy-days/settings', staff('settings.edit'), h((req) => {
    const { auto, greet_time, offer_hours, greeting, offer } = req.body;
    if (!/^(09|1\d|20):[0-5]\d$/.test(greet_time || '')) bad('Choose a greeting time between 9 AM and 9 PM');
    const hours = Number(offer_hours); if (!(hours >= 4 && hours <= 72)) bad('Choose how many hours before the day the offer goes out (4 to 72)');
    if (!String(greeting || '').trim()) bad('Write the greeting message');
    for (const [k, v] of Object.entries({ happy_auto: Number(auto) ? '1' : '0', happy_greet_time: greet_time, happy_offer_hours: hours, happy_greeting: String(greeting).trim().slice(0, 1500), happy_offer: String(offer || '').trim().slice(0, 1500) })) setSetting(k, v);
  }));
  app.post('/api/happy-days/:id/send', staff('customers.edit'), h(async (req) => {
    const d = rows().find((x) => x.id === Number(req.params.id)); if (!d) bad('This day is not available any more', 404);
    const kind = req.body.kind === 'offer' ? 'offer' : 'greeting'; const text = String(req.body.text || '').trim(); if (!text) bad('Write the message');
    if (whatsappStatus().status !== 'connected') bad('WhatsApp is not linked. Link it in Admin Settings → WhatsApp.');
    const ok = await deliver(d, kind, text, req.staff.id).catch((e) => bad('WhatsApp could not send the message: ' + e.message, 502));
    if (!ok) bad(`The ${kind} for this day has already been sent`);
  }));
  setTimeout(autoSend, 60000).unref(); setInterval(autoSend, 10 * 60000).unref();
}
