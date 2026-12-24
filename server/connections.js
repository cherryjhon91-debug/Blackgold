// The API Dashboard: every outside service the app can use, whether its keys really work, and the automations that depend on it.
// Keys are saved through /api/settings as before; this file only reads them, tests them and reports.
import crypto from 'node:crypto';
import { get, now, setting, setSetting } from './db.js';
import { bad, staff, HttpError } from './auth.js';
import { whatsappStatus } from './whatsapp.js';
import { testAds } from './ads.js';

const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };
class Unreachable extends HttpError {} // no answer at all: says nothing about the keys
async function ask(name, url, opts = {}) {
  let r; try { r = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) }); } catch { throw new Unreachable(502, `Could not reach ${name}. Check the server's internet connection and try again.`); }
  if (r.status >= 500) throw new Unreachable(502, `${name} has a problem right now (${r.status}). Try again later.`);
  return { status: r.status, ok: r.ok, data: await r.json().catch(() => null) };
}
const waLinked = () => whatsappStatus().status === 'connected';

// keys: must all be filled. check: asks the provider and returns a sentence, or throws with the reason. None of the checks sends a message or moves money.
const SERVICES = [
  { id: 'whatsapp', name: 'WhatsApp (linked phone)', icon: 'chat', group: 'required', keys: [], does: 'Turns chats into leads and sends greetings, alerts and booking replies.', tab: 'whatsapp' },
  { id: 'msg91', name: 'MSG91 SMS', icon: 'shield', group: 'required', keys: ['msg91_auth_key', 'msg91_template_id'], does: 'Sends the login OTP to customers by SMS.', off: 'Test OTP in use',
    async check() { // verifying a made-up OTP: a wrong key is refused before anything else is looked at, and no SMS goes out
      const r = await ask('MSG91', 'https://control.msg91.com/api/v5/otp/verify?otp=000000&mobile=910000000000', { headers: { authkey: setting('msg91_auth_key') } });
      if (!r.data) bad('MSG91 gave an answer the app does not understand. Try again later.');
      if (r.status === 401 || String(r.data.code) === '201' || /auth ?key|unauthori|\bip\b/i.test(r.data.message || '')) bad(`MSG91 refused the Auth Key: ${r.data.message || r.status}`);
      return 'Auth Key accepted. The template is only proven by a real OTP: sign in once as a customer.';
    } },
  { id: 'staff_sms', name: 'Team SMS (MSG91)', icon: 'bell', group: 'optional', keys: ['msg91_auth_key', 'staff_sms_booking_template', 'staff_sms_handover_template'], does: 'Tells Operations and the Manager about new bookings, and the Manager about handovers, by SMS.', manual: 'Open it and send one test SMS to your own phone.' },
  { id: 'razorpay', name: 'Razorpay payments', icon: 'wallet', group: 'required', keys: ['razorpay_key_id', 'razorpay_key_secret'], does: 'Collects rent and deposits online and adds them to the booking.', off: 'Practice payments only',
    test: () => !setting('razorpay_key_id').startsWith('rzp_live'),
    async check() {
      const r = await ask('Razorpay', 'https://api.razorpay.com/v1/payments?count=1', { headers: { Authorization: 'Basic ' + Buffer.from(`${setting('razorpay_key_id')}:${setting('razorpay_key_secret')}`).toString('base64') } });
      if (!r.ok) bad('Razorpay refused the keys: ' + (r.data?.error?.description || r.status));
      return `Keys accepted (${this.test() ? 'test' : 'live'} mode).${setting('razorpay_webhook_secret') ? '' : ' Add the webhook secret too, so no payment is missed.'}`;
    } },
  { id: 'website', name: 'Website address', icon: 'home', group: 'required', keys: ['site_url'], does: 'Lets Razorpay, WhatsApp, DigiLocker and ads reach this app.',
    async check() {
      const r = await ask('the website', setting('site_url') + '/api/public/otp-mode', { redirect: 'follow' });
      if (typeof r.data?.test !== 'boolean') bad('Something answers at this address, but it is not this app.');
      if (!setting('site_url').startsWith('https://')) bad('The website answers, but on http://. DigiLocker, ads and the WhatsApp API need an https:// address.');
      return 'The website answers on a secure address.';
    } },
  { id: 'digilocker', name: 'DigiLocker KYC', icon: 'id', group: 'optional', keys: ['digilocker_client_id', 'digilocker_client_secret', 'site_url'], does: 'Reads the driving licence and Aadhaar straight from the government record.', manual: 'Can only be tested by a customer signing in to DigiLocker.' },
  { id: 'gps', name: 'GPS trackers', icon: 'car', group: 'optional', keys: [], does: 'Shows the cars on the live map and warns about overspeeding.' },
  { id: 'wa_api', name: 'WhatsApp Business API', icon: 'chat', group: 'optional', keys: ['wa_access_token', 'wa_phone_number_id'], does: 'Official Meta number, instead of the linked phone, for leads and booking replies.',
    async check() {
      const r = await ask('Meta', `https://graph.facebook.com/v21.0/${encodeURIComponent(setting('wa_phone_number_id'))}?fields=display_phone_number,verified_name`, { headers: { Authorization: 'Bearer ' + setting('wa_access_token') } });
      if (!r.ok) bad('Meta refused the details: ' + (r.data?.error?.message || r.status));
      return `Connected: ${r.data?.verified_name || ''} ${r.data?.display_phone_number || ''}`.trim() + '.';
    } },
  { id: 'meta_ads', name: 'Meta Ads', icon: 'megaphone', group: 'optional', keys: ['meta_ads_token', 'meta_ad_account_id', 'meta_page_id'], does: 'Creates and measures Facebook and Instagram ads.', check: async () => (await testAds('meta')).message },
  { id: 'google_ads', name: 'Google Ads', icon: 'search', group: 'optional', keys: ['google_ads_client_id', 'google_ads_client_secret', 'google_ads_refresh_token', 'google_ads_customer_id'], does: 'Creates and measures Google Search ads.', check: async () => (await testAds('google')).message },
  { id: 'tracking', name: 'Analytics & Meta Pixel', icon: 'chart', group: 'optional', keys: [], any: ['ga4_id', 'google_ads_id', 'meta_pixel_id'], does: 'Shows which ads bring visitors and bookings.', manual: 'Open the customer site, then look at the live view in Google Analytics or Meta Events Manager.' },
];
const KEY_LABEL = { msg91_auth_key: 'Auth Key', msg91_template_id: 'OTP Template ID', staff_sms_booking_template: 'new booking Template ID', staff_sms_handover_template: 'handover Template ID', razorpay_key_id: 'Key ID', razorpay_key_secret: 'Key Secret', site_url: 'website address', digilocker_client_id: 'Client ID', digilocker_client_secret: 'Client Secret', wa_access_token: 'access token', wa_phone_number_id: 'phone number ID',
  meta_ads_token: 'access token', meta_ad_account_id: 'ad account ID', meta_page_id: 'Page ID', google_ads_client_id: 'OAuth client ID', google_ads_client_secret: 'OAuth client secret', google_ads_refresh_token: 'Google sign-in', google_ads_customer_id: 'customer ID' };

const missing = (s) => s.keys.filter((k) => !setting(k));
const testable = (s) => !!s.check && !missing(s).length;
// A result belongs to the keys it was made with: change a key and the old result no longer counts.
const print = (s) => crypto.createHash('sha256').update(s.keys.map((k) => setting(k)).join('\n')).digest('hex').slice(0, 16);
const checks = () => { try { return JSON.parse(setting('conn_checks') || '{}'); } catch { return {}; } };
const lastCheck = (s) => { const c = checks()[s.id]; return c && testable(s) && c.print === print(s) ? { ok: c.ok, message: c.message, at: c.at } : null; };

async function runCheck(s, auto) {
  const mark = print(s); let result;
  try { result = { ok: true, message: await s.check() }; } catch (e) {
    if (!(e instanceof HttpError)) { console.error('connection check', s.id, e.message); result = { ok: false, message: 'The check did not finish. Try again.', soft: true }; } else result = { ok: false, message: e.message, soft: e.status === 502 };
  }
  if (result.soft) { if (!auto) bad(result.message, 502); return null; } // a network problem must not mark good keys as broken
  const { ok, message } = result; const at = now();
  setSetting('conn_checks', JSON.stringify({ ...checks(), [s.id]: { ok, message, at, print: mark } }));
  return { ok, message, at };
}
export const brokenConnections = () => SERVICES.filter((s) => lastCheck(s)?.ok === false).map((s) => ({ name: s.name, message: lastCheck(s).message }));

function view(s) {
  const gone = missing(s); const last = lastCheck(s); const base = { id: s.id, name: s.name, icon: s.icon, group: s.group, does: s.does, tab: s.tab, manual: s.manual, testable: testable(s), check: last };
  if (s.id === 'whatsapp') { const w = whatsappStatus(); return { ...base, state: waLinked() ? 'live' : w.linked ? 'error' : 'off', label: waLinked() ? 'Linked' : w.linked ? 'Reconnecting' : 'Not linked', detail: waLinked() ? `Linked to +${w.me?.number || ''}` : w.error || '' }; }
  if (s.id === 'gps') {
    const on = get('SELECT COUNT(*) n FROM vehicles WHERE gps_at>=?', new Date(Date.now() - 3600000).toISOString()).n; const fitted = get(`SELECT COUNT(*) n FROM vehicles WHERE gps_id IS NOT NULL AND gps_id!=''`).n;
    return { ...base, state: on ? 'live' : 'off', label: on ? `${on} reporting` : 'No device reporting', detail: `${fitted} vehicle${fitted === 1 ? '' : 's'} with a GPS device ID` };
  }
  if (s.any) { const n = s.any.filter((k) => setting(k)).length; return { ...base, state: n ? 'saved' : 'off', label: n ? 'Saved' : 'Not added' }; }
  if (gone.length) { const some = s.keys.some((k) => k !== 'site_url' && !(s.id === 'staff_sms' && k === 'msg91_auth_key') && setting(k)); return { ...base, state: some ? 'partial' : 'off', label: some ? 'Not finished' : s.off || 'Not added', detail: some ? 'Still needed: ' + gone.map((k) => KEY_LABEL[k]).join(', ') : '' }; }
  if (last && !last.ok) return { ...base, state: 'error', label: 'Not working' };
  if (s.test?.()) return { ...base, state: 'test', label: 'Test keys' };
  return { ...base, state: last ? 'live' : 'saved', label: last ? 'Working' : s.check ? 'Not tested' : 'Saved' };
}

const TOGGLES = { bot: 'wa_bot', greetings: 'happy_auto', staff_sms: 'staff_sms' };
function automations({ otpLive, payMode, lastBackup }) {
  const linked = waLinked(); const api = !!(setting('wa_access_token') && setting('wa_phone_number_id'));
  const ads = !!(SERVICES.find((s) => s.id === 'meta_ads') && !missing(SERVICES.find((s) => s.id === 'meta_ads')).length) || !missing(SERVICES.find((s) => s.id === 'google_ads')).length;
  const paid = payMode() !== 'demo'; const hook = !!setting('razorpay_webhook_secret'); const backup = lastBackup();
  const latest = Object.values(checks()).map((c) => c.at).sort().pop() || null;
  const gps = get('SELECT MAX(gps_at) t FROM vehicles').t;
  return [
    { id: 'leads', name: 'WhatsApp chats become leads', when: 'As soon as a message arrives', on: true, waiting: linked || api ? '' : 'WhatsApp', last: setting('wa_last_event') || null },
    { id: 'bot', name: 'Booking assistant on WhatsApp', when: 'Answers customers day and night', on: setting('wa_bot') === '1', waiting: linked || api ? '' : 'WhatsApp', toggle: true, ask: 'The assistant will start answering customers on WhatsApp by itself. Turn it on?', link: '/admin/settings?tab=whatsapp' },
    { id: 'greetings', name: 'Birthday and anniversary messages', when: 'On the day, between 9 AM and 9 PM', on: setting('happy_auto') === '1', waiting: linked ? '' : 'WhatsApp (linked phone)', toggle: true, ask: 'Greetings and offers will be sent to customers on WhatsApp by themselves. Turn it on?', link: '/admin/customers?view=happy', last: get('SELECT MAX(created_at) t FROM happy_sends WHERE user_id IS NULL').t },
    { id: 'digest', name: 'Daily alert summary to the owner', when: 'Every day at 9 AM on WhatsApp', on: !!setting('alert_whatsapp_to'), waiting: linked ? '' : 'WhatsApp (linked phone)', link: '/admin/settings?tab=integrations', last: setting('alert_digest_date') || null },
    { id: 'otp', name: 'Login OTP by SMS', when: 'When a customer signs in', on: true, waiting: otpLive() ? '' : 'MSG91' },
    { id: 'staff_sms', name: 'Booking and handover SMS to the team', when: 'At once: bookings to Operations and Manager, handovers to Manager', on: setting('staff_sms') === '1', waiting: missing(SERVICES.find((s) => s.id === 'staff_sms')).length ? 'Team SMS (MSG91)' : '', toggle: true, ask: 'Every new booking and handover will send an SMS to the team. MSG91 charges for each one. Turn it on?', last: get(`SELECT MAX(created_at) t FROM staff_sms WHERE status='sent'`).t },
    { id: 'payments', name: 'Online payments added to bookings', when: 'As soon as Razorpay confirms', on: true, waiting: !paid ? 'Razorpay' : hook ? '' : 'Razorpay webhook secret', last: setting('razorpay_last_event') || null },
    { id: 'ads', name: 'Ad spend and clicks updated', when: 'Every 4 hours', on: true, waiting: ads ? '' : 'Meta Ads or Google Ads', last: get('SELECT MAX(synced_at) t FROM campaigns').t },
    { id: 'gps', name: 'Car positions updated', when: 'Whenever a tracker reports', on: true, waiting: gps ? '' : 'GPS trackers', last: gps },
    { id: 'checks', name: 'API keys checked', when: 'Once a day. A key that stops working shows in Alerts', on: true, waiting: SERVICES.some(testable) ? '' : 'Any API key', last: latest },
    { id: 'backup', name: 'Data backup', when: 'Every day', on: true, waiting: '', last: backup ? backup.replace(/^blackgold-|\.db$/g, '') : null },
  ];
}

async function dailyChecks() {
  const old = new Date(Date.now() - 23 * 3600000).toISOString();
  for (const s of SERVICES) if (testable(s)) { const c = lastCheck(s); if (!c || c.at < old) await runCheck(s, true); }
}

export function mountConnections(app, deps) {
  app.get('/api/connections', staff('settings.view'), h(() => ({ services: SERVICES.map(view), automations: automations(deps) })));
  app.post('/api/connections/:id/test', staff('settings.view'), h(async (req) => {
    const s = SERVICES.find((x) => x.id === req.params.id); if (!s?.check) bad('This service has no automatic test', 404);
    if (missing(s).length) bad('Still needed: ' + missing(s).map((k) => KEY_LABEL[k]).join(', '));
    return runCheck(s);
  }));
  app.put('/api/connections/automation/:id', staff('settings.edit'), h((req) => {
    if (!Object.hasOwn(TOGGLES, req.params.id)) bad('This automation cannot be switched here', 404);
    if (typeof req.body.on !== 'boolean') bad('Say whether to switch it on or off');
    setSetting(TOGGLES[req.params.id], req.body.on ? '1' : '0');
  }));
  const job = () => dailyChecks().catch((e) => console.error('connection checks', e.message));
  setTimeout(job, 90000).unref(); setInterval(job, 3600000).unref();
}
