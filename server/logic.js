import { all, get, localDate, addDays } from './db.js';
import { brokenConnections } from './connections.js';
import { openWaAlerts } from './wa-alerts.js';
import { hasPerm } from './auth.js';
import { upcomingHappyDays } from './happy.js';
import { fleetScope, istToday, monthDays, receivedDays } from './scope.js';
import { rentalDays, DAY } from '../shared/pricing.js';

// A vehicle's own photo, otherwise the first photo uploaded for its model.
export const COVER_SQL = `COALESCE(v.image_file_id,(SELECT mp.file_id FROM model_photos mp WHERE mp.brand=v.brand AND mp.model=v.model AND COALESCE(mp.variant,'')=COALESCE(v.variant,'') ORDER BY mp.id LIMIT 1))`;
const BOOKING_SELECT = `SELECT b.*, c.name customer_name, c.phone customer_phone, c.kyc_status,
  v.reg_no, v.brand, v.model, v.variant, v.category, v.color_hex, ${COVER_SQL} image_file_id
  FROM bookings b JOIN customers c ON c.id=b.customer_id JOIN vehicles v ON v.id=b.vehicle_id`;
export const bookingRows = (where = '', ...p) => all(`${BOOKING_SELECT} ${where}`, ...p).map((b) => decorate(b));
export const bookingRow = (id) => { const b = get(`${BOOKING_SELECT} WHERE b.id=?`, id); return b && decorate(b); };

// Adds the money picture to a booking: what is billed so far, what is paid, what deposit we still hold.
export function decorate(b, nowIso = new Date().toISOString()) {
  let paid = 0, depIn = 0, depOut = 0, depAdj = 0;
  for (const p of all('SELECT type,amount,mode FROM payments WHERE booking_id=?', b.id)) {
    if (p.type === 'deposit') depIn += p.amount;
    else if (p.type === 'deposit_refund') depOut += p.amount;
    else if (p.type === 'refund') paid -= p.amount;
    else { paid += p.amount; if (p.mode === 'deposit_adjust') depAdj += p.amount; }
  }
  const start = b.actual_start_at || b.start_at;
  const elapsed = b.status === 'active' ? rentalDays(start, nowIso) : 0;
  let billDays = b.days;
  if (b.status === 'active') billDays = b.open_ended ? elapsed : Math.max(b.days, elapsed);
  const rental = billDays * b.rate_per_day;
  // Challans, tolls and similar costs recorded against the booking (they can arrive after the car is back).
  const charges = get('SELECT COALESCE(SUM(amount),0) v FROM booking_charges WHERE booking_id=?', b.id).v;
  const extras = (b.extra_km_charge || 0) + (b.damage_charge || 0) + (b.fuel_charge || 0) + (b.late_charge || 0) + (b.other_charge || 0) + charges;
  const total = b.status === 'cancelled' ? 0 : rental + extras - (b.discount_amount || 0) - (b.credit_used || 0);
  return {
    ...b,
    bill_days: billDays,
    elapsed_days: elapsed,
    rental_amount: rental,
    extras_amount: extras,
    charges_amount: charges,
    total_amount: total,
    paid_amount: paid,
    balance: total - paid,
    accrued_due: b.status === 'active' ? Math.max(0, Math.min(elapsed, billDays) * b.rate_per_day - paid - (b.credit_used || 0)) : 0,
    deposit_paid: depIn,
    deposit_held: depIn - depOut - depAdj,
    overdue: b.status === 'active' && !b.open_ended && new Date(b.end_at) < new Date(nowIso),
  };
}

// A vehicle is busy for a period when a confirmed or running booking overlaps it.
// A car that is late is still with the customer: it is kept free of new bookings for the next 24 hours, until it is really back.
export function busyVehicleIds(start, end, exceptBookingId = 0) {
  return new Set(all(
    `SELECT vehicle_id FROM bookings WHERE status IN('confirmed','active') AND id!=? AND start_at<?
     AND (CASE WHEN open_ended=1 AND status='active' THEN '9999' WHEN status='active' AND end_at<? THEN ? ELSE end_at END)>?`,
    exceptBookingId, end, new Date().toISOString(), new Date(Date.now() + DAY).toISOString(), start,
  ).map((r) => r.vehicle_id));
}

const dayDiff = (dateStr) => Math.round((new Date(dateStr + 'T00:00:00') - new Date(localDate() + 'T00:00:00')) / DAY);
const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const car = (r) => `${r.brand} ${r.model} · ${r.reg_no}`;

export function alerts(staff) {
  const out = [];
  const can = (m) => hasPerm(staff, m + '.view');
  const push = (module, severity, type, title, detail, link, days) => { if (can(module)) out.push({ module, severity, type, title, detail, link, days }); };
  const sev = (d) => (d < 0 ? 'critical' : d <= 7 ? 'warning' : 'info');
  const when = (d) => (d < 0 ? `${-d} day${d === -1 ? '' : 's'} overdue` : d === 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`);

  // Vehicle papers: only the newest document of each type counts.
  for (const d of all(`SELECT d.*, v.brand, v.model, v.reg_no FROM vehicle_docs d JOIN vehicles v ON v.id=d.vehicle_id
      WHERE v.status!='inactive' AND d.expiry_date IS NOT NULL AND d.expiry_date<=?
      AND NOT EXISTS(SELECT 1 FROM vehicle_docs n WHERE n.vehicle_id=d.vehicle_id AND n.type=d.type AND n.expiry_date>d.expiry_date)`, localDate(addDays(new Date(), 30)))) {
    const n = dayDiff(d.expiry_date);
    push('documents', sev(n), 'document', `${d.type} ${n < 0 ? 'expired' : 'expiring'} — ${car(d)}`, `Expiry ${d.expiry_date} (${when(n)})`, `/admin/fleet/${d.vehicle_id}`, n);
  }
  for (const p of all(`SELECT p.*, l.lender, l.vehicle_id, v.brand, v.model, v.reg_no FROM loan_payments p JOIN loans l ON l.id=p.loan_id LEFT JOIN vehicles v ON v.id=l.vehicle_id
      WHERE p.status='pending' AND l.status='active' AND p.due_date<=?`, localDate(addDays(new Date(), 7)))) {
    const n = dayDiff(p.due_date);
    push('loans', sev(n), 'emi', `EMI ${inr(p.amount)} — ${p.lender}`, `${p.reg_no ? car(p) + ' · ' : ''}due ${p.due_date} (${when(n)})`, '/admin/loans', n);
  }
  for (const v of all(`SELECT * FROM vehicles WHERE status!='inactive'`)) {
    const kmLeft = (v.service_interval_km || 10000) - (v.odometer - (v.last_service_km || 0));
    const daysLeft = v.last_service_date ? dayDiff(v.last_service_date) + (v.service_interval_days || 180) : null;
    if (kmLeft <= 500 || (daysLeft !== null && daysLeft <= 15)) {
      const over = kmLeft <= 0 || (daysLeft !== null && daysLeft < 0);
      push('maintenance', over ? 'critical' : 'warning', 'service', `Service ${over ? 'overdue' : 'due'} — ${car(v)}`,
        kmLeft <= 500 ? `${Math.abs(kmLeft).toLocaleString('en-IN')} km ${kmLeft < 0 ? 'past' : 'to'} service interval` : `Last serviced ${v.last_service_date}`, `/admin/fleet/${v.id}`, over ? -1 : 5);
    }
  }
  for (const m of all(`SELECT m.*, v.brand, v.model, v.reg_no FROM maintenance m JOIN vehicles v ON v.id=m.vehicle_id WHERE m.status!='done' AND m.scheduled_date<=?`, localDate(addDays(new Date(), 7)))) {
    const n = dayDiff(m.scheduled_date);
    push('maintenance', sev(n), 'maintenance', `${m.title || m.type} — ${car(m)}`, `Scheduled ${m.scheduled_date} (${when(n)})`, '/admin/maintenance', n);
  }
  const soon = addDays(new Date(), 2).toISOString();
  for (const b of bookingRows(`WHERE b.status IN('requested','confirmed','active')`)) {
    const link = `/admin/bookings/${b.id}`;
    if (b.status === 'requested') push('bookings', 'warning', 'request', `New booking request — ${b.customer_name}`, `${b.brand} ${b.model} · ${b.days} days · ${b.code}`, link, 0);
    else if (b.status === 'confirmed' && b.start_at <= soon) push('bookings', 'info', 'pickup', `Pickup ${when(dayDiff(localDate(b.start_at)))} — ${b.customer_name}`, `${car(b)} · ${b.code}`, link, dayDiff(localDate(b.start_at)));
    else if (b.overdue) push('bookings', 'critical', 'overdue', `Return overdue — ${b.customer_name}`, `${car(b)} was due ${localDate(b.end_at)} · ${b.customer_phone}`, link, -1);
    else if (b.status === 'active' && !b.open_ended && b.end_at <= soon) push('bookings', 'info', 'return', `Return ${when(dayDiff(localDate(b.end_at)))} — ${b.customer_name}`, `${car(b)} · ${b.code}`, link, dayDiff(localDate(b.end_at)));
    if (b.status === 'active' && b.accrued_due >= 7 * b.rate_per_day) push('payments', 'warning', 'due', `Rent pending ${inr(b.accrued_due)} — ${b.customer_name}`, `${b.code} · ${b.elapsed_days} days on rent`, link, 0);
  }
  for (const b of bookingRows(`WHERE b.status='completed' AND b.actual_end_at>=?`, addDays(new Date(), -90).toISOString())) {
    if (b.balance > 0) push('payments', 'warning', 'due', `Balance ${inr(b.balance)} — ${b.customer_name}`, `Completed booking ${b.code}`, `/admin/bookings/${b.id}`, 0);
  }
  const kyc = get(`SELECT COUNT(*) n FROM customers WHERE kyc_status='submitted'`).n;
  if (kyc) push('customers', 'warning', 'kyc', `${kyc} KYC ${kyc === 1 ? 'check' : 'checks'} waiting`, 'Licence and Aadhaar uploaded — verify before handover', '/admin/customers?kyc=submitted', 0);
  for (const c of all(`SELECT id,name,dl_expiry FROM customers WHERE dl_expiry IS NOT NULL AND dl_expiry<=? AND id IN(SELECT customer_id FROM bookings WHERE status IN('confirmed','active'))`, localDate(addDays(new Date(), 15)))) {
    push('customers', 'warning', 'kyc', `Driving licence ${dayDiff(c.dl_expiry) < 0 ? 'expired' : 'expiring'} — ${c.name}`, `Expiry ${c.dl_expiry}`, `/admin/customers/${c.id}`, dayDiff(c.dl_expiry));
  }
  for (const d of upcomingHappyDays(1)) {
    if (d.sent[d.in_days ? 'offer' : 'greeting']) continue;
    push('customers', 'info', 'happy', `${d.label} ${d.in_days ? 'tomorrow' : 'today'} — ${d.customer_name}`, d.in_days ? 'Send a special offer before the day' : 'Send a greeting', '/admin/customers?view=happy', d.in_days);
  }
  const fresh = get(`SELECT COUNT(*) n FROM leads WHERE status='new'`).n;
  if (fresh) push('leads', 'info', 'lead', `${fresh} new lead${fresh === 1 ? '' : 's'} to contact`, 'Reply quickly — fast replies convert better', '/admin/leads', 0);
  const fu = get(`SELECT COUNT(*) n FROM leads WHERE status NOT IN('converted','lost') AND follow_up_at IS NOT NULL AND follow_up_at<=?`, new Date().toISOString()).n;
  if (fu) push('leads', 'warning', 'lead', `${fu} lead follow-up${fu === 1 ? '' : 's'} due`, 'Scheduled follow-ups have reached their time', '/admin/leads', 0);

  const waTitle = { booking: 'WhatsApp booking', request: 'Wants a car', change: 'Change or cancel request', trouble: 'Urgent help needed', agent: 'Wants to talk to the team', message: 'WhatsApp message', failed: 'WhatsApp message not delivered' };
  for (const a of openWaAlerts()) push(a.kind === 'booking' ? 'bookings' : 'leads', a.kind === 'trouble' ? 'critical' : a.kind === 'message' ? 'info' : 'warning', 'whatsapp', `${waTitle[a.kind]} — ${a.name || '+' + a.chat}`,
    [a.booking_code, String(a.body || '').replace(/\s+/g, ' ').slice(0, 120), a.detail].filter(Boolean).join(' · '), a.kind === 'booking' ? `/admin/bookings/${a.booking_id}` : `/admin/whatsapp?chat=${a.chat}`, 0);
  for (const c of brokenConnections()) push('settings', 'critical', 'connection', `${c.name} is not working`, c.message, '/admin/api', 0);

  const lv = get(`SELECT COUNT(*) n FROM leaves WHERE status='pending'`).n;
  if (lv) push('hr', 'warning', 'leave', `${lv} leave request${lv === 1 ? '' : 's'} waiting`, 'Approve or reject in HR & Payroll', '/admin/hr?tab=leaves', 0);

  const rank = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.days ?? 0) - (b.days ?? 0));
}

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const sum = (sql, ...p) => get(sql, ...p)?.v || 0;

export function moneyTotals() {
  const deposits = sum(`SELECT SUM(CASE WHEN type='deposit' THEN amount WHEN type='deposit_refund' THEN -amount WHEN mode='deposit_adjust' THEN -amount ELSE 0 END) v FROM payments`);
  const receivable = bookingRows(`WHERE b.status IN('active','completed')`).reduce((s, b) => s + Math.max(0, b.status === 'active' ? b.accrued_due : b.balance), 0);
  return { deposits, receivable };
}

export function dashboard(staff) {
  const m = monthKey(new Date());
  const today = localDate();
  const fleet = Object.fromEntries(all(`SELECT status, COUNT(*) n FROM vehicles GROUP BY status`).map((r) => [r.status, r.n]));
  const active = bookingRows(`WHERE b.status IN('requested','confirmed','active') ORDER BY b.start_at`);
  const dateOf = (iso) => localDate(iso);
  const { deposits, receivable } = moneyTotals();
  const day = istToday(); const month = day.slice(0, 7); const received = (from) => receivedDays(from, day);
  const thisMonth = received(month + '-01').reduce((s, d) => s + d.value, 0);
  return {
    fleet,
    scope: hasPerm(staff, 'payments.view') || hasPerm(staff, 'analytics.view') ? { ...fleetScope(), month, month_days: monthDays(month), received: thisMonth } : null,
    fleet_total: Object.entries(fleet).filter(([k]) => k !== 'inactive').reduce((s, [, n]) => s + n, 0),
    on_rent: active.filter((b) => b.status === 'active').length,
    requests: active.filter((b) => b.status === 'requested').length,
    pickups_today: active.filter((b) => b.status === 'confirmed' && dateOf(b.start_at) <= today),
    returns_today: active.filter((b) => b.status === 'active' && !b.open_ended && dateOf(b.end_at) <= today),
    upcoming: active.filter((b) => b.status !== 'active').slice(0, 8),
    revenue_month: thisMonth,
    expenses_month: sum(`SELECT SUM(amount) v FROM expenses WHERE substr(date,1,7)=?`, m),
    leads_month: sum(`SELECT COUNT(*) v FROM leads WHERE substr(created_at,1,7)=?`, m),
    leads_converted_month: sum(`SELECT COUNT(*) v FROM leads WHERE status='converted' AND substr(created_at,1,7)=?`, m),
    leads_new: sum(`SELECT COUNT(*) v FROM leads WHERE status='new'`),
    deposits_held: deposits,
    receivable,
    revenue_14d: received(new Date(Date.parse(day) - 13 * DAY).toISOString().slice(0, 10)),
    my_tasks: all(`SELECT * FROM tasks WHERE assigned_to=? AND status!='done' ORDER BY due_date IS NULL, due_date LIMIT 8`, staff.id),
    recent_leads: hasPerm(staff, 'leads.view') ? all(`SELECT id,name,phone,source,status,created_at FROM leads ORDER BY created_at DESC LIMIT 6`) : [],
  };
}

export function analytics(months = 6) {
  const base = new Date(); base.setDate(1);
  const keys = Array.from({ length: months }, (_, i) => monthKey(new Date(base.getFullYear(), base.getMonth() - (months - 1 - i), 1)));
  const from = keys[0] + '-01';
  const byMonth = (rows) => Object.fromEntries(rows.map((r) => [r.m, r]));
  const rev = byMonth(all(`SELECT substr(paid_at,1,7) m, SUM(amount) v FROM payments WHERE type='rental' AND paid_at>=? GROUP BY m`, from));
  const bk = byMonth(all(`SELECT substr(start_at,1,7) m, COUNT(*) v FROM bookings WHERE status IN('active','completed') AND start_at>=? GROUP BY m`, from));
  const ld = byMonth(all(`SELECT substr(created_at,1,7) m, COUNT(*) v, SUM(status='converted') c FROM leads WHERE created_at>=? GROUP BY m`, from));
  const exp = all(`SELECT substr(date,1,7) m, category c, SUM(amount) v FROM expenses WHERE date>=? GROUP BY m,c`, from);
  const perDay = fleetScope().per_day;
  const series = keys.map((m) => {
    const e = exp.filter((x) => x.m === m);
    const cat = (c) => e.find((x) => x.c === c)?.v || 0;
    const expenses = e.reduce((s, x) => s + x.v, 0);
    const revenue = rev[m]?.v || 0;
    return { month: m, scope: perDay * monthDays(m), revenue, expenses, profit: revenue - expenses, ads: cat('ads'), maintenance: cat('maintenance'), insurance: cat('insurance'), emi: cat('emi'),
      bookings: bk[m]?.v || 0, leads: ld[m]?.v || 0, converted: ld[m]?.c || 0 };
  });
  const tot = (k) => series.reduce((s, r) => s + r[k], 0);
  const expenseByCategory = Object.entries(exp.reduce((o, x) => ({ ...o, [x.c]: (o[x.c] || 0) + x.v }), {})).map(([category, value]) => ({ category, value })).sort((a, b) => b.value - a.value);

  // Utilisation: rented days in the period over the days the fleet could have been rented.
  const periodStart = new Date(from + 'T00:00:00'); const periodEnd = new Date();
  const fleetCount = sum(`SELECT COUNT(*) v FROM vehicles WHERE status!='inactive'`);
  let rentedDays = 0;
  for (const b of all(`SELECT start_at,end_at,actual_start_at,actual_end_at,status FROM bookings WHERE status IN('active','completed')`)) {
    const s = Math.max(new Date(b.actual_start_at || b.start_at), periodStart);
    const e = Math.min(b.status === 'active' ? periodEnd : new Date(b.actual_end_at || b.end_at), periodEnd);
    if (e > s) rentedDays += (e - s) / DAY;
  }
  const utilisation = fleetCount ? Math.round((rentedDays / (fleetCount * ((periodEnd - periodStart) / DAY))) * 100) : 0;

  const spendBySource = Object.fromEntries(all(`SELECT c.platform p, SUM(e.amount) v FROM expenses e JOIN campaigns c ON c.id=e.campaign_id WHERE e.date>=? GROUP BY p`, from).map((r) => [r.p, r.v]));
  const sources = all(`SELECT source, COUNT(*) leads, SUM(status='converted') converted FROM leads WHERE created_at>=? GROUP BY source ORDER BY leads DESC`, from)
    .map((r) => ({ ...r, spend: spendBySource[r.source] || 0 }));
  const funnelOrder = ['new', 'contacted', 'interested', 'negotiating', 'converted', 'lost'];
  const st = Object.fromEntries(all(`SELECT status, COUNT(*) n FROM leads WHERE created_at>=? GROUP BY status`, from).map((r) => [r.status, r.n]));
  const funnel = funnelOrder.map((s) => ({ status: s, count: st[s] || 0 }));
  const campaigns = campaignStats();
  const topModels = all(`SELECT v.brand||' '||v.model model, SUM(p.amount) revenue, COUNT(DISTINCT b.id) bookings FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN vehicles v ON v.id=b.vehicle_id
    WHERE p.type='rental' AND p.paid_at>=? GROUP BY model ORDER BY revenue DESC LIMIT 8`, from);
  const byCategory = all(`SELECT v.category, SUM(p.amount) revenue FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN vehicles v ON v.id=b.vehicle_id WHERE p.type='rental' AND p.paid_at>=? GROUP BY v.category ORDER BY revenue DESC`, from);
  const byTier = all(`SELECT COALESCE(tier_name,'Daily') tier, COUNT(*) bookings, SUM(days*rate_per_day) value FROM bookings WHERE status IN('active','completed') AND start_at>=? GROUP BY tier ORDER BY value DESC`, from);

  const next30 = localDate(addDays(new Date(), 30)); const today = localDate();
  const emiDue = get(`SELECT COUNT(*) n, SUM(p.amount) v FROM loan_payments p JOIN loans l ON l.id=p.loan_id WHERE l.status='active' AND p.status='pending' AND p.due_date<=?`, next30);
  const renewals = all(`SELECT d.type, d.amount, d.expiry_date, v.reg_no FROM vehicle_docs d JOIN vehicles v ON v.id=d.vehicle_id WHERE v.status!='inactive' AND d.expiry_date<=?
    AND NOT EXISTS(SELECT 1 FROM vehicle_docs n WHERE n.vehicle_id=d.vehicle_id AND n.type=d.type AND n.expiry_date>d.expiry_date)`, next30);
  const maint = get(`SELECT COUNT(*) n, SUM(cost) v FROM maintenance WHERE status!='done' AND scheduled_date<=?`, next30);
  const loans = get(`SELECT COUNT(*) n, SUM(principal) principal, SUM(emi_amount) monthly FROM loans WHERE status='active'`);
  const lp = get(`SELECT SUM(CASE WHEN p.status='paid' THEN p.amount ELSE 0 END) paid, SUM(CASE WHEN p.status='pending' THEN p.amount ELSE 0 END) pending,
    SUM(p.status='paid') paid_n, SUM(p.status='pending') pending_n, SUM(CASE WHEN p.status='pending' AND p.due_date<? THEN 1 ELSE 0 END) overdue_n FROM loan_payments p JOIN loans l ON l.id=p.loan_id WHERE l.status='active'`, today);
  const leads = tot('leads'); const converted = tot('converted'); const ads = tot('ads');
  return {
    months, series, expenseByCategory, sources, funnel, campaigns, topModels, byCategory, byTier,
    scope: { per_day: perDay, month: series.at(-1).scope, received: series.at(-1).revenue },
    totals: { revenue: tot('revenue'), expenses: tot('expenses'), profit: tot('profit'), bookings: tot('bookings'), leads, converted, ads, maintenance: tot('maintenance'), insurance: tot('insurance'), emi: tot('emi'),
      conversion: leads ? Math.round((converted / leads) * 1000) / 10 : 0, cost_per_lead: leads ? Math.round(ads / leads) : 0, cost_per_booking: converted ? Math.round(ads / converted) : 0, utilisation, fleet: fleetCount, ...moneyTotals() },
    upcoming: {
      emi: { count: emiDue.n, amount: emiDue.v || 0 },
      renewals: { count: renewals.length, amount: renewals.reduce((s, r) => s + (r.amount || 0), 0), insurance: renewals.filter((r) => r.type === 'Insurance').reduce((s, r) => s + (r.amount || 0), 0) },
      maintenance: { count: maint.n, amount: maint.v || 0 },
    },
    loans: { count: loans.n, principal: loans.principal || 0, monthly: loans.monthly || 0, paid: lp.paid || 0, pending: lp.pending || 0, paid_n: lp.paid_n || 0, pending_n: lp.pending_n || 0, overdue_n: lp.overdue_n || 0 },
  };
}

export function campaignStats() {
  return all(`SELECT c.*, (SELECT u.name FROM users u WHERE u.id=c.run_by) run_by_name,
    (SELECT COALESCE(SUM(amount),0) FROM expenses e WHERE e.campaign_id=c.id) spend,
    (SELECT COUNT(*) FROM leads l WHERE l.campaign_id=c.id) leads,
    (SELECT COUNT(*) FROM leads l WHERE l.campaign_id=c.id AND l.status='converted') converted,
    (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN leads l ON l.id=b.lead_id WHERE l.campaign_id=c.id AND p.type='rental') revenue
    FROM campaigns c ORDER BY c.id DESC`);
}
