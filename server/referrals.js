// Refer and earn. Customer A shares a code; friend B joins with it. When B finishes the first rental, A gets credit to use on a later booking.
// The Owner and the Manager set the amounts. Credit is a discount on the bill, never cash: it is not counted as money received and is never paid out.
import crypto from 'node:crypto';
import { all, get, run, insert, update, tx, now, setting, setSetting, phone10, cols, forgetCols } from './db.js';
import { bad, staff, customer, limit } from './auth.js';
import { bookingRow } from './logic.js';

run('CREATE TABLE IF NOT EXISTS referral_codes(customer_id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL)');
run(`CREATE TABLE IF NOT EXISTS referrals(id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL, friend_id INTEGER UNIQUE NOT NULL, bonus INTEGER NOT NULL, friend_bonus INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'joined', note TEXT, booking_id INTEGER, user_id INTEGER, rewarded_at TEXT, created_at TEXT)`);
run(`CREATE TABLE IF NOT EXISTS credits(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, amount INTEGER NOT NULL, kind TEXT NOT NULL, booking_id INTEGER, referral_id INTEGER, note TEXT, user_id INTEGER, created_at TEXT)`);
run('CREATE INDEX IF NOT EXISTS ix_credits_customer ON credits(customer_id)');
if (!cols('bookings').includes('credit_used')) { run('ALTER TABLE bookings ADD COLUMN credit_used INTEGER DEFAULT 0'); forgetCols('bookings'); }

const amountOf = (key) => Math.max(0, Math.round(Number(setting(key)) || 0));
export const program = () => { const bonus = amountOf('referral_bonus'); return { on: setting('referral_on') === '1' && bonus > 0, bonus, friend_bonus: amountOf('referral_friend_bonus') }; };
export const publicProgram = () => { const p = program(); return p.on ? p : { on: false }; };
export const creditBalance = (id) => get('SELECT COALESCE(SUM(amount),0) v FROM credits WHERE customer_id=?', id).v;
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'Customer';
const move = (customer_id, amount, kind, more = {}) => insert('credits', { customer_id, amount, kind, created_at: now(), ...more });

/* ── Codes and joining ── */
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L
export function codeFor(customerId) {
  const have = get('SELECT code FROM referral_codes WHERE customer_id=?', customerId); if (have) return have.code;
  const c = get('SELECT name FROM customers WHERE id=?', customerId); const letters = (first(c?.name).toUpperCase().match(/[A-Z]/g) || []).slice(0, 5).join('');
  for (;;) {
    const code = (letters.length > 1 ? letters : 'BG') + Array.from({ length: 4 }, () => ABC[crypto.randomInt(ABC.length)]).join('');
    if (!get('SELECT 1 FROM referral_codes WHERE code=?', code)) { insert('referral_codes', { customer_id: customerId, code }); return code; }
  }
}
export const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
const owner = (code) => get('SELECT c.* FROM referral_codes r JOIN customers c ON c.id=r.customer_id WHERE r.code=?', code);
// For the sign-up form: a wrong code is refused before the account is made, so it can be corrected.
export function checkCode(v) {
  if (!program().on) bad('The referral program is not running at the moment. Leave the code empty.');
  const a = owner(cleanCode(v)); if (!a || a.blacklisted) bad('This referral code is not right. Check it, or leave it empty.');
  return a;
}
const hasRented = (id) => !!get(`SELECT 1 FROM bookings WHERE customer_id=? AND (status IN('active','completed') OR actual_start_at IS NOT NULL)`, id);
const canJoin = (id) => program().on && !get('SELECT 1 FROM referrals WHERE friend_id=?', id) && !hasRented(id);
// Must run inside a transaction.
export function join(friendId, referrer, userId) {
  if (referrer.id === friendId) bad('You cannot use your own code');
  if (get('SELECT 1 FROM referrals WHERE friend_id=?', friendId)) bad('A referral is already saved for this customer');
  if (hasRented(friendId)) bad('A referral code is only for new customers, before the first rental');
  if (get('SELECT 1 FROM referrals WHERE friend_id=? AND referrer_id=?', referrer.id, friendId)) bad('These two customers cannot refer each other');
  const p = program(); // both amounts are fixed now: what was promised when the friend joined is what they get
  const id = insert('referrals', { referrer_id: referrer.id, friend_id: friendId, bonus: p.bonus, friend_bonus: p.friend_bonus, user_id: userId, created_at: now() });
  if (p.friend_bonus) move(friendId, p.friend_bonus, 'welcome', { referral_id: id });
}

/* ── Earning ── */
// Called when a car comes back. Only the friend's first finished rental counts, and only once.
export function rewardReferral(booking) {
  const r = get(`SELECT * FROM referrals WHERE friend_id=? AND status='joined'`, booking.customer_id); if (!r) return;
  const a = get('SELECT * FROM customers WHERE id=?', r.referrer_id), b = get('SELECT * FROM customers WHERE id=?', r.friend_id);
  const same = (k, min) => { const x = cleanCode(a?.[k]), y = cleanCode(b?.[k]); return x.length >= min && x === y; };
  const why = !a || a.blacklisted ? 'The person who referred is blocked' : same('dl_number', 8) || same('aadhaar_number', 12) ? 'Both accounts have the same licence or Aadhaar' : '';
  update('referrals', r.id, { status: why ? 'refused' : 'earned', note: why || null, booking_id: booking.id, rewarded_at: now() });
  if (!why) move(r.referrer_id, r.bonus, 'referral', { referral_id: r.id });
}

/* ── Using ── */
export function useCredit(bookingId, statuses, userId) {
  const b = bookingRow(bookingId); if (!statuses.includes(b?.status)) bad('Credit cannot be used on this booking');
  const n = Math.min(creditBalance(b.customer_id), Math.max(0, b.balance));
  if (n <= 0) bad(b.balance <= 0 ? 'Nothing is left to pay on this booking' : 'There is no credit to use');
  update('bookings', b.id, { credit_used: (b.credit_used || 0) + n }); move(b.customer_id, -n, 'used', { booking_id: b.id, user_id: userId });
  return { used: n };
}
function giveBack(b, n, userId) {
  if (!(n > 0)) return;
  update('bookings', b.id, { credit_used: b.credit_used - n }); move(b.customer_id, n, 'returned', { booking_id: b.id, user_id: userId });
}
// The booking was cancelled, or the customer wants to keep the credit for later.
export function releaseCredit(bookingId, userId) { const b = get('SELECT id, customer_id, credit_used FROM bookings WHERE id=?', bookingId); giveBack(b, b?.credit_used || 0, userId); }
// The bill became smaller than cash + credit (car back early, new price): the credit goes back to the customer first, so it never turns into cash.
export function trimCredit(bookingId, userId) { const b = bookingRow(bookingId); if (b.status !== 'cancelled') giveBack(b, Math.min(b.credit_used || 0, Math.max(0, -b.balance)), userId); }

/* ── What each side sees ── */
const history = (id) => all('SELECT k.id, k.amount, k.kind, k.note, k.created_at, k.booking_id, b.code booking_code, u.name user_name FROM credits k LEFT JOIN bookings b ON b.id=k.booking_id LEFT JOIN users u ON u.id=k.user_id WHERE k.customer_id=? ORDER BY k.id DESC LIMIT 100', id);
const friends = (id) => all('SELECT r.id, r.friend_id, r.status, r.bonus, r.note, r.created_at, r.rewarded_at, c.name FROM referrals r JOIN customers c ON c.id=r.friend_id WHERE r.referrer_id=? ORDER BY r.id DESC LIMIT 200', id);
const referredBy = (id) => get('SELECT r.referrer_id, r.friend_bonus, r.status, c.name FROM referrals r JOIN customers c ON c.id=r.referrer_id WHERE r.friend_id=?', id);
export function referralBrief(id) { const balance = creditBalance(id); return { balance, show: program().on || balance > 0 || !!get('SELECT 1 FROM credits WHERE customer_id=?', id) }; }

export function mountReferrals(app) {
  const h = (fn) => (req, res, next) => { try { res.json(fn(req) ?? { ok: true }); } catch (e) { next(e); } };
  const boss = (req, _res, next) => { try { if (!req.staff.perms.includes('*')) bad('Only the Owner or the Manager can change this', 403); next(); } catch (e) { next(e); } };
  const theCustomer = (id) => get('SELECT * FROM customers WHERE id=?', id) || bad('Customer not found', 404);

  app.get('/api/me/referral', customer, h((req) => {
    const id = req.customer.id; const code = codeFor(id); const by = referredBy(id);
    return { ...publicProgram(), code, link: `${setting('site_url') || `${req.protocol}://${req.get('host')}`}/?ref=${code}`, balance: creditBalance(id), can_join: canJoin(id), referred_by: by ? first(by.name) : null,
      friends: friends(id).map((f) => ({ id: f.id, name: first(f.name), status: f.status, bonus: f.bonus, created_at: f.created_at })), history: history(id).map(({ user_name, note, ...x }) => ({ ...x, note: x.kind === 'adjust' ? note : null })) };
  }));
  app.post('/api/me/referral/join', customer, h((req) => { limit('ref:' + req.customer.id, 10, 15 * 60000); tx(() => join(req.customer.id, checkCode(req.body.code))); }));
  app.post('/api/me/bookings/:id/credit', customer, h((req) => tx(() => {
    const b = get('SELECT id, status FROM bookings WHERE id=? AND customer_id=?', req.params.id, req.customer.id); if (!b) bad('Booking not found', 404);
    const open = ['requested', 'confirmed', 'active']; if (req.body.use !== false) return useCredit(b.id, open);
    if (!open.includes(b.status)) bad('This booking is finished'); releaseCredit(b.id);
  })));

  app.get('/api/referrals', staff('customers.view'), h((req) => {
    const n = (sql) => get(sql).v || 0;
    return { on: setting('referral_on') === '1', bonus: amountOf('referral_bonus'), friend_bonus: amountOf('referral_friend_bonus'), can_edit: req.staff.perms.includes('*'),
      stats: { joined: n('SELECT COUNT(*) v FROM referrals'), earned: n(`SELECT COUNT(*) v FROM referrals WHERE status='earned'`), given: n(`SELECT SUM(amount) v FROM credits WHERE kind IN('referral','welcome','adjust')`),
        used: -n(`SELECT SUM(amount) v FROM credits WHERE kind IN('used','returned')`), left: n('SELECT SUM(amount) v FROM credits') },
      rows: all(`SELECT r.*, a.name referrer_name, a.phone referrer_phone, f.name friend_name, f.phone friend_phone, b.code booking_code FROM referrals r JOIN customers a ON a.id=r.referrer_id JOIN customers f ON f.id=r.friend_id LEFT JOIN bookings b ON b.id=r.booking_id ORDER BY r.id DESC LIMIT 500`),
      balances: all(`SELECT c.id, c.name, c.phone, SUM(k.amount) balance FROM credits k JOIN customers c ON c.id=k.customer_id GROUP BY c.id HAVING SUM(k.amount)>0 ORDER BY balance DESC LIMIT 200`) };
  }));
  app.put('/api/referrals/settings', staff(), boss, h((req) => {
    const amount = (v, what) => { const x = v === '' || v === null || v === undefined ? 0 : Number(v); if (!Number.isInteger(x) || x < 0 || x > 100000) bad(`${what} must be a whole amount from 0 to 1,00,000`); return x; };
    const bonus = amount(req.body.bonus, 'The bonus'), friend = amount(req.body.friend_bonus, 'The bonus for the friend');
    if (req.body.on && !bonus) bad('Enter the bonus amount before turning the program on');
    tx(() => { setSetting('referral_bonus', bonus); setSetting('referral_friend_bonus', friend); setSetting('referral_on', req.body.on ? '1' : '0'); });
  }));
  app.get('/api/customers/:id/referral', staff('customers.view'), h((req) => {
    const c = theCustomer(req.params.id);
    return { on: program().on, code: codeFor(c.id), balance: creditBalance(c.id), can_join: canJoin(c.id), referred_by: referredBy(c.id) || null, friends: friends(c.id), history: history(c.id), can_edit: req.staff.perms.includes('*') };
  }));
  // The office can enter who sent a new customer, by code or by mobile number.
  app.post('/api/customers/:id/referral', staff('customers.edit'), h((req) => tx(() => {
    const c = theCustomer(req.params.id); if (!program().on) bad('The referral program is off. Turn it on first.');
    const v = String(req.body.code || ''); const a = owner(cleanCode(v)) || (phone10(v).length === 10 && get('SELECT * FROM customers WHERE phone=?', phone10(v)));
    if (!a) bad('No customer has this code or mobile number'); if (a.blacklisted) bad('That customer is blocked');
    join(c.id, a, req.staff.id);
  })));
  app.post('/api/customers/:id/credit', staff(), boss, h((req) => tx(() => {
    const c = theCustomer(req.params.id); const n = Number(req.body.amount); const note = String(req.body.note || '').trim().slice(0, 200);
    if (!Number.isInteger(n) || !n || Math.abs(n) > 100000) bad('Enter a whole amount up to 1,00,000. Use a minus sign to take credit away.');
    if (!note) bad('Write the reason'); if (creditBalance(c.id) + n < 0) bad(`This customer has only ₹${creditBalance(c.id).toLocaleString('en-IN')} credit`);
    move(c.id, n, 'adjust', { note, user_id: req.staff.id });
  })));
  app.post('/api/bookings/:id/credit', staff('bookings.edit'), h((req) => tx(() => {
    const b = get('SELECT id, status FROM bookings WHERE id=?', req.params.id); if (!b) bad('Booking not found', 404);
    if (req.body.use !== false) return useCredit(b.id, ['requested', 'confirmed', 'active', 'completed'], req.staff.id);
    if (!['requested', 'confirmed', 'active'].includes(b.status)) bad('This booking is finished'); releaseCredit(b.id, req.staff.id);
  })));
}
