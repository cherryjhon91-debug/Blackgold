import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, get } from './db.js';

const secretFile = path.join(DATA, 'secret.key');
let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48).toString('hex'));
  SECRET = fs.readFileSync(secretFile, 'utf8');
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (msg, status = 400) => { throw new HttpError(status, msg); };

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
export function checkPassword(pw, stored) {
  if (!stored || !pw) return false;
  const [salt, h] = stored.split(':');
  const a = crypto.scryptSync(String(pw), salt, 64);
  const b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const hmac = (text) => crypto.createHmac('sha256', SECRET).update(String(text)).digest('hex');
export function sign(payload, days = 30) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 })).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
}
function verify(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const good = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}

export function staffView(u) {
  const role = get('SELECT * FROM roles WHERE id=?', u.role_id);
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: role?.name || '—', role_id: u.role_id, perms: JSON.parse(role?.permissions || '[]') };
}
export function customerView(c) {
  const { password_hash, ...rest } = c;
  return rest;
}

// Attaches req.staff or req.customer when a valid token is sent (header, or ?token= for <img> tags).
export function identify(req, _res, next) {
  const raw = (req.headers.authorization || '').replace(/^Bearer /, '') || req.query.token;
  const p = verify(raw);
  if (p?.kind === 'staff') {
    const u = get('SELECT * FROM users WHERE id=? AND active=1', p.sub);
    if (u) req.staff = staffView(u);
  } else if (p?.kind === 'customer') {
    const c = get('SELECT * FROM customers WHERE id=?', p.sub);
    if (c) req.customer = customerView(c);
  }
  next();
}

// 'leads.edit' also satisfies 'leads.view'; '*' is the owner.
export const hasPerm = (staff, perm) => {
  if (!staff) return false;
  if (!perm || staff.perms.includes('*') || staff.perms.includes(perm)) return true;
  return perm.endsWith('.view') && staff.perms.includes(perm.replace('.view', '.edit'));
};
export const staff = (perm) => (req, _res, next) => {
  if (!req.staff) return next(new HttpError(401, 'Please sign in'));
  if (!hasPerm(req.staff, perm)) return next(new HttpError(403, 'Your role does not have access to this'));
  next();
};
export const customer = (req, _res, next) => (req.customer ? next() : next(new HttpError(401, 'Please sign in')));

// Small in-memory limiter for login attempts.
const attempts = new Map();
export function limit(key, max = 10, windowMs = 15 * 60000) {
  const t = Date.now();
  const a = (attempts.get(key) || []).filter((x) => t - x < windowMs);
  if (a.length >= max) bad('Too many attempts. Try again in a few minutes.', 429);
  a.push(t);
  attempts.set(key, a);
}
