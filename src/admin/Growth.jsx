import { useState } from 'react';
import { Link } from 'react-router-dom';
import AdBuilder, { isMeta, PLATFORM_LABEL } from './AdBuilder.jsx';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, Loading, Modal, Stat, Table, Tabs, act, confirmBox, toast } from '../components/ui.jsx';
import { BarChart, LineChart, HBars, SegBar, SERIES, SCOPE_LINE } from '../components/charts.jsx';
import { post, put, del, useData } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtMonth, cap, today, PAY_MODES, reached } from '../lib/format.js';

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const campaignFields = (staff) => [{ name: 'name', label: 'Campaign name', required: true, full: true, placeholder: 'Instagram Reels — Weekend offer' },
  { name: 'platform', label: 'Platform', type: 'select', options: ['instagram', 'facebook', 'google', 'whatsapp', 'other'], required: true, default: 'instagram' }, { name: 'status', label: 'Status', type: 'select', options: ['running', 'paused', 'ended'], default: 'running', required: true },
  { name: 'start_date', label: 'Start date', type: 'date', default: today() }, { name: 'end_date', label: 'End date', type: 'date' }, { name: 'budget', label: 'Budget (₹)', type: 'number' },
  { name: 'run_by', label: 'Run by (team member)', type: 'select', options: staff.map((s) => ({ value: s.id, label: `${s.name} (${s.role})` })), placeholder: 'Not set' },
  { name: 'ad_ref', label: 'Ad ID or headline', hint: 'Used to match WhatsApp leads that come from this ad' }, { name: 'notes', label: 'Notes', type: 'textarea', full: true }];

export function Marketing() {
  const { can, staff } = useAdmin();
  const { data, reload } = useData('/campaigns');
  const { data: ads, reload: reloadAds } = useData('/ads/status');
  const [modal, setModal] = useState(null);
  if (!data || !ads) return <Loading />;
  const edit = can('marketing.edit');
  const t = data.reduce((o, c) => ({ spend: o.spend + c.spend, leads: o.leads + c.leads, converted: o.converted + c.converted, revenue: o.revenue + c.revenue }), { spend: 0, leads: 0, converted: 0, revenue: 0 });
  const done = (msg) => { setModal(null); reload(); if (msg) toast(msg); };
  const launch = async (c) => { if (await confirmBox(`Start "${c.name}" now? Your ad account is charged up to about ${inr(c.daily_budget)} per day.`, { yes: 'Start the ad' })) { await act(() => post(`/ads/campaigns/${c.id}/launch`, { live: true }), 'Ad sent to the platform. It goes live after their review.'); reload(); } };
  const flip = async (c, action) => { await act(() => post(`/ads/campaigns/${c.id}/${action}`), action === 'pause' ? 'Ad paused' : 'Ad running again'); reload(); };
  const sync = () => act(async () => { const r = await post('/ads/sync'); reload(); if (r.errors.length) throw new Error(r.errors[0]); }, 'Numbers updated from the ad accounts');
  const anyLive = data.some((c) => c.auto && c.ext);
  const remove = async (c) => { if (await confirmBox(`Delete "${c.name}"? Its leads and spend entries stay.`, { danger: true, yes: 'Delete' })) { await del(`/campaigns/${c.id}`); done('Campaign deleted'); } };
  return (
    <>
      <PageHead title="Marketing" sub="What each ad campaign costs, how many leads it brings and how many become bookings.">{edit && anyLive && <button className="btn" onClick={sync}><Icon name="trend" size={16} />Update numbers</button>}{edit && <button className="btn primary" onClick={() => setModal({ kind: 'choose' })}><Icon name="plus" size={16} />New campaign</button>}</PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="megaphone" label="Total ad spend" value={inrShort(t.spend)} sub={`${data.filter((c) => c.status === 'running').length} campaigns running`} />
          <Stat icon="inbox" label="Leads from ads" value={t.leads} sub={`${inr(t.leads ? t.spend / t.leads : 0)} per lead`} />
          <Stat icon="check" label="Converted" value={`${t.converted} (${pct(t.converted, t.leads)}%)`} sub={`${inr(t.converted ? t.spend / t.converted : 0)} per booking`} />
          <Stat icon="trend" label="Total Business from ad leads" value={inrShort(t.revenue)} sub={t.spend ? `${(t.revenue / t.spend).toFixed(1)}× return on ad spend` : ''} tone="good" />
        </div>
        {data.length ? (
          <div className="grid g2">
            {data.map((c) => (
              <div key={c.id} className="card pad stack">
                <div className="row between top"><div><div className="mono dim">{PLATFORM_LABEL[c.platform] || c.platform}{c.auto ? ' · run by the app' : ''}</div><h3 style={{ marginTop: 3 }}>{c.name}</h3><span className="small muted">{fmtDate(c.start_date)}{c.end_date ? ' → ' + fmtDate(c.end_date) : ' → running'}{c.run_by_name ? ` · run by ${c.run_by_name}` : ''}</span></div><Badge value={c.status} /></div>
                <div className="grid g4" style={{ gap: 10 }}>
                  {[['Spend', inrShort(c.spend)], ['Leads', c.leads], ['Bookings', `${c.converted} · ${pct(c.converted, c.leads)}%`], ['Total Business', inrShort(c.revenue)]].map(([k, v]) => <div key={k}><div className="tiny dim">{k}</div><b className="num">{v}</b></div>)}
                </div>
                {c.auto ? <div className="tiny dim">{c.ext ? <>{(c.impressions || 0).toLocaleString('en-IN')} views · {(c.clicks || 0).toLocaleString('en-IN')} clicks{c.impressions ? ` · ${pct(c.clicks, c.impressions)}% click rate` : ''}{c.clicks ? ` · ${inr(c.spend / c.clicks)} per click` : ''} · daily budget {inr(c.daily_budget)}{c.ext_status ? ` · platform says: ${String(c.ext_status).replace(/_/g, ' ').toLowerCase()}` : ''}{c.synced_at ? ` · updated ${fmtDate(c.synced_at)}` : ''}</> : <>Draft: not sent to {isMeta(c) ? 'Meta' : 'Google'} yet · daily budget {inr(c.daily_budget)}</>}</div> : null}
                {c.ext_error && <div className="error small">{c.ext_error}</div>}
                {c.budget > 0 && <div><div className="seg" style={{ height: 8 }}><div style={{ flex: Math.min(c.spend, c.budget), background: c.spend > c.budget ? 'var(--crit)' : 'var(--gold)' }} /><div style={{ flex: Math.max(0.01, c.budget - c.spend), background: 'var(--line2)' }} /></div><div className="tiny dim" style={{ marginTop: 4 }}>{inr(c.spend)} of {inr(c.budget)} budget used · cost per lead {inr(c.leads ? c.spend / c.leads : 0)}</div></div>}
                {edit && <div className="row wrap">{c.auto ? <>
                  {!c.ext && <button className="btn sm primary" disabled={!ads[isMeta(c) ? 'meta' : 'google']} onClick={() => launch(c)}><Icon name="megaphone" size={14} />Start ad</button>}
                  {!c.ext && <button className="btn sm" onClick={() => setModal({ kind: 'ad', row: c })}>Edit</button>}
                  {c.ext && c.status === 'running' && <button className="btn sm" onClick={() => flip(c, 'pause')}>Pause</button>}
                  {c.ext && c.status !== 'running' && <button className="btn sm primary" onClick={() => flip(c, 'resume')}>Resume</button>}
                </> : <><button className="btn sm primary" onClick={() => setModal({ kind: 'spend', c })}><Icon name="plus" size={14} />Add spend</button><button className="btn sm" onClick={() => setModal({ kind: 'campaign', row: c })}>Edit</button></>}<button className="iconbtn" onClick={() => remove(c)} aria-label="Delete"><Icon name="trash" size={15} /></button></div>}
              </div>
            ))}
          </div>
        ) : <div className="card"><Empty icon="megaphone" title="No campaigns yet">Create one for each ad you run so leads and spend are tracked against it.</Empty></div>}
      </div>
      {modal?.kind === 'choose' && (
        <Modal title="New campaign" onClose={() => setModal(null)}>
          <div className="stack">
            {[['meta', 'megaphone', 'Facebook / Instagram ad', 'The app creates and runs the ad: photo, text, audience, budget. People tap it to chat on WhatsApp or open the website.'],
              ['google', 'search', 'Google Search ad', 'The app creates the ad for people searching your keywords on Google: keywords, headlines, locations, budget.']].map(([k, icon, title, text]) => (
              <button key={k} type="button" className="choice" onClick={() => setModal({ kind: 'ad', platform: k })}><span className="key-ico"><Icon name={icon} size={18} /></span><span><b>{title}</b> <Badge tone={ads[k] ? 'good' : 'warn'}>{ads[k] ? 'Account connected' : 'Not connected'}</Badge><br /><span className="small muted">{text}</span></span></button>))}
            <button type="button" className="choice" onClick={() => setModal({ kind: 'campaign' })}><span className="key-ico"><Icon name="edit" size={18} /></span><span><b>Only track an ad I run myself</b><br /><span className="small muted">For ads you create in the platform, pamphlets, hoardings etc. You type the spend; leads and bookings are counted against it.</span></span></button>
            {(!ads.meta || !ads.google) && <p className="tiny dim">To let the app run ads, add the ad account keys in <Link className="gold" to="/admin/settings?tab=keys">Settings → API keys</Link>. You can prepare drafts before that.</p>}
          </div>
        </Modal>
      )}
      {modal?.kind === 'ad' && <AdBuilder platform={modal.platform} row={modal.row} staff={staff} status={ads} onClose={() => setModal(null)} onDone={(m) => { reloadAds(); done(m); }} />}
      {modal?.kind === 'campaign' && <FormModal title={modal.row ? 'Edit campaign' : 'New campaign'} fields={campaignFields(staff)} initial={modal.row} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.row ? await put(`/campaigns/${modal.row.id}`, v) : await post('/campaigns', v); done('Campaign saved'); }} />}
      {modal?.kind === 'spend' && <FormModal title={`Add spend · ${modal.c.name}`} size="sm" submitLabel="Add spend" onClose={() => setModal(null)} initial={{ date: today(), mode: 'card' }}
        fields={[{ name: 'amount', label: 'Amount spent (₹)', type: 'number', required: true, min: 1, full: true }, { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'mode', label: 'Paid by', type: 'select', options: PAY_MODES }, { name: 'note', label: 'Note', full: true }]}
        onSubmit={async (v) => { await post('/expenses', { ...v, category: 'ads', campaign_id: modal.c.id, vendor: cap(modal.c.platform) + ' Ads' }); done('Ad spend recorded'); }} />}
    </>
  );
}

const Panel = ({ title, sub, children, right }) => (
  <div className="card pad stack"><div className="row between top"><div><h3>{title}</h3>{sub && <p className="small muted">{sub}</p>}</div>{right}</div>{children}</div>
);

export function Analytics() {
  const [months, setMonths] = useState(6); const [table, setTable] = useState(false);
  const { data: a } = useData(`/analytics?months=${months}`);
  if (!a) return <Loading />;
  const t = a.totals; const u = a.upcoming; const L = a.loans;
  const series = a.series.map((r) => ({ ...r, label: fmtMonth(r.month) }));
  const upcomingTotal = u.emi.amount + u.renewals.amount + u.maintenance.amount;
  return (
    <>
      <PageHead title="Analytics" sub="Total Business, costs, leads and fleet performance in one place.">
        <button className="btn" onClick={() => setTable(!table)}><Icon name={table ? 'chart' : 'list'} size={16} />{table ? 'Charts' : 'Table view'}</button>
        <div className="row" style={{ gap: 6 }}>{[[1, 'This month'], [3, '3 months'], [6, '6 months'], [12, '12 months']].map(([n, l]) => <button key={n} className={'chip' + (months === n ? ' active' : '')} onClick={() => setMonths(n)}>{l}</button>)}</div>
      </PageHead>
      <div className="stack loose">
        <div className="stats">
          <Stat icon="wallet" label="Total Business collected" value={inrShort(t.revenue)} sub={`${t.bookings} bookings started`} />
          <Stat icon="trend" label="Business Scope this month" value={inrShort(a.scope.month)} sub={`${inrShort(a.scope.per_day)} a day · ${reached(a.scope.received, a.scope.month)} reached`} />
          <Stat icon="receipt" label="Total expenses" value={inrShort(t.expenses)} sub={`EMI ${inrShort(t.emi)} · Insurance ${inrShort(t.insurance)}`} />
          <Stat icon="trend" label="Profit (Total Business − expenses)" value={inrShort(t.profit)} tone={t.profit >= 0 ? 'good' : 'crit'} sub={t.revenue ? `${pct(t.profit, t.revenue)}% margin` : ''} />
          <Stat icon="car" label="Fleet utilisation" value={`${t.utilisation}%`} sub={`${t.fleet} vehicles · share of days on rent`} />
          <Stat icon="inbox" label="Leads" value={t.leads} sub={`${t.converted} converted · ${t.conversion}% conversion`} />
          <Stat icon="megaphone" label="Ad spend" value={inrShort(t.ads)} sub={`${inr(t.cost_per_lead)} per lead · ${inr(t.cost_per_booking)} per booking`} />
          <Stat icon="wrench" label="Maintenance spend" value={inrShort(t.maintenance)} sub={`${inrShort(u.maintenance.amount)} planned next`} />
          <Stat icon="shield" label="To collect / deposits held" value={inrShort(t.receivable)} sub={`Holding ${inrShort(t.deposits)} in deposits`} tone={t.receivable > 0 ? 'warn' : ''} />
        </div>

        {table ? (
          <div className="card"><Table rows={a.series} columns={[{ label: 'Month', render: (r) => fmtMonth(r.month) }, ...[['revenue', 'Total Business'], ['scope', 'Business Scope'], ['expenses', 'Expenses'], ['profit', 'Profit'], ['ads', 'Ads'], ['maintenance', 'Maintenance'], ['insurance', 'Insurance'], ['emi', 'EMI']].map(([k, l]) => ({ label: l, right: true, render: (r) => inr(r[k]) })),
            { label: 'Bookings', right: true, render: (r) => r.bookings }, { label: 'Leads', right: true, render: (r) => r.leads }, { label: 'Converted', right: true, render: (r) => r.converted }]} /></div>
        ) : (
          <>
            <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
              <Panel title="Total Business and expenses" sub="Money collected against the Business Scope and money spent, month by month">
                <BarChart data={series} fmt={inrShort} target={SCOPE_LINE} series={[{ key: 'revenue', label: 'Total Business', color: SERIES[0] }, { key: 'expenses', label: 'Expenses', color: SERIES[1] }]} />
              </Panel>
              <Panel title="Where the money goes" sub="Expenses by category in this period">
                {a.expenseByCategory.length ? <HBars rows={a.expenseByCategory.map((r) => ({ label: r.category === "emi" ? "EMI" : r.category, value: r.value }))} fmt={inrShort} color={SERIES[1]} sub={(r) => `${pct(r.value, t.expenses)}%`} /> : <Empty icon="receipt" title="No expenses yet" />}
              </Panel>
            </div>
            <div className="grid g2">
              <Panel title="Leads and conversions" sub="New enquiries each month and how many became bookings">
                <LineChart data={series} series={[{ key: 'leads', label: 'Leads', color: SERIES[0] }, { key: 'converted', label: 'Converted', color: SERIES[2] }]} />
              </Panel>
              <Panel title="Lead funnel" sub="Where the leads of this period stand today">
                <HBars rows={a.funnel.map((f) => ({ label: f.status, value: f.count }))} color={SERIES[0]} sub={(r) => `${pct(r.value, t.leads)}%`} />
              </Panel>
            </div>
            <div className="grid g2">
              <Panel title="Lead sources" sub="Which channel brings leads, and which converts">
                <Table rows={a.sources} empty={<Empty icon="inbox" title="No leads in this period" />} columns={[{ label: 'Source', render: (s) => <b>{cap(s.source)}</b> }, { label: 'Leads', right: true, render: (s) => s.leads }, { label: 'Converted', right: true, render: (s) => `${s.converted} (${pct(s.converted, s.leads)}%)` },
                  { label: 'Ad spend', right: true, render: (s) => (s.spend ? inr(s.spend) : '—') }, { label: 'Cost / lead', right: true, render: (s) => (s.spend ? inr(s.spend / s.leads) : '—') }]} />
              </Panel>
              <Panel title="Top earning models" sub="Total Business collected by car model">
                {a.topModels.length ? <HBars rows={a.topModels.map((m) => ({ label: m.model, value: m.revenue, bookings: m.bookings }))} fmt={inrShort} color={SERIES[2]} sub={(r) => `· ${r.bookings} trips`} /> : <Empty icon="car" title="No Total Business yet" />}
              </Panel>
            </div>
            <div className="grid g2">
              <Panel title="Total Business by category">
                <SegBar fmt={inrShort} parts={a.byCategory.map((c, i) => ({ label: cap(c.category), value: c.revenue, color: SERIES[i % SERIES.length] }))} />
              </Panel>
              <Panel title="Bookings by plan" sub="How long customers keep the cars">
                <SegBar parts={a.byTier.map((c, i) => ({ label: c.tier, value: c.bookings, color: SERIES[i % SERIES.length] }))} />
              </Panel>
            </div>
          </>
        )}

        <div className="grid g2">
          <Panel title="Money going out in the next 30 days" right={<b className="big num">{inrShort(upcomingTotal)}</b>}>
            <div>
              <div className="line-item"><span className="muted">EMIs due ({u.emi.count})</span><b className="num">{inr(u.emi.amount)}</b></div>
              <div className="line-item"><span className="muted">Insurance and paper renewals ({u.renewals.count})</span><b className="num">{inr(u.renewals.amount)}</b></div>
              <div className="line-item"><span className="muted">Scheduled maintenance ({u.maintenance.count})</span><b className="num">{inr(u.maintenance.amount)}</b></div>
            </div>
            <p className="tiny dim">Renewal amounts are estimated from what was paid last time.</p>
          </Panel>
          <Panel title="Loans" sub={`${L.count} active · ${inr(L.monthly)} EMI every month`} right={L.overdue_n > 0 && <Badge tone="crit">{L.overdue_n} overdue</Badge>}>
            <SegBar fmt={inrShort} parts={[{ label: `Paid (${L.paid_n} EMIs)`, value: L.paid, color: SERIES[2] }, { label: `Remaining (${L.pending_n} EMIs)`, value: L.pending, color: SERIES[1] }]} />
          </Panel>
        </div>
        <div className="card"><div className="card-head"><h3>Campaign performance</h3></div>
          <Table rows={a.campaigns} empty={<Empty icon="megaphone" title="No campaigns yet" />} columns={[{ label: 'Campaign', render: (c) => <><b>{c.name}</b><div className="small muted">{cap(c.platform)}</div></> }, { label: 'Spend', right: true, render: (c) => inr(c.spend) }, { label: 'Leads', right: true, render: (c) => c.leads },
            { label: 'Cost / lead', right: true, render: (c) => inr(c.leads ? c.spend / c.leads : 0) }, { label: 'Converted', right: true, render: (c) => `${c.converted} (${pct(c.converted, c.leads)}%)` }, { label: 'Total Business', right: true, render: (c) => inr(c.revenue) },
            { label: 'Return', right: true, render: (c) => (c.spend ? (c.revenue / c.spend).toFixed(1) + '×' : '—') }]} /></div>
      </div>
    </>
  );
}
