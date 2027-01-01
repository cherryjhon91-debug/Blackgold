// Employee work: who made each booking, handed over and took back each car, and took each payment.
// Everything is credited to the login that was used, on the Indian date it was entered.
// 'work' is deliberately not in MODULES: no role can be given it, so only full-access roles (Owner, Manager) pass.
import { all } from './db.js';
import { staff } from './auth.js';
import { h, period } from './car-money.js';

const ist = (col) => `date(${col},'+330 minutes')`;
const LIST = 3000;
const blank = () => ({ bookings: 0, cancelled: 0, handovers: 0, returns: 0, collected: 0, refunded: 0 });
const FIELD = { booking: 'bookings', handover: 'handovers', return: 'returns' };
const EVENTS = `SELECT 'booking' kind, id ref, created_by user_id, created_at at, id booking_id, 0 amount, NULL mode, NULL what FROM bookings
  UNION ALL SELECT CASE type WHEN 'pickup' THEN 'handover' ELSE 'return' END, id, user_id, created_at, booking_id, 0, NULL, NULL FROM inspections WHERE type IN('pickup','return')
  UNION ALL SELECT CASE direction WHEN 'out' THEN 'refund' ELSE 'payment' END, id, user_id, COALESCE(created_at,paid_at), booking_id, amount, mode, type FROM payments WHERE COALESCE(mode,'')!='deposit_adjust'`;

export function mountStaffWork(app) {
  app.get('/api/staff-work', staff('work.view'), h((req) => {
    const range = period(req.query); const only = Number(req.query.user) || 0;
    const events = all(`SELECT e.*, ${ist('e.at')} date, b.code, b.status, c.name customer, v.brand, v.model, v.reg_no FROM (${EVENTS}) e
      LEFT JOIN bookings b ON b.id=e.booking_id LEFT JOIN customers c ON c.id=b.customer_id LEFT JOIN vehicles v ON v.id=b.vehicle_id
      WHERE ${ist('e.at')} BETWEEN ? AND ? ORDER BY e.at DESC, e.kind, e.ref DESC`, ...range);

    const people = new Map(all(`SELECT u.id, u.name, u.active, p.emp_code, r.name role, (SELECT MAX(created_at) FROM audit a WHERE a.user_id=u.id) last_seen FROM users u LEFT JOIN roles r ON r.id=u.role_id LEFT JOIN hr_profiles p ON p.user_id=u.id ORDER BY u.name`).map((u) => [u.id, { ...u, ...blank() }]));
    const list = [...people.values()].map(({ id, name, role, emp_code }) => ({ id, name, role, emp_code }));
    const online = blank(); const totals = blank(); const days = new Map(); const entries = [];
    const add = (row, e) => {
      if (FIELD[e.kind]) row[FIELD[e.kind]]++; else row[e.kind === 'refund' ? 'refunded' : 'collected'] += e.amount;
      if (e.kind === 'booking' && e.status === 'cancelled') row.cancelled++;
    };
    for (const e of events) {
      // No login behind it: the customer booked or paid online.
      if (!e.user_id) { add(online, e); continue; }
      if (!people.has(e.user_id)) people.set(e.user_id, { id: e.user_id, name: 'Removed employee', role: null, active: 0, last_seen: null, ...blank() });
      const person = people.get(e.user_id); add(person, e);
      if (only && e.user_id !== only) continue;
      add(totals, e);
      const key = e.date + '-' + e.user_id;
      if (!days.has(key)) days.set(key, { id: key, date: e.date, user_id: e.user_id, name: person.name, ...blank() });
      add(days.get(key), e); entries.push({ ...e, id: e.kind + e.ref, name: person.name });
    }
    const worked = (p) => p.bookings || p.handovers || p.returns || p.collected || p.refunded;
    return { list, totals, online, people: [...people.values()].filter((p) => (only ? p.id === only : p.active || worked(p))), days: [...days.values()], entries: entries.slice(0, LIST), entry_count: entries.length };
  }));
}
