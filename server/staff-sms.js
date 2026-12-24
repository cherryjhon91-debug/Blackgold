// The same notices as SMS (MSG91), so they arrive while the panel is closed. Off until the templates are saved and it is switched on.
// An SMS never holds up or undoes a booking: it goes out afterwards, and the result is written down.
import { all, get, run, update, now, setting, phone10 } from './db.js';
import { bad, staff, limit } from './auth.js';

run(`CREATE TABLE IF NOT EXISTS staff_sms(id INTEGER PRIMARY KEY, notice_id INTEGER, user_id INTEGER, phone TEXT, status TEXT NOT NULL, error TEXT, created_at TEXT, UNIQUE(notice_id, user_id))`);

export const SMS_KEYS = ['staff_sms_booking_template', 'staff_sms_handover_template'];
const TEMPLATE = { booking: SMS_KEYS[0], handover: SMS_KEYS[1] };
const mobile = (p) => { const n = phone10(p); return /^[6-9]\d{9}$/.test(n) ? n : ''; };
// DLT allows 30 characters in each blank. Plain spaces only: one special character makes the whole SMS cost more.
const fit = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30) || '-';
const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const blanks = (kind, n) => (kind === 'booking' ? { car: n.reg_no, name: n.customer_name, time: when(n.start_at) } : { car: n.reg_no, name: n.by_name || 'our team', time: n.open_ended ? 'date open' : when(n.end_at) });

// Returns '' when MSG91 accepted the message, otherwise the reason.
async function send(kind, phone, values) {
  const v = Object.values(values).map(fit); const [car, name, time] = v;
  // Names in a template are case sensitive, so both our names and MSG91's own numbering are filled. Unused ones do no harm.
  const vars = { car, name, time, var1: car, var2: name, var3: time, VAR1: car, VAR2: name, VAR3: time };
  try {
    const r = await fetch('https://control.msg91.com/api/v5/flow', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { authkey: setting('msg91_auth_key'), 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ template_id: setting(TEMPLATE[kind]), short_url: '0', recipients: [{ mobiles: '91' + phone, ...vars }] }) });
    const d = await r.json().catch(() => null); // MSG91 answers 200 even for a refusal; only type says how it went
    return r.ok && d?.type === 'success' ? '' : String(d?.message || `MSG91 answered ${r.status}`).slice(0, 200);
  } catch { return 'Could not reach MSG91'; }
}

export function smsNotice(noticeId, wants) {
  if (setting('staff_sms') !== '1' || !setting('msg91_auth_key')) return;
  // After the booking or handover is saved for good. If it was undone, the notice is gone and nothing is sent.
  setImmediate(async () => {
    try {
      const n = get(`SELECT n.kind, n.user_id, b.start_at, b.end_at, b.open_ended, v.reg_no, c.name customer_name, u.name by_name FROM staff_notices n JOIN bookings b ON b.id=n.booking_id JOIN vehicles v ON v.id=b.vehicle_id
        JOIN customers c ON c.id=b.customer_id LEFT JOIN users u ON u.id=n.user_id WHERE n.id=?`, noticeId);
      if (!n || !setting(TEMPLATE[n.kind])) return;
      const values = blanks(n.kind, n); const used = new Set();
      const people = all('SELECT u.id, u.phone, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1').filter((u) => u.id !== n.user_id && wants(n.kind, u.role));
      await Promise.all(people.map(async (u) => {
        const phone = mobile(u.phone); if (phone && used.has(phone)) return; used.add(phone);
        const row = run(`INSERT OR IGNORE INTO staff_sms(notice_id,user_id,phone,status,error,created_at) VALUES(?,?,?,?,?,?)`, noticeId, u.id, phone, phone ? 'sending' : 'failed', phone ? null : 'No valid mobile number in the staff profile', now());
        if (!row.changes || !phone) return;
        const error = await send(n.kind, phone, values);
        update('staff_sms', Number(row.lastInsertRowid), { status: error ? 'failed' : 'sent', error });
        if (error) console.error('staff sms', error);
      }));
    } catch (e) { console.error('staff sms', e.message); }
  });
}

export function mountStaffSms(app) {
  const h = (fn) => async (req, res, next) => { try { res.json(await fn(req) ?? { ok: true }); } catch (e) { next(e); } };
  app.get('/api/staff-sms', staff('settings.view'), h(() => all(`SELECT s.id, s.phone, s.status, s.error, s.created_at, u.name, n.kind FROM staff_sms s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN staff_notices n ON n.id=s.notice_id ORDER BY s.id DESC LIMIT 10`)));
  // One real SMS with made-up details, to prove the key and the template.
  app.post('/api/staff-sms/test', staff('settings.edit'), h(async (req) => {
    const { kind } = req.body; const phone = mobile(req.body.phone);
    if (!Object.hasOwn(TEMPLATE, kind)) bad('Choose which message to test');
    if (!phone) bad('Enter a 10-digit mobile number');
    if (!setting('msg91_auth_key') || !setting(TEMPLATE[kind])) bad('Save the Auth Key and this Template ID first');
    limit('smstest:' + req.staff.id, 10, 15 * 60000);
    const soon = new Date().toISOString();
    const error = await send(kind, phone, blanks(kind, { reg_no: 'TS09AB1234', customer_name: 'Test Customer', by_name: 'Test Staff', start_at: soon, end_at: soon }));
    if (error) bad('MSG91 did not accept it: ' + error);
  }));
}
