import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOADS = path.join(DATA, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

export const db = new DatabaseSync(path.join(DATA, 'blackgold.db'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;'); // a backup or maintenance script may hold the file for a moment: wait for it

db.exec(`
CREATE TABLE IF NOT EXISTS roles(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, permissions TEXT NOT NULL DEFAULT '[]', system INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT, password_hash TEXT, role_id INTEGER REFERENCES roles(id), active INTEGER DEFAULT 1, created_at TEXT);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, email TEXT, password_hash TEXT, address TEXT, city TEXT, dob TEXT,
  dl_number TEXT, dl_expiry TEXT, aadhaar_number TEXT, kyc_status TEXT DEFAULT 'pending', kyc_note TEXT, kyc_verified_by INTEGER, kyc_verified_at TEXT,
  emergency_name TEXT, emergency_phone TEXT, blacklisted INTEGER DEFAULT 0, notes TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, path TEXT NOT NULL, mime TEXT, name TEXT, size INTEGER, visibility TEXT DEFAULT 'private', owner_kind TEXT, owner_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS customer_docs(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), kind TEXT NOT NULL, file_id INTEGER NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS vehicles(id INTEGER PRIMARY KEY, reg_no TEXT UNIQUE NOT NULL, brand TEXT NOT NULL, model TEXT NOT NULL, variant TEXT, category TEXT DEFAULT 'hatchback', year INTEGER, color TEXT, color_hex TEXT,
  transmission TEXT, fuel TEXT, seats INTEGER DEFAULT 5, odometer INTEGER DEFAULT 0, status TEXT DEFAULT 'available', daily_rate INTEGER DEFAULT 0, deposit INTEGER DEFAULT 0, km_per_day INTEGER DEFAULT 300, extra_km_rate INTEGER DEFAULT 10,
  image_file_id INTEGER, featured INTEGER DEFAULT 0, location TEXT, chassis_no TEXT, engine_no TEXT, purchase_date TEXT, purchase_price INTEGER,
  service_interval_km INTEGER DEFAULT 10000, service_interval_days INTEGER DEFAULT 180, last_service_km INTEGER, last_service_date TEXT, fastag_id TEXT, gps_id TEXT, description TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS vehicle_docs(id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), type TEXT NOT NULL, number TEXT, provider TEXT, issue_date TEXT, expiry_date TEXT, amount INTEGER, file_id INTEGER, notes TEXT, expense_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS loans(id INTEGER PRIMARY KEY, vehicle_id INTEGER REFERENCES vehicles(id), lender TEXT NOT NULL, account_no TEXT, principal INTEGER, interest_rate REAL, emi_amount INTEGER NOT NULL, emi_day INTEGER DEFAULT 5, tenure_months INTEGER NOT NULL, start_date TEXT NOT NULL, status TEXT DEFAULT 'active', notes TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS loan_payments(id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE, installment_no INTEGER, due_date TEXT, amount INTEGER, status TEXT DEFAULT 'pending', paid_on TEXT, mode TEXT, txn_id TEXT, expense_id INTEGER);
CREATE TABLE IF NOT EXISTS tiers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, min_days INTEGER NOT NULL, discount_pct REAL DEFAULT 0, km_per_day INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, name TEXT NOT NULL, platform TEXT, ad_ref TEXT, start_date TEXT, end_date TEXT, budget INTEGER, status TEXT DEFAULT 'running', notes TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, name TEXT, phone TEXT, email TEXT, source TEXT DEFAULT 'walk-in', campaign_id INTEGER, status TEXT DEFAULT 'new', message TEXT, interest TEXT, need_from TEXT, need_days INTEGER,
  assigned_to INTEGER, follow_up_at TEXT, customer_id INTEGER, lost_reason TEXT, wa_id TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS lead_events(id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE, kind TEXT, body TEXT, user_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, code TEXT, customer_id INTEGER NOT NULL REFERENCES customers(id), vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), lead_id INTEGER, status TEXT DEFAULT 'requested', source TEXT DEFAULT 'admin',
  start_at TEXT NOT NULL, end_at TEXT NOT NULL, open_ended INTEGER DEFAULT 0, actual_start_at TEXT, actual_end_at TEXT, tier_name TEXT, list_rate INTEGER, rate_per_day INTEGER NOT NULL, discount_pct REAL DEFAULT 0, days INTEGER NOT NULL,
  deposit_amount INTEGER DEFAULT 0, km_per_day INTEGER DEFAULT 0, extra_km_rate INTEGER DEFAULT 0, start_km INTEGER, end_km INTEGER,
  extra_km_charge INTEGER DEFAULT 0, damage_charge INTEGER DEFAULT 0, fuel_charge INTEGER DEFAULT 0, late_charge INTEGER DEFAULT 0, other_charge INTEGER DEFAULT 0, other_charge_note TEXT, discount_amount INTEGER DEFAULT 0,
  pickup_location TEXT, notes TEXT, cancelled_reason TEXT, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS inspections(id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), vehicle_id INTEGER, type TEXT, odometer INTEGER, fuel_level INTEGER, checklist TEXT, notes TEXT, user_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS inspection_photos(id INTEGER PRIMARY KEY, inspection_id INTEGER NOT NULL REFERENCES inspections(id), angle TEXT, file_id INTEGER);
CREATE TABLE IF NOT EXISTS inspection_videos(id INTEGER PRIMARY KEY, inspection_id INTEGER NOT NULL REFERENCES inspections(id), label TEXT, file_id INTEGER);
CREATE TABLE IF NOT EXISTS damages(id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL, booking_id INTEGER, inspection_id INTEGER, x REAL, y REAL, type TEXT, severity TEXT, note TEXT, file_id INTEGER, cost INTEGER DEFAULT 0, status TEXT DEFAULT 'open', created_at TEXT);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, booking_id INTEGER REFERENCES bookings(id), customer_id INTEGER, type TEXT NOT NULL, direction TEXT DEFAULT 'in', amount INTEGER NOT NULL, mode TEXT, txn_id TEXT, paid_at TEXT, note TEXT, user_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, date TEXT NOT NULL, category TEXT NOT NULL, vehicle_id INTEGER, campaign_id INTEGER, amount INTEGER NOT NULL, vendor TEXT, mode TEXT, txn_id TEXT, note TEXT, ref_type TEXT, ref_id INTEGER, user_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS maintenance(id INTEGER PRIMARY KEY, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id), type TEXT DEFAULT 'service', title TEXT, status TEXT DEFAULT 'scheduled', scheduled_date TEXT, done_date TEXT, odometer INTEGER, cost INTEGER, vendor TEXT, notes TEXT, expense_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, assigned_to INTEGER, created_by INTEGER, due_date TEXT, priority TEXT DEFAULT 'normal', status TEXT DEFAULT 'todo', link TEXT, created_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS hr_profiles(id INTEGER PRIMARY KEY, user_id INTEGER UNIQUE NOT NULL, emp_code TEXT, designation TEXT, department TEXT, employment_type TEXT, shift_start TEXT, shift_end TEXT, weekly_off TEXT, paid_leave_year INTEGER, exit_date TEXT, track INTEGER,
  basic INTEGER, hra INTEGER, conveyance INTEGER, other_allowance INTEGER, pf INTEGER, esi INTEGER, prof_tax INTEGER, other_deduction INTEGER, account_name TEXT, account_no TEXT, ifsc TEXT, bank_name TEXT, branch TEXT, upi TEXT, pan TEXT, uan TEXT, esi_no TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS attendance(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, in_at TEXT, in_file_id INTEGER, in_lat REAL, in_lng REAL, in_accuracy INTEGER, in_site TEXT, in_distance INTEGER, in_inside INTEGER, in_live INTEGER, in_edited INTEGER,
  out_at TEXT, out_file_id INTEGER, out_lat REAL, out_lng REAL, out_accuracy INTEGER, out_site TEXT, out_distance INTEGER, out_inside INTEGER, out_live INTEGER, out_edited INTEGER, status TEXT, note TEXT, edited_by INTEGER, edited_at TEXT, created_at TEXT, UNIQUE(user_id, date));
CREATE TABLE IF NOT EXISTS leaves(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, type TEXT, half INTEGER DEFAULT 0, reason TEXT, status TEXT DEFAULT 'pending', decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS hr_holidays(id INTEGER PRIMARY KEY, date TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hr_sites(id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, radius INTEGER NOT NULL DEFAULT 150);
CREATE TABLE IF NOT EXISTS hr_docs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, file_id INTEGER NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS salary_advances(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, mode TEXT, note TEXT, expense_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS payslips(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, month TEXT NOT NULL, status TEXT DEFAULT 'final', net INTEGER NOT NULL, advance_recovery INTEGER DEFAULT 0, detail TEXT NOT NULL, finalised_by INTEGER, paid_on TEXT, mode TEXT, txn_id TEXT, expense_id INTEGER, created_at TEXT, UNIQUE(user_id, month));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS bill_corrections(id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL, user_id INTEGER, user_name TEXT, reason TEXT, changes TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, method TEXT, path TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS ix_book_vehicle ON bookings(vehicle_id, status);
CREATE INDEX IF NOT EXISTS ix_pay_booking ON payments(booking_id);
CREATE INDEX IF NOT EXISTS ix_lead_phone ON leads(phone);
`);

if (!db.prepare('PRAGMA table_info(lead_events)').all().some((c) => c.name === 'ext_id')) db.exec('ALTER TABLE lead_events ADD COLUMN ext_id TEXT');
// Papers have a front (file_id) and a back photo; older databases get the back column here.
if (!db.prepare('PRAGMA table_info(vehicle_docs)').all().some((c) => c.name === 'back_file_id')) db.exec('ALTER TABLE vehicle_docs ADD COLUMN back_file_id INTEGER');
// Own car of the company, or attached (someone else's car that runs with us) with its owner. Empty = not marked yet.
{ const have = db.prepare('PRAGMA table_info(vehicles)').all().map((c) => c.name);
  for (const c of ['ownership', 'owner_name', 'owner_phone', 'owner_address', 'owner_since', 'owner_terms', 'owner_notes']) if (!have.includes(c)) db.exec(`ALTER TABLE vehicles ADD COLUMN ${c} TEXT`); }

const clean = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
export const all = (sql, ...p) => db.prepare(sql).all(...clean(p));
export const get = (sql, ...p) => db.prepare(sql).get(...clean(p));
export const run = (sql, ...p) => db.prepare(sql).run(...clean(p));

export const now = () => new Date().toISOString();
export const localDate = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d; };

const colCache = {};
export const forgetCols = (t) => { delete colCache[t]; }; // call after ALTER TABLE, or the new columns are ignored until a restart
export const cols = (t) => (colCache[t] ||= all(`PRAGMA table_info(${t})`).map((c) => c.name));
const val = (v) => (v === '' || v === undefined ? null : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

export function insert(table, obj) {
  const c = cols(table);
  const row = { ...obj };
  if (c.includes('created_at') && !row.created_at) row.created_at = now();
  const ks = Object.keys(row).filter((k) => c.includes(k) && k !== 'id' && row[k] !== undefined);
  const r = run(`INSERT INTO ${table}(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`, ...ks.map((k) => val(row[k])));
  return Number(r.lastInsertRowid);
}
export function update(table, id, obj) {
  const c = cols(table);
  const ks = Object.keys(obj).filter((k) => c.includes(k) && !['id', 'created_at'].includes(k) && obj[k] !== undefined);
  if (ks.length) run(`UPDATE ${table} SET ${ks.map((k) => k + '=?').join(',')} WHERE id=?`, ...ks.map((k) => val(obj[k])), id);
}
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const setting = (key, fallback = '') => get('SELECT value FROM settings WHERE key=?', key)?.value ?? fallback;
export const setSetting = (key, value) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value ?? ''));
export const phone10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

export const MODULES = ['dashboard', 'leads', 'bookings', 'fleet', 'customers', 'payments', 'expenses', 'maintenance', 'loans', 'documents', 'marketing', 'analytics', 'tasks', 'team', 'hr', 'pricing', 'settings'];
