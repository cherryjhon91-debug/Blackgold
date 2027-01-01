import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHead } from './Admin.jsx';
import { presets, span } from './Revenue.jsx';
import { Badge, Empty, ExportButton, Loading, Stat, Table, Tabs } from '../components/ui.jsx';
import { BarChart, SERIES } from '../components/charts.jsx';
import { useData } from '../lib/api.js';
import { ago, inr, num, fmtDate, fmtDateTime, cap, today, PAY_MODES } from '../lib/format.js';

const KIND = { booking: ['Booking made', 'info'], handover: ['Car handed over', 'gold'], return: ['Car taken back', 'good'], payment: ['Payment taken', ''], refund: ['Refund paid', 'warn'] };
const WHAT = { rental: 'Rent', deposit: 'Deposit', deposit_refund: 'Deposit refund', refund: 'Rent refund' };
const WORK = [['Bookings made', 'bookings'], ['Bookings cancelled later', 'cancelled'], ['Cars handed over', 'handovers'], ['Cars taken back', 'returns'], ['Money collected', 'collected'], ['Money refunded', 'refunded']];
const n = (v) => (v ? <b>{num(v)}</b> : <span className="dim">0</span>);
const rs = (v) => (v ? inr(v) : <span className="dim">—</span>);
const modeName = (m) => PAY_MODES.find((x) => x.value === m)?.label || cap(m || '');
const detail = (e) => [WHAT[e.what], modeName(e.mode)].filter(Boolean).join(' · ');
const workCols = [
  { label: 'Bookings made', right: true, render: (r) => <>{n(r.bookings)}{r.cancelled > 0 && <div className="tiny dim">{r.cancelled} cancelled later</div>}</> },
  { label: 'Handed over', right: true, render: (r) => n(r.handovers) }, { label: 'Taken back', right: true, render: (r) => n(r.returns) },
  { label: 'Money collected', right: true, render: (r) => rs(r.collected) }, { label: 'Refunded', right: true, render: (r) => rs(r.refunded) }];

/* Owner and Manager only: what each employee did, by the login they used */
export default function StaffWork() {
  const [params, setParams] = useSearchParams(); const [tab, setTab] = useState('people'); const [kind, setKind] = useState('');
  const from = params.get('from') ?? today().slice(0, 8) + '01'; const to = params.get('to') ?? today(); const user = params.get('user') || '';
  const set = (next) => setParams({ from, to, user, ...next });
  const { data, error } = useData(`/staff-work?from=${from}&to=${to}&user=${user}`);
  const head = <PageHead title="Employee work" sub="Who made each booking, handed over each car and took it back. Work is counted for the login that was used." />;
  const filters = (
    <div className="card pad stack">
      <div className="row wrap" style={{ gap: 6 }}>{presets().map(([l, a, b]) => <button key={l} className={'chip' + (from === a && to === b ? ' active' : '')} onClick={() => set({ from: a, to: b })}>{l}</button>)}</div>
      <div className="row wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <label className="field"><span className="small muted">One date</span><input className="input" type="date" style={{ width: 150 }} value={from === to ? from : ''} onChange={(e) => e.target.value && set({ from: e.target.value, to: e.target.value })} /></label>
        <label className="field"><span className="small muted">From</span><input className="input" type="date" style={{ width: 150 }} value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="field"><span className="small muted">To</span><input className="input" type="date" style={{ width: 150 }} value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
        <label className="field"><span className="small muted">Employee</span><select className="input" style={{ width: 230 }} value={user} onChange={(e) => set({ user: e.target.value })}><option value="">All employees</option>{data?.list.map((u) => <option key={u.id} value={u.id}>{u.emp_code ? `${u.emp_code} · ` : ''}{u.name}{u.role && u.role !== u.name ? ` · ${u.role}` : ''}</option>)}</select></label>
      </div>
    </div>
  );
  if (error) return <>{head}<div className="stack loose">{filters}<div className="error" role="alert">{error}</div></div></>;
  if (!data) return <Loading />;

  const t = data.totals; const who = user && data.list.find((u) => String(u.id) === user);
  const people = [...data.people].sort((a, b) => b.bookings + b.handovers + b.returns - (a.bookings + a.handovers + a.returns) || a.name.localeCompare(b.name));
  const entries = data.entries.filter((e) => !kind || e.kind === kind);
  const title = !from && !to ? 'All time' : !from ? `Up to ${fmtDate(to)}` : !to ? `From ${fmtDate(from)}` : span(from, to);
  const file = `employee-work${who ? '-' + who.name.replace(/\W+/g, '-') : ''}`;
  return (
    <>
      {head}
      <div className="stack loose">
        {filters}
        <div className="row wrap" style={{ gap: 10 }}><h2 style={{ fontSize: 19 }}>{title}</h2>{who && <span className="muted">{who.name}</span>}</div>
        <div className="grid g4">
          <Stat icon="calendar" label="Bookings made" value={num(t.bookings)} sub={t.cancelled ? `${num(t.cancelled)} cancelled later` : 'By employees'} />
          <Stat icon="key" label="Cars handed over" value={num(t.handovers)} />
          <Stat icon="car" label="Cars taken back" value={num(t.returns)} />
          <Stat icon="wallet" label="Money collected" value={inr(t.collected)} sub="Rent and deposits" />
        </div>
        {!user && data.online.bookings > 0 && <p className="small muted">{num(data.online.bookings)} more {data.online.bookings === 1 ? 'booking was' : 'bookings were'} made online by customers, so {data.online.bookings === 1 ? 'it is' : 'they are'} not counted for any employee.</p>}
        <Tabs tabs={[['people', 'Employee wise'], ['days', 'Date wise'], ['log', `All work (${num(data.entry_count)})`]]} value={tab} onChange={setTab} />

        {tab === 'people' && <>
          {people.length > 1 && <div className="card pad stack"><h3>Work by employee</h3><BarChart data={people.slice(0, 12).map((p) => ({ ...p, label: p.name.split(' ')[0] }))} fmt={(v) => (Number.isInteger(v) ? num(v) : '')} height={220} series={[{ key: 'bookings', label: 'Bookings made', color: SERIES[0] }, { key: 'handovers', label: 'Handed over', color: SERIES[1] }, { key: 'returns', label: 'Taken back', color: SERIES[2] }]} /></div>}
          <div className="card">
            <div className="card-head wrap"><div><h3>Employee wise</h3>{!user && <p className="small muted">Click an employee to see only their work.</p>}</div>
              <ExportButton name={file} rows={people} cols={[['Employee ID', 'emp_code'], ['Employee', 'name'], ['Role', 'role'], ['Period', () => title], ...WORK, ['Last active', (p) => (p.last_seen ? fmtDateTime(p.last_seen) : 'Never')]]} /></div>
            <Table rows={people} onRow={user ? undefined : (p) => set({ user: String(p.id) })} empty={<Empty icon="users" title="No employees" />} columns={[
              { label: 'Employee', render: (p) => <><b>{p.name}</b><div className="small muted">{p.emp_code ? `ID ${p.emp_code} · ` : ''}{p.role || '—'}{p.active ? '' : ' · no longer active'}</div></>, nowrap: true }, ...workCols,
              { label: 'Last active', right: true, nowrap: true, render: (p) => <span className="small">{p.last_seen ? ago(p.last_seen) : 'Never'}</span> }]} />
          </div></>}

        {tab === 'days' && <div className="card">
          <div className="card-head wrap"><div><h3>Date wise</h3><p className="small muted">One line for each employee on each date they did some work.</p></div>
            <ExportButton name={file + '-date-wise'} rows={data.days} cols={[['Date', 'date'], ['Employee', 'name'], ...WORK]} /></div>
          <Table rows={data.days} empty={<Empty icon="calendar" title="No work recorded in this period" />} columns={[{ label: 'Date', render: (d) => <b>{fmtDate(d.date)}</b>, nowrap: true }, { label: 'Employee', render: (d) => d.name, nowrap: true }, ...workCols]} />
        </div>}

        {tab === 'log' && <div className="card">
          <div className="card-head wrap"><div><h3>All work</h3>{data.entry_count > data.entries.length && <p className="small muted">Latest {num(data.entries.length)} of {num(data.entry_count)}. Choose a shorter period for the rest.</p>}</div>
            <div className="row wrap">
              <select className="input" style={{ width: 180 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type of work"><option value="">All types</option>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
              <ExportButton name={file + '-details'} rows={entries} cols={[['Date', 'date'], ['Time', (e) => new Date(e.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })], ['Employee', 'name'], ['Work', (e) => KIND[e.kind][0]], ['Booking', 'code'], ['Customer', 'customer'], ['Car', (e) => [e.brand, e.model].filter(Boolean).join(' ')], ['Reg no', 'reg_no'], ['Amount', (e) => e.amount || ''], ['Details', detail]]} />
            </div></div>
          <Table rows={entries} empty={<Empty icon="calendar" title="No work recorded in this period" />} columns={[
            { label: 'When', render: (e) => fmtDateTime(e.at), nowrap: true }, { label: 'Employee', render: (e) => <b>{e.name}</b>, nowrap: true }, { label: 'Work', render: (e) => <Badge tone={KIND[e.kind][1]}>{KIND[e.kind][0]}</Badge> },
            { label: 'Booking', render: (e) => (e.booking_id ? <Link className="gold" to={`/admin/bookings/${e.booking_id}`}>{e.code}</Link> : '—') }, { label: 'Customer', render: (e) => e.customer || '—' },
            { label: 'Car', nowrap: true, render: (e) => (e.reg_no ? <>{e.brand} {e.model}<div className="small muted">{e.reg_no}</div></> : '—') },
            { label: 'Amount', right: true, nowrap: true, render: (e) => (e.amount ? <><b>{inr(e.amount)}</b><div className="tiny dim">{detail(e)}</div></> : '') }]} />
        </div>}
      </div>
    </>
  );
}
