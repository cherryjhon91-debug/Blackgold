// Which alerts this person has already looked at, kept on this device. The red number counts only the ones they have not
// seen, so it clears when the Alerts page opens and comes back for a new alert or one that has become more serious.
const KEY = 'bg_alerts_seen_';

// Wording that changes by itself (a growing rent total, days left) must not make an old alert look new.
function identity(a) {
  const count = /^(\d+) /.exec(a.title); // "3 KYC checks waiting": new only when the number goes up
  const name = a.type === 'due' ? '' : a.type === 'emi' ? a.title + a.detail.replace(/\s*\([^)]*\)$/, '') : count ? '' : a.title;
  // Two counted alerts can share a page (new leads, follow-ups due), so severity keeps them apart.
  return { id: [a.type, a.link, a.severity, name].join('|'), n: count ? Number(count[1]) : 1 };
}

export function loadSeen(userId) {
  try { return JSON.parse(localStorage.getItem(KEY + userId)) || {}; } catch { return {}; }
}
function save(userId, seen) { try { localStorage.setItem(KEY + userId, JSON.stringify(seen)); } catch { /* private window */ } }

export const unseen = (alerts, seen) => alerts.filter((a) => { const { id, n } = identity(a); return a.severity !== 'info' && n > (seen[id] || 0); });

// With all=true every current alert becomes seen. Otherwise solved alerts are forgotten, so they count again if they return.
export function updateSeen(userId, seen, alerts, all) {
  const next = {};
  for (const a of alerts) { const { id, n } = identity(a); const v = all ? n : Math.min(n, seen[id] || 0); if (v) next[id] = Math.max(v, next[id] || 0); }
  if (JSON.stringify(next) === JSON.stringify(seen)) return seen;
  save(userId, next);
  return next;
}
