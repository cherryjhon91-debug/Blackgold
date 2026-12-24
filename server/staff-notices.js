// Pop-up notices for the team: a new booking goes to Operations and the Manager, a finished handover goes to the Manager.
// Each person sees a notice until they close it. Nobody is told about something they did themselves.
import { all, get, run, insert, now, addDays } from './db.js';
import { bad, staff } from './auth.js';
import { smsNotice } from './staff-sms.js';

run(`CREATE TABLE IF NOT EXISTS staff_notices(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, booking_id INTEGER NOT NULL, user_id INTEGER, created_at TEXT)`);
run(`CREATE TABLE IF NOT EXISTS staff_notice_seen(notice_id INTEGER NOT NULL, user_id INTEGER NOT NULL, seen_at TEXT, PRIMARY KEY(notice_id, user_id))`);

const isManager = (role) => role === 'Manager';
const isOps = (role) => /operation/i.test(role); // this role can be renamed, e.g. "Operations team"
const WHO = { booking: (r) => isOps(r) || isManager(r), handover: isManager };
const KEEP_DAYS = 7; // someone back from leave is not flooded with old news

// userId = the staff member who did it; empty when the customer booked on the website or on WhatsApp.
export function noteStaff(kind, bookingId, userId) {
  const id = insert('staff_notices', { kind, booking_id: bookingId, user_id: userId ?? null, created_at: now() });
  smsNotice(id, (k, role) => WHO[k](role));
}

// The car comes from the booking itself, so the number is right even if the car was changed afterwards.
// A booking that is cancelled, or already handed over, needs no "new booking" notice any more.
function openNotices(me) {
  const kinds = Object.keys(WHO).filter((k) => WHO[k](me.role));
  if (!kinds.length) return [];
  return all(`SELECT n.id, n.kind, n.booking_id, n.created_at, b.code, b.source, b.start_at, b.end_at, b.open_ended, b.pickup_location, v.reg_no, v.brand, v.model, c.name customer_name, u.name by_name
    FROM staff_notices n JOIN bookings b ON b.id=n.booking_id JOIN vehicles v ON v.id=b.vehicle_id JOIN customers c ON c.id=b.customer_id LEFT JOIN users u ON u.id=n.user_id
    WHERE n.kind IN(${kinds.map(() => '?').join(',')}) AND n.created_at>=? AND n.created_at>=COALESCE((SELECT created_at FROM users WHERE id=?),'') AND COALESCE(n.user_id,0)!=?
      AND (n.kind!='booking' OR b.status IN('requested','confirmed'))
      AND NOT EXISTS(SELECT 1 FROM staff_notice_seen s WHERE s.notice_id=n.id AND s.user_id=?)
    ORDER BY n.id DESC LIMIT 50`, ...kinds, addDays(new Date(), -KEEP_DAYS).toISOString(), me.id, me.id, me.id);
}

export function mountStaffNotices(app) {
  const h = (fn) => (req, res, next) => { try { res.json(fn(req) ?? { ok: true }); } catch (e) { next(e); } };
  app.get('/api/notices', staff(), h((req) => openNotices(req.staff)));
  app.post('/api/notices/seen', staff(), h((req) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(Number.isInteger)) bad('Say which notices were seen');
    for (const id of ids) if (get('SELECT 1 FROM staff_notices WHERE id=?', id)) run('INSERT OR IGNORE INTO staff_notice_seen(notice_id,user_id,seen_at) VALUES(?,?,?)', id, req.staff.id, now());
  }));
}
