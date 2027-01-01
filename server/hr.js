// HR: employee profiles, attendance (selfie + GPS at check-in and check-out), leave, holidays, payroll and payslips.
// All day and shift arithmetic is in Indian time, whatever clock the server runs on.
import { all, get, run, insert, update, tx, now, setting, setSetting, cols, forgetCols } from './db.js';
import { bad, staff, hasPerm } from './auth.js';

const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };
const int = (v) => Math.round(Number(v) || 0);
const text = (v, max = 200) => (v === undefined ? undefined : String(v ?? '').trim().slice(0, max));

/* ───────── Dates (IST) ───────── */
const IST = 330 * 60000;
export const istDate = (d = new Date()) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);
const istMinutes = (d) => { const x = new Date(new Date(d).getTime() + IST); return x.getUTCHours() * 60 + x.getUTCMinutes(); };
const istTime = (date, hm) => new Date(`${date}T${hm}:00+05:30`).toISOString();
const shift = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekday = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
const minutes = (hm) => { const [a, b] = hm.split(':').map(Number); return a * 60 + b; };
const monthEnd = (m) => shift(shift(m + '-28', 4).slice(0, 7) + '-01', -1);
const range = (from, to) => { const out = []; for (let d = from; d <= to; d = shift(d, 1)) out.push(d); return out; };

for (const [c, t] of [['work_address', 'TEXT'], ['work_site_id', 'INTEGER']]) if (!cols('hr_profiles').includes(c)) { run(`ALTER TABLE hr_profiles ADD COLUMN ${c} ${t}`); forgetCols('hr_profiles'); }

/* ───────── Rules ───────── */
const DEFAULTS = { hr_shift_start: '10:00', hr_shift_end: '19:00', hr_grace: '15', hr_full_hours: '7', hr_half_hours: '4', hr_weekly_off: '0', hr_paid_leave: '12', hr_geofence: 'flag', hr_extra_day_pay: '0' };
if (!setting('hr_start')) setSetting('hr_start', istDate()); // earlier days were never recorded here, so they are not counted as absence
const rules = () => ({ ...Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, setting(k, v)])), hr_start: setting('hr_start') });

const PROFILE = ['emp_code', 'designation', 'department', 'employment_type', 'shift_start', 'shift_end', 'weekly_off', 'paid_leave_year', 'exit_date', 'track', 'work_address', 'work_site_id'];
const PAY = ['basic', 'hra', 'conveyance', 'other_allowance', 'pf', 'esi', 'prof_tax', 'other_deduction'];
const BANK = ['account_name', 'account_no', 'ifsc', 'bank_name', 'branch', 'upi', 'pan', 'uan', 'esi_no'];
const EARN = ['basic', 'hra', 'conveyance', 'other_allowance'];
const CUT = ['pf', 'esi', 'prof_tax', 'other_deduction'];

const EMP_SQL = `SELECT u.id, u.name, u.email, u.phone, u.active, u.joined_on, u.created_at, u.photo_file_id, u.address, u.emergency_phone, u.id_type, u.id_number, u.id_front_file_id, u.id_back_file_id,
  r.name role, r.permissions, ${[...PROFILE, ...PAY, ...BANK].map((k) => 'p.' + k).join(',')} FROM users u LEFT JOIN roles r ON r.id=u.role_id LEFT JOIN hr_profiles p ON p.user_id=u.id`;
function shape(row, R = rules()) {
  const { permissions, created_at, ...e } = row;
  const owner = e.role === 'Owner'; // managers have the same access, but their attendance and salary are kept like everyone's
  // Someone added after attendance began, without a joining date, joined on the day they were added.
  const added = istDate(created_at || now());
  return { ...e, track: e.track ?? (owner ? 0 : 1), join: e.joined_on || (added > R.hr_start ? added : null),
    shift_start: e.shift_start || R.hr_shift_start, shift_end: e.shift_end || R.hr_shift_end, weekly_off: String(e.weekly_off ?? R.hr_weekly_off), paid_leave_year: e.paid_leave_year ?? int(R.hr_paid_leave),
    gross: EARN.reduce((s, k) => s + (e[k] || 0), 0) };
}
const employees = (R) => all(EMP_SQL + ' ORDER BY u.active DESC, u.name').map((r) => shape(r, R));
const employee = (id) => { const r = get(EMP_SQL + ' WHERE u.id=?', id); if (!r) bad('Employee not found', 404); return shape(r); };
const maskNo = (v) => (v ? '•••• ' + String(v).slice(-4) : v);
const masked = (e) => ({ ...e, account_no: maskNo(e.account_no), pan: maskNo(e.pan), uan: maskNo(e.uan), esi_no: maskNo(e.esi_no), id_number: maskNo(e.id_number) });
const view = (req, e) => (hasPerm(req.staff, 'hr.edit') ? e : masked(e));
// HR staff cannot change their own attendance, leave or pay: that is for the owner or a manager.
const notSelf = (req, id) => { if (Number(id) === req.staff.id && !req.staff.perms.includes('*')) bad('You cannot change your own HR records. Ask the owner or a manager.', 403); };

/* ───────── Employee IDs ───────── */
// Every person gets the next 4-digit number. The last number given is remembered, so an ID is never given out twice.
export function giveEmpCode(userId) {
  const row = get('SELECT id, emp_code FROM hr_profiles WHERE user_id=?', userId);
  if (row?.emp_code) return row.emp_code;
  let n = int(setting('hr_last_emp_code')) || 1000;
  do n++; while (get('SELECT 1 FROM hr_profiles WHERE emp_code=?', String(n)));
  if (n > 9999) bad('All 4-digit employee IDs are used up');
  update('hr_profiles', row?.id || insert('hr_profiles', { user_id: userId }), { emp_code: String(n) });
  setSetting('hr_last_emp_code', String(n));
  return String(n);
}
// At start: anyone who still has no ID gets one, in the order they were added.
export const giveMissingEmpCodes = () => tx(() => {
  for (const u of all(`SELECT u.id FROM users u LEFT JOIN hr_profiles p ON p.user_id=u.id WHERE COALESCE(p.emp_code,'')='' ORDER BY u.id`)) giveEmpCode(u.id);
});

/* ───────── Attendance calculation ───────── */
function context(from, to, R = rules()) {
  const by = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.user_id)) m.set(r.user_id, []); m.get(r.user_id).push(r); } return m; };
  return { R, today: istDate(), att: new Map(all('SELECT * FROM attendance WHERE date>=? AND date<=?', from, to).map((a) => [a.user_id + '|' + a.date, a])),
    leaves: by(all(`SELECT * FROM leaves WHERE status='approved' AND from_date<=? AND to_date>=?`, to, from)), holidays: new Map(all('SELECT * FROM hr_holidays WHERE date>=? AND date<=?', from, to).map((x) => [x.date, x.name])) };
}
const OPEN_FOR = 18 * 36e5; // a check-in without a check-out counts as "still working" for this long

// One employee, one day. work/leave/absent are parts of a day (0, 0.5 or 1) and pay is how much of the day is paid.
export function dayOf(e, date, C) {
  const a = C.att.get(e.id + '|' + date);
  const d = { date, code: '', work: 0, leave: 0, absent: 0, pay: 0, extra: 0, late: 0, hours: null, missed_out: false, open: false, manual: a?.status || null, holiday: C.holidays.get(date) || null, rec: a || null };
  if ((e.join && date < e.join) || (e.exit_date && date > e.exit_date)) return { ...d, code: 'na' };
  if (date > C.today) return { ...d, code: 'future' };
  if (date < C.R.hr_start && !a) return { ...d, code: 'before', pay: 1 };
  if (a?.in_at) {
    if (a.out_at) d.hours = Math.round((new Date(a.out_at) - new Date(a.in_at)) / 36e3) / 100;
    else if (Date.now() - new Date(a.in_at) < OPEN_FOR) d.open = true;
    else d.missed_out = true;
    const late = istMinutes(a.in_at) - minutes(e.shift_start);
    if (istDate(a.in_at) === date && late > int(C.R.hr_grace)) d.late = late;
  }
  if (a?.status) { // set by HR
    const set = { present: ['P', 1, 0, 0, 1], half: ['HD', 0.5, 0, 0.5, 0.5], absent: ['A', 0, 0, 1, 0], off: ['WO', 0, 0, 0, 1], paid_leave: ['L', 0, 1, 0, 1], unpaid_leave: ['UL', 0, 1, 0, 0] }[a.status];
    return { ...d, code: set[0], work: set[1], leave: set[2], absent: set[3], pay: set[4], leave_paid: a.status === 'paid_leave' };
  }
  // No check-out (yet): the day counts as worked, and a forgotten check-out is listed for HR to correct.
  const work = !a?.in_at ? 0 : d.hours === null ? 1 : d.hours >= Number(C.R.hr_full_hours) ? 1 : d.hours >= Number(C.R.hr_half_hours) ? 0.5 : 0;
  if (d.holiday || (e.weekly_off !== '' && e.weekly_off.split(',').includes(String(weekday(date))))) return { ...d, code: d.holiday ? 'H' : 'WO', pay: 1, extra: work, late: 0 };
  const lv = (C.leaves.get(e.id) || []).find((l) => l.from_date <= date && l.to_date >= date);
  const leave = Math.min(lv ? (lv.half ? 0.5 : 1) : 0, 1 - work);
  const paid = lv && lv.type !== 'unpaid';
  if (!a?.in_at && date === C.today && leave < 1) return { ...d, code: 'wait', leave, leave_paid: paid, pay: paid ? leave : 0 }; // the day is not over
  return { ...d, work, leave, leave_paid: paid, absent: 1 - work - leave, pay: work + (paid ? leave : 0), late: work ? d.late : 0,
    code: work === 1 ? 'P' : leave === 1 ? (paid ? 'L' : 'UL') : work || leave ? 'HD' : 'A' };
}
function summarise(days) {
  const s = { days: days.length, present: 0, absent: 0, paid_leave: 0, unpaid_leave: 0, off: 0, holiday: 0, late: 0, missed_out: 0, extra: 0, hours: 0, payable: 0, before: 0, not_employed: 0, future: 0 };
  for (const d of days) {
    s.present += d.work; s.absent += d.absent; s[d.leave_paid ? 'paid_leave' : 'unpaid_leave'] += d.leave; s.payable += d.pay; s.extra += d.extra; s.hours += d.hours || 0;
    if (d.code === 'WO') s.off++; if (d.code === 'H') s.holiday++; if (d.late) s.late++; if (d.missed_out && !d.manual) s.missed_out++;
    if (d.code === 'before') s.before++; if (d.code === 'na') s.not_employed++; if (d.code === 'future') s.future++;
  }
  s.hours = Math.round(s.hours * 10) / 10;
  return s;
}
const monthDays = (e, month, C) => range(month + '-01', monthEnd(month)).map((d) => dayOf(e, d, C));

function leaveBalance(e, year = istDate().slice(0, 4)) {
  const from = year + '-01-01', to = year + '-12-31'; const C = context(from, to); let used = 0;
  for (const l of C.leaves.get(e.id) || []) if (l.type !== 'unpaid') used += leaveDays(e, l, C, from, to);
  used += [...C.att.values()].filter((a) => a.user_id === e.id && a.status === 'paid_leave').length;
  return { quota: e.paid_leave_year, used, left: e.paid_leave_year - used };
}
// Weekly offs and holidays inside a leave are not leave days, and neither are days HR has marked by hand.
const leaveDays = (e, l, C, min = l.from_date, max = l.to_date) => range(l.from_date > min ? l.from_date : min, l.to_date < max ? l.to_date : max)
  .filter((d) => !C.holidays.has(d) && !(e.weekly_off !== '' && e.weekly_off.split(',').includes(String(weekday(d)))) && !C.att.get(e.id + '|' + d)?.status).length * (l.half ? 0.5 : 1);

/* ───────── Payroll calculation ───────── */
const advanceBalance = (id) => (get('SELECT COALESCE(SUM(amount),0) v FROM salary_advances WHERE user_id=?', id).v) - (get('SELECT COALESCE(SUM(advance_recovery),0) v FROM payslips WHERE user_id=?', id).v);
function calcPay(e, month, C, adj = {}) {
  const s = summarise(monthDays(e, month, C)); const k = s.payable / s.days;
  const line = Object.fromEntries(EARN.map((f) => [f, int((e[f] || 0) * k)]));
  const extra_pay = C.R.hr_extra_day_pay === '1' ? int((e.gross / s.days) * s.extra) : 0;
  const bonus = Math.max(0, int(adj.bonus));
  const earned = EARN.reduce((t, f) => t + line[f], 0) + extra_pay + bonus;
  const cuts = Object.fromEntries(CUT.map((f) => [f, earned ? e[f] || 0 : 0]));
  const extra_deduction = Math.max(0, int(adj.extra_deduction));
  const before = earned - CUT.reduce((t, f) => t + cuts[f], 0) - extra_deduction;
  const balance = advanceBalance(e.id);
  const advance_recovery = adj.advance_recovery === undefined || adj.advance_recovery === null || adj.advance_recovery === '' ? Math.max(0, Math.min(balance, before)) : int(adj.advance_recovery);
  return { ...s, gross: e.gross, ...line, extra_pay, bonus, earned, ...cuts, extra_deduction, advance_balance: balance, advance_recovery, deductions: earned - before + advance_recovery, net: before - advance_recovery };
}
const slipRow = (p) => ({ ...p, detail: JSON.parse(p.detail) });
const locked = (userId, from, to = from) => { const p = get('SELECT month FROM payslips WHERE user_id=? AND month>=? AND month<=? LIMIT 1', userId, from.slice(0, 7), to.slice(0, 7)); if (p) bad(`The ${p.month} payslip is already finalised. Reopen it in Payroll first.`); };

/* ───────── Check-in / check-out ───────── */
const metres = (a, b, c, d) => { const r = Math.PI / 180; const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return Math.round(12742000 * Math.asin(Math.sqrt(x))); };
// Measured from the employee's own office when one is chosen, otherwise from the nearest one.
function place(lat, lng, siteId) {
  const own = siteId ? all('SELECT * FROM hr_sites WHERE id=?', siteId) : [];
  const near = (own.length ? own : all('SELECT * FROM hr_sites')).map((s) => ({ ...s, away: metres(lat, lng, s.lat, s.lng) })).sort((a, b) => (a.away - a.radius) - (b.away - b.radius))[0];
  return near ? { site: near.name, distance: near.away, inside: near.away <= near.radius ? 1 : 0 } : { site: null, distance: null, inside: null };
}
function punchData(req, side) {
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (req.body.lat === null || req.body.lat === undefined || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) bad('Your location is needed. Turn on GPS and allow location access.');
  const f = get('SELECT * FROM files WHERE id=?', req.body.file_id);
  if (!f || f.owner_kind !== 'staff' || f.owner_id !== req.staff.id || !/^image\//.test(f.mime || '')) bad('Take a photo first');
  if (Date.now() - new Date(f.created_at) > 15 * 60000 || get('SELECT 1 FROM attendance WHERE in_file_id=? OR out_file_id=?', f.id, f.id)) bad('Take a new photo');
  const p = place(lat, lng, get('SELECT work_site_id s FROM hr_profiles WHERE user_id=?', req.staff.id)?.s);
  if (p.inside === 0 && setting('hr_geofence', 'flag') === 'block') bad(`You are ${p.distance >= 1000 ? (p.distance / 1000).toFixed(1) + ' km' : p.distance + ' m'} from ${p.site}. Go to the office to check ${side}.`);
  run(`UPDATE files SET visibility='hr' WHERE id=?`, f.id);
  return Object.fromEntries(Object.entries({ at: now(), file_id: f.id, lat, lng, accuracy: int(req.body.accuracy), ...p, live: req.body.live ? 1 : 0 }).map(([k, v]) => [side + '_' + k, v]));
}
const openRecord = (id) => get(`SELECT * FROM attendance WHERE user_id=? AND in_at IS NOT NULL AND out_at IS NULL AND in_at>? ORDER BY in_at DESC`, id, new Date(Date.now() - OPEN_FOR).toISOString());

// Work timings and office, filled in on the Team & Roles form when a person is added. check() runs before the person is saved.
const WORK = ['shift_start', 'shift_end', 'work_address', 'work_site_id'];
export function workDetails(req, userId) {
  const old = userId ? get('SELECT * FROM hr_profiles WHERE user_id=?', userId) : null; const v = {};
  for (const k of WORK) if (req.body[k] !== undefined && String(req.body[k] ?? '').trim() !== String(old?.[k] ?? '')) v[k] = text(req.body[k], 300);
  if (!Object.keys(v).length) return () => {};
  if (userId) notSelf(req, userId);
  for (const k of ['shift_start', 'shift_end']) if (v[k] && !isTime(v[k])) bad('Enter the work timing as HH:MM');
  if (v.work_site_id && !get('SELECT 1 FROM hr_sites WHERE id=?', v.work_site_id)) bad('Choose the office again');
  return (id) => { update('hr_profiles', old?.id || insert('hr_profiles', { user_id: id }), v); };
}

export function mountHr(app) {
  app.get('/api/hr/onboarding', staff('team.view'), h(() => ({ shift_start: rules().hr_shift_start, shift_end: rules().hr_shift_end, sites: all('SELECT id, name FROM hr_sites ORDER BY name') })));

  /* Every employee: their own attendance, leave and payslips */
  app.get('/api/hr/me/today', staff(), h((req) => {
    const e = employee(req.staff.id); const today = istDate(); const C = context(today, today);
    const day = dayOf(e, today, C); const open = openRecord(e.id);
    return { track: !!e.track && day.code !== 'na', date: today, day, open: open || null, can_in: !day.rec?.in_at, off: ['WO', 'H'].includes(day.code) || day.leave === 1, shift_start: e.shift_start, shift_end: e.shift_end };
  }));
  app.post('/api/hr/me/punch', staff(), h((req) => {
    const e = employee(req.staff.id); if (!e.track) bad('Attendance is not kept for your account');
    const today = istDate();
    if (req.body.action === 'in') {
      const row = get('SELECT * FROM attendance WHERE user_id=? AND date=?', e.id, today);
      if (row?.in_at) bad('You have already checked in today');
      locked(e.id, today);
      const data = { ...punchData(req, 'in'), status: null };
      if (row) update('attendance', row.id, data); else insert('attendance', { user_id: e.id, date: today, ...data });
    } else if (req.body.action === 'out') {
      const row = openRecord(e.id); if (!row) bad('You are not checked in');
      locked(e.id, row.date);
      update('attendance', row.id, punchData(req, 'out'));
    } else bad('Choose check in or check out');
  }));
  app.get('/api/hr/me', staff(), h((req) => {
    const month = isMonth(req.query.month) ? req.query.month : istDate().slice(0, 7);
    const e = employee(req.staff.id); const days = monthDays(e, month, context(month + '-01', monthEnd(month)));
    return { employee: masked(e), month, days, summary: summarise(days), balance: leaveBalance(e), leaves: all('SELECT * FROM leaves WHERE user_id=? ORDER BY from_date DESC LIMIT 60', e.id),
      payslips: all('SELECT * FROM payslips WHERE user_id=? ORDER BY month DESC', e.id).map(slipRow), holidays: all('SELECT * FROM hr_holidays WHERE date>=? ORDER BY date LIMIT 12', istDate()) };
  }));
  const leaveBody = (b, userId) => {
    const from_date = b.from_date, to_date = b.half ? b.from_date : b.to_date || b.from_date;
    if (!isDate(from_date) || !isDate(to_date)) bad('Choose the leave dates');
    if (to_date < from_date) bad('The last day must be after the first day');
    if (range(from_date, to_date).length > 180) bad('A leave can be at most 180 days');
    if (!['paid', 'sick', 'unpaid'].includes(b.type)) bad('Choose the type of leave');
    if (get(`SELECT 1 FROM leaves WHERE user_id=? AND status!='rejected' AND from_date<=? AND to_date>=? AND id!=?`, userId, to_date, from_date, b.id || 0)) bad('There is already a leave on these dates');
    return { from_date, to_date, type: b.type, half: b.half ? 1 : 0, reason: text(b.reason, 500) };
  };
  app.post('/api/hr/me/leaves', staff(), h((req) => { const { id, ...b } = req.body; return { id: insert('leaves', { user_id: req.staff.id, ...leaveBody(b, req.staff.id), status: 'pending' }) }; }));
  app.delete('/api/hr/me/leaves/:id', staff(), h((req) => {
    if (!run(`DELETE FROM leaves WHERE id=? AND user_id=? AND status='pending'`, req.params.id, req.staff.id).changes) bad('Only a leave that is still waiting can be withdrawn');
  }));

  /* HR desk */
  app.get('/api/hr/overview', staff('hr.view'), h(() => {
    const R = rules(); const today = istDate(); const month = today.slice(0, 7); const C = context(month + '-01', today, R);
    const list = employees(R).filter((e) => e.active && e.track);
    const team = list.map((e) => ({ id: e.id, name: e.name, designation: e.designation || e.role, photo_file_id: e.photo_file_id, shift_start: e.shift_start, day: dayOf(e, today, C) })).filter((t) => t.day.code !== 'na');
    const last = shift(month + '-01', -1).slice(0, 7);
    const trend = range(shift(today, -13) < R.hr_start ? R.hr_start : shift(today, -13), today); const T = trend.length ? context(trend[0], today, R) : C;
    return { today, team, pending_leaves: leaveRows(`WHERE l.status='pending'`),
      missed: all(`SELECT a.id, a.user_id, a.date, a.in_at, u.name FROM attendance a JOIN users u ON u.id=a.user_id WHERE a.in_at IS NOT NULL AND a.out_at IS NULL AND a.status IS NULL AND a.in_at<? AND a.date>=? ORDER BY a.date DESC`, new Date(Date.now() - OPEN_FOR).toISOString(), shift(today, -45)),
      incomplete: list.map((e) => ({ id: e.id, name: e.name, missing: [!e.gross && 'salary', !(e.account_no && e.ifsc) && 'bank details', !e.joined_on && 'joining date'].filter(Boolean) })).filter((x) => x.missing.length),
      no_exit: employees(R).filter((e) => !e.active && e.track && !e.exit_date).map((e) => ({ id: e.id, name: e.name })),
      month: { gross: list.reduce((s, e) => s + e.gross, 0), last, last_paid: get(`SELECT COALESCE(SUM(net),0) v, COUNT(*) n FROM payslips WHERE month=? AND status='paid'`, last), last_open: get(`SELECT COUNT(*) n FROM payslips WHERE month=? AND status='final'`, last).n },
      trend: trend.map((d) => { const x = list.map((e) => dayOf(e, d, T)); return { date: d, present: x.reduce((s, y) => s + y.work, 0), absent: x.reduce((s, y) => s + y.absent, 0) }; }) };
  }));
  app.get('/api/hr/employees', staff('hr.view'), h(() => {
    const R = rules(); const month = istDate().slice(0, 7); const C = context(month + '-01', monthEnd(month), R);
    return employees(R).map((e) => ({ ...masked(e), summary: e.track ? summarise(monthDays(e, month, C)) : null }));
  }));
  app.get('/api/hr/employees/:id', staff('hr.view'), h((req) => {
    const month = isMonth(req.query.month) ? req.query.month : istDate().slice(0, 7);
    const e = employee(req.params.id); const days = monthDays(e, month, context(month + '-01', monthEnd(month)));
    return { employee: view(req, e), month, days, summary: summarise(days), balance: leaveBalance(e), leaves: leaveRows('WHERE l.user_id=?', e.id), payslips: all('SELECT * FROM payslips WHERE user_id=? ORDER BY month DESC', e.id).map(slipRow),
      advances: all('SELECT * FROM salary_advances WHERE user_id=? ORDER BY date DESC, id DESC', e.id), advance_balance: advanceBalance(e.id), docs: all('SELECT * FROM hr_docs WHERE user_id=? ORDER BY id DESC', e.id), sites: all('SELECT id, name FROM hr_sites ORDER BY name') };
  }));
  app.put('/api/hr/employees/:id', staff('hr.edit'), h((req) => {
    const e = employee(req.params.id); notSelf(req, e.id); const b = req.body; const v = {};
    for (const k of [...PROFILE, ...BANK]) if (b[k] !== undefined) v[k] = text(b[k]);
    for (const k of PAY) if (b[k] !== undefined) { v[k] = int(b[k]); if (v[k] < 0) bad('Amounts cannot be negative'); }
    if (v.emp_code !== undefined && v.emp_code !== e.emp_code) {
      if (!/^[1-9]\d{3}$/.test(v.emp_code)) bad('The employee ID must be a 4-digit number, like 1001');
      const other = get('SELECT u.name FROM hr_profiles p JOIN users u ON u.id=p.user_id WHERE p.emp_code=? AND p.user_id<>?', v.emp_code, e.id);
      if (other) bad(`${other.name} already has employee ID ${v.emp_code}`);
    }
    for (const k of ['shift_start', 'shift_end']) if (v[k] && !isTime(v[k])) bad('Enter the shift time as HH:MM');
    if (v.exit_date && !isDate(v.exit_date)) bad('Check the last working day');
    if (b.joined_on && !isDate(b.joined_on)) bad('Check the joining date');
    if (v.exit_date && (b.joined_on || e.joined_on) > v.exit_date) bad('The last working day is before the joining date');
    if (v.weekly_off && !/^[0-6](,[0-6])*$/.test(v.weekly_off)) bad('Check the weekly off');
    if (v.account_no !== undefined) { v.account_no = v.account_no.replace(/\s/g, ''); if (v.account_no && !/^\d{9,18}$/.test(v.account_no)) bad('The bank account number should be 9 to 18 digits'); }
    if (v.ifsc !== undefined) { v.ifsc = v.ifsc.toUpperCase(); if (v.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc)) bad('The IFSC code looks like HDFC0001234'); }
    if (v.pan !== undefined) { v.pan = v.pan.toUpperCase(); if (v.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v.pan)) bad('The PAN looks like ABCDE1234F'); }
    if (v.track !== undefined) v.track = v.track === '1' ? 1 : 0;
    // "none" is a real choice for the weekly off (it is stored as empty text, not as "use the default")
    const none = v.weekly_off === '' && b.weekly_off === '';
    tx(() => {
      if (!get('SELECT 1 FROM hr_profiles WHERE user_id=?', e.id)) insert('hr_profiles', { user_id: e.id });
      update('hr_profiles', get('SELECT id FROM hr_profiles WHERE user_id=?', e.id).id, v);
      if (none) run(`UPDATE hr_profiles SET weekly_off='' WHERE user_id=?`, e.id);
      if (b.joined_on !== undefined) update('users', e.id, { joined_on: b.joined_on });
    });
  }));
  app.post('/api/hr/employees/:id/docs', staff('hr.edit'), h((req) => {
    const e = employee(req.params.id); if (!text(req.body.name)) bad('Give the document a name'); const f = get('SELECT * FROM files WHERE id=?', req.body.file_id);
    if (!f || f.owner_kind !== 'staff' || f.owner_id !== req.staff.id) bad('Choose the file');
    run(`UPDATE files SET visibility='hr' WHERE id=?`, f.id);
    return { id: insert('hr_docs', { user_id: e.id, name: text(req.body.name), file_id: f.id }) };
  }));
  app.delete('/api/hr/docs/:id', staff('hr.edit'), h((req) => { run('DELETE FROM hr_docs WHERE id=?', req.params.id); }));

  app.get('/api/hr/attendance', staff('hr.view'), h((req) => { // one day, everybody
    const date = isDate(req.query.date) ? req.query.date : istDate(); const R = rules(); const C = context(date, date, R);
    return { date, rows: employees(R).filter((e) => e.track && (e.active || C.att.has(e.id + '|' + date))).map((e) => ({ id: e.id, name: e.name, designation: e.designation || e.role, photo_file_id: e.photo_file_id, day: dayOf(e, date, C) })).filter((r) => r.day.code !== 'na') };
  }));
  app.get('/api/hr/register', staff('hr.view'), h((req) => { // one month, everybody
    const month = isMonth(req.query.month) ? req.query.month : istDate().slice(0, 7); const R = rules(); const C = context(month + '-01', monthEnd(month), R);
    return { month, holidays: Object.fromEntries(C.holidays), rows: employees(R).filter((e) => inMonth(e, month)).map((e) => { const days = monthDays(e, month, C); return { id: e.id, name: e.name, emp_code: e.emp_code, designation: e.designation || e.role, days, summary: summarise(days) }; }) };
  }));
  app.put('/api/hr/attendance/:user/:date', staff('hr.edit'), h((req) => {
    const e = employee(req.params.user); const { date } = req.params; const b = req.body; notSelf(req, e.id);
    if (!isDate(date) || date > istDate()) bad('Attendance can only be set for today or earlier');
    locked(e.id, date);
    if (b.status && !['present', 'half', 'absent', 'off', 'paid_leave', 'unpaid_leave'].includes(b.status)) bad('Choose the status');
    if (!text(b.note)) bad('Write the reason for this change');
    const row = get('SELECT * FROM attendance WHERE user_id=? AND date=?', e.id, date); const v = { status: b.status || null, note: text(b.note, 300), edited_by: req.staff.id, edited_at: now() };
    // Times are changed only when HR typed a different one, so the original seconds and GPS record stay untouched otherwise.
    const hm = (iso) => (iso ? new Date(new Date(iso).getTime() + IST).toISOString().slice(11, 16) : '');
    for (const s of ['in', 'out']) {
      const t = b[s + '_time']; if (t === undefined || t === hm(row?.[s + '_at'])) continue;
      if (t && !isTime(t)) bad('Enter the time as HH:MM');
      v[s + '_at'] = t ? istTime(date, t) : null; v[s + '_edited'] = 1;
    }
    const inAt = v.in_at !== undefined ? v.in_at : row?.in_at; let outAt = v.out_at !== undefined ? v.out_at : row?.out_at;
    if (outAt && !inAt) bad('Enter the check-in time too');
    if (v.out_at && v.out_at <= inAt) { outAt = v.out_at = istTime(shift(date, 1), b.out_time); } // finished after midnight
    if (outAt && outAt <= inAt) bad('The check-out is before the check-in');
    if (outAt && new Date(outAt) > new Date()) bad('The check-out time is in the future');
    if (inAt && new Date(inAt) > new Date()) bad('The check-in time is in the future');
    if (row) update('attendance', row.id, v); else insert('attendance', { user_id: e.id, date, ...v });
  }));

  function leaveRows(where, ...p) {
    const cache = new Map();
    return all(`SELECT l.*, u.name, d.name decided_name FROM leaves l JOIN users u ON u.id=l.user_id LEFT JOIN users d ON d.id=l.decided_by ${where} ORDER BY l.status='pending' DESC, l.from_date DESC LIMIT 300`, ...p).map((l) => {
      if (!cache.has(l.user_id)) { const e = employee(l.user_id); cache.set(l.user_id, { e, b: leaveBalance(e) }); }
      const { e, b } = cache.get(l.user_id); return { ...l, days: leaveDays(e, l, context(l.from_date, l.to_date)), balance: b.left };
    });
  }
  app.get('/api/hr/leaves', staff('hr.view'), h(() => ({ leaves: leaveRows(''), holidays: all('SELECT * FROM hr_holidays ORDER BY date DESC') })));
  app.post('/api/hr/leaves', staff('hr.edit'), h((req) => {
    const e = employee(req.body.user_id); notSelf(req, e.id); const { id, ...b } = req.body; const v = leaveBody(b, e.id); locked(e.id, v.from_date, v.to_date);
    return { id: insert('leaves', { user_id: e.id, ...v, status: 'approved', decided_by: req.staff.id, decided_at: now() }) };
  }));
  app.put('/api/hr/leaves/:id', staff('hr.edit'), h((req) => {
    const l = get('SELECT * FROM leaves WHERE id=?', req.params.id); if (!l) bad('Leave not found', 404); notSelf(req, l.user_id);
    if (!['approved', 'rejected'].includes(req.body.status)) bad('Approve or reject the leave');
    const v = leaveBody({ ...l, type: req.body.type || l.type }, l.user_id);
    if (l.status === 'approved' || req.body.status === 'approved') locked(l.user_id, l.from_date, l.to_date);
    update('leaves', l.id, { type: v.type, status: req.body.status, decided_by: req.staff.id, decided_at: now(), decision_note: text(req.body.decision_note, 300) });
  }));
  app.post('/api/hr/holidays', staff('hr.edit'), h((req) => {
    if (!isDate(req.body.date) || !text(req.body.name)) bad('Enter the date and the name of the holiday');
    if (get('SELECT 1 FROM hr_holidays WHERE date=?', req.body.date)) bad('There is already a holiday on this date');
    return { id: insert('hr_holidays', { date: req.body.date, name: text(req.body.name) }) };
  }));
  app.delete('/api/hr/holidays/:id', staff('hr.edit'), h((req) => { run('DELETE FROM hr_holidays WHERE id=?', req.params.id); }));

  /* Payroll */
  const inMonth = (e, m) => e.track && (e.active || e.exit_date) && (!e.exit_date || e.exit_date >= m + '-01') && (!e.join || e.join <= monthEnd(m));
  const bankOf = (e) => ({ account_name: e.account_name || e.name, account_no: e.account_no, ifsc: e.ifsc, bank_name: e.bank_name, upi: e.upi });
  app.get('/api/hr/payroll', staff('hr.view'), h((req) => {
    const month = isMonth(req.query.month) ? req.query.month : istDate().slice(0, 7); const R = rules(); const C = context(month + '-01', monthEnd(month), R);
    const slips = new Map(all('SELECT * FROM payslips WHERE month=?', month).map((p) => [p.user_id, slipRow(p)]));
    return { month, started: month + '-01' <= C.today, rows: employees(R).filter((e) => slips.has(e.id) || inMonth(e, month)).map((e) => {
      const slip = slips.get(e.id) || null; const full = view(req, e);
      return { id: e.id, name: e.name, emp_code: e.emp_code, designation: e.designation || e.role, exit_date: e.exit_date, bank: bankOf(full), slip, calc: slip ? slip.detail : calcPay(e, month, C), ready: C.today >= monthEnd(month) || !!(e.exit_date && e.exit_date.slice(0, 7) === month && C.today >= e.exit_date) };
    }) };
  }));
  app.post('/api/hr/payroll/:month/:user', staff('hr.edit'), h((req) => {
    const { month } = req.params; if (!isMonth(month)) bad('Check the month'); const e = employee(req.params.user); notSelf(req, e.id);
    const today = istDate(); if (!inMonth(e, month)) bad('This employee did not work in this month');
    if (today < monthEnd(month) && !(e.exit_date && e.exit_date.slice(0, 7) === month && today >= e.exit_date)) bad('The month is not over yet. Payslips can be finalised from its last day.');
    if (get('SELECT 1 FROM payslips WHERE user_id=? AND month=?', e.id, month)) bad('This payslip is already finalised');
    if (!e.gross) bad(`Set the salary of ${e.name} first`);
    const c = calcPay(e, month, context(month + '-01', monthEnd(month)), req.body);
    if (c.advance_recovery < 0 || c.advance_recovery > Math.max(0, c.advance_balance)) bad(`The advance to recover can be at most ₹${Math.max(0, c.advance_balance)}`);
    if (c.net < 0) bad('The deductions are more than the salary. Reduce them.');
    const detail = { ...c, name: e.name, emp_code: e.emp_code, designation: e.designation || e.role, joined_on: e.joined_on, pan: e.pan, uan: e.uan, bank_name: e.bank_name, account_no: maskNo(e.account_no), ifsc: e.ifsc, note: text(req.body.note, 300) };
    return { id: insert('payslips', { user_id: e.id, month, status: 'final', net: c.net, advance_recovery: c.advance_recovery, detail, finalised_by: req.staff.id }) };
  }));
  const slip = (req) => { const p = get('SELECT p.*, u.name FROM payslips p JOIN users u ON u.id=p.user_id WHERE p.id=?', req.params.id); if (!p) bad('Payslip not found', 404); notSelf(req, p.user_id); return p; };
  app.post('/api/hr/payslips/:id/pay', staff('hr.edit'), h((req) => {
    const p = slip(req); if (p.status === 'paid') bad('This salary is already marked as paid');
    const paid_on = req.body.paid_on || istDate(); if (!isDate(paid_on) || paid_on > istDate()) bad('Check the payment date'); if (p.net > 0 && !req.body.mode) bad('Choose how it was paid');
    tx(() => {
      const expense_id = p.net > 0 ? insert('expenses', { date: paid_on, category: 'salary', amount: p.net, vendor: p.name, mode: req.body.mode, txn_id: text(req.body.txn_id), note: `Salary ${p.month}`, ref_type: 'payslip', ref_id: p.id, user_id: req.staff.id }) : null;
      update('payslips', p.id, { status: 'paid', paid_on, mode: req.body.mode, txn_id: text(req.body.txn_id), expense_id });
    });
  }));
  app.post('/api/hr/payslips/:id/unpay', staff('hr.edit'), h((req) => {
    const p = slip(req); if (p.status !== 'paid') bad('This salary is not marked as paid');
    tx(() => { if (p.expense_id) run(`DELETE FROM expenses WHERE id=? AND ref_type='payslip'`, p.expense_id); update('payslips', p.id, { status: 'final', paid_on: null, mode: null, txn_id: null, expense_id: null }); });
  }));
  app.delete('/api/hr/payslips/:id', staff('hr.edit'), h((req) => { const p = slip(req); if (p.status === 'paid') bad('Undo the payment first'); run('DELETE FROM payslips WHERE id=?', p.id); }));
  app.post('/api/hr/advances', staff('hr.edit'), h((req) => {
    const e = employee(req.body.user_id); notSelf(req, e.id); const amount = int(req.body.amount); const date = req.body.date || istDate();
    if (!(amount > 0)) bad('Enter the amount'); if (!isDate(date) || date > istDate()) bad('Check the date'); if (!req.body.mode) bad('Choose how it was paid');
    return tx(() => {
      const id = insert('salary_advances', { user_id: e.id, date, amount, mode: req.body.mode, note: text(req.body.note, 300) });
      update('salary_advances', id, { expense_id: insert('expenses', { date, category: 'salary', amount, vendor: e.name, mode: req.body.mode, note: 'Salary advance', ref_type: 'salary_advance', ref_id: id, user_id: req.staff.id }) });
      return { id };
    });
  }));
  app.delete('/api/hr/advances/:id', staff('hr.edit'), h((req) => {
    const a = get('SELECT * FROM salary_advances WHERE id=?', req.params.id); if (!a) return; notSelf(req, a.user_id);
    if (advanceBalance(a.user_id) < a.amount) bad('This advance has already been recovered from a salary');
    tx(() => { run(`DELETE FROM expenses WHERE id=? AND ref_type='salary_advance'`, a.expense_id); run('DELETE FROM salary_advances WHERE id=?', a.id); });
  }));

  /* Rules and work places */
  app.get('/api/hr/settings', staff('hr.view'), h(() => ({ rules: rules(), sites: all('SELECT * FROM hr_sites ORDER BY name') })));
  app.put('/api/hr/settings', staff('hr.edit'), h((req) => {
    const v = {}; for (const k of [...Object.keys(DEFAULTS), 'hr_start']) if (req.body[k] !== undefined) v[k] = String(req.body[k] ?? '').trim();
    for (const k of ['hr_shift_start', 'hr_shift_end']) if (v[k] !== undefined && !isTime(v[k])) bad('Enter the shift time as HH:MM');
    for (const k of ['hr_grace', 'hr_full_hours', 'hr_half_hours', 'hr_paid_leave']) if (v[k] !== undefined && (v[k] === '' || !(Number(v[k]) >= 0))) bad('Enter a number, 0 or more');
    const now_ = { ...rules(), ...v }; if (Number(now_.hr_half_hours) > Number(now_.hr_full_hours)) bad('Half-day hours cannot be more than full-day hours');
    if (v.hr_start !== undefined && !isDate(v.hr_start)) bad('Check the start date');
    if (v.hr_weekly_off && !/^[0-6](,[0-6])*$/.test(v.hr_weekly_off)) bad('Check the weekly off');
    if (v.hr_geofence !== undefined && !['flag', 'block'].includes(v.hr_geofence)) bad('Choose what happens outside the office');
    for (const [k, x] of Object.entries(v)) setSetting(k, x);
  }));
  const siteBody = (b) => { const v = { name: text(b.name), lat: Number(b.lat), lng: Number(b.lng), radius: int(b.radius) }; if (!v.name) bad('Give the place a name');
    if (!b.lat || !b.lng || !(Math.abs(v.lat) <= 90) || !(Math.abs(v.lng) <= 180)) bad('Check the latitude and longitude'); if (v.radius < 20) bad('The radius should be at least 20 metres'); return v; };
  app.post('/api/hr/sites', staff('hr.edit'), h((req) => ({ id: insert('hr_sites', siteBody(req.body)) })));
  app.put('/api/hr/sites/:id', staff('hr.edit'), h((req) => { update('hr_sites', req.params.id, siteBody(req.body)); }));
  app.delete('/api/hr/sites/:id', staff('hr.edit'), h((req) => { run('DELETE FROM hr_sites WHERE id=?', req.params.id); run('UPDATE hr_profiles SET work_site_id=NULL WHERE work_site_id=?', req.params.id); }));
}
