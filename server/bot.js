// WhatsApp booking assistant. A customer who writes on WhatsApp is asked, one question at a time, for the
// pickup date, time, number of days and the car, and after "YES" the booking is created and confirmed —
// exactly as if it had been made on the website. It is a fixed question-and-answer flow (no AI): it can
// only book what is really free, at the real price.
//
// It steps aside for people: when a team member replies in a chat, or the customer asks for a person,
// the assistant stays quiet in that chat for 12 hours.
import { all, get, run, insert, tx, now, setting, phone10 } from './db.js';
import { busyVehicleIds } from './logic.js';
import { TRIGGER, SMALL_TALK, AGENT, TROUBLE, CHANGE } from './wa-alerts.js';
import { quote, rentalDays } from '../shared/pricing.js';

run(`CREATE TABLE IF NOT EXISTS wa_bot(phone TEXT PRIMARY KEY, step TEXT, data TEXT, paused_until TEXT, updated_at TEXT)`);

const IST = 5.5 * 3600000;
const SESSION_MS = 2 * 3600000;     // an unfinished chat is forgotten after two quiet hours
const PAUSE_HOURS = 12;
const OPEN = 6, CLOSE = 22;         // pickups between 6 am and 10 pm
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CATS = [['hatchback', 'Hatchback'], ['sedan', 'Sedan'], ['suv', 'SUV'], ['muv', '6–8 seater (MUV)']];
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const ist = (d = new Date()) => new Date(new Date(d).getTime() + IST); // read with getUTC* to get Indian clock values
const fromIst = (y, m, d, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h, mi) - IST);
const fmtWhen = (iso) => { const d = ist(iso); const h = d.getUTCHours(); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].replace(/^./, (c) => c.toUpperCase())} ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };


/* ───────── reading what the customer typed ───────── */
function parseDate(text) {
  const t = text.toLowerCase(); const n = ist(); const y = n.getUTCFullYear();
  const day = (off) => { const d = new Date(Date.UTC(y, n.getUTCMonth(), n.getUTCDate() + off)); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
  if (/day after/.test(t)) return day(2);
  if (/\b(tomorrow|tmrw|tmr|tomo)\b/.test(t)) return day(1);
  if (/\b(today|now|tonight)\b/.test(t)) return day(0);
  let d, m, yr; let x;
  if ((x = t.match(/\b(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\s*[/\-.]\s*(\d{2,4}))?\b/))) [d, m, yr] = [+x[1], +x[2], x[3] && +x[3]];
  else if ((x = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*(\d{4}))?/))) [d, m, yr] = [+x[1], MONTHS.indexOf(x[2]) + 1, x[3] && +x[3]];
  else if ((x = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/))) [d, m, yr] = [+x[2], MONTHS.indexOf(x[1]) + 1, x[3] && +x[3]];
  else return null;
  if (yr && yr < 100) yr += 2000;
  const today = Date.UTC(y, n.getUTCMonth(), n.getUTCDate());
  if (!yr) yr = Date.UTC(y, m - 1, d) < today ? y + 1 : y; // "5 Jan" said in December means next January
  const chk = new Date(Date.UTC(yr, m - 1, d));
  if (chk.getUTCMonth() !== m - 1 || chk.getUTCDate() !== d) return null; // 31 Feb and the like
  return [yr, m, d];
}
function parseTime(text) {
  const t = text.toLowerCase();
  if (/\bnoon\b/.test(t)) return [12, 0];
  const x = t.match(/\b(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (!x) return /morning/.test(t) ? [9, 0] : /afternoon/.test(t) ? [14, 0] : /evening/.test(t) ? [18, 0] : null;
  let h = +x[1]; const mi = x[2] ? +x[2] : 0; const ap = x[3]?.[0];
  if (h > 23 || mi > 59) return null;
  if (ap === 'p' && h < 12) h += 12; else if (ap === 'a' && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 5) h += 12; // "4" with no am/pm is taken as the afternoon
  return [h, mi];
}
function parseDays(text) {
  const t = text.toLowerCase().replace(/\bone\b|\ba\b/, '1').replace(/\btwo\b/, '2').replace(/\bthree\b/, '3');
  const x = t.match(/(\d{1,3})\s*(day|week|wk|month)?/); if (!x) return null;
  const n = +x[1] * (/week|wk/.test(x[2] || '') ? 7 : /month/.test(x[2] || '') ? 30 : 1);
  return n >= 1 && n <= 365 ? n : null;
}
const choice = (text, max) => { const x = text.match(/\d{1,2}/); const n = x ? +x[0] : 0; return n >= 1 && n <= max ? n : 0; };

/* ───────── the conversation ───────── */
export function makeBot({ publicFleet, createBooking, tiers, companyInfo, onBooked = () => {} }) {
  const load = (key) => { const r = get('SELECT * FROM wa_bot WHERE phone=?', key); return r ? { ...r, data: JSON.parse(r.data || '{}') } : null; };
  const save = (key, step, data) => run(`INSERT INTO wa_bot(phone,step,data,updated_at) VALUES(?,?,?,?) ON CONFLICT(phone) DO UPDATE SET step=excluded.step, data=excluded.data, updated_at=excluded.updated_at`, key, step, JSON.stringify(data || {}), now());
  const co = () => companyInfo();
  const place = (v) => get('SELECT * FROM locations WHERE name=?', v.location) || {}; // the branch the car is kept at
  const END = '\n\nReply *MENU* to start again or *AGENT* to talk to our team.';

  const askDate = (key, name) => { save(key, 'date', {}); return [`Hi${name ? ' ' + name.split(' ')[0] : ''}! 👋 Welcome to *${co().company_name || 'Black Gold Rent A Car'}* — self-drive cars.\n\nI can book your car right here in a minute.\n\n*When do you want to pick up the car?*\nReply with the date — for example: *tomorrow*, *15 Dec* or *15/12/2026*.\n\n(Reply *AGENT* any time to talk to our team.)`]; };
  const freeGroups = (d) => publicFleet(d.start_at, d.end_at).filter((g) => g.available > 0);
  const askType = (key, d) => {
    const groups = freeGroups(d);
    if (!groups.length) { save(key, 'date', {}); return [`Sorry, every car is booked from ${fmtWhen(d.start_at)} for ${d.days} day${d.days > 1 ? 's' : ''}. 😔\n\nPlease send another *pickup date* to try again.` + END]; }
    const cats = CATS.map(([v, l]) => [v, l, groups.filter((g) => g.category === v)]).filter((c) => c[2].length);
    save(key, 'type', { ...d, cats: cats.map((c) => c[0]) });
    return [`*${fmtWhen(d.start_at)}* → *${fmtWhen(d.end_at)}* (${d.days} day${d.days > 1 ? 's' : ''}) ✅\n\n*Which type of car?* Reply with the number:\n\n${cats.map(([, l, g], i) => `*${i + 1}.* ${l} — from ${inr(Math.min(...g.map((x) => quote(x, tiers(), d.days).rate_per_day)))}/day`).join('\n')}\n*${cats.length + 1}.* Show all cars`];
  };
  const askCar = (key, d, cat) => {
    const groups = freeGroups(d).filter((g) => !cat || g.category === cat).sort((a, b) => a.daily_rate - b.daily_rate).slice(0, 25);
    if (!groups.length) return askType(key, d);
    save(key, 'car', { ...d, cat, options: groups.map((g) => g.ids) });
    const line = (g, i) => { const q = quote(g, tiers(), d.days); return `*${i + 1}.* ${g.brand} ${g.model}${g.variant ? ' ' + g.variant : ''} ${g.year || ''} · ${g.transmission} · ${g.fuel} · ${g.seats} seats · 📍 ${g.location || 'Hyderabad'}\n     ${inr(q.rate_per_day)}/day → *${inr(q.rental)}* for ${d.days} day${d.days > 1 ? 's' : ''}`; };
    return [`Cars free for your dates. *Reply with the number* of the car you want:\n\n${groups.map(line).join('\n\n')}\n\n(Reply *0* to choose another type.)`];
  };
  const summary = (d, v, name) => {
    const q = quote(v, tiers(), d.days);
    return `Please check your booking:\n\n🚗 *${v.brand} ${v.model}${v.variant ? ' ' + v.variant : ''}* (${v.year}, ${v.transmission}, ${v.fuel})\n📅 Pickup: *${fmtWhen(d.start_at)}*\n📅 Return: *${fmtWhen(d.end_at)}*\n📍 Pickup at: *${v.location || 'Hyderabad'}*\n👤 Name: *${name}*\n\n💰 Rent: ${inr(q.rate_per_day)} × ${d.days} day${d.days > 1 ? 's' : ''} = *${inr(q.rental)}*${q.deposit ? `\n🔒 Refundable deposit: ${inr(q.deposit)}` : ''}\n🛣 Included: ${q.km_limit} km (extra ${inr(q.extra_km_rate)}/km)\n\nNo payment now — you pay at pickup.\n\nReply *YES* to confirm or *NO* to cancel.`;
  };
  // one car of the chosen kind that is really free for the dates (checked again at every step, and once more inside the final save)
  const pickFree = (d, ids) => { const busy = busyVehicleIds(d.start_at, d.end_at); return all(`SELECT * FROM vehicles WHERE id IN(${ids.map(Number).join(',')}) AND status NOT IN('maintenance','inactive')`).find((v) => !busy.has(v.id)) || null; };

  // Returns the replies to send. dry = the "try it" box in the admin: everything is real except that no booking is saved.
  function handle(phoneRaw, name, text, { dry = false } = {}) {
    const phone = phone10(phoneRaw); const key = (dry ? 'test:' : '') + phone; const msg = String(text || '').trim(); const low = msg.toLowerCase();
    let s = load(key);
    if (s?.paused_until && s.paused_until > now() && !dry) return [];
    if (s && Date.now() - new Date(s.updated_at) > SESSION_MS) s = null;
    const active = s && s.step && s.step !== 'idle';
    const cust = get('SELECT * FROM customers WHERE phone=?', phone);

    const forTeam = TROUBLE.test(low) || (!active && CHANGE.test(low)); // not something the assistant can do: hand it over
    if (forTeam || AGENT.test(low)) {
      run(`INSERT INTO wa_bot(phone,step,data,paused_until,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET step='idle', data='{}', paused_until=excluded.paused_until, updated_at=excluded.updated_at`, key, 'idle', '{}', new Date(Date.now() + PAUSE_HOURS * 3600000).toISOString(), now());
      return [`${forTeam ? 'I have passed this to our team. They' : 'Sure — our team'} will reply to you here shortly. 🙏${co().phone ? `\nYou can also call us on ${co().phone}.` : ''}`];
    }
    if (/^\s*(menu|restart|start|new|book|booking|hi|hello|hey|hii+|namaste)\b/.test(low) && (active || /^\s*(menu|restart|start|new|book|booking)\b/.test(low) || setting('wa_bot_mode') === 'all')) return askDate(key, cust?.name || name);
    if (/\b(my booking|status|booking details)\b/.test(low)) {
      const mine = cust ? all(`SELECT b.code, b.status, b.start_at, b.end_at, v.brand, v.model FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id WHERE b.customer_id=? AND b.status IN('confirmed','active') ORDER BY b.start_at LIMIT 5`, cust.id) : [];
      return [mine.length ? `Your bookings:\n\n${mine.map((b) => `*${b.code}* · ${b.brand} ${b.model}\n${fmtWhen(b.start_at)} → ${fmtWhen(b.end_at)} (${b.status === 'active' ? 'on trip' : 'confirmed'})`).join('\n\n')}` + END : 'I could not find an upcoming booking on this number.' + END];
    }
    if (!active) {
      if (SMALL_TALK.test(msg) || /^\[.*\]$/.test(msg)) return []; // "ok", or a photo / voice message
      return setting('wa_bot_mode') === 'all' || TRIGGER.test(msg) ? askDate(key, cust?.name || name) : [];
    }

    const d = s.data;
    if (s.step === 'date') {
      const x = parseDate(msg); if (!x) return ['I did not catch the date. Please reply like *tomorrow*, *15 Dec* or *15/12/2026*.'];
      const n = ist(); const today = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()); const when = Date.UTC(x[0], x[1] - 1, x[2]);
      if (when < today) return ['That date has already passed. Please send a date from today onwards.'];
      if (when > today + 180 * 86400000) return ['We take bookings up to 6 months ahead. Please send a nearer date.'];
      save(key, 'time', { date: x });
      return [`*What time will you pick up the car?*\nReply like *10 am* or *6:30 pm*. (Pickups are between ${OPEN} am and ${CLOSE - 12} pm.)`];
    }
    if (s.step === 'time') {
      const x = parseTime(msg); if (!x) return ['Please reply with the time, like *10 am* or *6:30 pm*.'];
      if (x[0] < OPEN || x[0] > CLOSE || (x[0] === CLOSE && x[1] > 0)) return [`Pickups are between ${OPEN} am and ${CLOSE - 12} pm. Please send a time in that window.`];
      const start = fromIst(d.date[0], d.date[1], d.date[2], x[0], x[1]);
      if (start < Date.now() + 30 * 60000) return ['That time is too soon or already over. Please send a time at least 30 minutes from now, or reply *MENU* to pick another date.'];
      save(key, 'days', { start_at: start.toISOString() });
      return ['*For how many days do you need the car?*\nReply with a number — for example *3*, or *1 week*, *1 month*.'];
    }
    if (s.step === 'days') {
      const n = parseDays(msg); if (!n) return ['Please reply with the number of days, for example *3*.'];
      return askType(key, { start_at: d.start_at, end_at: new Date(new Date(d.start_at).getTime() + n * 86400000).toISOString(), days: n });
    }
    if (s.step === 'type') {
      const n = choice(msg, d.cats.length + 1);
      const byWord = CATS.find(([v, l]) => low.includes(v) || low.includes(l.toLowerCase().split(' ')[0]))?.[0];
      if (!n && !byWord) return [`Please reply with a number from 1 to ${d.cats.length + 1}.`];
      return askCar(key, d, byWord && d.cats.includes(byWord) ? byWord : n > d.cats.length ? '' : d.cats[n - 1]);
    }
    if (s.step === 'car') {
      if (/^\s*0\s*$/.test(msg)) return askType(key, d);
      const n = choice(msg, d.options.length); if (!n) return [`Please reply with the number of the car (1 to ${d.options.length}), or *0* to choose another type.`];
      const v = pickFree(d, d.options[n - 1]);
      if (!v) return ['Sorry, that car was just booked by someone else. 😔', ...askCar(key, d, d.cat)];
      if (cust) { save(key, 'confirm', { ...d, ids: d.options[n - 1], name: cust.name }); return [summary(d, v, cust.name)]; }
      save(key, 'name', { ...d, ids: d.options[n - 1], suggest: name || '' });
      return [`Good choice! *${v.brand} ${v.model}* 👍\n\n*What name should the booking be in?*\nReply with your full name${name ? ` (or reply *1* to use “${name}”)` : ''}.`];
    }
    if (s.step === 'name') {
      const nm = /^\s*1\s*$/.test(msg) && d.suggest ? d.suggest : msg.replace(/[^\p{L} .'-]/gu, '').trim();
      if (nm.length < 3) return ['Please reply with your full name.'];
      const v = pickFree(d, d.ids); if (!v) return ['Sorry, that car was just booked by someone else. 😔', ...askCar(key, d, d.cat)];
      save(key, 'confirm', { ...d, name: nm.slice(0, 60) });
      return [summary(d, v, nm.slice(0, 60))];
    }
    if (s.step === 'confirm') {
      if (/^\s*(no|n|cancel|nahi|vaddu)\b/.test(low)) { save(key, 'idle', {}); return ['No problem — nothing was booked.' + END]; }
      if (!/^\s*(yes|y|ok|okay|confirm|haan|ha|avunu|sare|yes please|👍)\b/.test(low)) return ['Reply *YES* to confirm the booking or *NO* to cancel.'];
      if (dry) { save(key, 'idle', {}); return ['✅ (Test only — no booking was saved.) A real customer would now get the confirmation with the booking number, and the booking would appear in Bookings and on the Handover desk.']; }
      const done = tx(() => {
        const v = pickFree(d, d.ids); if (!v) return null;
        const c = get('SELECT id FROM customers WHERE phone=?', phone) || { id: insert('customers', { name: d.name, phone }) };
        const id = createBooking({ customer_id: c.id, vehicle: v, start_at: d.start_at, end_at: d.end_at, status: 'confirmed', source: 'whatsapp', notes: 'Booked on WhatsApp by the booking assistant' });
        return { v, b: get('SELECT * FROM bookings WHERE id=?', id) };
      });
      if (!done) return ['Sorry, that car was just booked by someone else. 😔', ...askCar(key, d, d.cat)];
      save(key, 'idle', {}); onBooked({ phone: phoneRaw, booking: done.b, vehicle: done.v, name: d.name });
      const { v, b } = done; const site = setting('site_url'); const q = quote(v, tiers(), rentalDays(b.start_at, b.end_at));
      return [`✅ *Booking confirmed!*\n\nBooking no: *${b.code}*\n🚗 ${v.brand} ${v.model}${v.variant ? ' ' + v.variant : ''} (${v.color || ''})\n📅 Pickup: ${fmtWhen(b.start_at)}\n📅 Return: ${fmtWhen(b.end_at)}\n💰 Rent: ${inr(q.rental)}${b.deposit_amount ? ` + refundable deposit ${inr(b.deposit_amount)}` : ''} — pay at pickup\n\n📍 Pickup: ${place(v).address || co().address || v.location || 'our office'}${place(v).map_url ? `\n🗺 ${place(v).map_url}` : ''}${place(v).phone || co().phone ? `\n📞 ${place(v).phone || co().phone}` : ''}\n\nPlease bring your *original driving licence and Aadhaar*.${site ? `\nTo save time, upload them before you come: ${site}/account` : ''}\n\nThank you for choosing ${co().company_name || 'Black Gold'}! 🙏`];
    }
    return [];
  }

  // Is the assistant in the middle of its questions with this number, and what does it know so far?
  const progress = (phoneRaw) => { const s = load(phone10(phoneRaw)); return s && s.step && s.step !== 'idle' && !(s.paused_until > now()) && Date.now() - new Date(s.updated_at) <= SESSION_MS ? s.data : null; };

  return { handle, progress };
}

// A person from the team is handling this chat: the assistant keeps out of it for a while.
export function pauseBot(phoneRaw, hours = PAUSE_HOURS) {
  const phone = phone10(phoneRaw); if (phone.length !== 10) return;
  run(`INSERT INTO wa_bot(phone,step,data,paused_until,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET step='idle', data='{}', paused_until=excluded.paused_until, updated_at=excluded.updated_at`, phone, 'idle', '{}', new Date(Date.now() + hours * 3600000).toISOString(), now());
}
export const resumeBot = (phoneRaw) => run(`UPDATE wa_bot SET paused_until=NULL WHERE phone=?`, phone10(phoneRaw));
