// Finds old rentals by date. The Customers page shows it with a month calendar, the Bookings page without.
// Each day shows how many bookings were running on it. Tap a day to see that day; tap a later day to make a range.
import { useState } from 'react';
import Icon from '../components/icons.jsx';
import { useData } from '../lib/api.js';
import { fmtDate, today } from '../lib/format.js';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const startOfMonth = (off = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + off, 1); };
const PRESETS = [
  ['Today', () => [today(), today()]],
  ['This month', () => [ymd(startOfMonth()), ymd(new Date(startOfMonth(1) - 1))]],
  ['Last month', () => [ymd(startOfMonth(-1)), ymd(new Date(startOfMonth() - 1))]],
  ['Last 3 months', () => [ymd(startOfMonth(-3)), today()]],
  ['This year', () => [`${new Date().getFullYear()}-01-01`, today()]],
  ['Last year', () => [`${new Date().getFullYear() - 1}-01-01`, `${new Date().getFullYear() - 1}-12-31`]],
];

export default function DateFinder({ from, to, onChange, status = '', calendar = true }) {
  const [month, setMonth] = useState(() => (from || today()).slice(0, 7));
  const { data: counts } = useData(calendar ? `/bookings/calendar?month=${month}&status=${status}` : null);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1); const days = new Date(y, m, 0).getDate(); const lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const move = (n) => { const d = new Date(y, m - 1 + n, 1); setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  const set = (f, t) => { onChange(f, t); if (f) setMonth(f.slice(0, 7)); };
  const pick = (d) => { if (from && from === to && d > from) set(from, d); else if (from === d && to === d) set('', ''); else set(d, d); };
  const thisYear = new Date().getFullYear(); const years = Array.from({ length: thisYear - 2017 }, (_, i) => thisYear + 1 - i);
  return (
    <section className={'card datefinder' + (calendar ? '' : ' no-cal')} aria-label="Find bookings by date">
      {calendar && <div className="df-cal">
        <div className="df-head">
          <button type="button" className="iconbtn" onClick={() => move(-1)} aria-label="Previous month"><Icon name="chevL" /></button>
          <select className="input" value={m} onChange={(e) => setMonth(`${y}-${pad(e.target.value)}`)} aria-label="Month">{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
          <select className="input" value={y} onChange={(e) => setMonth(`${e.target.value}-${pad(m)}`)} aria-label="Year">{years.map((n) => <option key={n}>{n}</option>)}</select>
          <button type="button" className="iconbtn" onClick={() => move(1)} aria-label="Next month"><Icon name="chevR" /></button>
        </div>
        <div className="df-grid" role="grid">
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d} className="df-dow">{d}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={'e' + i} />)}
          {Array.from({ length: days }, (_, i) => {
            const d = `${month}-${pad(i + 1)}`; const n = counts?.[d] || 0; const on = from && d >= from && d <= (to || from);
            return <button type="button" key={d} className={'df-day' + (on ? ' on' : '') + (d === today() ? ' today' : '') + (n ? ' has' : '')} onClick={() => pick(d)} aria-pressed={!!on} aria-label={`${fmtDate(d)}: ${n} booking${n === 1 ? '' : 's'}`}>{i + 1}{n > 0 && <i>{n}</i>}</button>;
          })}
        </div>
      </div>}
      <div className="df-side">
        <b>Find by date</b>
        <p className="small muted" style={{ margin: 0 }}>{calendar ? 'The small number on a day is how many bookings were running that day. Tap a day; tap a later day to choose a range. Use the year box to jump back to old bookings.' : 'Shows the bookings that were running on the dates you choose.'}</p>
        <div className="df-range">
          <label className="field"><span>From</span><input className="input" type="date" value={from} max={to || undefined} onChange={(e) => set(e.target.value, to && e.target.value ? to : e.target.value)} /></label>
          <label className="field"><span>To</span><input className="input" type="date" value={to} min={from || undefined} onChange={(e) => set(from || e.target.value, e.target.value)} /></label>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>{PRESETS.map(([name, fn]) => <button type="button" key={name} className="btn sm" onClick={() => set(...fn())}>{name}</button>)}</div>
        {from ? <div className="row between wrap df-now"><span>Showing <b>{from === to ? fmtDate(from) : `${fmtDate(from)} → ${fmtDate(to)}`}</b></span><button type="button" className="btn sm ghost" onClick={() => set('', '')}>Clear dates</button></div> : <span className="small dim">No date chosen — showing everything.</span>}
      </div>
    </section>
  );
}
