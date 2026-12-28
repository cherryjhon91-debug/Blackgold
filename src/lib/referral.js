// A visitor who opens a friend's link carries ?ref=<code>. It is remembered for 30 days and filled in when they sign up.
const KEY = 'bg_ref';
try { const c = (new URLSearchParams(location.search).get('ref') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20); if (c) localStorage.setItem(KEY, JSON.stringify({ code: c, at: Date.now() })); } catch { /* private window */ }
export function invitedBy() { try { const r = JSON.parse(localStorage.getItem(KEY) || 'null'); return r && Date.now() - r.at < 30 * 86400000 ? r.code : ''; } catch { return ''; } }
export function forgetInvite() { try { localStorage.removeItem(KEY); } catch { /* private window */ } }
