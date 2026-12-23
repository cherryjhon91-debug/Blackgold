// DigiLocker: the customer signs in at the government's own page and allows us to read their driving licence and Aadhaar.
// Follows "Requester - Meri Pehchaan API Specification v2.3" (OAuth 2.0 with PKCE). Needs the partner keys from
// Admin Settings → API keys. Without them the section shows "available soon": there is deliberately no practice mode,
// because made-up identity data must never end up in a real KYC record.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, get, run, insert, update, now, setting, tx, UPLOADS } from './db.js';
import { bad, customer, staff, limit } from './auth.js';

db.exec(`
CREATE TABLE IF NOT EXISTS digilocker_sessions(state TEXT PRIMARY KEY, customer_id INTEGER NOT NULL, verifier TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS digilocker_links(customer_id INTEGER PRIMARY KEY REFERENCES customers(id), name TEXT, dob TEXT, gender TEXT, address TEXT, aadhaar_last4 TEXT, dl_number TEXT, dl_name TEXT, dl_expiry TEXT, linked_at TEXT);
`);

const BASE = process.env.DIGILOCKER_BASE || 'https://digilocker.meripehchaan.gov.in/public'; // the variable is only for testing
export const DL_KEYS = ['digilocker_client_id', 'digilocker_client_secret'];
export const DL_KINDS = ['digilocker_dl', 'digilocker_photo'];
const redirectUri = () => setting('site_url') + '/account'; // must be registered in the DigiLocker partner portal exactly like this
export const digilockerReady = () => !!(setting('digilocker_client_id') && setting('digilocker_client_secret') && setting('site_url'));
export const digilockerLink = (customerId) => get('SELECT * FROM digilocker_links WHERE customer_id=?', customerId) || null;
export const maskedAadhaar = (link) => (link?.aadhaar_last4 ? 'XXXXXXXX' + link.aadhaar_last4 : null);
const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };

/* ───────── Small XML reader: these documents keep everything in attributes ───────── */
const unxml = (s) => s.replace(/&(#x?[\da-f]+|amp|lt|gt|quot|apos);/gi, (_m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]));
function attrs(xml, tag) {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}(\\s[^>]*)`)); const out = {};
  for (const a of (m?.[1] || '').matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[a[1]] = unxml(a[2] ?? a[3]).trim();
  return out;
}
export function isoDate(v) {
  const s = String(v || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[0];
  if ((m = s.match(/^(\d{2})[-/.]?(\d{2})[-/.]?(\d{4})$/))) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}
export function readAadhaar(xml) {
  const uid = attrs(xml, 'UidData').uid || ''; const poi = attrs(xml, 'Poi'); const poa = attrs(xml, 'Poa');
  const photo = xml.match(/<(?:\w+:)?Pht[^>]*>([\s\S]*?)</)?.[1]?.replace(/\s/g, '');
  return { last4: uid.match(/(\d{4})$/)?.[1] || null, name: poi.name || null, dob: isoDate(poi.dob), gender: poi.gender || null, city: poa.vtc || poa.dist || null,
    address: [...new Set([poa.house, poa.street, poa.lm, poa.loc, poa.vtc, poa.dist, poa.state, poa.pc].filter(Boolean))].join(', ') || null, photo: photo || null };
}
export function readLicence(xml) {
  const c = attrs(xml, 'Certificate');
  return { number: c.number || null, expiry: isoDate(c.expiryDate), name: attrs(xml, 'Person').name || null };
}

/* ───────── Talking to DigiLocker ───────── */
async function call(url, token) {
  const r = await fetch(BASE + url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${url.split('/').slice(0, 5).join('/')} answered ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  // DigiLocker signs each document with our secret: a wrong signature means it was changed on the way.
  const sig = r.headers.get('hmac');
  if (sig && sig !== crypto.createHmac('sha256', setting('digilocker_client_secret')).update(buf).digest('base64')) throw new Error('DigiLocker document failed the integrity check');
  return { buf, mime: (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
}
const attempt = (what, p) => p.catch((e) => { console.error('digilocker', what, e.message); return null; }); // one missing document must not stop the other

async function exchange(code, verifier) {
  const r = await fetch(BASE + '/oauth2/2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(25000),
    body: new URLSearchParams({ code, grant_type: 'authorization_code', client_id: setting('digilocker_client_id'), client_secret: setting('digilocker_client_secret'), redirect_uri: redirectUri(), code_verifier: verifier }) }).catch(() => null);
  const data = await r?.json().catch(() => ({}));
  if (!r?.ok || !data?.access_token) { console.error('digilocker token', r?.status, data?.error); bad('DigiLocker did not complete the sign-in. Please try again.', 502); }
  return data.access_token;
}
const FILE_EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png' };
function saveFile(customerId, kind, buf, mime, name) {
  const ext = FILE_EXT[mime]; if (!ext || !buf.length) return;
  const file = crypto.randomBytes(12).toString('hex') + ext;
  fs.writeFileSync(path.join(UPLOADS, file), buf);
  const id = insert('files', { path: file, mime, name: name + ext, size: buf.length, visibility: 'private', owner_kind: 'customer', owner_id: customerId });
  insert('customer_docs', { customer_id: customerId, kind, file_id: id });
}

export function mountDigilocker(app, { eraseDoc, kycComplete }) {
  app.post('/api/me/digilocker/start', customer, h((req) => {
    if (!digilockerReady()) bad('DigiLocker is not available yet. Please upload photos of your documents.');
    if (req.customer.kyc_status === 'verified') bad('Your KYC is already verified.');
    limit('dl:' + req.customer.id, 10);
    const state = crypto.randomBytes(24).toString('base64url'); const verifier = crypto.randomBytes(48).toString('base64url');
    run('DELETE FROM digilocker_sessions WHERE customer_id=? OR expires_at<?', req.customer.id, now());
    run('INSERT INTO digilocker_sessions(state,customer_id,verifier,expires_at) VALUES(?,?,?,?)', state, req.customer.id, verifier, new Date(Date.now() + 20 * 60000).toISOString());
    return { url: `${BASE}/oauth2/1/authorize?` + new URLSearchParams({ response_type: 'code', client_id: setting('digilocker_client_id'), redirect_uri: redirectUri(), state, scope: 'openid', purpose: 'kyc',
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }) };
  }));
  // The page sends back the code DigiLocker gave it. The state must belong to the signed-in customer, so nobody can be
  // tricked into attaching their documents to another person's account.
  app.post('/api/me/digilocker/finish', customer, h(async (req) => {
    const cid = req.customer.id; limit('dlf:' + cid, 20);
    const s = get('SELECT * FROM digilocker_sessions WHERE state=? AND customer_id=?', String(req.body.state || ''), cid);
    if (!s || s.expires_at < now()) bad('This DigiLocker request has expired. Please start again.');
    run('DELETE FROM digilocker_sessions WHERE state=?', s.state);
    if (!digilockerReady()) bad('DigiLocker is not available right now.');
    if (req.customer.kyc_status === 'verified') bad('Your KYC is already verified.');
    if (!req.body.code) bad('DigiLocker did not share any documents.');
    const token = await exchange(String(req.body.code), s.verifier);
    try {
      const [user, aadhaar, issued] = await Promise.all([
        attempt('user', call('/oauth2/1/user', token).then((r) => JSON.parse(r.buf))),
        attempt('aadhaar', call('/oauth2/3/xml/eaadhaar', token).then((r) => readAadhaar(r.buf.toString('utf8')))),
        attempt('issued', call('/oauth2/2/files/issued', token).then((r) => JSON.parse(r.buf).items || [])),
      ]);
      const uri = String((issued || []).find((d) => d.doctype === 'DRVLC')?.uri || '').trim();
      const [licence, pdf] = uri ? await Promise.all([
        attempt('licence', call('/oauth2/1/xml/uri/' + encodeURIComponent(uri), token).then((r) => readLicence(r.buf.toString('utf8')))),
        attempt('licence file', call('/oauth2/1/file/uri/' + encodeURIComponent(uri), token)),
      ]) : [null, null];
      const dlNumber = licence?.number || uri.split('-DRVLC-')[1] || null;
      if (!aadhaar?.last4 && !dlNumber) bad('DigiLocker did not share a driving licence or Aadhaar. Add them to your DigiLocker, or allow both on the consent page, then try again.');
      const fresh = get('SELECT kyc_status, address, city FROM customers WHERE id=?', cid);
      if (fresh.kyc_status === 'verified') bad('Your KYC is already verified.'); // the team verified it while DigiLocker was open
      tx(() => {
        for (const k of DL_KINDS) eraseDoc(cid, k);
        run('DELETE FROM digilocker_links WHERE customer_id=?', cid);
        run('INSERT INTO digilocker_links(customer_id,name,dob,gender,address,aadhaar_last4,dl_number,dl_name,dl_expiry,linked_at) VALUES(?,?,?,?,?,?,?,?,?,?)', cid,
          aadhaar?.name || user?.name || null, aadhaar?.dob || isoDate(user?.dob), aadhaar?.gender || user?.gender || null, aadhaar?.address || null, aadhaar?.last4 || null, dlNumber, licence?.name || null, licence?.expiry || null, now());
        if (pdf) saveFile(cid, 'digilocker_dl', pdf.buf, pdf.mime, 'driving-licence');
        if (aadhaar?.photo) saveFile(cid, 'digilocker_photo', Buffer.from(aadhaar.photo, 'base64'), 'image/jpeg', 'aadhaar-photo');
        update('customers', cid, { dl_number: dlNumber || undefined, dl_expiry: licence?.expiry || undefined, dob: aadhaar?.dob || isoDate(user?.dob) || undefined,
          aadhaar_number: aadhaar?.last4 ? 'XXXXXXXX' + aadhaar.last4 : undefined, address: fresh.address || aadhaar?.address || undefined, city: fresh.city || aadhaar?.city || undefined });
        if (kycComplete(cid)) update('customers', cid, { kyc_status: 'submitted', kyc_note: null }); // our team still checks it before the first handover
      });
      return { licence: !!dlNumber, aadhaar: !!aadhaar?.last4, submitted: kycComplete(cid) };
    } finally { // we never keep the access: it is given back as soon as the documents are read
      fetch(BASE + '/oauth2/1/revoke', { method: 'POST', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${setting('digilocker_client_id')}:${setting('digilocker_client_secret')}`).toString('base64') }, body: new URLSearchParams({ token }) }).catch(() => {});
    }
  }));
  // Staff: erase what came from DigiLocker (the licence file, the Aadhaar photo and the stored details).
  app.delete('/api/customers/:id/digilocker', staff('customers.edit'), h((req) => { tx(() => { for (const k of DL_KINDS) eraseDoc(req.params.id, k); run('DELETE FROM digilocker_links WHERE customer_id=?', req.params.id); }); }));
}
