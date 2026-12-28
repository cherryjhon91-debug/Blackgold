// The Revenue page: bookings made and money received, for every date and every car in a period.
// A booking counts on the day it was made (not the pickup day). Revenue is rent and charges received less
// rent refunded, on the day the money moved. Security deposits are shown separately: they are not income.
import { all } from './db.js';
import { staff } from './auth.js';
import { h, period } from './car-money.js';

// Times are stored in UTC; the office works in Indian time.
const ist = (col) => `date(${col},'+330 minutes')`;
const MADE = ist('b.created_at'); const PAID = ist('COALESCE(p.paid_at,p.created_at)');
const BOOKED = `COUNT(*) bookings, SUM(b.status='cancelled') cancelled`;
const MONEY = `SUM(CASE p.type WHEN 'rental' THEN p.amount WHEN 'refund' THEN -p.amount ELSE 0 END) revenue,
  SUM(CASE WHEN p.type='deposit' THEN p.amount ELSE 0 END) deposits, SUM(CASE WHEN p.type='deposit_refund' THEN p.amount ELSE 0 END) deposits_refunded`;
const blank = () => ({ bookings: 0, cancelled: 0, revenue: 0, deposits: 0, deposits_refunded: 0 });
const LIST = 1000;

export function mountRevenue(app) {
  app.get('/api/revenue', staff('payments.view'), h((req) => {
    const range = period(req.query); const car = Number(req.query.car) || 0;
    const only = car ? ' AND b.vehicle_id=' + car : '';
    const PAYMENTS = `FROM payments p LEFT JOIN bookings b ON b.id=p.booking_id`;
    const inMade = `WHERE ${MADE} BETWEEN ? AND ?${only}`; const inPaid = `WHERE ${PAID} BETWEEN ? AND ?${only}`;

    const days = {};
    for (const r of [...all(`SELECT ${MADE} date, ${BOOKED} FROM bookings b ${inMade} GROUP BY 1`, ...range), ...all(`SELECT ${PAID} date, ${MONEY} ${PAYMENTS} ${inPaid} GROUP BY 1`, ...range)]) Object.assign(days[r.date] ||= { ...blank(), date: r.date }, r);

    const cars = new Map(all(`SELECT id, reg_no, brand, model, status, CASE WHEN status='inactive' THEN 0 ELSE COALESCE(daily_rate,0) END daily_rate FROM vehicles ORDER BY brand, model, reg_no`).map((v) => [v.id, { ...v, ...blank() }]));
    const list = [...cars.values()].map(({ id, reg_no, brand, model }) => ({ id, reg_no, brand, model }));
    for (const r of [...all(`SELECT b.vehicle_id id, ${BOOKED} FROM bookings b ${inMade} GROUP BY 1`, ...range), ...all(`SELECT b.vehicle_id id, ${MONEY} ${PAYMENTS} ${inPaid} GROUP BY 1`, ...range)]) if (cars.has(r.id)) Object.assign(cars.get(r.id), r);

    const dayRows = Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1));
    const totals = dayRows.reduce((t, r) => { for (const k of Object.keys(t)) t[k] += r[k]; return t; }, blank());
    const modes = all(`SELECT p.mode, SUM(p.amount) amount ${PAYMENTS} ${inPaid} AND p.direction='in' AND COALESCE(p.mode,'')!='deposit_adjust' GROUP BY 1 ORDER BY 2 DESC`, ...range);
    const bookings = all(`SELECT b.id, b.code, b.created_at, b.start_at, b.end_at, b.open_ended, b.status, b.source, b.days, c.name customer_name, v.reg_no, v.brand, v.model
      FROM bookings b JOIN customers c ON c.id=b.customer_id JOIN vehicles v ON v.id=b.vehicle_id ${inMade} ORDER BY b.created_at DESC LIMIT ${LIST}`, ...range);
    const payments = all(`SELECT p.*, b.code, c.name customer_name, u.name user_name, v.reg_no, v.brand, v.model ${PAYMENTS} LEFT JOIN vehicles v ON v.id=b.vehicle_id LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=p.user_id
      ${inPaid} ORDER BY COALESCE(p.paid_at,p.created_at) DESC LIMIT ${LIST}`, ...range);
    return {
      days: dayRows, totals, modes, bookings, payments, list,
      payment_count: all(`SELECT COUNT(*) n ${PAYMENTS} ${inPaid}`, ...range)[0].n,
      cars: [...cars.values()].filter((v) => (car ? v.id === car : v.status !== 'inactive' || v.bookings || v.revenue || v.deposits || v.deposits_refunded)),
    };
  }));
}
