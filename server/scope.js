// Business Scope: what the whole fleet would earn if every car were on rent every day at its own daily tariff.
// Every car that is not marked inactive counts, cars in the workshop too. It uses the tariffs set today,
// before long-rental discounts, so a tariff change also moves the scope of earlier months.
import { all, get } from './db.js';
import { bad, staff } from './auth.js';
import { h } from './car-money.js';

// Money counts like on the Total Business page: rent less rent refunds, by Indian date.
const PAID = `date(COALESCE(p.paid_at,p.created_at),'+330 minutes')`;
const NET = `SUM(CASE p.type WHEN 'refund' THEN -p.amount ELSE p.amount END)`;
const RENT = `FROM payments p LEFT JOIN bookings b ON b.id=p.booking_id WHERE p.type IN('rental','refund') AND ${PAID} BETWEEN ? AND ?`;

export const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const monthDays = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
export const fleetScope = () => get(`SELECT COUNT(*) cars, COALESCE(SUM(daily_rate),0) per_day, COALESCE(SUM(COALESCE(daily_rate,0)<=0),0) no_rate FROM vehicles WHERE status!='inactive'`);

// Rent received on every date from one day to another, quiet days too.
export function receivedDays(from, to) {
  const got = Object.fromEntries(all(`SELECT ${PAID} d, ${NET} v ${RENT} GROUP BY 1`, from, to).map((r) => [r.d, r.v]));
  const out = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) { const date = new Date(t).toISOString().slice(0, 10); out.push({ date, value: got[date] || 0 }); }
  return out;
}

export function mountScope(app) {
  app.get('/api/scope', staff('payments.view'), h((req) => {
    const today = istToday(); const month = req.query.month || today.slice(0, 7);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) bad('Choose a valid month');
    const days = monthDays(month); const from = month + '-01'; const to = `${month}-${days}`;
    const got = Object.fromEntries(all(`SELECT b.vehicle_id id, ${NET} v ${RENT} GROUP BY 1`, from, to).map((r) => [r.id, r.v]));
    const cars = all(`SELECT id, reg_no, brand, model, category, status, COALESCE(daily_rate,0) daily_rate FROM vehicles WHERE status!='inactive' ORDER BY daily_rate DESC, brand, model, reg_no`)
      .map((v) => ({ ...v, scope: v.daily_rate * days, received: got[v.id] || 0 }));
    const daily = receivedDays(from, to);
    return { ...fleetScope(), month, days, current: today.startsWith(month), day: today.startsWith(month) ? Number(today.slice(8)) : null, received: daily.reduce((s, d) => s + d.value, 0), daily: daily.filter((d) => d.date <= today), list: cars };
  }));
}
