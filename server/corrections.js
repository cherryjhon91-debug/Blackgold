// Corrections by the Owner or the Manager: wrong km readings, bill amounts and recorded payments of a booking.
// The payment itself is corrected, on its own date, so every revenue figure follows. Each change is kept in
// bill_corrections with who, when, why, and the old and new value.
import { all, get, run, insert, update, tx, now } from './db.js';
import { bad, staff } from './auth.js';
import { h } from './car-money.js';
import { bookingRow } from './logic.js';
import { trimCredit } from './referrals.js';
import { rentalDays } from '../shared/pricing.js';

const MAX_KM_DAY = 2000; // more than this cannot be driven in a day, so the reading has a wrong digit
const comma = (n) => Number(n).toLocaleString('en-IN');
export function checkKm(from, to, days) {
  if (to < from) bad(`Odometer cannot be less than the pickup reading (${comma(from)} km)`);
  if (to - from > MAX_KM_DAY * Math.max(1, days)) bad(`${comma(to)} km means ${comma(to - from)} km driven in ${days} ${days === 1 ? 'day' : 'days'}. Please check the odometer reading. If the pickup reading (${comma(from)} km) is wrong, ask the Owner or the Manager to correct it on the booking.`);
}

// The same car's trips before and after this one must fit with its readings. This only warns: the other trip may be the wrong one.
export function kmWarnings(b, start, end) {
  const at = b.actual_start_at || now(); // not handed over yet: it starts now
  const trip = (cmp, order, col) => get(`SELECT code, ${col} km FROM bookings WHERE vehicle_id=? AND id!=? AND status IN('active','completed') AND ${col}>0 AND actual_start_at${cmp}? ORDER BY actual_start_at ${order} LIMIT 1`, b.vehicle_id, b.id, at);
  const out = [];
  if (start > 0) { const p = trip('<', 'DESC', 'end_km'); if (p && start < p.km) out.push(`Odometer out ${comma(start)} km is less than ${comma(p.km)} km, the reading when this car came back from its earlier trip ${p.code}.`); }
  const last = Math.max(start || 0, end || 0);
  if (last > 0) { const n = trip('>', 'ASC', 'start_km'); if (n && last > n.km) out.push(`${end >= (start || 0) ? 'Odometer in' : 'Odometer out'} ${comma(last)} km is more than ${comma(n.km)} km, the reading when this car went out on its next trip ${n.code}.`); }
  return out;
}

const PAY = { rental: 'Rent payment', deposit: 'Deposit', deposit_refund: 'Deposit refund', refund: 'Rent refund' };
const BILL = [['days', 'Days billed', ''], ['rate_per_day', 'Rate per day', 'money'], ['extra_km_charge', 'Extra km charge', 'money'], ['late_charge', 'Late charge', 'money'], ['damage_charge', 'Damage charge', 'money'], ['fuel_charge', 'Fuel charge', 'money'], ['other_charge', 'Other charge', 'money'], ['discount_amount', 'Discount', 'money']];
const whole = (v, label) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) bad(`${label}: enter 0 or more`); return Math.round(n); };
const given = (v) => v !== undefined && v !== null && v !== '';

export const correctionsOf = (id) => all('SELECT id, user_name, reason, changes, created_at FROM bill_corrections WHERE booking_id=? ORDER BY id DESC', id).map((r) => ({ ...r, changes: JSON.parse(r.changes) }));

export function mountCorrections(app) {
  app.get('/api/bookings/:id/km-check', staff('bookings.view'), h((req) => {
    const b = get('SELECT * FROM bookings WHERE id=?', req.params.id); if (!b) bad('Booking not found', 404);
    return { warnings: kmWarnings(b, Number(req.query.start_km) || 0, Number(req.query.end_km) || 0) };
  }));
  app.post('/api/bookings/:id/correct', staff('*'), h((req) => tx(() => {
    const b = get('SELECT * FROM bookings WHERE id=?', req.params.id); if (!b) bad('Booking not found', 404);
    const body = req.body; const reason = String(body.reason || '').trim().slice(0, 300); if (!reason) bad('Write the reason for this correction');
    const changes = []; const patch = {}; const wrong = [];
    const set = (key, label, value, unit) => { if (value !== (b[key] ?? 0)) { changes.push({ label, from: b[key] ?? 0, to: value, unit }); patch[key] = value; } };
    const done = b.status === 'completed';

    if (['active', 'completed'].includes(b.status) && given(body.start_km)) set('start_km', 'Odometer out', whole(body.start_km, 'Odometer out'), 'km');
    if (done) {
      if (given(body.end_km)) set('end_km', 'Odometer in', whole(body.end_km, 'Odometer in'), 'km');
      for (const [key, label, unit] of BILL) if (given(body[key])) set(key, label, whole(body[key], label), unit);
      if (patch.days === 0) bad('Days billed must be at least 1');
      if (patch.rate_per_day === 0) bad('Rate per day must be more than 0');
      if (body.other_charge_note !== undefined && (body.other_charge_note || '') !== (b.other_charge_note || '')) { patch.other_charge_note = body.other_charge_note; changes.push({ label: 'Other charge is for', from: b.other_charge_note || '—', to: body.other_charge_note || '—', unit: 'text' }); }
      if (patch.rate_per_day && b.list_rate) patch.discount_pct = Math.round((1 - patch.rate_per_day / b.list_rate) * 1000) / 10;
      const n = { ...b, ...patch };
      if (patch.start_km !== undefined || patch.end_km !== undefined) {
        checkKm(n.start_km || 0, n.end_km || 0, rentalDays(b.actual_start_at || b.start_at, b.actual_end_at || b.end_at));
        if (!given(body.extra_km_charge)) set('extra_km_charge', 'Extra km charge', Math.max(0, n.end_km - n.start_km - n.km_per_day * n.days) * n.extra_km_rate, 'money');
      }
    }
    if (Object.keys(patch).length) update('bookings', b.id, patch);

    // The inspection and the car carry the same reading. The car keeps a newer one if it has it.
    for (const [key, type] of [['start_km', 'pickup'], ['end_km', 'return']]) if (patch[key] !== undefined) {
      wrong.push(b[key]);
      run('UPDATE inspections SET odometer=? WHERE booking_id=? AND type=? AND odometer=?', patch[key], b.id, type, b[key]);
      if (key === 'end_km' || b.status === 'active') run('UPDATE vehicles SET odometer=? WHERE id=? AND odometer=?', patch[key], b.vehicle_id, b[key]);
    }

    for (const x of Array.isArray(body.payments) ? body.payments : []) {
      const p = get('SELECT * FROM payments WHERE id=? AND booking_id=?', x.id, b.id);
      if (!p || p.amount !== Number(x.from)) bad('A payment was changed by someone else meanwhile. Close this window and open it again.', 409);
      const amount = whole(x.amount, PAY[p.type] || 'Payment'); if (amount === p.amount) continue;
      if (p.mode === 'razorpay') bad('This money came through the online payment gateway, so its amount cannot be changed. Record a refund instead.');
      changes.push({ label: `${PAY[p.type] || 'Payment'} of ${new Date(Date.parse(p.paid_at) + 330 * 60000).toISOString().slice(0, 10)}${p.mode === 'deposit_adjust' ? ' (from deposit)' : ''}`, from: p.amount, to: amount, unit: 'money', payment: p.id, mode: p.mode, txn_id: p.txn_id || undefined });
      if (amount) run('UPDATE payments SET amount=? WHERE id=?', amount, p.id); else run('DELETE FROM payments WHERE id=?', p.id);
    }
    if (!changes.length) bad('Nothing was changed');
    if (changes.some((c) => c.payment) && bookingRow(b.id).deposit_held < 0) bad('More deposit would be returned or used than was received. Correct the deposit amounts too.');
    trimCredit(b.id, req.staff.id);
    insert('bill_corrections', { booking_id: b.id, user_id: req.staff.id, user_name: req.staff.name, reason, changes: JSON.stringify(changes), created_at: now() });

    // Other trips of this car that were saved with the same wrong reading.
    const related = wrong.filter((km) => km > 0).flatMap((km) => all(`SELECT id, code, status, ? km FROM bookings WHERE vehicle_id=? AND id!=? AND status IN('active','completed') AND (start_km=? OR end_km=?)`, km, b.vehicle_id, b.id, km, km));
    const r = bookingRow(b.id);
    return { total: r.total_amount, paid: r.paid_amount, balance: r.balance, related };
  })));
}
