import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import { Badge, Empty, ExportButton, Loading, Stat, Table, Tabs } from '../components/ui.jsx';
import { BarChart, HBars, LineChart, SCOPE_LINE, SERIES } from '../components/charts.jsx';
import { useData } from '../lib/api.js';
import { inr, inrShort, num, fmtDate, fmtDay, fmtDateTime, fmtMonth, cap, today, PAY_MODES, STATUS_LABEL, reached } from '../lib/format.js';

const PAY_LABEL = { deposit: 'Deposit', rental: 'Rent', deposit_refund: 'Deposit refund', refund: 'Rent refund' };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const VIEWS = [['date', 'Date wise'], ['day', 'Day wise'], ['week', 'Week wise'], ['month', 'Month wise'], ['car', 'Car wise']];
const HEAD = { date: 'Date', day: 'Day of the week', week: 'Week', month: 'Month', car: 'Car' };
const SUMS = ['bookings', 'cancelled', 'revenue', 'deposits', 'deposits_refunded'];

// Dates are handled as plain YYYY-MM-DD text, counted in UTC so no time zone can shift them.
const plus = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const weekday = (day) => (new Date(day).getUTCDay() + 6) % 7; // Monday = 0
const money = (n) => (n < 0 ? '− ' : '') + inr(Math.abs(n));
const amount = (n) => (n ? money(n) : <span className="dim">—</span>);
const count = (n) => (n ? <b>{num(n)}</b> : <span className="dim">0</span>);
const whole = (n) => (Number.isInteger(n) ? num(n) : '');
const modeName = (m) => (m === 'deposit_adjust' ? 'From deposit' : PAY_MODES.find((x) => x.value === m)?.label || cap(m || '—'));
export const span = (a, b) => (a === b ? fmtDate(a) : `${a.slice(0, 4) === b.slice(0, 4) ? fmtDay(a) : fmtDate(a)} – ${fmtDate(b)}`);

export function presets() {
  const t = today(); const month = t.slice(0, 8) + '01'; const lastEnd = plus(month, -1);
  return [['Today', t, t], ['Yesterday', plus(t, -1), plus(t, -1)], ['This week', plus(t, -weekday(t)), t], ['This month', month, t], ['Last month', lastEnd.slice(0, 8) + '01', lastEnd], ['This year', t.slice(0, 5) + '01-01', t], ['All time', '', '']];
}

// Every date of the period, quiet ones too, so a date without a booking shows 0 instead of going missing.
function fillDays(days, from, to) {
  const last = days.at(-1)?.date; const t = today(); const known = Object.fromEntries(days.map((d) => [d.date, d]));
  const start = from || days[0]?.date || t; let end = to && to < t ? to : t; if (last > end) end = last;
  const out = [];
  for (let d = start; d <= end && out.length < 4000; d = plus(d, 1)) out.push(known[d] || { date: d, bookings: 0, cancelled: 0, revenue: 0, deposits: 0, deposits_refunded: 0 });
  return out;
}
function group(days, by) {
  if (by === 'date') return days.map((d) => ({ ...d, id: d.date, from: d.date, to: d.date, name: fmtDate(d.date), note: WEEKDAYS[weekday(d.date)], label: fmtDay(d.date) }));
  const out = new Map();
  for (const d of days) {
    const w = weekday(d.date); const key = by === 'day' ? w : by === 'week' ? plus(d.date, -w) : d.date.slice(0, 7);
    const g = out.get(key) || { id: key, from: d.date, n: 0, bookings: 0, cancelled: 0, revenue: 0, deposits: 0, deposits_refunded: 0 };
    for (const k of SUMS) g[k] += d[k]; g.scope = (g.scope || 0) + d.scope;
    g.to = d.date; g.n++; out.set(key, g);
  }
  const rows = [...out.values()].map((g) => {
    if (by === 'day') return { ...g, name: WEEKDAYS[g.id], note: `${g.n} ${g.n === 1 ? 'day' : 'days'} in this period`, label: WEEKDAYS[g.id].slice(0, 3) };
    if (by === 'week') return { ...g, name: span(g.from, g.to), note: g.n < 7 ? `${g.n} ${g.n === 1 ? 'day' : 'days'}` : 'Monday to Sunday', label: fmtDay(g.from) };
    return { ...g, name: fmtMonth(g.id), note: span(g.from, g.to), label: fmtMonth(g.id) };
  });
  return by === 'day' ? rows.sort((a, b) => a.id - b.id) : rows;
}

const Chart = ({ title, rows, field, fmt, color, target }) => (
  <div className="card pad stack"><h3>{title}</h3>
    {rows.length > 45 ? <LineChart data={rows} fmt={fmt} height={210} area={!target} series={[{ key: field, label: title, color }, ...(target ? [target] : [])]} /> : <BarChart data={rows} fmt={fmt} height={210} target={target} series={[{ key: field, label: title, color }]} />}
  </div>
);
const TopCars = ({ title, rows, field, fmt, color }) => {
  const top = rows.filter((r) => r[field] > 0).sort((a, b) => b[field] - a[field]).slice(0, 8);
  return <div className="card pad stack"><h3>{title}</h3>{top.length ? <HBars rows={top.map((r) => ({ label: `${r.reg_no} ${r.model}`, value: r[field] }))} fmt={fmt} color={color} /> : <span className="dim small">Nothing in this period</span>}</div>;
};

export default function Revenue() {
  const { can } = useAdmin();
  // The choices live in the address, so the browser's Back button undoes a click on a row.
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('bookings'); const [type, setType] = useState('');
  const month = today().slice(0, 8) + '01';
  const from = params.get('from') ?? month; const to = params.get('to') ?? today(); const car = params.get('car') || '';
  const by = HEAD[params.get('by')] ? params.get('by') : 'date';
  const set = (next) => setParams({ from, to, car, by, ...next });
  const { data, error } = useData(`/revenue?from=${from}&to=${to}&car=${car}`);

  const head = <PageHead title="Total Business" sub="Bookings made and money received, by date, day, week, month and car." />;
  const filters = (
    <div className="card pad stack">
      <div className="row wrap" style={{ gap: 6 }}>{presets().map(([l, a, b]) => <button key={l} className={'chip' + (from === a && to === b ? ' active' : '')} onClick={() => set({ from: a, to: b })}>{l}</button>)}</div>
      <div className="row wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="field"><span className="small muted">One date</span><input className="input" type="date" style={{ width: 150 }} value={from === to ? from : ''} onChange={(e) => e.target.value && set({ from: e.target.value, to: e.target.value })} /></label>
        <label className="field"><span className="small muted">From</span><input className="input" type="date" style={{ width: 150 }} value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="field"><span className="small muted">To</span><input className="input" type="date" style={{ width: 150 }} value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
        <label className="field"><span className="small muted">Car</span><select className="input" style={{ width: 250 }} value={car} onChange={(e) => set({ car: e.target.value })}><option value="">All cars</option>{data?.list.map((v) => <option key={v.id} value={v.id}>{v.brand} {v.model} · {v.reg_no}</option>)}</select></label>
      </div>
    </div>
  );
  if (error) return <>{head}<div className="stack loose">{filters}<div className="error" role="alert">{error}</div></div></>;
  if (!data) return <Loading />;

  const t = data.totals; const chosen = car && data.list.find((v) => String(v.id) === car);
  // Business Scope: the tariffs of the cars shown, for every date of the period.
  const perDay = data.cars.reduce((s, v) => s + v.daily_rate, 0);
  const days = fillDays(data.days, from, to).map((d) => ({ ...d, scope: perDay }));
  const period = days.length ? span(days[0].date, days.at(-1).date) : span(from, to);
  const cars = data.cars.map((v) => ({ ...v, name: `${v.brand} ${v.model}`, note: v.reg_no, scope: v.daily_rate * days.length }));
  const booked = cars.filter((v) => v.bookings > 0).length;
  const rows = by === 'car' ? cars.sort((a, b) => b.bookings - a.bookings || b.revenue - a.revenue || a.name.localeCompare(b.name)) : group(days, by);
  // Long periods would be mostly empty dates, so the date table then keeps only the ones with something on them.
  const long = by === 'date' && rows.length > 62;
  const shown = by === 'car' || by === 'day' ? rows : (long ? rows.filter((r) => SUMS.some((k) => r[k])) : [...rows]).reverse();
  const open = by === 'day' ? undefined : by === 'car' ? (r) => set({ car: String(r.id), by: 'date' }) : (r) => { set({ from: r.from, to: r.to, by: 'date' }); };
  const canOpen = by === 'car' ? !car : by !== 'day' && !(by === 'date' && from === to);
  const payments = data.payments.filter((p) => !type || p.type === type);
  const link = (id, code) => (!id ? '—' : can('bookings.view') ? <Link className="gold" to={`/admin/bookings/${id}`}>{code}</Link> : code);
  const carCell = (r) => (r.reg_no ? <>{r.brand} {r.model}<div className="small muted">{r.reg_no}</div></> : '—');

  return (
    <>
      {head}
      <div className="stack loose">
        {filters}
        <div className="row wrap" style={{ gap: 10 }}><h2 style={{ fontSize: 19 }}>{period}</h2>{chosen && <span className="muted">{chosen.brand} {chosen.model} · {chosen.reg_no}</span>}</div>
        <div className="stats">
          <Stat icon="calendar" label="Bookings made" value={num(t.bookings)} sub={t.cancelled ? `${num(t.cancelled)} of them cancelled later` : 'None cancelled'} />
          <Stat icon="wallet" label="Total Business received" value={money(t.revenue)} sub="Rent and charges, less rent refunds" />
          <Stat icon="trend" label="Business Scope" value={inr(perDay * days.length)} sub={`${inr(perDay)} a day × ${num(days.length)} ${days.length === 1 ? 'day' : 'days'} · ${reached(t.revenue, perDay * days.length)} reached`} />
          <Stat icon="shield" label="Deposits received" value={inr(t.deposits)} sub={`${inr(t.deposits_refunded)} refunded · not in Total Business`} />
          {chosen ? <Stat icon="receipt" label="Payment entries" value={num(data.payment_count)} sub="Received and refunded" /> : <Stat icon="car" label="Cars booked" value={num(booked)} sub={`Out of ${num(cars.length)} cars`} />}
        </div>

        <Tabs tabs={VIEWS} value={by} onChange={(v) => set({ by: v })} />
        {by === 'car' ? !car && <div className="grid g2"><TopCars title="Most booked cars" rows={[...rows]} field="bookings" fmt={num} color={SERIES[0]} /><TopCars title="Cars with highest Total Business" rows={[...rows]} field="revenue" fmt={inrShort} color={SERIES[2]} /></div>
          : rows.length > 1 && <div className="grid g2"><Chart title="Bookings made" rows={rows} field="bookings" fmt={whole} color={SERIES[0]} /><Chart title="Total Business received" rows={rows} field="revenue" fmt={inrShort} color={SERIES[2]} target={SCOPE_LINE} /></div>}
        <div className="card">
          <div className="card-head wrap"><div><h3>{VIEWS.find(([k]) => k === by)[1]}</h3>{(long || canOpen) && <p className="small muted">{[long && 'Only dates with bookings or payments are listed.', canOpen && `Click a ${by} to see its bookings and payments.`].filter(Boolean).join(' ')}</p>}</div>
            <ExportButton name={`total-business-${by}-wise`} rows={shown} cols={[[HEAD[by], 'name'], ...(by === 'car' ? [['Reg no', 'reg_no']] : by === 'date' ? [['Day', 'note']] : []), ['Bookings made', 'bookings'], ['Cancelled', 'cancelled'], ['Total Business', 'revenue'], ['Business Scope', 'scope'], ['Reached', (r) => reached(r.revenue, r.scope)], ['Deposits received', 'deposits'], ['Deposits refunded', 'deposits_refunded']]} />
          </div>
          <Table rows={shown} onRow={canOpen ? open : undefined} empty={<Empty icon="calendar" title="Nothing in this period" />} columns={[
            { label: HEAD[by], render: (r) => <><b>{r.name}</b><div className="small muted">{r.note}</div></>, nowrap: true },
            { label: 'Bookings made', right: true, render: (r) => count(r.bookings) }, { label: 'Cancelled', right: true, render: (r) => r.cancelled || <span className="dim">—</span> },
            { label: 'Total Business', right: true, render: (r) => <b>{amount(r.revenue)}</b> }, { label: 'Business Scope', right: true, nowrap: true, render: (r) => <>{amount(r.scope)}<div className="small muted">{reached(r.revenue, r.scope)} reached</div></> }, { label: 'Deposits received', right: true, render: (r) => amount(r.deposits) }, { label: 'Deposits refunded', right: true, render: (r) => amount(r.deposits_refunded) }]} />
        </div>

        <Tabs tabs={[['bookings', `Bookings made (${num(t.bookings)})`], ['payments', `Payments (${num(data.payment_count)})`]]} value={tab} onChange={setTab} />
        {tab === 'bookings' ? (
          <div className="card">
            <div className="card-head wrap"><div><h3>Bookings made</h3><p className="small muted">{t.bookings > data.bookings.length ? `Latest ${num(data.bookings.length)} of ${num(t.bookings)}. ` : ''}Counted on the day the booking was made, not the pickup day.</p></div>
              <ExportButton name="bookings-made" rows={data.bookings} cols={[['Booked on', (b) => fmtDateTime(b.created_at)], ['Booking', 'code'], ['Customer', 'customer_name'], ['Car', (b) => `${b.brand} ${b.model}`], ['Reg no', 'reg_no'], ['Pickup', (b) => fmtDateTime(b.start_at)], ['Return', (b) => (b.open_ended ? 'Open' : fmtDateTime(b.end_at))], ['Days', 'days'], ['Booked through', 'source'], ['Status', 'status']]} />
            </div>
            <Table rows={data.bookings} empty={<Empty icon="calendar" title="No bookings made in this period" />} columns={[
              { label: 'Booked on', render: (b) => fmtDateTime(b.created_at), nowrap: true }, { label: 'Booking', render: (b) => link(b.id, b.code) }, { label: 'Customer', render: (b) => b.customer_name }, { label: 'Car', render: carCell, nowrap: true },
              { label: 'Trip', render: (b) => <>{fmtDay(b.start_at)} – {b.open_ended ? 'open' : fmtDay(b.end_at)}<div className="small muted">{b.days} {b.days === 1 ? 'day' : 'days'}</div></>, nowrap: true },
              { label: 'Through', render: (b) => cap(b.source) }, { label: 'Status', render: (b) => <Badge value={b.status}>{STATUS_LABEL[b.status] || cap(b.status)}</Badge> }]} />
          </div>
        ) : (
          <>
            {data.modes.length > 0 && <div className="card pad stack tight"><h3>Money in, by mode</h3><p className="small muted">Rent and deposits together</p><HBars rows={data.modes.map((m) => ({ label: modeName(m.mode), value: m.amount }))} fmt={inr} color={SERIES[2]} /></div>}
            <div className="card">
              <div className="card-head wrap"><div><h3>Payments</h3>{data.payment_count > data.payments.length && <p className="small muted">Latest {num(data.payments.length)} of {num(data.payment_count)}</p>}</div>
                <div className="row wrap">
                  <select className="input" style={{ width: 170 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Payment type"><option value="">All types</option>{Object.entries(PAY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  <ExportButton name="payments" rows={payments} cols={[['Date', (p) => fmtDateTime(p.paid_at)], ['Booking', 'code'], ['Customer', 'customer_name'], ['Reg no', 'reg_no'], ['For', (p) => PAY_LABEL[p.type] || p.type], ['Direction', (p) => (p.direction === 'out' ? 'Paid out' : 'Received')], ['Amount', 'amount'], ['Mode', (p) => modeName(p.mode)], ['Transaction ID', 'txn_id'], ['Note', 'note'], ['Entered by', 'user_name']]} />
                </div>
              </div>
              <Table rows={payments} empty={<Empty icon="wallet" title="No payments in this period" />} columns={[
                { label: 'Date', render: (p) => fmtDateTime(p.paid_at), nowrap: true }, { label: 'Booking', render: (p) => link(p.booking_id, p.code) }, { label: 'Customer', render: (p) => p.customer_name || '—' }, { label: 'Car', render: carCell, nowrap: true },
                { label: 'For', render: (p) => <>{PAY_LABEL[p.type] || cap(p.type)}{p.note && <div className="tiny dim">{p.note}</div>}</> }, { label: 'Mode', render: (p) => modeName(p.mode) }, { label: 'Transaction ID', render: (p) => <span className="small">{p.txn_id || '—'}</span> }, { label: 'By', render: (p) => p.user_name || '—' },
                { label: 'Amount', right: true, nowrap: true, render: (p) => <b className={p.direction === 'out' ? 'warn' : 'good'}>{p.direction === 'out' ? '− ' : '+ '}{inr(p.amount)}</b> }]} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
