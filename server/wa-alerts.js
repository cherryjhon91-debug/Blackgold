// WhatsApp alerts: everything a customer asks for on WhatsApp that a person should know about — a booking made with the
// assistant, a request for a car, a cancellation or extension, trouble on the road, or a plain question.
// One chat has at most one open request at a time (new messages update it); every booking gets its own alert.
import { all, get, run, insert, update, now, addDays, phone10 } from './db.js';
import { bad, staff } from './auth.js';

run(`CREATE TABLE IF NOT EXISTS wa_alerts(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, chat TEXT NOT NULL, name TEXT, body TEXT, detail TEXT, lead_id INTEGER, booking_id INTEGER, messages INTEGER DEFAULT 1, status TEXT DEFAULT 'new', done_how TEXT, done_by INTEGER, done_at TEXT, updated_at TEXT, created_at TEXT)`);
run('CREATE INDEX IF NOT EXISTS ix_wa_alert_chat ON wa_alerts(chat, status)');

export const TRIGGER = /\b(book|booking|rent|rental|rentals|hire|car|cars|price|prices|rate|rates|tariff|available|availability|self[\s-]?drive|vehicle|innova|crysta|fortuner|creta|swift|thar|ertiga|baleno|seltos|venue|brezza|carens|xuv)\b/i;
export const SMALL_TALK = /^\s*(ok|okay|k|thanks|thank you|thankyou|tq|ty|fine|good|great|done|👍|🙏|\[(sticker|reaction)\])\s*[.!]*\s*$/iu;
export const AGENT = /^\s*(agent|human|staff|person|call me|talk|stop|help|support)\b/i;
// Trouble with a car that is out, and changes to an existing booking: always for a person, never for the assistant.
export const TROUBLE = /\b(accident|break\s?down|broke down|broken down|puncture|flat tyre|flat tire|not starting|won'?t start|car stopped|stuck|emergency|towed|battery (dead|down)|police)\b/i;
export const CHANGE = /\b(cancel|cancell?ation|extend|extension|postpone|prepone|reschedule|refund|return (early|late|today|tomorrow)|(change|modify)\b.{0,25}\b(date|time|car|booking|pickup))\b/i;

const RANK = { trouble: 5, change: 4, agent: 3, request: 2, failed: 1, message: 0 };
const chatId = (from) => String(from || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1');
const openRequest = (chat) => get(`SELECT * FROM wa_alerts WHERE chat=? AND status='new' AND kind!='booking' ORDER BY id DESC`, chat);
const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const kindOf = (text) => (TROUBLE.test(text) ? 'trouble' : CHANGE.test(text) ? 'change' : AGENT.test(text) ? 'agent' : TRIGGER.test(text) ? 'request' : 'message');

// answering = the assistant is in the middle of its questions, so "3" or "10 am" is an answer and not a new request.
export function noteMessage({ from, name, text, leadId, answering = false }) {
  const chat = chatId(from); const body = String(text || '').trim(); if (!body) return;
  let kind = kindOf(body);
  if (answering && !['trouble', 'agent'].includes(kind)) kind = 'request';
  const open = openRequest(chat);
  if (open) {
    const higher = RANK[kind] > RANK[open.kind]; const quiet = SMALL_TALK.test(body) || (answering && !higher);
    update('wa_alerts', open.id, { kind: higher ? kind : open.kind, body: quiet ? open.body : body.slice(0, 1000), name: open.name || name, messages: open.messages + 1, updated_at: now() });
    return;
  }
  if (SMALL_TALK.test(body)) return;
  // Someone from the team is already talking to this customer: ordinary answers show as unread chat, not as a new alert each time.
  if (kind === 'message' && get(`SELECT 1 FROM wa_alerts WHERE chat=? AND done_how='reply' AND done_at>=?`, chat, new Date(Date.now() - 2 * 3600000).toISOString())) return;
  insert('wa_alerts', { kind, chat, name, body: body.slice(0, 1000), lead_id: leadId, updated_at: now() });
}
// What the customer has told the assistant so far, so an unfinished booking can be followed up.
export function noteProgress(from, d) {
  const open = openRequest(chatId(from)); if (!open || !d?.start_at) return;
  update('wa_alerts', open.id, { detail: `Wants a car from ${when(d.start_at)}${d.days ? ` for ${d.days} day${d.days > 1 ? 's' : ''}` : ''}. Not booked yet.` });
}
export function noteBooking({ phone, booking: b, vehicle: v, name }) {
  const chat = chatId(phone); const open = openRequest(chat);
  if (open?.kind === 'request') close(open.id, 'booked');
  insert('wa_alerts', { kind: 'booking', chat, name, booking_id: b.id, lead_id: b.lead_id, body: `Booked ${v.brand} ${v.model} · ${v.reg_no}`, detail: `${when(b.start_at)} to ${when(b.end_at)} · ${b.days} day${b.days > 1 ? 's' : ''} at ${inr(b.rate_per_day)}/day`, updated_at: now() });
}
// The WhatsApp API tells us later when a message could not be delivered.
export function noteFailed({ to, reason }) {
  const chat = chatId(to); if (chat.length < 10 || openRequest(chat)?.kind === 'failed') return;
  insert('wa_alerts', { kind: 'failed', chat, body: 'A message to this customer was not delivered', detail: String(reason || '').slice(0, 300), updated_at: now() });
}
const close = (id, how, by) => update('wa_alerts', id, { status: 'done', done_how: how, done_by: by ?? null, done_at: now() });
// A person answered. Questions are then dealt with; trouble and changes stay open until somebody presses Done.
export function noteReply(to, by) { const o = openRequest(chatId(to)); if (o && ['message', 'agent', 'request'].includes(o.kind)) close(o.id, 'reply', by); }

const SELECT = `SELECT a.*, b.code booking_code, b.status booking_status, u.name done_by_name, (SELECT c.name FROM customers c WHERE c.phone=substr(a.chat,-10) LIMIT 1) customer_name
  FROM wa_alerts a LEFT JOIN bookings b ON b.id=a.booking_id LEFT JOIN users u ON u.id=a.done_by`;
// A booking that has been handed over or cancelled needs no alert any more.
const OPEN = `a.status='new' AND (a.kind!='booking' OR b.status IN('requested','confirmed'))`;
const shape = (a) => ({ ...a, name: a.customer_name || a.name || null, phone: phone10(a.chat) });
export const openWaAlerts = () => all(`${SELECT} WHERE ${OPEN} ORDER BY CASE a.kind WHEN 'trouble' THEN 0 ELSE 1 END, a.updated_at DESC LIMIT 200`).map(shape);

export function mountWaAlerts(app) {
  const h = (fn) => (req, res, next) => { try { res.json(fn(req) ?? { ok: true }); } catch (e) { next(e); } };
  app.get('/api/whatsapp/alerts', staff('leads.view'), h((req) => (req.query.view === 'done'
    ? all(`${SELECT} WHERE NOT (${OPEN}) AND a.updated_at>=? ORDER BY COALESCE(a.done_at,a.updated_at) DESC LIMIT 200`, addDays(new Date(), -60).toISOString()).map(shape) : openWaAlerts())));
  app.put('/api/whatsapp/alerts/:id', staff('leads.edit'), h((req) => {
    const a = get('SELECT * FROM wa_alerts WHERE id=?', req.params.id); if (!a) bad('Alert not found', 404);
    if (req.body.done === true) { if (a.status === 'new') close(a.id, 'done', req.staff.id); } else if (req.body.done === false) run(`UPDATE wa_alerts SET status='new', done_how=NULL, done_by=NULL, done_at=NULL WHERE id=?`, a.id);
    else bad('Say whether the alert is done');
  }));
}
