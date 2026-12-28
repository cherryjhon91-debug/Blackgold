import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import { Badge, Empty, ExportButton, Loading, Stat, Table } from '../components/ui.jsx';
import { BarChart, HBars, SERIES, SCOPE_LINE } from '../components/charts.jsx';
import { useData } from '../lib/api.js';
import { inr, inrShort, num, fmtDay, fmtMonth, cap, today, reached, STATUS_LABEL } from '../lib/format.js';

export const ScopeBar = ({ received, scope }) => (
  <div className="stack tight">
    <div className="scope-bar" role="img" aria-label={`${reached(received, scope)} of Business Scope reached`}><i style={{ width: `${Math.max(0, Math.min(100, scope ? (received / scope) * 100 : 0))}%` }} /></div>
    <div className="row between small"><span><b>{reached(received, scope)}</b> <span className="muted">reached</span></span><span className="muted">{received < scope ? `${inr(scope - received)} to go` : 'Scope reached'}</span></div>
  </div>
);

/* The dashboard section: the target per day and this month, how much has come in, and the last 14 days against it. */
export function ScopeCard({ s, days }) {
  const { can } = useAdmin();
  return (
    <section className="card pad stack">
      <div className="row between wrap"><div><h3>Business Scope</h3><p className="small muted">What the company can earn if all {num(s.cars)} cars are on rent every day at their own tariff</p></div>{can('payments.view') && <Link to="/admin/scope" className="small gold">Car wise details</Link>}</div>
      <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.6fr)', gap: 24 }}>
        <div className="stack">
          <div className="grid g2 keep2">
            {[['Scope per day', s.per_day], [`Scope for ${fmtMonth(s.month)}`, s.per_day * s.month_days], ['Received today', days.at(-1).value], ['Received this month', s.received]].map(([l, v]) => <div key={l}><div className="small muted">{l}</div><b className="num" style={{ fontSize: 19 }}>{inr(v)}</b></div>)}
          </div>
          <ScopeBar received={s.received} scope={s.per_day * s.month_days} />
          {s.no_rate > 0 && <p className="small warn">{num(s.no_rate)} {s.no_rate === 1 ? 'car has' : 'cars have'} no tariff yet, so the scope is lower than it should be.</p>}
        </div>
        <div className="stack tight"><span className="small muted">Total Business against scope, last 14 days</span>
          <BarChart data={days.map((d) => ({ label: fmtDay(d.date), revenue: d.value, scope: s.per_day }))} fmt={inrShort} height={200} target={SCOPE_LINE} series={[{ key: 'revenue', label: 'Total Business', color: SERIES[2] }]} /></div>
      </div>
    </section>
  );
}

export default function Scope() {
  const { can } = useAdmin();
  const [month, setMonth] = useState(today().slice(0, 7));
  const { data: d, error } = useData('/scope?month=' + month);
  const head = <PageHead title="Business Scope" sub="The most the company can earn: every car on rent every day at its own tariff."><input className="input" type="month" aria-label="Month" style={{ width: 170 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></PageHead>;
  if (error) return <>{head}<div className="error" role="alert">{error}</div></>;
  if (!d) return <Loading />;
  const scope = d.per_day * d.days; const soFar = d.current ? d.per_day * d.day : scope;
  const groups = Object.entries(d.list.reduce((o, c) => ({ ...o, [c.category || 'other']: (o[c.category || 'other'] || 0) + c.scope }), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  return (
    <>
      {head}
      <div className="stack loose">
        <div className="stats">
          <Stat icon="car" label="Scope per day" value={inr(d.per_day)} sub={`Tariffs of ${num(d.cars)} cars added up`} />
          <Stat icon="trend" label={`Scope for ${fmtMonth(d.month)}`} value={inr(scope)} sub={`${inr(d.per_day)} × ${d.days} days`} />
          <Stat icon="wallet" label="Total Business received" value={inr(d.received)} sub={`${reached(d.received, scope)} of the month's scope`} />
          {d.current && <Stat icon="clock" label="Scope up to today" value={inr(soFar)} sub={`${d.day} ${d.day === 1 ? 'day' : 'days'} · ${reached(d.received, soFar)} reached`} />}
        </div>
        <div className="card pad"><ScopeBar received={d.received} scope={scope} /></div>
        <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
          <div className="card pad stack"><div><h3>Day by day</h3><p className="small muted">Total Business received against the scope of one day</p></div>
            {d.daily.length ? <BarChart data={d.daily.map((x) => ({ label: fmtDay(x.date), revenue: x.value, scope: d.per_day }))} fmt={inrShort} target={SCOPE_LINE} series={[{ key: 'revenue', label: 'Total Business', color: SERIES[2] }]} /> : <Empty icon="calendar" title="This month has not started" />}</div>
          <div className="card pad stack"><div><h3>Scope by type of car</h3><p className="small muted">For {fmtMonth(d.month)}</p></div><HBars rows={groups} fmt={inrShort} color={SERIES[3]} /></div>
        </div>
        <div className="card">
          <div className="card-head wrap"><div><h3>Car wise</h3><p className="small muted">Uses today's tariff of each car, before long-rental discounts. Cars in the workshop count; inactive cars do not.</p></div>
            <ExportButton name={`business-scope-${d.month}`} rows={d.list} cols={[['Car', (c) => `${c.brand} ${c.model}`], ['Reg no', 'reg_no'], ['Status', 'status'], ['Tariff per day', 'daily_rate'], ['Scope for the month', 'scope'], ['Total Business received', 'received'], ['Reached', (c) => reached(c.received, c.scope)]]} /></div>
          <Table rows={d.list} empty={<Empty icon="car" title="No cars yet" />} columns={[
            { label: 'Car', nowrap: true, render: (c) => <>{can('fleet.view') ? <Link to={`/admin/fleet/${c.id}`}><b>{c.brand} {c.model}</b></Link> : <b>{c.brand} {c.model}</b>}<div className="small muted">{c.reg_no}</div></> },
            { label: 'Status', render: (c) => <Badge value={c.status}>{STATUS_LABEL[c.status] || cap(c.status)}</Badge> },
            { label: 'Tariff per day', right: true, render: (c) => (c.daily_rate > 0 ? inr(c.daily_rate) : <span className="warn">Not set</span>) }, { label: 'Scope for the month', right: true, render: (c) => <b>{inr(c.scope)}</b> },
            { label: 'Total Business', right: true, render: (c) => (c.received ? inr(c.received) : <span className="dim">—</span>) }, { label: 'Reached', right: true, render: (c) => reached(c.received, c.scope) }]} />
        </div>
      </div>
    </>
  );
}
