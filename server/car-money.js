// Income and expenses of each car: rent received through its bookings, less the EMI, service, papers and
// other costs recorded against it. Costs with no car (salaries, office rent, ads) are reported separately
// and never spread over the cars. Security deposits are not income, so they are left out.
import { all, get, localDate } from './db.js';
import { bad, staff } from './auth.js';
import { DAY } from '../shared/pricing.js';

export const h = (fn) => (req, res, next) => { try { res.json(fn(req)); } catch (e) { next(e); } };
const isDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s));

// Without a date the period is open on that side.
export function period(q) {
  for (const k of ['from', 'to']) if (q[k] && !isDay(q[k])) bad('Choose a valid date');
  const from = q.from || '0000-00-00'; const to = q.to || '9999-12-31';
  if (from > to) bad('The first date must be before the last date');
  return [from, to];
}
const GROUP = `CASE e.category WHEN 'emi' THEN 'emi' WHEN 'maintenance' THEN 'maintenance' WHEN 'insurance' THEN 'papers' WHEN 'documents' THEN 'papers' ELSE 'other' END`;
const INCOME = `SUM(CASE WHEN p.type='refund' THEN -p.amount ELSE p.amount END)`;
const blank = () => ({ revenue: 0, emi: 0, maintenance: 0, papers: 0, other: 0 });
const finish = (r) => { r.spent = r.emi + r.maintenance + r.papers + r.other; r.profit = r.revenue - r.spent; return r; };

function carRows([from, to], id) {
  const only = id ? ' AND v.id=' + Number(id) : '';
  const rows = new Map(all(`SELECT v.id, v.reg_no, v.brand, v.model, v.variant, v.status, v.location, v.purchase_price, CASE WHEN v.status='inactive' THEN 0 ELSE COALESCE(v.daily_rate,0) END daily_rate FROM vehicles v WHERE 1=1${only}`).map((v) => [v.id, { ...v, ...blank(), trips: 0, days: 0 }]));
  for (const p of all(`SELECT v.id, ${INCOME} v FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN vehicles v ON v.id=b.vehicle_id WHERE p.type IN('rental','refund') AND substr(p.paid_at,1,10) BETWEEN ? AND ?${only} GROUP BY v.id`, from, to)) rows.get(p.id).revenue = p.v;
  for (const e of all(`SELECT v.id, ${GROUP} g, SUM(e.amount) v FROM expenses e JOIN vehicles v ON v.id=e.vehicle_id WHERE e.date BETWEEN ? AND ?${only} GROUP BY v.id, g`, from, to)) rows.get(e.id)[e.g] = e.v;
  const start = from === '0000-00-00' ? 0 : Date.parse(from + 'T00:00:00+05:30'); const end = Math.min(Date.now(), to === '9999-12-31' ? Infinity : Date.parse(to + 'T00:00:00+05:30') + DAY);
  for (const b of all(`SELECT v.id, b.status, b.start_at, b.end_at, b.actual_start_at, b.actual_end_at FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id WHERE b.status IN('active','completed')${only}`)) {
    const s = Date.parse(b.actual_start_at || b.start_at); const e = b.status === 'active' ? end : Date.parse(b.actual_end_at || b.end_at);
    const time = Math.min(e, end) - Math.max(s, start);
    if (time > 0) { const r = rows.get(b.id); r.trips++; r.days += time / DAY; }
  }
  return [...rows.values()].map((r) => finish({ ...r, days: Math.round(r.days) }));
}

export function mountCarMoney(app) {
  app.get('/api/car-profit', staff('analytics.view'), h((req) => {
    const p = period(req.query);
    const cars = carRows(p).filter((r) => r.status !== 'inactive' || r.revenue || r.spent);
    const totals = finish(cars.reduce((t, r) => { for (const k of Object.keys(t)) t[k] += r[k]; return t; }, blank()));
    const shared = all(`SELECT category, SUM(amount) amount FROM expenses WHERE date BETWEEN ? AND ? AND (vehicle_id IS NULL OR vehicle_id NOT IN(SELECT id FROM vehicles)) GROUP BY category ORDER BY amount DESC`, ...p);
    return { cars, totals, shared, shared_total: shared.reduce((s, x) => s + x.amount, 0) };
  }));

  app.get('/api/car-profit/:id', staff('analytics.view'), h((req) => {
    const p = period(req.query); const [car] = carRows(p, req.params.id);
    if (!car) bad('Vehicle not found', 404);
    const entries = [
      ...all(`SELECT 'in'||p.id id, substr(p.paid_at,1,10) date, p.type, CASE WHEN p.type='refund' THEN -p.amount ELSE p.amount END amount, p.mode, p.txn_id, p.note, b.id booking_id, b.code, c.name who
        FROM payments p JOIN bookings b ON b.id=p.booking_id LEFT JOIN customers c ON c.id=b.customer_id WHERE b.vehicle_id=? AND p.type IN('rental','refund') AND substr(p.paid_at,1,10) BETWEEN ? AND ?`, car.id, ...p),
      ...all(`SELECT 'out'||id id, date, category type, ${GROUP} grp, -amount amount, mode, txn_id, note, vendor who FROM expenses e WHERE vehicle_id=? AND date BETWEEN ? AND ?`, car.id, ...p),
    ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    // Every month from the first entry to the last, quiet months too.
    const months = [];
    if (entries.length) {
      const by = {};
      for (const e of entries) { const m = (by[e.date.slice(0, 7)] ||= blank()); if (e.grp) m[e.grp] -= e.amount; else m.revenue += e.amount; }
      const last = entries[0].date.slice(0, 7); let [y, m] = entries.at(-1).date.split('-').map(Number);
      for (let i = 0; i < 600; i++) { const key = `${y}-${String(m).padStart(2, '0')}`; months.push(finish({ month: key, ...(by[key] || blank()) })); if (key >= last) break; if (++m > 12) { m = 1; y++; } }
    }
    // EMIs already paid when the loan was added have no expense entry, so they are only mentioned.
    const before = get(`SELECT COUNT(*) n, COALESCE(SUM(lp.amount),0) amount FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.vehicle_id=? AND lp.status='paid' AND lp.expense_id IS NULL`, car.id);
    const loan = get(`SELECT COUNT(*) n, COALESCE(SUM(lp.amount),0) amount, SUM(lp.due_date<?) overdue FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.vehicle_id=? AND l.status='active' AND lp.status='pending'`, localDate(), car.id);
    return { car, months, entries: entries.slice(0, 500), entry_count: entries.length, emi_before: before, emi_left: { n: loan.n, amount: loan.amount, overdue: loan.overdue || 0 } };
  }));
}
