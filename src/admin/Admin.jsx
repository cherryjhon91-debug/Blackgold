import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Icon, { Logo } from '../components/icons.jsx';
import { RealCar } from '../components/CarArt.jsx';
import { Badge, Empty, Form, Loading, Stat, toast } from '../components/ui.jsx';
import { SegBar, Sparkline, SERIES } from '../components/charts.jsx';
import { api, post, token, useData, STAFF_APP } from '../lib/api.js';
import { loadSeen, unseen, updateSeen } from '../lib/alertsSeen.js';
import AppDownloads from '../components/AppDownloads.jsx';
import Desk from './Desk.jsx';
import Ownership, { OwnershipBoard } from './Ownership.jsx';
import Locations from './Locations.jsx';
import { inr, inrShort, fmtDateTime, fmtDay, ago, initials, cap, reached } from '../lib/format.js';
import Leads from './Leads.jsx';
import { Bookings, BookingDetail } from './Bookings.jsx';
import { Vehicles, VehicleDetail } from './Fleet.jsx';
import { Customers, CustomerDetail } from './Customers.jsx';
import { Expenses, Loans } from './Money.jsx';
import { Maintenance, Documents, Tasks } from './Ops.jsx';
import { Marketing, Analytics } from './Growth.jsx';
import { Team, Pricing, Settings } from './Setup.jsx';
import ApiDashboard from './ApiDashboard.jsx';
import { WA_KIND } from './WaAlerts.jsx';
import { WhatsAppInbox, Tracking } from './Live.jsx';
import CarProfit from './CarProfit.jsx';
import Revenue from './Revenue.jsx';
import Scope, { ScopeCard } from './Scope.jsx';
import StaffWork from './StaffWork.jsx';
import StaffNotices from './StaffNotices.jsx';
import Referrals from './Referrals.jsx';
import Hr, { EmployeeDetail } from './Hr.jsx';
import Profile from './Profile.jsx';
import { MyAttendance, PunchBar, SignOutButton } from './Punch.jsx';

const AdminCtx = createContext(null);
export const useAdmin = () => useContext(AdminCtx);

const NAV = [
  ['Overview', [['', 'Dashboard', 'home', null], ['desk', 'Handover desk', 'key', 'bookings'], ['alerts', 'Alerts', 'bell', null]]],
  ['Sales', [['leads', 'Leads', 'inbox', 'leads'], ['whatsapp', 'WhatsApp', 'chat', 'leads'], ['bookings', 'Bookings', 'calendar', 'bookings'], ['customers', 'Customers', 'users', 'customers']]],
  ['Fleet', [['fleet', 'Vehicles', 'car', 'fleet'], ['ownership', 'Own & attached cars', 'key', 'fleet'], ['locations', 'Locations', 'pin', 'fleet'], ['tracking', 'Live tracking', 'pin', 'fleet'], ['maintenance', 'Maintenance', 'wrench', 'maintenance'], ['documents', 'Documents', 'file', 'documents']]],
  ['Money', [['revenue', 'Total Business', 'wallet', 'payments'], ['scope', 'Business Scope', 'trend', 'payments'], ['expenses', 'Expenses', 'receipt', 'expenses'], ['loans', 'Loans & EMI', 'bank', 'loans'], ['car-profit', 'Car profit', 'chart', 'analytics']]],
  ['Growth', [['marketing', 'Marketing', 'megaphone', 'marketing'], ['referrals', 'Referrals', 'gift', 'customers'], ['analytics', 'Analytics', 'chart', 'analytics']]],
  ['People', [['profile', 'My profile', 'user', null], ['me', 'My attendance', 'clock', null], ['work', 'Employee work', 'check', 'work'], ['hr', 'HR & Payroll', 'id', 'hr']]],
  ['Workspace', [['tasks', 'Tasks', 'tasks', null], ['team', 'Team & Roles', 'shield', 'team'], ['pricing', 'Pricing', 'tag', 'pricing'], ['api', 'API Dashboard', 'plug', 'settings'], ['settings', 'Admin Settings', 'settings', 'settings']]],
];

export default function Admin() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const load = () => (token.get('staff') ? api('/auth/staff/me').then(setUser).catch(() => setUser(null)).finally(() => setReady(true)) : (setUser(null), setReady(true)));
  useEffect(() => { load(); }, []);
  if (!ready) return <Loading />;
  if (!user) return <Login onDone={load} />;
  return <Shell user={user} onSignOut={() => { token.set('staff', null); setUser(null); }} />;
}

function Login({ onDone }) {
  return (
    <div className="login-wrap">
      <div className="login-art">
        <Logo big />
        <div className="rise"><div style={{ width: '100%', maxWidth: 560, margin: '0 8% 0 0' }}><RealCar glow spin /></div>
          <h1 style={{ fontSize: 44, marginTop: 20 }}>Run the whole fleet from <span className="gold">one screen.</span></h1>
          <p className="muted" style={{ marginTop: 12, maxWidth: 460 }}>Leads, bookings, handovers, payments, maintenance, papers and EMIs — always up to date.</p></div>
        <span className="mono dim">Black Gold Rent A Car · Staff console</span>
      </div>
      <div className="login-form">
        <div className="stack" style={{ width: '100%', maxWidth: 380 }}>
          <div><div className="mono">Staff console</div><h2 style={{ marginTop: 6 }}>Sign in</h2></div>
          <Form submitLabel="Sign In" onSubmit={async (v) => { const r = await post('/auth/staff/login', v); token.set('staff', r.token); onDone(); }}
            fields={[{ name: 'email', label: 'Email or mobile number', inputMode: 'email', required: true, full: true, autoComplete: 'username' }, { name: 'password', label: 'Password', type: 'password', required: true, full: true, autoComplete: 'current-password' }]} />
          {!STAFF_APP && <Link to="/" className="muted small center">← Back to customer site</Link>}
        </div>
      </div>
    </div>
  );
}

function Shell({ user, onSignOut }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { data: alerts, reload: reloadAlerts } = useData('/alerts', [pathname.split('/')[2]]);
  const { data: staff } = useData('/staff-lite');
  const { data: meta } = useData('/meta');
  const [waUnread, setWaUnread] = useState(0); const [waOpen, setWaOpen] = useState(0); const waSeen = useRef(null);
  useEffect(() => { setOpen(false); }, [pathname]);
  const can = (perm) => !perm || user.perms.includes('*') || user.perms.includes(perm) || (perm.endsWith('.view') && user.perms.includes(perm.replace('.view', '.edit')));
  const reloadWa = () => {
    api('/whatsapp/chats').then((c) => setWaUnread(c.reduce((n, x) => n + x.unread, 0))).catch(() => {});
    // A new WhatsApp alert also pops up, whichever page is open.
    api('/whatsapp/alerts').then((rows) => {
      const top = Math.max(0, ...rows.map((a) => a.id)); const fresh = waSeen.current === null ? [] : rows.filter((a) => a.id > waSeen.current);
      waSeen.current = Math.max(waSeen.current || 0, top); setWaOpen(rows.length);
      if (fresh.length) { toast(fresh.length > 1 ? `${fresh.length} new WhatsApp alerts` : `WhatsApp: ${WA_KIND[fresh[0].kind]?.[0] || 'New alert'} from ${fresh[0].name || '+' + fresh[0].chat}`, fresh.some((a) => a.kind === 'trouble') ? 'error' : 'ok'); reloadAlerts(); }
    }).catch(() => {});
  };
  useEffect(() => {
    if (!can('leads.view')) return undefined;
    const tick = reloadWa;
    tick(); const t = setInterval(tick, 20000); return () => clearInterval(t);
  }, [pathname]);
  const ctx = useMemo(() => ({ user, can, alerts: alerts || [], reloadAlerts, reloadWa, waOpen, staff: staff || [], tiers: meta?.tiers || [], company: meta?.company || {}, modules: meta?.modules || [] }), [user, alerts, staff, meta, waOpen]);
  const onAlerts = pathname.split('/')[2] === 'alerts';
  const [seen, setSeen] = useState(() => loadSeen(user.id));
  useEffect(() => { if (alerts) setSeen((s) => updateSeen(user.id, s, alerts, onAlerts)); }, [alerts, onAlerts, user.id]);
  const urgent = onAlerts ? 0 : unseen(alerts || [], seen).length;
  const guard = (perm, el) => (can(perm + '.view') ? el : <Empty icon="shield" title="No access">Your role does not include this section. Ask the owner if you need it.</Empty>);
  return (
    <AdminCtx.Provider value={ctx}>
      <StaffNotices />
      <div className="admin">
        <aside className={'side' + (open ? ' open' : '')}>
          <Link to="/admin"><Logo small /></Link>
          {NAV.map(([group, items]) => {
            const shown = items.filter(([, , , perm]) => can(perm && perm + '.view'));
            return shown.length ? (
              <div key={group}><div className="group">{group}</div>
                {shown.map(([path, label, icon]) => <NavLink key={path} to={'/admin/' + path} end={path === ''}><Icon name={icon} size={17} />{label}{path === 'alerts' && urgent > 0 && <span className="count">{urgent}</span>}{path === 'whatsapp' && (waOpen || waUnread) > 0 && <span className="count">{waOpen || waUnread}</span>}</NavLink>)}
              </div>
            ) : null;
          })}
          {!STAFF_APP && <div style={{ marginTop: 'auto', paddingTop: 16 }}><a href="/" target="_blank" rel="noreferrer"><Icon name="arrow" size={17} />Customer site</a></div>}
        </aside>
        {open && <div className="overlay only-mobile" style={{ zIndex: 55 }} onClick={() => setOpen(false)} />}
        <div style={{ minWidth: 0 }}>
          <header className="topbar">
            <button className="iconbtn only-mobile" onClick={() => setOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
            <span className="mono dim"><span className="date-long">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span><span className="date-short">{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span></span>
            <div className="row">
              <Link className="iconbtn" to="/admin/alerts" aria-label={urgent ? `${urgent} new alerts` : 'Alerts'}><Icon name="bell" />{urgent > 0 && <span style={{ position: 'absolute', top: 7, right: 8, width: 8, height: 8, borderRadius: 8, background: 'var(--crit)' }} />}</Link>
              <Link to="/admin/profile" title="My profile" className="row" style={{ gap: 9 }}><span className="avatar">{initials(user.name)}</span><div className="small" style={{ lineHeight: 1.2 }}><b>{user.name}</b><div className="tiny dim">{user.role}</div></div></Link>
              <SignOutButton onSignOut={onSignOut} />
            </div>
          </header>
          <div className="page">
            <PunchBar pathname={pathname} />
            <Routes>
              <Route path="" element={STAFF_APP && can('bookings.view') ? <Navigate to="/admin/desk" replace /> : <Dashboard />} />
              <Route path="desk" element={guard('bookings', <Desk />)} />
              <Route path="alerts" element={<Alerts />} />
              <Route path="leads" element={guard('leads', <Leads />)} />
              <Route path="whatsapp" element={guard('leads', <WhatsAppInbox />)} />
              <Route path="tracking" element={guard('fleet', <Tracking />)} />
              <Route path="bookings" element={guard('bookings', <Bookings />)} />
              <Route path="bookings/:id" element={guard('bookings', <BookingDetail />)} />
              <Route path="customers" element={guard('customers', <Customers />)} />
              <Route path="customers/:id" element={guard('customers', <CustomerDetail />)} />
              <Route path="fleet" element={guard('fleet', <Vehicles />)} />
              <Route path="ownership" element={guard('fleet', <Ownership />)} />
              <Route path="locations" element={guard('fleet', <Locations />)} />
              <Route path="fleet/:id" element={guard('fleet', <VehicleDetail />)} />
              <Route path="maintenance" element={guard('maintenance', <Maintenance />)} />
              <Route path="documents" element={guard('documents', <Documents />)} />
              <Route path="revenue" element={guard('payments', <Revenue />)} />
              <Route path="scope" element={guard('payments', <Scope />)} />
              <Route path="work" element={guard('work', <StaffWork />)} />
              <Route path="payments" element={<Navigate to="/admin/revenue" replace />} />
              <Route path="expenses" element={guard('expenses', <Expenses />)} />
              <Route path="loans" element={guard('loans', <Loans />)} />
              <Route path="car-profit" element={guard('analytics', <CarProfit />)} />
              <Route path="marketing" element={guard('marketing', <Marketing />)} />
              <Route path="referrals" element={guard('customers', <Referrals />)} />
              <Route path="analytics" element={guard('analytics', <Analytics />)} />
              <Route path="tasks" element={<Tasks />} />
              <Route path="profile" element={<Profile />} />
              <Route path="me" element={<MyAttendance company={meta?.company || {}} />} />
              <Route path="hr" element={guard('hr', <Hr />)} />
              <Route path="hr/:id" element={guard('hr', <EmployeeDetail />)} />
              <Route path="team" element={guard('team', <Team />)} />
              <Route path="pricing" element={guard('pricing', <Pricing />)} />
              <Route path="api" element={guard('settings', <ApiDashboard />)} />
              <Route path="settings" element={guard('settings', <Settings />)} />
              <Route path="login" element={<Navigate to="/admin" replace />} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Routes>
          </div>
        </div>
      </div>
    </AdminCtx.Provider>
  );
}

export const PageHead = ({ title, sub, children }) => (
  <div className="page-head"><div><h1 style={{ fontSize: 28 }}>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row wrap">{children}</div></div>
);

const ALERT_ICON = { document: 'file', emi: 'bank', service: 'wrench', maintenance: 'wrench', request: 'calendar', pickup: 'key', return: 'car', overdue: 'alert', due: 'wallet', kyc: 'id', lead: 'inbox', leave: 'calendar', happy: 'gift', connection: 'plug', whatsapp: 'chat' };
export const AlertRow = ({ a }) => (
  <Link to={a.link} className={'alert-row ' + a.severity}>
    <span className="dot"><Icon name={ALERT_ICON[a.type] || 'bell'} size={16} /></span>
    <div className="grow"><div style={{ fontWeight: 600 }}>{a.title}</div><div className="small muted">{a.detail}</div></div>
    <Icon name="chevR" size={16} style={{ color: 'var(--dim)', marginTop: 6 }} />
  </Link>
);

function Alerts() {
  const { alerts } = useAdmin();
  const [f, setF] = useState('');
  const groups = [...new Set(alerts.map((a) => a.module))];
  const shown = alerts.filter((a) => !f || a.module === f);
  return (
    <>
      <PageHead title="Alerts" sub="Everything that needs attention: papers, EMIs, service, returns, payments, leads and WhatsApp requests." />
      <div className="row wrap" style={{ marginBottom: 16 }}>
        <button className={'chip' + (!f ? ' active' : '')} onClick={() => setF('')}>All ({alerts.length})</button>
        {groups.map((g) => <button key={g} className={'chip' + (f === g ? ' active' : '')} onClick={() => setF(g)}>{cap(g)} ({alerts.filter((a) => a.module === g).length})</button>)}
      </div>
      <div className="card">{shown.length ? shown.map((a, i) => <AlertRow key={i} a={a} />) : <Empty icon="check" title="All clear">Nothing needs attention right now.</Empty>}</div>
    </>
  );
}

function Dashboard() {
  const { user, alerts, can } = useAdmin();
  const { data: d } = useData('/dashboard');
  const nav = useNavigate();
  if (!d) return <Loading />;
  const f = d.fleet; const money = can('payments.view') || can('analytics.view');
  const done = async (t) => { await api(`/tasks/${t.id}`, { method: 'PUT', body: { status: 'done' } }); toast('Task done'); nav(0); };
  const BookingLine = ({ b, label }) => (
    <Link to={`/admin/bookings/${b.id}`} className="alert-row">
      <span className="dot" style={{ background: 'var(--card2)', color: 'var(--gold)' }}><Icon name={label === 'Return' ? 'car' : 'key'} size={16} /></span>
      <div className="grow"><div style={{ fontWeight: 600 }}>{b.customer_name} <span className="dim" style={{ fontWeight: 400 }}>· {b.brand} {b.model} · {b.reg_no}</span></div><div className="small muted">{label} {fmtDateTime(label === 'Return' ? b.end_at : b.start_at)} · {b.code}</div></div>
      <Badge value={b.status} />
    </Link>
  );
  return (
    <>
      <PageHead title={`Hello, ${user.name.split(' ')[0]}`} sub="Here is how the business looks right now.">
        {can('bookings.edit') && <Link className="btn primary" to="/admin/bookings?new=1"><Icon name="plus" size={16} />New booking</Link>}
        {can('leads.edit') && <Link className="btn" to="/admin/leads?new=1"><Icon name="plus" size={16} />Add lead</Link>}
      </PageHead>
      <div className="stack loose">
        <div className="stats">
          <Stat icon="car" label="Cars on rent" value={`${d.on_rent} / ${d.fleet_total}`} sub={`${f.available || 0} available · ${f.maintenance || 0} in workshop`} />
          {money ? <Stat icon="wallet" label="Total Business this month" value={inrShort(d.revenue_month)} sub={`Expenses ${inrShort(d.expenses_month)}`} /> : <Stat icon="calendar" label="Booking requests" value={d.requests} sub="Waiting for confirmation" />}
          {d.scope && <Stat icon="trend" label="Business Scope" value={inrShort(d.scope.per_day * d.scope.month_days)} sub={`This month · ${reached(d.scope.received, d.scope.per_day * d.scope.month_days)} reached`} />}
          <Stat icon="inbox" label="Leads this month" value={d.leads_month} sub={`${d.leads_converted_month} converted · ${d.leads_new} new to call`} />
          {money ? <Stat icon="receipt" label="To collect" value={inrShort(d.receivable)} sub={`Deposits held ${inrShort(d.deposits_held)}`} tone={d.receivable > 0 ? 'warn' : ''} /> : <Stat icon="bell" label="Open alerts" value={alerts.length} sub="Across your sections" />}
        </div>
        {d.scope && <ScopeCard s={d.scope} days={d.revenue_14d} />}
        <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }}>
          <div className="stack loose">
            <div className="card">
              <div className="card-head"><h3>Today</h3><Link to="/admin/bookings" className="small gold">All bookings</Link></div>
              {[...d.pickups_today.map((b) => [b, 'Pickup']), ...d.returns_today.map((b) => [b, 'Return'])].map(([b, l]) => <BookingLine key={l + b.id} b={b} label={l} />)}
              {!d.pickups_today.length && !d.returns_today.length && <Empty icon="calendar" title="No pickups or returns due today" />}
            </div>
            <div className="card">
              <div className="card-head"><h3>Needs attention</h3><Link to="/admin/alerts" className="small gold">View all {alerts.length}</Link></div>
              {alerts.length ? alerts.slice(0, 7).map((a, i) => <AlertRow key={i} a={a} />) : <Empty icon="check" title="All clear" />}
            </div>
            {d.upcoming.length > 0 && <div className="card"><div className="card-head"><h3>Coming up</h3></div>{d.upcoming.map((b) => <BookingLine key={b.id} b={b} label="Pickup" />)}</div>}
          </div>
          <div className="stack loose">
            <div className="card pad stack">
              <h3>Fleet right now</h3>
              <SegBar parts={[{ label: 'On rent', value: f.rented || 0, color: SERIES[3] }, { label: 'Available', value: f.available || 0, color: SERIES[2] }, { label: 'Workshop', value: f.maintenance || 0, color: SERIES[1] }]} />
            </div>
            {money && (
              <div className="card pad stack tight">
                <div className="row between"><h3>Collections, last 14 days</h3><b className="num">{inrShort(d.revenue_14d.reduce((s, x) => s + x.value, 0))}</b></div>
                <Sparkline values={d.revenue_14d.map((x) => x.value)} height={60} />
                <div className="row between tiny dim"><span>{fmtDay(d.revenue_14d[0].date)}</span><span>Today</span></div>
              </div>
            )}
            <div className="card">
              <div className="card-head"><h3>My tasks</h3><Link to="/admin/tasks" className="small gold">All tasks</Link></div>
              {d.my_tasks.length ? d.my_tasks.map((t) => (
                <div key={t.id} className="alert-row"><button className="iconbtn" style={{ border: '1px solid var(--line2)', width: 28, height: 28 }} onClick={() => done(t)} aria-label="Mark done"><Icon name="check" size={14} /></button>
                  <div className="grow"><div style={{ fontWeight: 600 }}>{t.title}</div><div className="small muted">{t.due_date ? 'Due ' + fmtDay(t.due_date) : 'No due date'}</div></div>{t.priority === 'high' && <Badge value="high" />}</div>
              )) : <Empty icon="tasks" title="No open tasks" />}
            </div>
            {d.recent_leads.length > 0 && (
              <div className="card"><div className="card-head"><h3>Latest leads</h3><Link to="/admin/leads" className="small gold">Open leads</Link></div>
                {d.recent_leads.map((l) => <Link key={l.id} to={`/admin/leads?open=${l.id}`} className="alert-row"><span className="avatar" style={{ width: 30, height: 30, fontSize: 12 }}>{initials(l.name)}</span><div className="grow"><div style={{ fontWeight: 600 }}>{l.name}</div><div className="small muted">{cap(l.source)} · {ago(l.created_at)}</div></div><Badge value={l.status} /></Link>)}
              </div>
            )}
          </div>
        </div>
        {can('fleet.view') && <section className="stack"><div className="row between"><h2 style={{ fontSize: 20 }}>Own & attached cars</h2><Link to="/admin/ownership" className="small gold">All details</Link></div><OwnershipBoard /></section>}
        <AppDownloads all />
      </div>
    </>
  );
}
