// Base data (roles, pricing tiers, owner login) is created automatically on first start.
//   node server/seed.js demo   → wipe everything and load a realistic demo business
//   node server/seed.js clean  → wipe everything and leave an empty system ready for real data
import './integrations.js'; // makes sure the newer tables exist before seeding
import { fileURLToPath } from 'node:url';
import { all, get, run, insert, update, tx, now, localDate, addDays, setSetting, setting, MODULES } from './db.js';
import { hashPassword } from './auth.js';
import { quote } from '../shared/pricing.js';

export const OWNER_EMAIL = 'owner@blackgold.in';
export const OWNER_PASSWORD = 'BlackGold@123';

const edit = (...m) => m.map((x) => x + '.edit');
const view = (...m) => m.map((x) => x + '.view');
const ROLES = [
  ['Owner', ['*']],
  ['Manager', ['*']], // same access as the owner, only the title differs
  ['Finance', [...edit('payments', 'expenses', 'loans'), ...view('dashboard', 'analytics', 'bookings', 'customers', 'fleet', 'documents', 'marketing')]],
  ['Operations', [...edit('bookings', 'fleet', 'maintenance', 'documents', 'customers'), ...view('dashboard', 'payments')]],
  ['Sales', [...edit('leads', 'customers', 'bookings'), ...view('dashboard', 'fleet', 'marketing')]],
];
const TIERS = [['Daily', 1, 0], ['Weekly', 7, 10], ['Monthly', 30, 25], ['Quarterly', 90, 32], ['Half-yearly', 180, 36], ['Yearly', 365, 40]];

export function ensureBase() {
  // Older databases gave managers less: raise the role once.
  if (get('SELECT 1 FROM roles') && !setting('manager_full_access')) run(`UPDATE roles SET permissions='["*"]' WHERE name='Manager'`);
  setSetting('manager_full_access', '1');
  if (!get('SELECT 1 FROM roles')) for (const [name, permissions] of ROLES) insert('roles', { name, permissions, system: 1 });
  if (!get('SELECT 1 FROM tiers')) for (const [name, min_days, discount_pct] of TIERS) insert('tiers', { name, min_days, discount_pct });
  if (!get('SELECT 1 FROM users')) {
    insert('users', { name: 'Owner', email: OWNER_EMAIL, password_hash: hashPassword(OWNER_PASSWORD), role_id: get(`SELECT id FROM roles WHERE name='Owner'`).id });
    console.log(`\n  First start: owner login created → ${OWNER_EMAIL} / ${OWNER_PASSWORD}  (change it in Settings)\n`);
  }
  const defaults = { company_name: 'Black Gold Rent A Car', tagline: 'Self-drive · Attapur, Hyderabad', city: 'Hyderabad', address: 'Raheem Villa, 4th Floor, 8-2-350/5/A/18/1, Banjara Hills Rd No. 3, Snitch Store Beside Lane, Hyderabad, Telangana – 500034', phone: '', whatsapp_number: '', email: '',
    invoice_terms: 'Fuel is not included. Security deposit is refunded after the return inspection. Traffic fines and tolls during the rental are payable by the customer.' };
  for (const [k, v] of Object.entries(defaults)) if (setting(k, null) === null) setSetting(k, v);
  if (!setting('wa_verify_token')) setSetting('wa_verify_token', 'bg-' + Math.random().toString(36).slice(2, 12));
}

function wipe() {
  for (const t of ['credits', 'referrals', 'referral_codes', 'staff_sms', 'staff_notice_seen', 'staff_notices', 'happy_days', 'happy_sends', 'digilocker_links', 'digilocker_sessions']) if (get(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`, t)) run(`DELETE FROM ${t}`); // before customers: they point to them
  for (const t of ['hr_profiles', 'attendance', 'leaves', 'hr_holidays', 'hr_sites', 'hr_docs', 'salary_advances', 'payslips', 'audit', 'tasks', 'maintenance', 'expenses', 'payments', 'damages', 'inspection_photos', 'inspection_videos', 'inspections', 'bookings', 'lead_events', 'leads', 'campaigns', 'loan_payments', 'loans', 'vehicle_docs', 'vehicles', 'customer_docs', 'files', 'customers', 'users', 'roles', 'tiers'])
    run(`DELETE FROM ${t}`);
  for (const t of ['bill_corrections', 'booking_charges', 'agreements', 'wa_messages', 'wa_alerts', 'gps_positions', 'online_orders', 'otps', 'model_photos', 'vehicle_photos']) run(`DELETE FROM ${t}`);
}

/* ───────── Demo data ───────── */
let s = 20261207;
const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const weighted = (pairs) => { let r = rnd() * pairs.reduce((x, p) => x + p[1], 0); for (const [v, w] of pairs) { if ((r -= w) < 0) return v; } return pairs[0][0]; };
const iso = (d, hour = 10) => { const x = new Date(d); x.setHours(hour, 0, 0, 0); return x.toISOString(); };

const MODELS = [
  // brand, model, variant, category, transmission, fuel, seats, rate, deposit, colour, hex, count, purchase price
  ['Maruti Suzuki', 'Swift', 'VXi', 'hatchback', 'Manual', 'Petrol', 5, 1499, 5000, 'Midnight Black', '#1c1d22', 8, 720000],
  ['Hyundai', 'i20', 'Asta', 'hatchback', 'Automatic', 'Petrol', 5, 1799, 5000, 'Fiery Red', '#b3202a', 6, 980000],
  ['Maruti Suzuki', 'Baleno', 'Zeta', 'hatchback', 'Manual', 'Petrol', 5, 1699, 5000, 'Nexa Blue', '#27457a', 5, 890000],
  ['Honda', 'City', 'ZX', 'sedan', 'Automatic', 'Petrol', 5, 2799, 8000, 'Obsidian Black', '#15161a', 5, 1560000],
  ['Hyundai', 'Verna', 'SX', 'sedan', 'Manual', 'Diesel', 5, 2599, 8000, 'Abyss Green', '#1f3a34', 4, 1420000],
  ['Hyundai', 'Creta', 'SX', 'suv', 'Automatic', 'Diesel', 5, 2999, 10000, 'Titan Grey', '#5a5e66', 5, 1780000],
  ['Mahindra', 'Thar', 'LX', 'suv', 'Manual', 'Diesel', 4, 3999, 10000, 'Rage Red', '#9c1c24', 4, 1690000],
  ['Mahindra', 'XUV700', 'AX7', 'suv', 'Automatic', 'Diesel', 7, 4499, 15000, 'Napoli Black', '#111216', 4, 2450000],
  ['Toyota', 'Innova Crysta', 'ZX', 'suv', 'Manual', 'Diesel', 7, 3999, 12000, 'Pearl White', '#e8e8e4', 3, 2580000],
  ['Toyota', 'Fortuner', 'Legender', 'suv', 'Automatic', 'Diesel', 7, 6999, 25000, 'Platinum White', '#f0efe9', 2, 4750000],
  ['BMW', '5 Series', '530i M Sport', 'luxury', 'Automatic', 'Petrol', 5, 12999, 50000, 'Carbon Black', '#0d0e12', 2, 7200000],
  ['Mercedes-Benz', 'GLC', '300 4MATIC', 'luxury', 'Automatic', 'Petrol', 5, 14999, 50000, 'Graphite Grey', '#3b3e44', 2, 7800000],
];
const NAMES = ['Arjun Reddy', 'Sai Kiran', 'Mohammed Imran', 'Praveen Kumar', 'Sneha Rao', 'Vamsi Krishna', 'Abdul Rahman', 'Karthik Varma', 'Divya Sri', 'Rohit Sharma', 'Naveen Goud', 'Syed Faisal', 'Anusha Reddy', 'Harsha Vardhan', 'Rakesh Yadav',
  'Priya Nair', 'Mahesh Babu', 'Zaheer Khan', 'Tarun Teja', 'Lavanya Chowdary', 'Srikanth Rao', 'Ayesha Begum', 'Vikram Singh', 'Nikhil Varma', 'Pooja Agarwal', 'Ramesh Naidu', 'Kiran Kumar', 'Shaik Mujeeb', 'Deepak Jain', 'Swathi Reddy',
  'Aditya Rao', 'Manoj Kumar', 'Farhan Ali', 'Bhargav Sai', 'Keerthi Suresh', 'Anil Kumar', 'Santosh Goud', 'Meghana Rao', 'Irfan Pasha', 'Chaitanya Varma'];

function demo() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = (n) => addDays(today, n);
  const tiers = all('SELECT * FROM tiers');
  const roleId = (n) => get('SELECT id FROM roles WHERE name=?', n).id;
  const pw = hashPassword('Team@1234');
  const staffIds = {};
  for (const [name, email, role] of [['Ravi Teja', 'manager@blackgold.in', 'Manager'], ['Sunitha Rao', 'finance@blackgold.in', 'Finance'], ['Imran Khan', 'ops@blackgold.in', 'Operations'], ['Kavya Reddy', 'sales@blackgold.in', 'Sales']])
    staffIds[role] = insert('users', { name, email, password_hash: pw, role_id: roleId(role), phone: '98' + ri(10000000, 99999999) });
  setSetting('phone', '18002966007'); setSetting('phone2', '9985699850'); setSetting('website', 'www.blackgoldrentacar.in'); setSetting('whatsapp_number', '919985699850');

  // Customers
  const custPw = hashPassword('customer123');
  const customers = NAMES.map((name, i) => {
    const kyc = i === 0 ? 'verified' : i < 32 ? 'verified' : i < 35 ? 'submitted' : 'pending';
    return insert('customers', { name, phone: i === 0 ? '9000000001' : '9' + ri(100000000, 999999999), email: name.toLowerCase().replace(/\s+/g, '.') + '@example.com', password_hash: i === 0 ? custPw : null,
      city: 'Hyderabad', address: pick(['Attapur', 'Mehdipatnam', 'Gachibowli', 'Kondapur', 'Tolichowki', 'Rajendranagar', 'Banjara Hills', 'Kukatpally']) + ', Hyderabad',
      dl_number: kyc === 'pending' ? null : 'TS0' + ri(1, 9) + '20' + ri(10, 22) + '00' + ri(10000, 99999), dl_expiry: kyc === 'pending' ? null : localDate(day(ri(200, 3000))),
      aadhaar_number: kyc === 'pending' ? null : String(ri(2000, 9999)) + ri(1000, 9999) + ri(1000, 9999), kyc_status: kyc, kyc_verified_at: kyc === 'verified' ? now() : null, created_at: iso(day(-ri(20, 200))) });
  });
  const verified = customers.slice(0, 32);

  // Campaigns and their weekly ad spend
  const camps = [['Instagram Reels — Weekend Thar', 'instagram', 60000, -170], ['Instagram — Monthly Rental Offer', 'instagram', 90000, -120], ['Facebook — Airport Self Drive', 'facebook', 50000, -150], ['Google Search — Car Rental Hyderabad', 'google', 70000, -100]]
    .map(([name, platform, budget, startN]) => {
      const id = insert('campaigns', { name, platform, budget, start_date: localDate(day(startN)), status: 'running', ad_ref: name });
      for (let n = startN; n < 0; n += 7) insert('expenses', { date: localDate(day(n)), category: 'ads', campaign_id: id, amount: ri(1800, 5200), vendor: platform === 'google' ? 'Google Ads' : 'Meta Ads', mode: 'card', note: 'Weekly ad spend' });
      return { id, platform };
    });

  // Fleet, papers, loans, service history
  const vehicles = [];
  for (const [brand, model, variant, category, transmission, fuel, seats, daily_rate, deposit, color, color_hex, count, price] of MODELS) {
    for (let i = 0; i < count; i++) {
      const odometer = ri(6000, 62000); const lastKm = odometer - ri(500, 9800);
      const id = insert('vehicles', { reg_no: pick(['TS09', 'TS07', 'TG08', 'TS13']) + pick(['FA', 'GK', 'HB', 'EZ', 'JM', 'KC']) + ri(1000, 9999), brand, model, variant, category, year: ri(2021, 2025), color, color_hex, transmission, fuel, seats, odometer,
        daily_rate, deposit, km_per_day: category === 'luxury' ? 200 : 300, extra_km_rate: category === 'luxury' ? 35 : category === 'suv' ? 14 : 10, featured: i === 0 && ['Swift', 'City', 'Thar', '5 Series'].includes(model) ? 1 : 0,
        location: 'Attapur Hub, Hyderabad', purchase_price: price, purchase_date: localDate(day(-ri(300, 1300))), last_service_km: lastKm, last_service_date: localDate(day(-ri(10, 170))),
        chassis_no: 'MA3' + ri(1e9, 9e9), engine_no: 'K12' + ri(1e6, 9e6), fastag_id: '6076' + ri(1e7, 9e7) });
      const v = get('SELECT * FROM vehicles WHERE id=?', id); vehicles.push(v);
      const insExp = day(ri(-6, 340)); const premium = Math.round(price * 0.021 / 100) * 100;
      const insIssue = addDays(insExp, -365);
      const docId = insert('vehicle_docs', { vehicle_id: id, type: 'Insurance', number: 'POL' + ri(1e8, 9e8), provider: pick(['ICICI Lombard', 'HDFC ERGO', 'Bajaj Allianz', 'Tata AIG']), issue_date: localDate(insIssue), expiry_date: localDate(insExp), amount: premium });
      if (insIssue > day(-185)) insert('expenses', { date: localDate(insIssue), category: 'insurance', vehicle_id: id, amount: premium, vendor: 'Insurance renewal', ref_type: 'vehicle_doc', ref_id: docId, mode: 'bank' });
      insert('vehicle_docs', { vehicle_id: id, type: 'Pollution (PUC)', number: 'PUC' + ri(1e6, 9e6), expiry_date: localDate(day(ri(-4, 175))), amount: 150 });
      insert('vehicle_docs', { vehicle_id: id, type: 'RC', number: v.reg_no, expiry_date: localDate(day(ri(2500, 4500))) });
      if (rnd() < 0.45) {
        const tenure = pick([48, 60]); const started = ri(5, 30); const principal = Math.round(price * 0.75 / 1000) * 1000; const emi = Math.round((principal * 1.22) / tenure / 10) * 10;
        const start = new Date(today.getFullYear(), today.getMonth() - started, 1); const emiDay = ri(2, 18);
        const loanId = insert('loans', { vehicle_id: id, lender: pick(['HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra', 'SBI']), account_no: 'LN' + ri(1e8, 9e8), principal, interest_rate: pick([8.9, 9.25, 9.75, 10.5]), emi_amount: emi, emi_day: emiDay, tenure_months: tenure, start_date: localDate(start) });
        const slip = rnd() < 0.12;
        for (let k = 0; k < tenure; k++) {
          const due = new Date(start.getFullYear(), start.getMonth() + k, emiDay);
          const paid = due < today && !(slip && due > day(-25));
          const pid = insert('loan_payments', { loan_id: loanId, installment_no: k + 1, due_date: localDate(due), amount: emi, status: paid ? 'paid' : 'pending', paid_on: paid ? localDate(due) : null, mode: paid ? 'bank' : null });
          if (paid && due > day(-185)) update('loan_payments', pid, { expense_id: insert('expenses', { date: localDate(due), category: 'emi', vehicle_id: id, amount: emi, vendor: 'EMI', mode: 'bank', note: `EMI #${k + 1}`, ref_type: 'loan_payment', ref_id: pid }) });
        }
      }
      for (let k = 0; k < ri(0, 2); k++) {
        const d = day(-ri(8, 175)); const type = weighted([['service', 5], ['repair', 2], ['tyre', 1], ['battery', 1]]); const cost = type === 'service' ? ri(3500, 9000) : ri(1500, 18000);
        const mid = insert('maintenance', { vehicle_id: id, type, title: { service: 'Periodic service', repair: 'Bumper repair & paint', tyre: 'Tyre replacement', battery: 'Battery replacement' }[type], status: 'done', scheduled_date: localDate(d), done_date: localDate(d), cost, vendor: pick(['Attapur Auto Works', 'Sri Sai Motors', 'Authorised Service Centre']) });
        update('maintenance', mid, { expense_id: insert('expenses', { date: localDate(d), category: 'maintenance', vehicle_id: id, amount: cost, vendor: 'Workshop', ref_type: 'maintenance', ref_id: mid, mode: 'upi' }) });
      }
      if (rnd() < 0.14) insert('maintenance', { vehicle_id: id, type: 'service', title: 'Periodic service', status: 'scheduled', scheduled_date: localDate(day(ri(-2, 12))), cost: ri(4000, 8000), vendor: 'Authorised Service Centre' });
    }
  }
  for (let m = 5; m >= 0; m--) {
    const d = localDate(new Date(today.getFullYear(), today.getMonth() - m, 1));
    if (new Date(d) > today) continue;
    insert('expenses', { date: d, category: 'salary', amount: 128000, vendor: 'Staff salaries', mode: 'bank' });
    insert('expenses', { date: d, category: 'rent', amount: 45000, vendor: 'Attapur hub rent', mode: 'bank' });
  }

  // Bookings: walk each vehicle through the last six months so rentals never overlap.
  const modes = [['upi', 6], ['cash', 2], ['card', 1], ['bank', 1]];
  const pay = (b, type, amount, at, extra = {}) => amount > 0 && insert('payments', { booking_id: b, customer_id: extra.customer_id, type, direction: type === 'deposit_refund' ? 'out' : 'in', amount, mode: extra.mode || weighted(modes),
    txn_id: 'TXN' + ri(1e9, 9e9), paid_at: at, user_id: staffIds.Operations, note: extra.note, created_at: at });
  let upcoming = 0, activeCount = 0; const bookingIds = [];
  for (const v of vehicles) {
    let t = ri(-178, -150); let odo = v.odometer - ri(3000, 5500);
    while (t < 12) {
      const days = weighted([[ri(1, 3), 50], [ri(4, 10), 22], [ri(15, 45), 18], [ri(60, 150), 10]]);
      const hour = ri(8, 19); const start_at = iso(day(t), hour); const end_at = iso(day(t + days), hour);
      const customer_id = pick(verified); const q = quote(v, tiers, days);
      const base = { customer_id, vehicle_id: v.id, start_at, end_at, tier_name: q.tier_name, list_rate: q.list_rate, rate_per_day: q.rate_per_day, discount_pct: q.discount_pct, days, deposit_amount: q.deposit, km_per_day: q.km_per_day,
        extra_km_rate: q.extra_km_rate, source: weighted([['admin', 6], ['app', 4]]), pickup_location: v.location, created_by: staffIds.Sales, created_at: iso(day(t - ri(1, 4))) };
      let id;
      if (t + days < 0) {
        const km = days * ri(50, days > 14 ? 120 : 330); const extraKm = Math.max(0, km - q.km_limit) * q.extra_km_rate; const damage = rnd() < 0.07 ? ri(8, 60) * 100 : 0;
        id = insert('bookings', { ...base, status: 'completed', actual_start_at: start_at, actual_end_at: end_at, start_km: odo, end_km: odo + km, extra_km_charge: extraKm, damage_charge: damage });
        insert('inspections', { booking_id: id, vehicle_id: v.id, type: 'pickup', odometer: odo, fuel_level: 75, checklist: {}, user_id: staffIds.Operations, created_at: start_at });
        const ret = insert('inspections', { booking_id: id, vehicle_id: v.id, type: 'return', odometer: odo + km, fuel_level: pick([50, 75, 100]), checklist: {}, user_id: staffIds.Operations, created_at: end_at });
        if (damage) insert('damages', { vehicle_id: v.id, booking_id: id, inspection_id: ret, x: ri(20, 80), y: ri(10, 90), type: pick(['scratch', 'dent']), severity: 'minor', note: 'Noticed at return', cost: damage, status: rnd() < 0.6 ? 'repaired' : 'open', created_at: end_at });
        pay(id, 'deposit', q.deposit, start_at, { customer_id });
        let left = q.rental + extraKm + damage;
        for (let m = 30; m < days; m += 30) { const part = 30 * q.rate_per_day; pay(id, 'rental', part, iso(day(t + m), 12), { customer_id, note: 'Monthly rent' }); left -= part; }
        const unpaid = rnd() < 0.03 ? Math.min(left, ri(5, 30) * 100) : 0;
        pay(id, 'rental', left - unpaid, end_at, { customer_id, note: 'Final settlement' });
        pay(id, 'deposit_refund', q.deposit, end_at, { customer_id });
        odo += km;
      } else if (t <= 0) {
        if (activeCount >= vehicles.length * 0.48) break;
        activeCount++;
        id = insert('bookings', { ...base, status: 'active', actual_start_at: start_at, start_km: odo, open_ended: days > 40 && rnd() < 0.3 ? 1 : 0 });
        insert('inspections', { booking_id: id, vehicle_id: v.id, type: 'pickup', odometer: odo, fuel_level: 75, checklist: {}, user_id: staffIds.Operations, created_at: start_at });
        pay(id, 'deposit', q.deposit, start_at, { customer_id });
        if (days <= 10) pay(id, 'rental', Math.round(q.rental / 2), start_at, { customer_id, note: 'Advance rent' });
        for (let m = 0; m < -t - 8; m += 30) pay(id, 'rental', Math.min(30, days - m) * q.rate_per_day, iso(day(t + m), 12), { customer_id, note: 'Monthly rent' });
        update('vehicles', v.id, { status: 'rented', odometer: odo });
        bookingIds.push(id);
        break;
      } else {
        if (upcoming < 7) { upcoming++; id = insert('bookings', { ...base, status: upcoming > 5 ? 'requested' : 'confirmed', source: upcoming > 5 ? 'app' : 'admin' }); }
        break;
      }
      update('bookings', id, { code: 'BG' + String(id).padStart(5, '0') });
      bookingIds.push(id);
      t += days + ri(3, 26);
    }
    if (odo !== v.odometer && get('SELECT status FROM vehicles WHERE id=?', v.id).status !== 'rented') update('vehicles', v.id, { odometer: Math.max(odo, v.last_service_km) });
  }
  run(`UPDATE bookings SET code='BG'||substr('00000'||id,-5) WHERE code IS NULL`);
  for (const id of vehicles.slice(3, 6).map((v) => v.id)) if (get('SELECT status FROM vehicles WHERE id=?', id).status === 'available') { update('vehicles', id, { status: 'maintenance' }); break; }

  // Leads
  const msgs = ['Hi, need a car for the weekend', 'Thar available for 2 days?', 'Monthly rental price for Swift?', 'Need 7 seater for family trip to Srisailam', 'Do you deliver to Gachibowli?', 'Looking for automatic car for 1 month', 'BMW for wedding, 1 day price?', 'Need car for 3 months, office use'];
  const freeBookings = [...bookingIds];
  for (let i = 0; i < 260; i++) {
    const age = Math.floor(Math.pow(rnd(), 1.3) * 178); const created = iso(day(-age), ri(8, 22));
    const source = weighted([['instagram', 34], ['facebook', 15], ['whatsapp', 22], ['walk-in', 9], ['referral', 9], ['website', 6], ['google', 5]]);
    const camp = camps.filter((c) => c.platform === source); const campaign_id = camp.length ? pick(camp).id : null;
    const status = age > 14 ? weighted([['converted', 24], ['lost', 40], ['contacted', 14], ['interested', 14], ['negotiating', 8]]) : weighted([['new', 30], ['contacted', 28], ['interested', 20], ['negotiating', 12], ['converted', 10]]);
    const converted = status === 'converted'; const customer_id = converted ? pick(verified) : null;
    const name = converted ? get('SELECT name FROM customers WHERE id=?', customer_id).name : pick(NAMES).split(' ')[0] + ' ' + pick(['R', 'K', 'S', 'M', 'A', 'P']) + '.';
    const id = insert('leads', { name, phone: converted ? get('SELECT phone FROM customers WHERE id=?', customer_id).phone : '9' + ri(100000000, 999999999), source, campaign_id, status, message: pick(msgs), interest: pick(MODELS)[1], need_days: pick([1, 2, 3, 7, 30, 90]),
      assigned_to: status === 'new' ? null : pick([staffIds.Sales, staffIds.Manager]), follow_up_at: ['interested', 'negotiating'].includes(status) && rnd() < 0.5 ? iso(day(ri(-2, 5)), 11) : null,
      customer_id, lost_reason: status === 'lost' ? pick(['Price too high', 'No response', 'Booked elsewhere', 'Dates not available', 'No licence']) : null, created_at: created, updated_at: created });
    insert('lead_events', { lead_id: id, kind: 'message_in', body: get('SELECT message FROM leads WHERE id=?', id).message, created_at: created });
    // A short WhatsApp conversation for recent chat leads, so the WhatsApp page has something to show.
    if (['whatsapp', 'instagram', 'facebook'].includes(source) && age < 6) {
      const chat = '91' + get('SELECT phone FROM leads WHERE id=?', id).phone; const t0 = new Date(created).getTime();
      const talk = [[0, get('SELECT message FROM leads WHERE id=?', id).message, 0]];
      if (status !== 'new') talk.push([1, 'Hello! Thanks for contacting Black Gold Rent A Car. Yes, it is available. For how many days do you need it?', 6], [0, pick(['2 days, this weekend', 'One week', 'Monthly, for office use', '3 days. What is the deposit?']), 11]);
      if (['interested', 'negotiating', 'converted'].includes(status)) talk.push([1, 'Sure. I will share the price and deposit details. You only need your driving licence and Aadhaar.', 15], [0, pick(['Ok, please share', 'Can you give a better price?', 'Fine, I will come tomorrow']), 24]);
      talk.forEach(([me, body, min]) => insert('wa_messages', { chat, name: me ? null : name, from_me: me, body, at: new Date(t0 + min * 60000).toISOString(), seen: status === 'new' ? 0 : 1 }));
    }
    if (converted && freeBookings.length) update('bookings', freeBookings.splice(ri(0, freeBookings.length - 1), 1)[0], { lead_id: id });
  }

  for (const [title, role, due, priority] of [['Renew insurance for vehicles expiring this month', 'Operations', 3, 'high'], ['Call back negotiating leads from Instagram', 'Sales', 1, 'high'], ['Reconcile UPI payments with bank statement', 'Finance', 2, 'normal'],
    ['Schedule periodic service for due vehicles', 'Operations', 5, 'normal'], ['Collect pending rent from monthly customers', 'Finance', 0, 'high'], ['Shoot new reel for Thar weekend offer', 'Sales', 7, 'low']])
    insert('tasks', { title, assigned_to: staffIds[role], created_by: get('SELECT id FROM users ORDER BY id LIMIT 1').id, due_date: localDate(day(due)), priority });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const mode = process.argv[2];
  if (!['demo', 'clean'].includes(mode)) { console.log('Usage: node server/seed.js demo|clean'); process.exit(1); }
  tx(() => { wipe(); ensureBase(); if (mode === 'demo') demo(); });
  const n = (t) => get(`SELECT COUNT(*) n FROM ${t}`).n;
  console.log(mode === 'demo'
    ? `Demo data loaded: ${n('vehicles')} vehicles, ${n('customers')} customers, ${n('bookings')} bookings, ${n('leads')} leads.\n  Owner:    ${OWNER_EMAIL} / ${OWNER_PASSWORD}\n  Team:     manager@ | finance@ | ops@ | sales@blackgold.in / Team@1234\n  Customer: 9000000001 / customer123`
    : `Clean system ready. Owner login: ${OWNER_EMAIL} / ${OWNER_PASSWORD}`);
}
