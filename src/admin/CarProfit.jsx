import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, ExportButton, FormModal, Loading, Search, Stat, Table, toast } from '../components/ui.jsx';
import { BarChart, HBars, SERIES, SCOPE_LINE } from '../components/charts.jsx';
import { post, useData } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtMonth, cap, today, monthDays, reached } from '../lib/format.js';
import { expenseFields } from './forms.js';

const PERIODS = [[1, 'This month'], [3, '3 months'], [6, '6 months'], [12, '12 months'], [0, 'All time']];
const firstDay = (months) => { if (!months) return ''; const [y, m] = today().split('-').map(Number); const d = new Date(Date.UTC(y, m - months, 1)); return d.toISOString().slice(0, 10); };
const COSTS = [['emi', 'EMI'], ['maintenance', 'Maintenance'], ['papers', 'Insurance & papers'], ['other', 'Other']];
const money = (n) => (n < 0 ? '−' : '') + inr(Math.abs(n));
const short = (n) => (n < 0 ? '−' : '') + inrShort(Math.abs(n));
const Profit = ({ v }) => <b className={v < 0 ? 'crit' : v > 0 ? 'good' : 'dim'}>{money(v)}</b>;
const amount = (v) => (v ? money(v) : <span className="dim">—</span>);
const TYPE = { rental: 'Rent', refund: 'Rent refund', emi: 'EMI' };

function usePeriod(start) {
  const [from, setFrom] = useState(firstDay(start)); const [to, setTo] = useState('');
  const picker = (
    <>
      <div className="row wrap" style={{ gap: 6 }}>{PERIODS.map(([n, l]) => <button key={n} className={'chip' + (!to && from === firstDay(n) ? ' active' : '')} onClick={() => { setFrom(firstDay(n)); setTo(''); }}>{l}</button>)}</div>
      <input className="input" type="date" style={{ width: 150 }} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
      <input className="input" type="date" style={{ width: 150 }} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
    </>
  );
  return [`from=${from}&to=${to}`, picker];
}

/* Every car side by side */
const SORTS = { profit: ['Most profit first', (a, b) => b.profit - a.profit], loss: ['Least profit first', (a, b) => a.profit - b.profit], revenue: ['Most Total Business first', (a, b) => b.revenue - a.revenue], spent: ['Most spent first', (a, b) => b.spent - a.spent], emi: ['Highest EMI first', (a, b) => b.emi - a.emi], name: ['By name', (a, b) => `${a.brand} ${a.model} ${a.reg_no}`.localeCompare(`${b.brand} ${b.model} ${b.reg_no}`)] };

export default function CarProfit() {
  const { can } = useAdmin(); const nav = useNavigate();
  const [query, picker] = usePeriod(6); const [q, setQ] = useState(''); const [sort, setSort] = useState('profit');
  const { data, error } = useData('/car-profit?' + query);
  if (error && !data) return <><PageHead title="Car profit">{picker}</PageHead><div className="error" role="alert">{error}</div></>;
  if (!data) return <Loading />;
  const t = data.totals; const loss = data.cars.filter((c) => c.profit < 0).length;
  const rows = data.cars.filter((c) => `${c.brand} ${c.model} ${c.variant || ''} ${c.reg_no}`.toLowerCase().includes(q.trim().toLowerCase())).sort(SORTS[sort][1]);
  return (
    <>
      <PageHead title="Car profit" sub="What each car earned, what was spent on it, and what is left.">{picker}</PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="wallet" label="Total Business from cars" value={short(t.revenue)} sub="Rent and charges received" />
          <Stat icon="bank" label="EMI paid" value={inrShort(t.emi)} sub="Vehicle loans" />
          <Stat icon="receipt" label="Other car expenses" value={inrShort(t.spent - t.emi)} sub={`Maintenance ${inrShort(t.maintenance)} · Papers ${inrShort(t.papers)}`} />
          <Stat icon="trend" label="Profit from cars" value={short(t.profit)} tone={t.profit < 0 ? 'crit' : 'good'} sub={loss ? `${loss} of ${data.cars.length} cars spent more than they earned` : 'No car spent more than it earned'} />
        </div>
        <div className="card">
          <div className="card-head wrap" style={{ gap: 10 }}><h3>Cars ({rows.length})</h3>
            <div className="row wrap">
              <Search value={q} onChange={setQ} placeholder="Model or reg no…" style={{ width: 210 }} />
              <select className="input" style={{ width: 180 }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort cars">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
              <ExportButton name="car-profit" rows={rows} cols={[['Reg no', 'reg_no'], ['Car', (c) => `${c.brand} ${c.model}`], ['Location', 'location'], ['Trips', 'trips'], ['Days on rent', 'days'], ['Total Business', 'revenue'], ...COSTS.map(([k, l]) => [l, k]), ['Total spent', 'spent'], ['Profit', 'profit']]} />
            </div>
          </div>
          <Table rows={rows} onRow={can('fleet.view') ? (c) => nav(`/admin/fleet/${c.id}?tab=money`) : undefined} empty={<Empty icon="car" title="No cars match" />} columns={[
            { label: 'Car', render: (c) => <><b>{c.brand} {c.model}</b><div className="small muted">{c.reg_no}</div></>, nowrap: true },
            { label: 'Trips', right: true, render: (c) => <>{c.trips}<div className="small muted">{c.days} days</div></>, nowrap: true },
            { label: 'Total Business', right: true, render: (c) => amount(c.revenue) },
            ...COSTS.map(([k, l]) => ({ label: l, right: true, render: (c) => amount(c[k]) })),
            { label: 'Total spent', right: true, render: (c) => <b>{money(c.spent)}</b> }, { label: 'Profit', right: true, render: (c) => <Profit v={c.profit} /> }]} />
        </div>
        {data.shared_total > 0 && <div className="card pad stack tight"><div className="row between wrap"><h3>Not linked to a car</h3><b className="num">{inr(data.shared_total)}</b></div>
          <p className="small muted">{data.shared.map((s) => `${s.category === 'emi' ? 'EMI' : cap(s.category)} ${inr(s.amount)}`).join(' · ')}</p>
          <p className="small dim">These costs are not taken out of any car’s profit. If one belongs to a car, open it in <Link className="gold" to="/admin/expenses">Expenses</Link> and choose the vehicle.</p></div>}
      </div>
    </>
  );
}

/* One car: the "Income & expenses" tab on its page */
export function CarMoney({ vehicle, onChange }) {
  const { can } = useAdmin(); const [query, picker] = usePeriod(0); const [adding, setAdding] = useState(false);
  const { data: d, error, reload } = useData(`/car-profit/${vehicle.id}?${query}`);
  if (error && !d) return <div className="stack"><div className="row wrap">{picker}</div><div className="error" role="alert">{error}</div></div>;
  if (!d) return <Loading />;
  const c = d.car; const costs = COSTS.map(([k, label]) => ({ label, value: c[k] })).filter((x) => x.value); const recent = d.months.slice(-12);
  return (
    <div className="stack loose">
      <div className="row between wrap"><div className="row wrap">{picker}</div>
        <div className="row wrap">
          <ExportButton name={`${c.reg_no}-income-expenses`} rows={d.entries} cols={[['Date', 'date'], ['Type', (e) => TYPE[e.type] || cap(e.type)], ['Customer / paid to', 'who'], ['Booking', 'code'], ['Note', 'note'], ['Mode', 'mode'], ['Transaction ID', 'txn_id'], ['Amount', 'amount']]} />
          {can('expenses.edit') && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add expense</button>}
        </div>
      </div>
      <div className="grid g4">
        <Stat icon="wallet" label="Total Business" value={money(c.revenue)} sub={`${c.trips} trips · ${c.days} days on rent`} />
        <Stat icon="bank" label="EMI paid" value={money(c.emi)} sub={d.emi_left.n ? `${d.emi_left.n} EMIs left · ${inr(d.emi_left.amount)}` : 'No EMI pending'} />
        <Stat icon="receipt" label="Other expenses" value={money(c.spent - c.emi)} sub="Maintenance, papers and other" />
        <Stat icon="trend" label="Profit" value={money(c.profit)} tone={c.profit < 0 ? 'crit' : 'good'} sub={`After spending ${inr(c.spent)}`} />
      </div>
      {d.emi_before.n > 0 && <p className="small muted">{d.emi_before.n} EMIs ({inr(d.emi_before.amount)}) were marked as already paid when the loan was added. They have no payment date here, so they are not counted above.</p>}
      {d.entries.length > 0 && <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
        <div className="card pad stack"><div><h3>Month by month</h3>{d.months.length > 12 && <p className="small muted">Last 12 months of this period</p>}</div>
          <BarChart data={recent.map((m) => ({ ...m, label: fmtMonth(m.month), scope: c.daily_rate * monthDays(m.month) }))} fmt={inrShort} target={SCOPE_LINE} series={[{ key: 'revenue', label: 'Total Business', color: SERIES[0] }, { key: 'spent', label: 'Spent', color: SERIES[1] }]} /></div>
        <div className="card pad stack"><h3>Where the money went</h3>{costs.length ? <HBars rows={costs} fmt={inrShort} color={SERIES[1]} /> : <Empty icon="receipt" title="Nothing spent in this period" />}</div>
      </div>}
      {d.months.length > 0 && <div className="card"><div className="card-head"><h3>Monthly summary</h3></div>
        <Table rows={[...d.months].reverse()} columns={[{ label: 'Month', render: (m) => <b>{fmtMonth(m.month)}</b>, nowrap: true }, { label: 'Total Business', right: true, render: (m) => amount(m.revenue) }, { label: 'Business Scope', right: true, nowrap: true, render: (m) => <>{amount(c.daily_rate * monthDays(m.month))}<div className="small muted">{reached(m.revenue, c.daily_rate * monthDays(m.month))} reached</div></> }, ...COSTS.map(([k, l]) => ({ label: l, right: true, render: (m) => amount(m[k]) })), { label: 'Total spent', right: true, render: (m) => money(m.spent) }, { label: 'Profit', right: true, render: (m) => <Profit v={m.profit} /> }]} /></div>}
      <div className="card"><div className="card-head"><h3>All entries</h3>{d.entry_count > d.entries.length && <span className="small muted">Latest {d.entries.length} of {d.entry_count}</span>}</div>
        <Table rows={d.entries} empty={<Empty icon="receipt" title="No income or expenses in this period" />} columns={[
          { label: 'Date', render: (e) => fmtDate(e.date), nowrap: true }, { label: 'Type', render: (e) => <Badge tone={e.type === 'rental' ? 'good' : ''}>{TYPE[e.type] || cap(e.type)}</Badge> },
          { label: 'Customer / paid to', render: (e) => e.who || '—' }, { label: 'Details', render: (e) => <span className="small">{e.booking_id && (can('bookings.view') ? <Link className="gold" to={`/admin/bookings/${e.booking_id}`}>{e.code}</Link> : e.code)}{e.booking_id && e.note ? ' · ' : ''}{e.note}</span> },
          { label: 'Amount', right: true, render: (e) => <Profit v={e.amount} /> }]} /></div>
      {adding && <FormModal title={`Add expense for ${c.reg_no}`} fields={expenseFields(null, null).filter((f) => !['vehicle_id', 'campaign_id'].includes(f.name)).map((f) => (f.name === 'category' ? { ...f, options: ['maintenance', 'insurance', 'documents', 'emi', 'fuel', 'other'], hint: vehicle.loans?.length ? 'Pay a loan EMI from Loans & EMI, so it is not counted twice.' : undefined } : f))} onClose={() => setAdding(false)}
        onSubmit={async (v) => { await post('/expenses', { ...v, vehicle_id: c.id }); toast('Expense saved'); setAdding(false); reload(); onChange?.(); }} />}
    </div>
  );
}
