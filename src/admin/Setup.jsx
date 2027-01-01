import { createContext, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, Form, FormModal, Loading, Modal, Table, Tabs, act, confirmBox, toast } from '../components/ui.jsx';
import { api, post, put, del, useData, token, BASE } from '../lib/api.js';
import { inr, fmtDate, fmtDateTime, ago, cap, initials } from '../lib/format.js';
import { tierRate } from '../../shared/pricing.js';

const moduleName = (m) => (m === 'hr' ? 'HR & payroll' : m === 'payments' ? 'Total Business & payments' : cap(m));

export function Team() {
  const { can, modules, user } = useAdmin();
  const { data: users, reload: reloadUsers } = useData('/users');
  const { data: roles, reload: reloadRoles } = useData('/roles');
  const { data: work } = useData('/hr/onboarding');
  const [tab, setTab] = useState('people'); const [modal, setModal] = useState(null);
  if (!users || !roles || !work) return <Loading />;
  const edit = can('team.edit');
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));
  const userFields = (isNew) => [{ name: 'name', label: 'Full name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', hint: 'They can sign in with this or the email' }, { name: 'email', label: 'Email', type: 'email', required: true, hint: 'Also used to sign in' },
    { name: 'role_id', label: 'Role', type: 'select', options: roleOptions, required: true }, { name: 'password', label: isNew ? 'Password' : 'New password (leave blank to keep)', type: 'password', required: isNew, hint: 'At least 8 characters', autoComplete: 'new-password' },
    ...(isNew ? [] : [{ name: 'active', label: 'Can sign in', type: 'checkbox' }]),
    { name: 'joined_on', label: 'Joining date', type: 'date' }, { name: 'emergency_phone', label: 'Emergency contact number', type: 'tel' },
    { name: 'shift_start', label: 'Work starts at', type: 'time', default: isNew ? work.shift_start : undefined, hint: isNew ? undefined : `Blank means the usual time, ${work.shift_start}` }, { name: 'shift_end', label: 'Work ends at', type: 'time', default: isNew ? work.shift_end : undefined, hint: isNew ? undefined : `Blank means the usual time, ${work.shift_end}` },
    { name: 'work_address', label: 'Office working address', type: 'textarea', rows: 2, full: true, placeholder: 'Building, street, area, city' },
    ...(work.sites.length ? [{ name: 'work_site_id', label: 'Office for attendance', type: 'select', full: true, placeholder: 'Nearest office', options: work.sites.map((s) => ({ value: s.id, label: s.name })), hint: 'Check-in distance is measured from this office. Add offices in HR & Payroll → Rules & offices.' }] : []),
    { name: 'address', label: 'Home address', full: true },
    { name: 'id_type', label: 'ID proof type', type: 'select', options: ['Aadhaar card', 'PAN card', 'Driving licence', 'Voter ID', 'Passport'].map((x) => ({ value: x, label: x })) }, { name: 'id_number', label: 'ID proof number' },
    { name: 'id_front_file_id', label: 'ID proof: front', type: 'photo' }, { name: 'id_back_file_id', label: 'ID proof: back', type: 'photo' }, { name: 'photo_file_id', label: 'Employee photo', type: 'photo' }];
  const done = (msg) => { setModal(null); reloadUsers(); reloadRoles(); toast(msg); };
  return (
    <>
      <PageHead title="Team & Roles" sub="Give each person a login and a role. A role decides which sections they can see and change.">
        {edit && (tab === 'people' ? <button className="btn primary" onClick={() => setModal({ kind: 'user' })}><Icon name="plus" size={16} />Add team member</button> : <button className="btn primary" onClick={() => setModal({ kind: 'role', row: { name: '', permissions: [] } })}><Icon name="plus" size={16} />New role</button>)}
      </PageHead>
      <Tabs tabs={[['people', `People (${users.length})`], ['roles', `Roles (${roles.length})`]]} value={tab} onChange={setTab} />
      <div style={{ marginTop: 16 }}>
        {tab === 'people' ? (
          <div className="card"><Table rows={users} onRow={edit ? (u) => setModal({ kind: 'user', row: u }) : undefined} columns={[
            { label: 'Employee ID', render: (u) => <b className="num">{u.emp_code || '—'}</b> },
            { label: 'Person', render: (u) => <span className="row"><span className="avatar">{initials(u.name)}</span><span><b>{u.name}</b>{u.id === user.id && <span className="dim"> (you)</span>}<div className="small muted">{u.email}</div></span></span> },
            { label: 'Role', render: (u) => <Badge tone="gold">{u.role}</Badge> }, { label: 'Mobile', render: (u) => u.phone || <span className="dim">Not added: signs in by email only</span> }, { label: 'Status', render: (u) => <Badge tone={u.active ? 'good' : 'crit'}>{u.active ? 'Active' : 'Disabled'}</Badge> }, { label: 'Added', render: (u) => fmtDate(u.created_at) }]} /></div>
        ) : (
          <div className="grid g2">
            {roles.map((r) => {
              const owner = r.permissions.includes('*');
              return (
                <div key={r.id} className="card pad stack">
                  <div className="row between"><div><h3>{r.name}</h3><span className="small muted">{r.members} member{r.members === 1 ? '' : 's'}</span></div>{edit && !owner && <button className="btn sm" onClick={() => setModal({ kind: 'role', row: r })}><Icon name="edit" size={14} />Edit access</button>}</div>
                  {owner ? <p className="muted small">Full access to everything, including team, pricing and settings.</p> : (
                    <div className="row wrap" style={{ gap: 6 }}>{modules.filter((m) => r.permissions.some((p) => p.startsWith(m + '.'))).map((m) => <Badge key={m} tone={r.permissions.includes(m + '.edit') ? 'gold' : ''}>{moduleName(m)} · {r.permissions.includes(m + '.edit') ? 'manage' : 'view'}</Badge>)}{!r.permissions.length && <span className="dim small">No access yet</span>}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {modal?.kind === 'user' && <FormModal title={modal.row ? `Edit ${modal.row.name}${modal.row.emp_code ? ` · ID ${modal.row.emp_code}` : ''}` : 'Add team member'} fields={userFields(!modal.row)} initial={modal.row} onClose={() => setModal(null)}
        onSubmit={async (v) => { const r = modal.row ? await put(`/users/${modal.row.id}`, v) : await post('/users', v); done(modal.row ? 'Team member saved' : `${v.name} added. Employee ID ${r.emp_code}`); }} />}
      {modal?.kind === 'role' && <RoleModal role={modal.row} modules={modules} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}

function RoleModal({ role, modules, onClose, onDone }) {
  const [name, setName] = useState(role.name);
  const [perms, setPerms] = useState(() => Object.fromEntries(modules.map((m) => [m, role.permissions.includes(m + '.edit') ? 'edit' : role.permissions.includes(m + '.view') ? 'view' : 'none'])));
  const save = () => act(async () => {
    const permissions = Object.entries(perms).filter(([, v]) => v !== 'none').map(([m, v]) => `${m}.${v}`);
    role.id ? await put(`/roles/${role.id}`, { name, permissions }) : await post('/roles', { name, permissions });
    onDone('Role saved');
  });
  const remove = async () => { if (await confirmBox(`Delete the ${role.name} role?`, { danger: true, yes: 'Delete role' })) act(async () => { await del(`/roles/${role.id}`); onDone('Role deleted'); }); };
  return (
    <Modal title={role.id ? `Access for ${role.name}` : 'New role'} onClose={onClose} footer={<>{role.id && !role.system && <button className="btn danger" onClick={remove}>Delete</button>}<button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={save}>Save role</button></>}>
      <div className="stack">
        <div className="field"><label htmlFor="rn">Role name</label><input id="rn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Field executive" /></div>
        <div className="perm-grid" role="group" aria-label="Permissions">
          <span className="h">Section</span><span className="h">No access</span><span className="h">View</span><span className="h">Manage</span>
          {modules.map((m) => [<span key={m}>{moduleName(m)}</span>, ...['none', 'view', 'edit'].map((lvl) => <label key={m + lvl}><input type="radio" name={'perm-' + m} checked={perms[m] === lvl} onChange={() => setPerms({ ...perms, [m]: lvl })} style={{ accentColor: 'var(--gold)', width: 17, height: 17 }} aria-label={`${m} ${lvl}`} /></label>)])}
        </div>
        <p className="tiny dim">Everyone can see the dashboard, alerts for their sections, and their own tasks and attendance. HR & payroll shows salaries, bank details and attendance photos.</p>
      </div>
    </Modal>
  );
}

export function Pricing() {
  const { can } = useAdmin();
  const { data: tiers, reload } = useData('/tiers');
  const { data: vehicles, reload: reloadVehicles } = useData('/vehicles');
  const [modal, setModal] = useState(null);
  if (!tiers || !vehicles) return <Loading />;
  const edit = can('pricing.edit');
  const models = Object.values(vehicles.filter((v) => v.status !== 'inactive').reduce((o, v) => { const k = [v.brand, v.model, v.variant].join('|'); (o[k] ||= { ...v, count: 0 }).count++; return o; }, {})).sort((a, b) => a.daily_rate - b.daily_rate);
  const active = tiers.filter((t) => t.active);
  const done = (msg) => { setModal(null); reload(); reloadVehicles(); toast(msg); };
  const tierFields = [{ name: 'name', label: 'Plan name', required: true, placeholder: 'Monthly' }, { name: 'min_days', label: 'Applies from (days)', type: 'number', min: 1, required: true },
    { name: 'discount_pct', label: 'Discount on daily price (%)', type: 'number', min: 0, max: 90, step: '0.5', required: true }, { name: 'km_per_day', label: 'Km per day on this plan', type: 'number', hint: 'Leave blank to use each vehicle\'s own limit' },
    { name: 'active', label: 'Plan is active', type: 'checkbox', default: 1, full: true }];
  return (
    <>
      <PageHead title="Pricing" sub="Set the daily price per model, then choose how much cheaper each longer plan is. You can still give any customer a special price on the booking.">{edit && <button className="btn primary" onClick={() => setModal({ kind: 'tier' })}><Icon name="plus" size={16} />Add plan</button>}</PageHead>
      <div className="stack loose">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {tiers.map((t) => (
            <button key={t.id} className="plan-card card hover" style={{ textAlign: 'left', color: 'inherit', font: 'inherit', opacity: t.active ? 1 : 0.5 }} disabled={!edit} onClick={() => setModal({ kind: 'tier', row: t })}>
              <div className="row between"><span className="mono dim">{t.min_days}+ day{t.min_days > 1 ? 's' : ''}</span>{edit && <Icon name="edit" size={14} style={{ color: 'var(--dim)' }} />}</div>
              <h3 style={{ margin: '6px 0 12px', fontSize: 20 }}>{t.name}</h3>
              <div className="off" style={{ fontSize: 34 }}>{t.discount_pct}%</div><div className="muted small">off the daily price{t.km_per_day ? ` · ${t.km_per_day} km/day` : ''}{!t.active && ' · switched off'}</div>
            </button>
          ))}
        </div>
        <div className="card">
          <div className="card-head"><div><h3>Price per day, by model and plan</h3><span className="small muted">Click a model to change its daily price, deposit and km limit for all its vehicles.</span></div></div>
          <Table rows={models} onRow={edit ? (m) => setModal({ kind: 'model', row: m }) : undefined} empty={<Empty icon="car" title="Add vehicles to see prices" />} columns={[
            { label: 'Model', render: (m) => <><b>{m.brand} {m.model}</b> <span className="muted">{m.variant}</span><div className="small muted">{m.count} vehicle{m.count > 1 ? 's' : ''} · deposit {inr(m.deposit)}</div></> },
            ...active.map((t) => ({ label: t.name, right: true, render: (m) => <span className={t.discount_pct ? '' : 'gold'} style={{ fontWeight: t.discount_pct ? 400 : 700 }}>{inr(tierRate(m, t))}</span> })),
            { label: 'Monthly total', right: true, render: (m) => { const t = [...active].reverse().find((x) => x.min_days <= 30); return <b>{inr(tierRate(m, t) * 30)}</b>; } }]} />
        </div>
      </div>
      {modal?.kind === 'tier' && <FormModal title={modal.row ? `Edit ${modal.row.name} plan` : 'Add plan'} fields={tierFields} initial={modal.row} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.row ? await put(`/tiers/${modal.row.id}`, v) : await post('/tiers', v); done('Plan saved'); }}>
        {modal.row && tiers.length > 1 && <button type="button" className="btn danger sm" style={{ alignSelf: 'start' }} onClick={async () => { if (await confirmBox(`Delete the ${modal.row.name} plan?`, { danger: true, yes: 'Delete' })) { await del(`/tiers/${modal.row.id}`); done('Plan deleted'); } }}><Icon name="trash" size={14} />Delete plan</button>}
      </FormModal>}
      {modal?.kind === 'model' && <FormModal title={`${modal.row.brand} ${modal.row.model} ${modal.row.variant || ''}`} initial={modal.row} onClose={() => setModal(null)} submitLabel={`Apply to ${modal.row.count} vehicle${modal.row.count > 1 ? 's' : ''}`}
        fields={[{ name: 'daily_rate', label: 'Price per day (₹)', type: 'number', required: true }, { name: 'deposit', label: 'Security deposit (₹)', type: 'number' }, { name: 'km_per_day', label: 'Km included per day', type: 'number' }, { name: 'extra_km_rate', label: 'Extra km rate (₹/km)', type: 'number' }]}
        onSubmit={async (v) => { await post('/vehicles/bulk-rate', { brand: v.brand, model: v.model, variant: v.variant, daily_rate: v.daily_rate, deposit: v.deposit, km_per_day: v.km_per_day, extra_km_rate: v.extra_km_rate }); done('Prices updated'); }} />}
    </>
  );
}

export function Settings() {
  const { can } = useAdmin();
  const { data: s, reload } = useData('/settings');
  const { data: audit } = useData('/audit');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'company'; const setTab = (t) => setParams({ tab: t }, { replace: true });
  if (!s) return <Loading />;
  const edit = can('settings.edit');
  const save = async (v) => { await put('/settings', v); await reload(); toast('Settings saved'); };
  return (
    <>
      <PageHead title="Admin Settings" sub="Business details, WhatsApp link, API keys for OTP / payments / ads, GPS and your own login." />
      <Tabs tabs={[['company', 'Business'], ['whatsapp', 'WhatsApp'], ['keys', 'API keys'], ['integrations', 'Alerts, backup & GPS'], ['account', 'My password'], ['audit', 'Activity log']]} value={tab} onChange={setTab} />
      <div style={{ marginTop: 18, maxWidth: tab === 'audit' ? 'none' : 820 }}>
        {tab === 'company' && <div className="card pad"><Form initial={s} onSubmit={save} submitLabel="Save business details" fields={[{ name: 'company_name', label: 'Business name', required: true }, { name: 'tagline', label: 'Tagline on the website' }, { name: 'phone', label: 'Phone shown to customers (toll-free)' }, { name: 'phone2', label: 'Second phone (mobile)' }, { name: 'website', label: 'Website shown to customers', placeholder: 'www.blackgoldrentacar.in' },
          { name: 'whatsapp_number', label: 'WhatsApp number (with 91)', placeholder: '919000012345', hint: 'Used for the chat buttons on the customer site' }, { name: 'email', label: 'Email' }, { name: 'gstin', label: 'GSTIN (printed on invoices)' },
          { name: 'address', label: 'Address', full: true }, { name: 'invoice_terms', label: 'Terms printed for customers', type: 'textarea', full: true },
          { name: 'agreement_terms', label: 'Rental agreement terms (one per line)', type: 'textarea', rows: 10, full: true, hint: 'The customer reads and signs these at handover. Changes apply to new agreements only; signed ones keep the terms they were signed with. Have a lawyer review them once.' }].map((f) => ({ ...f, disabled: !edit }))} /></div>}
        {tab === 'whatsapp' && <div className="stack loose"><WhatsAppLink edit={edit} lastEvent={s.wa_last_event} /><BookingBot s={s} edit={edit} save={save} /></div>}
        {tab === 'keys' && <ApiKeys s={s} edit={edit} save={save} />}
        {tab === 'integrations' && <Integrations s={s} edit={edit} save={save} />}
        {tab === 'account' && <div className="card pad"><Form submitLabel="Change password" fields={[{ name: 'current', label: 'Current password', type: 'password', required: true, full: true, autoComplete: 'current-password' }, { name: 'next', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 8 characters', autoComplete: 'new-password' }]}
          onSubmit={async (v) => { await put('/auth/staff/password', v); toast('Password changed'); }} /></div>}
        {tab === 'audit' && <div className="card"><Table rows={audit || []} empty={<Empty icon="list" title="No activity yet" />} columns={[{ label: 'When', render: (a) => fmtDateTime(a.created_at), nowrap: true }, { label: 'Who', render: (a) => a.user_name }, { label: 'Action', render: (a) => ({ POST: 'Created / action', PUT: 'Updated', DELETE: 'Deleted' }[a.method] || a.method) }, { label: 'Where', render: (a) => <span className="small muted">{a.path.replace('/api/', '')}</span> }]} /></div>}
      </div>
    </>
  );
}

// One place for every outside service the business connects to. Each card says what the key does,
// where to find it, and whether it is working. Secret keys come back from the server as dots + last 4 characters.
// only: show just that service (the API Dashboard opens one at a time).
const OnlyCard = createContext(null);
const Card = ({ id, icon, title, badge, children }) => { const only = useContext(OnlyCard); return only && only !== id ? null : <section className={(only ? '' : 'card pad ') + 'stack key-card'}><div className="row between wrap"><h3 className="row" style={{ gap: 10 }}><span className="key-ico"><Icon name={icon} size={18} /></span>{title}</h3>{badge}</div>{children}</section>; };
const Url = ({ label, url }) => <div className="field"><label>{label}</label><div className="row" style={{ gap: 8 }}><input className="input code" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={label} /><button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(url).then(() => toast('Copied'))}>Copy</button></div></div>;
// Sends only its own boxes, so saving one service can never put back an old value of another.
const KeyForm = ({ initial, fields, onSubmit, submitLabel }) => <Form key={fields.map((x) => initial[x.name]).join('|')} initial={initial} fields={fields} submitLabel={submitLabel} onSubmit={(v) => onSubmit(Object.fromEntries(fields.map((x) => [x.name, v[x.name] ?? ''])))} />;
// Sends one real SMS to prove the key and templates, and shows how the latest ones went.
function TeamSms({ edit }) {
  const { data: log, reload } = useData('/staff-sms');
  const [phone, setPhone] = useState(''); const [busy, setBusy] = useState(false);
  const test = async (kind) => { setBusy(true); try { await post('/staff-sms/test', { kind, phone }); toast('MSG91 accepted it. Check the phone.'); } catch (e) { toast(e.message, 'error'); } setBusy(false); reload(); };
  return (
    <>
      {edit && <div className="field"><label htmlFor="sms-test">Send a test SMS</label><div className="row wrap" style={{ gap: 8 }}><input id="sms-test" className="input" type="tel" style={{ flex: '1 1 180px' }} value={phone} placeholder="Your mobile number" onChange={(e) => setPhone(e.target.value)} />
        <button type="button" className="btn" disabled={busy || !phone} onClick={() => test('booking')}>New booking</button><button type="button" className="btn" disabled={busy || !phone} onClick={() => test('handover')}>Handover</button></div></div>}
      {log?.length > 0 && <div><b className="small">Latest SMS to the team</b>{log.map((x) => <div key={x.id} className="row between wrap small" style={{ padding: '6px 0' }}><span>{x.name || 'Former staff'} · {x.kind === 'handover' ? 'Handover' : 'New booking'} <span className="dim">{fmtDateTime(x.created_at)}</span>{x.error && <span className="crit"> · {x.error}</span>}</span><Badge tone={x.status === 'sent' ? 'good' : x.status === 'failed' ? 'crit' : 'warn'}>{x.status === 'sent' ? 'Sent' : x.status === 'failed' ? 'Failed' : 'Sending'}</Badge></div>)}</div>}
    </>
  );
}
export function ApiKeys({ s, edit, save, only }) {
  const { data: st, reload } = useData('/integrations/status');
  if (!st) return <Loading />;
  const saveAll = async (v) => { await save(v); reload(); };
  const f = (fields) => fields.map((x) => ({ ...x, disabled: !edit, full: true }));
  const base = s.site_url || location.origin;
  const on = (ok, yes = 'Connected', no = 'Not added') => <Badge tone={ok ? 'good' : ''}>{ok ? yes : no}</Badge>;
  const waApi = !!(s.wa_access_token && s.wa_phone_number_id);
  return (
    <OnlyCard.Provider value={only || null}><div className="stack loose">
      {!only && <div className="note">Paste each key exactly as the provider shows it and press Save. Secret keys are hidden after saving — you will only see the last 4 characters. To replace one, clear the box and paste the new key. To switch a service off, clear its boxes and save.{!edit && <> <b>Your role can view this page but not change it.</b></>}</div>}

      <Card id="msg91" icon="shield" title="Customer login OTP — MSG91" badge={<Badge tone={st.otp === 'live' ? 'good' : 'warn'}>{st.otp === 'live' ? 'Live' : 'Test mode'}</Badge>}>
        <p className="muted small">{st.otp === 'live' ? 'Customers get a real 6-digit OTP by SMS.' : <>No SMS is sent yet: every customer signs in with the test OTP <b className="mono">{st.test_otp}</b>. Add both values below and real SMS OTPs start at once.</>}</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save MSG91" fields={f([{ name: 'msg91_auth_key', label: 'Auth Key', hint: 'MSG91 dashboard → profile menu → Authkey' }, { name: 'msg91_template_id', label: 'OTP Template ID', hint: 'MSG91 → OTP → Templates. The template must be DLT-approved and contain ##OTP##.' }])} />
      </Card>

      <Card id="staff_sms" icon="bell" title="SMS to the team — MSG91" badge={on(s.msg91_auth_key && s.staff_sms_booking_template && s.staff_sms_handover_template, 'Saved')}>
        <p className="muted small">New bookings go to Operations and the Manager, handovers to the Manager, on the mobile number in their staff profile. Create both templates in MSG91 (they need DLT approval) with the blanks exactly as shown, then turn the SMS on under Automations in the API Dashboard.</p>
        <Url label="New booking message" url="New booking: Car ##car##, customer ##name##, pickup ##time##. - Black Gold" />
        <Url label="Handover message" url="Car ##car## handed over by ##name##. Return ##time##. - Black Gold" />
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save team SMS" fields={f([{ name: 'msg91_auth_key', label: 'Auth Key', hint: 'The same key as for the login OTP' }, { name: 'staff_sms_booking_template', label: 'New booking Template ID' }, { name: 'staff_sms_handover_template', label: 'Handover Template ID', hint: 'MSG91 → SMS → Templates. Use the Template ID from MSG91, not the 19-digit DLT number.' }])} />
        <TeamSms edit={edit} />
      </Card>

      <Card id="razorpay" icon="wallet" title="Online payments — Razorpay" badge={<Badge tone={st.pay === 'live' ? 'good' : 'warn'}>{st.pay === 'live' ? 'Live' : st.pay === 'test' ? 'Test keys' : 'Demo mode'}</Badge>}>
        <p className="muted small">{st.pay === 'demo' ? 'No real money moves yet: the customer app shows a practice payment screen.' : st.pay === 'test' ? 'Razorpay test keys are in use: only test cards / test UPI work. Switch to the rzp_live_… keys to collect real money.' : 'Customers pay deposit and rent from their bookings; each payment is added to the booking.'}</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save Razorpay" fields={f([{ name: 'razorpay_key_id', label: 'Key ID', placeholder: 'rzp_live_…', hint: 'Razorpay dashboard → Account & Settings → API Keys' }, { name: 'razorpay_key_secret', label: 'Key Secret' }, { name: 'razorpay_webhook_secret', label: 'Webhook secret (recommended)', hint: 'Records a payment even if the customer closes the app midway. Add the address below in Razorpay → Webhooks with the event "payment.captured" and the same secret.' }])} />
        <Url label="Razorpay webhook address" url={`${base}/api/webhooks/razorpay`} />
      </Card>

      <Card id="digilocker" icon="id" title="KYC from DigiLocker" badge={<Badge tone={st.digilocker ? 'good' : ''}>{st.digilocker ? 'On' : 'Not ready'}</Badge>}>
        <p className="muted small">Customers sign in to DigiLocker and share their driving licence and Aadhaar, so they need not type or photograph them. Your team still verifies each customer. Until all the details are saved, customers see "available soon".</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save DigiLocker" fields={f([{ name: 'digilocker_client_id', label: 'Client ID', hint: 'Register the business as a Requester at partners.apisetu.gov.in. After approval, create an app there to get both values. Ask for access to issued documents, e-Aadhaar and profile details.' }, { name: 'digilocker_client_secret', label: 'Client Secret' },
          { name: 'site_url', label: 'Website address', placeholder: 'https://www.example.com', hint: 'The address where customers open this website. Needed for DigiLocker to send them back.' }])} />
        <Url label="Redirect address to register in DigiLocker (exactly as shown)" url={`${base}/account`} />
      </Card>

      <Card id="wa_api" icon="chat" title="WhatsApp Business API — Meta" badge={on(waApi)}>
        <p className="muted small">Optional. The simple way is the <b>WhatsApp</b> tab (scan a QR code once). Use these keys only if you have an official WhatsApp Business API number from Meta: incoming messages become leads and replies go out through the API.</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save WhatsApp API" fields={f([{ name: 'wa_access_token', label: 'Permanent access token', hint: 'Meta Business → System users → Generate token (whatsapp_business_messaging)' }, { name: 'wa_phone_number_id', label: 'Phone number ID', hint: 'Meta for Developers → your app → WhatsApp → API setup' }, { name: 'wa_app_secret', label: 'App secret', hint: 'App settings → Basic. Used to check that messages really come from Meta.' }, { name: 'wa_verify_token', label: 'Verify token', hint: 'Any word you choose; type the same word in Meta when adding the webhook below.' }])} />
        <Url label="WhatsApp webhook address (Callback URL)" url={`${base}/api/webhooks/whatsapp`} />
      </Card>

      <Card id="tracking" icon="megaphone" title="Google Ads, Analytics & Meta Pixel" badge={on(s.ga4_id || s.google_ads_id || s.meta_pixel_id, 'Tracking on')}>
        <p className="muted small">These go on the customer website so you can see visitors and which ads bring bookings. Every confirmed booking is reported as a conversion with its amount.</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save tracking IDs" fields={f([{ name: 'ga4_id', label: 'Google Analytics 4 — Measurement ID', placeholder: 'G-XXXXXXXXXX', hint: 'analytics.google.com → Admin → Data streams → your website' }, { name: 'google_ads_id', label: 'Google Ads — Conversion ID', placeholder: 'AW-123456789', hint: 'Google Ads → Goals → Conversions → your action → Tag setup' },
          { name: 'google_ads_label', label: 'Google Ads — Conversion label', placeholder: 'AbCdEfGhIjK', hint: 'The part after the "/" in send_to: AW-123456789/AbCdEfGhIjK. Needed for bookings to count as conversions.' }, { name: 'meta_pixel_id', label: 'Meta (Facebook / Instagram) Pixel ID', placeholder: '123456789012345', hint: 'Meta Events Manager → Data sources → your pixel' }])} />
      </Card>

      <Card id="meta_ads" icon="megaphone" title="Run ads: Meta (Facebook + Instagram)" badge={on(s.meta_ads_token && s.meta_ad_account_id && s.meta_page_id)}>
        <p className="muted small">With these, Marketing → New campaign can create, start, pause and measure Facebook / Instagram ads for you. The ad spend is charged by Meta to the payment method on your ad account, not through this app.</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save Meta ad account" fields={f([
          { name: 'meta_ads_token', label: 'Access token (system user)', hint: 'Meta Business settings → Users → System users → Generate token, with ads_management, ads_read, pages_manage_ads, pages_read_engagement and pages_show_list. Choose "never expires".' },
          { name: 'meta_ad_account_id', label: 'Ad account ID', placeholder: '1234567890123456', hint: 'Ads Manager → account menu. Only the number, without "act_".' },
          { name: 'meta_page_id', label: 'Facebook Page ID', hint: 'Your Page → About → Page transparency → Page ID' },
          { name: 'meta_ig_user_id', label: 'Instagram account ID (optional)', hint: 'Business settings → Accounts → Instagram accounts. Without it, Instagram ads show under the Page name.' },
          { name: 'meta_api_version', label: 'API version', placeholder: 'v27.0', hint: 'Leave empty unless Meta retires the version in use.' }])} />
        <div><button type="button" className="btn" onClick={() => act(async () => toast((await post('/ads/test/meta')).message))}>Test Meta connection</button></div>
      </Card>

      <Card id="google_ads" icon="search" title="Run ads: Google Ads (Search)" badge={on(s.google_ads_refresh_token && s.google_ads_customer_id && s.google_ads_client_id)}>
        <p className="muted small">With these, the app can create and run Google Search campaigns (keywords, headlines, budget). Steps: 1) in Google Cloud Console enable the "Google Ads API" and apply for production access, 2) create an OAuth client of type "Web application" and add the address below as an authorised redirect URI, 3) save the client ID and secret here, 4) press Connect and sign in with the Google account that owns the ads account.</p>
        <Url label="Authorised redirect URI (add this to the OAuth client)" url={`${location.origin}/api/ads/google/callback`} />
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save Google Ads details" fields={f([
          { name: 'google_ads_client_id', label: 'OAuth client ID', placeholder: '…apps.googleusercontent.com' }, { name: 'google_ads_client_secret', label: 'OAuth client secret' },
          { name: 'google_ads_customer_id', label: 'Google Ads customer ID', placeholder: '1234567890', hint: 'The 10-digit number at the top right of Google Ads.' },
          { name: 'google_ads_login_customer_id', label: 'Manager account ID (optional)', hint: 'Only if the ads account is managed through a manager (MCC) account.' },
          { name: 'google_ads_developer_token', label: 'Developer token (optional)', hint: 'Only for older setups that still have one: Google Ads → Tools → API Center.' },
          { name: 'google_ads_api_version', label: 'API version', placeholder: 'v26', hint: 'Leave empty unless Google retires the version in use.' }])} />
        <div className="row wrap"><button type="button" className="btn primary" disabled={!edit} onClick={() => act(async () => { const r = await post('/ads/google/connect', { origin: location.origin }); location.href = r.url; })}>{s.google_ads_refresh_token ? 'Connect Google account again' : 'Connect Google account'}</button>
          <button type="button" className="btn" onClick={() => act(async () => toast((await post('/ads/test/google')).message))}>Test Google Ads connection</button>{s.google_ads_refresh_token && <Badge tone="good">Google account signed in</Badge>}</div>
      </Card>

      <Card id="maps" icon="pin" title="Google Maps" badge={on(s.google_maps_key, 'Saved')}>
        <p className="muted small">Live tracking already works without a key (it uses the free OpenStreetMap). Keep your Google Maps key here for when Google maps / address search is switched on — <b>it is saved but not used by the app yet.</b></p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save Maps key" fields={f([{ name: 'google_maps_key', label: 'Maps JavaScript API key', placeholder: 'AIza…', hint: 'Google Cloud Console → APIs & Services → Credentials. Restrict it to your website address.' }])} />
      </Card>

      <Card id="website" icon="home" title="Website" badge={on(s.site_url, 'Address set')}>
        <p className="muted small">Your live website address is used in the webhook addresses above. The Search Console code proves to Google that the site is yours, so it can appear in Google search.</p>
        <KeyForm initial={s} onSubmit={saveAll} submitLabel="Save website details" fields={f([{ name: 'site_url', label: 'Website address', placeholder: 'https://www.yourdomain.com', hint: 'Your GoDaddy domain, once the site is live. No slash at the end.' }, { name: 'google_site_verification', label: 'Google Search Console verification code', hint: 'search.google.com/search-console → Add property → HTML tag. Paste the whole tag or just the code.' }])} />
      </Card>

      <Card id="gps" icon="car" title="GPS trackers" badge={<Badge tone={st.gps_reporting ? 'good' : ''}>{st.gps_reporting ? `${st.gps_reporting} reporting` : 'No device reporting'}</Badge>}>
        <p className="muted small">Give this address to your GPS provider as the "forward / webhook URL". Keep it private. More GPS options are in the <b>Alerts, backup & GPS</b> tab.</p>
        <Url label="GPS forward address" url={`${base}/api/gps/ingest?token=${st.gps_token}`} />
      </Card>
    </div></OnlyCard.Provider>
  );
}

const MODE_BADGE = { live: ['Live', 'good'], test: ['Test mode', 'warn'], demo: ['Demo mode', 'warn'] };
function Integrations({ s, edit, save }) {
  const { data: st, reload } = useData('/integrations/status');
  if (!st) return <Loading />;
  const saveAll = async (v) => { await save(v); reload(); };
  const off = (fields) => fields.map((f) => ({ ...f, disabled: !edit, full: true }));
  const badge = (m) => <Badge tone={MODE_BADGE[m][1]}>{MODE_BADGE[m][0]}</Badge>;
  const base = location.origin;
  const gpsUrl = `${base}/api/gps/ingest?token=${st.gps_token}`;
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => toast('Copied'));
  return (
    <div className="stack loose">
      <div className="card pad stack">
        <div className="row between wrap"><h3>Daily alerts on WhatsApp</h3><Badge tone={s.alert_whatsapp_to && st.whatsapp === 'connected' ? 'good' : 'warn'}>{!s.alert_whatsapp_to ? 'Off' : st.whatsapp === 'connected' ? 'On · 9 AM daily' : 'WhatsApp not linked'}</Badge></div>
        <p className="muted small">Every morning at 9, the urgent items from the Alerts page (insurance and pollution expiry, EMIs due, service due, overdue returns, pending rent) are sent to this number from your linked WhatsApp.</p>
        <Form initial={s} onSubmit={saveAll} submitLabel="Save" fields={off([{ name: 'alert_whatsapp_to', label: 'Send to mobile number(s)', placeholder: '9876543210, 9123456780', hint: 'Owner and manager numbers, separated by commas. Leave empty to switch off.' }])} />
        {edit && <button className="btn" style={{ alignSelf: 'start' }} onClick={() => act(() => post('/alerts/whatsapp-now'), 'Summary sent on WhatsApp')}><Icon name="chat" size={16} />Send today's summary now</button>}
      </div>
      <div className="card pad stack">
        <div className="row between wrap"><h3>Data backup</h3><Badge tone={st.last_backup ? 'good' : 'warn'}>{st.last_backup ? 'Last: ' + st.last_backup.replace('blackgold-', '').replace('.db', '') : 'No backup yet'}</Badge></div>
        <p className="muted small">A full copy of all records (customers, bookings, payments, vehicles, leads) is saved automatically every day on this computer, and the last 14 days are kept. Download a copy regularly and keep it somewhere else — Google Drive or a pen drive — so nothing is lost if this computer fails. Uploaded photos and documents are stored in the <span className="code">data/uploads</span> folder and should be copied separately.</p>
        {edit && <a className="btn" style={{ alignSelf: 'start' }} href={`${BASE}/api/backup?token=${token.get('staff')}`}><Icon name="file" size={16} />Download backup now</a>}
      </div>
      <div className="card pad stack">
        <div className="row between wrap"><h3>GPS tracking</h3><Badge tone={st.gps_reporting ? 'good' : 'warn'}>{st.gps_reporting ? `${st.gps_reporting} reporting` : 'No device reporting'}</Badge></div>
        <p className="muted small">Any GPS tracker that can forward positions to a web address works (most Indian AIS-140 / OBD tracker platforms, or the free Traccar server). Two steps:</p>
        <ol className="muted small" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>
          <li>In each vehicle's <b>Edit</b> form, fill <b>GPS device ID</b> with the tracker's IMEI / unique ID. ({st.gps_fitted} vehicle{st.gps_fitted === 1 ? '' : 's'} done)</li>
          <li>Give this address to the GPS provider as the "forward / webhook URL":</li>
        </ol>
        <div className="row" style={{ gap: 8 }}><input className="input code" readOnly value={gpsUrl} onFocus={(e) => e.target.select()} aria-label="GPS forward URL" /><button className="btn" onClick={() => copy(gpsUrl)}>Copy</button></div>
        <p className="tiny dim">Accepted data: <span className="code">{'{ "device_id": "IMEI", "lat": 17.36, "lng": 78.43, "speed": 42, "ignition": true }'}</span> (speed in km/h) or Traccar's position-forwarding format. Keep this address private — anyone who has it can send positions.</p>
        <Form initial={s} onSubmit={saveAll} submitLabel="Save" fields={off([{ name: 'gps_speed_limit', label: 'Overspeed alert above (km/h)', type: 'number', placeholder: '100' }])} />
        {edit && <div className="row wrap"><button className="btn" onClick={() => act(async () => { await post('/gps/demo'); reload(); }, 'Sample positions loaded — open Live tracking')}>Load sample positions</button>
          {st.gps_demo && <button className="btn danger" onClick={async () => { if (await confirmBox('Remove all stored GPS positions (sample and real)?', { danger: true, yes: 'Remove' })) act(async () => { await post('/gps/clear'); reload(); }, 'Positions cleared'); }}>Clear positions</button>}</div>}
      </div>
    </div>
  );
}

const WA_TEXT = { disconnected: ['Not linked', ''], starting: ['Getting QR code…', 'warn'], qr: ['Waiting for scan', 'warn'], connecting: ['Connecting…', 'warn'], connected: ['Linked', 'good'] };
// The assistant that books cars on WhatsApp, with a box to try the conversation without sending anything.
function BookingBot({ s, edit, save }) {
  const [chat, setChat] = useState([]); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const say = async (t) => {
    const msg = (t ?? text).trim(); if (!msg || busy) return;
    setText(''); setChat((c) => [...c, { me: true, body: msg }]); setBusy(true);
    try { const r = await post('/whatsapp/bot/test', { phone: '9000000099', name: 'Test Customer', text: msg }); setChat((c) => [...c, ...(r.replies.length ? r.replies.map((body) => ({ body })) : [{ body: '(no reply — the assistant stays quiet for this message)', quiet: true }])]); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const on = s.wa_bot === '1';
  const rich = (b) => b.split(/(\*[^*\n]+\*)/g).map((p, i) => (p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <b key={i}>{p.slice(1, -1)}</b> : p));
  return (
    <div className="card pad stack">
      <div className="row between wrap"><h3>Booking assistant (auto-reply)</h3><Badge tone={on ? 'good' : ''}>{on ? 'On' : 'Off'}</Badge></div>
      <p className="muted small">When a customer writes on WhatsApp, the assistant asks for the pickup date, time, number of days and the car, shows only cars that are really free with the real price, and after the customer replies <b>YES</b> it confirms the booking. The booking appears in <b>Bookings</b> and on the <b>Handover desk</b> at once. It goes quiet for 12 hours in a chat as soon as someone from your team replies there, or when the customer types <b>AGENT</b>.</p>
      <Form initial={{ wa_bot: s.wa_bot || '0', wa_bot_mode: s.wa_bot_mode || 'keywords' }} onSubmit={save} submitLabel="Save assistant settings" fields={[
        { name: 'wa_bot', label: 'Assistant', type: 'select', disabled: !edit, options: [{ value: '0', label: 'Off — messages only become leads' }, { value: '1', label: 'On — book cars automatically' }] },
        { name: 'wa_bot_mode', label: 'Start a conversation when', type: 'select', disabled: !edit, options: [{ value: 'keywords', label: 'The message is about renting (book, car, rent, price …)' }, { value: 'all', label: 'Any message arrives (business-only number)' }], hint: 'If friends and family also message this number, keep the first choice so they do not get booking questions.' }]} />
      <div className="stack tight">
        <b>Try it here</b><span className="small muted">This is the real conversation with your real cars and prices. Nothing is sent on WhatsApp and no booking is saved.</span>
        <div className="bot-chat" aria-live="polite">{chat.length ? chat.map((m, i) => <div key={i} className={'bot-msg' + (m.me ? ' me' : '') + (m.quiet ? ' quiet' : '')}>{rich(m.body)}</div>) : <span className="small dim">Type “I want to book a car” to begin.</span>}</div>
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); say(); }}><input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type as the customer…" aria-label="Test message" /><button className="btn primary" disabled={busy || !text.trim()}>Send</button><button type="button" className="btn" onClick={() => { setChat([]); say('menu'); }}>Restart</button></form>
      </div>
    </div>
  );
}

function WhatsAppLink({ edit, lastEvent }) {
  const [w, setW] = useState(null);
  const load = () => api('/whatsapp/status').then(setW).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, []);
  if (!w) return <Loading />;
  const [label, tone] = WA_TEXT[w.status] || WA_TEXT.disconnected;
  const link = () => act(async () => { setW(await post('/whatsapp/connect')); });
  const unlink = async () => { if (await confirmBox('Unlink this WhatsApp number? New messages will stop coming in as leads until you link again.', { danger: true, yes: 'Unlink' })) act(async () => { setW(await post('/whatsapp/logout')); }, 'WhatsApp unlinked'); };
  return (
    <div className="stack loose">
      <div className="card pad stack">
        <div className="row between wrap"><h3>WhatsApp</h3><Badge tone={tone}>{label}</Badge></div>
        {w.error && <div className="error">{w.error}</div>}
        {w.status === 'connected' ? (
          <>
            <div className="row wrap" style={{ gap: 16 }}>
              <span className="step-n" style={{ background: 'rgba(31,174,91,.15)', color: '#3ddc84', borderColor: 'rgba(31,174,91,.4)', width: 56, height: 56 }}><Icon name="chat" size={26} /></span>
              <div className="grow"><div className="big">+{w.me?.number}</div><div className="muted small">{w.me?.name ? w.me.name + ' · ' : ''}linked {ago(w.since)}</div></div>
              {edit && <button className="btn danger" onClick={unlink}>Unlink</button>}
            </div>
            <div className="kv"><div><span>Messages received since start</span><b>{w.received}</b></div><div><span>Last message</span><b>{w.lastMessageAt || lastEvent ? ago(w.lastMessageAt || lastEvent) : 'None yet'}</b></div></div>
            <div className="note">Read and reply to all chats in the <Link className="gold" to="/admin/whatsapp">WhatsApp</Link> page of this panel. Every new chat also appears in <b>Leads</b> on its own, with the customer's name, number and message. Chats that come from an Instagram or Facebook ad are tagged with that ad. Replies you send from the phone are added to the same conversation.</div>
          </>
        ) : w.status === 'qr' && w.qr ? (
          <div className="grid g2 cols-side" style={{ alignItems: 'center', gap: 28 }}>
            <img src={w.qr} alt="WhatsApp QR code to scan" style={{ width: '100%', maxWidth: 300, borderRadius: 16, background: '#fff', padding: 6, justifySelf: 'center' }} />
            <div className="stack">
              <h3>Scan with the business phone</h3>
              <ol className="muted" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 10 }}>
                <li>Open <b>WhatsApp</b> (or WhatsApp Business) on the phone.</li>
                <li>Tap <b>⋮ Menu</b> (Android) or <b>Settings</b> (iPhone) → <b>Linked devices</b>.</li>
                <li>Tap <b>Link a device</b> and point the camera at this code.</li>
              </ol>
              <p className="tiny dim">The code refreshes by itself every few seconds. This page updates as soon as the phone is linked.</p>
            </div>
          </div>
        ) : w.status === 'disconnected' ? (
          <>
            <p className="muted">Link your WhatsApp number the same way you link WhatsApp Web: scan a QR code once. After that, every customer message is captured as a lead automatically — no Cloud API, no templates, no approval.</p>
            {edit ? <button className="btn primary lg" style={{ alignSelf: 'start' }} onClick={link}><Icon name="chat" />Link WhatsApp</button> : <p className="dim small">Ask the owner to link the number.</p>}
          </>
        ) : <div className="row muted"><div className="spinner" style={{ margin: 0 }} />{w.status === 'starting' ? 'Asking WhatsApp for a QR code…' : 'Connecting to WhatsApp…'}</div>}
      </div>
      <div className="card pad stack tight">
        <h3>Good to know</h3>
        {['Your phone keeps working normally. This counts as one of the 4 linked devices WhatsApp allows.',
          'Only new one-to-one messages become leads. Groups, status updates and old chats are ignored.',
          'This computer (the server) must stay on and online to receive messages. If it was off, missed messages arrive when it comes back.',
          'If the phone stays offline for about 14 days, WhatsApp unlinks all devices and you scan again.',
          'This uses the WhatsApp Web connection, not the official business API. Use it to receive enquiries and reply normally. Do not send bulk or promotional messages through it — WhatsApp can restrict numbers that do.']
          .map((t) => <div className="row top muted small" key={t}><Icon name="info" size={15} style={{ color: 'var(--gold)', marginTop: 2 }} />{t}</div>)}
      </div>
      {edit && <div className="card pad stack"><h3>Try it without a phone</h3><p className="muted small">Creates a lead exactly as a real WhatsApp message would, so you can see the flow.</p>
        <Form submitLabel="Send test message" initial={{ name: 'Test Customer', text: 'Hi, is Thar available this weekend?' }} fields={[{ name: 'name', label: 'Sender name' }, { name: 'phone', label: 'Sender mobile', type: 'tel', required: true, placeholder: '10-digit number' },
          { name: 'text', label: 'Message', full: true }, { name: 'ad', label: 'Came from ad (optional headline)', full: true, placeholder: 'Leave blank for a direct message' }]}
          onSubmit={async (v) => { await post('/leads/simulate-whatsapp', v); toast('Test lead created — open Leads to see it'); }} /></div>}
    </div>
  );
}
