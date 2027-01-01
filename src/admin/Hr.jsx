// HR & Payroll: today's attendance, employees, attendance register, leave, salaries and the rules.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, ExportButton, Form, FormModal, KV, Loading, Modal, PhotoInput, Search, Stat, Table, Tabs, act, confirmBox, toast } from '../components/ui.jsx';
import { post, put, del, useData, fileUrl } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtDay, cap, initials, today, PAY_MODES } from '../lib/format.js';
import { CODES, CUTS, Calendar, DayBadge, DayModal, LEAVE_LABEL, LEAVE_TONE, LEAVE_TYPES, LINES, LeaveForm, MonthPicker, PayslipModal, PayslipTable, SummaryStats, far, fmtHours, fmtTime, leaveDates, monthName } from './Punch.jsx';

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const OFFS = [...WEEK.map((l, i) => ({ value: String(i), label: l })), { value: '0,6', label: 'Saturday and Sunday' }];
const offName = (v) => (v === '' ? 'None' : v.split(',').map((x) => WEEK[x]).join(', '));
const MODES = PAY_MODES.filter((m) => ['bank', 'upi', 'cash', 'cheque'].includes(m.value));
const Face = ({ e, size = 34 }) => (e.photo_file_id ? <img src={fileUrl(e.photo_file_id, 320)} alt="" className="avatar" style={{ width: size, height: size, objectFit: 'cover' }} /> : <span className="avatar" style={{ width: size, height: size }}>{initials(e.name)}</span>);
const Person = ({ e }) => <span className="row"><Face e={e} /><span><b>{e.name}</b><div className="small muted">{e.designation || e.role}{e.emp_code ? ' · ' + e.emp_code : ''}</div></span></span>;
// Keeps long numbers as text when the sheet is opened in Excel.
const asText = (v) => (v ? `="${v}"` : '');

export default function Hr() {
  const [q, setQ] = useSearchParams(); const tab = q.get('tab') || 'today'; const { can } = useAdmin();
  const View = { today: Today, employees: Employees, attendance: Attendance, leaves: Leaves, payroll: Payroll, settings: Rules }[tab] || Today;
  return (
    <>
      <PageHead title="HR & Payroll" sub="Attendance, leave, salaries and bank details of the whole team.">{can('team.edit') && <Link className="btn" to="/admin/team"><Icon name="plus" size={16} />Add employee</Link>}</PageHead>
      <Tabs tabs={[['today', 'Overview'], ['employees', 'Employees'], ['attendance', 'Attendance'], ['leaves', 'Leave & holidays'], ['payroll', 'Payroll'], ['settings', 'Rules & offices']]} value={tab} onChange={(t) => setQ({ tab: t })} />
      <div style={{ marginTop: 18 }}><View edit={can('hr.edit')} /></div>
    </>
  );
}

/* ───────── Overview ───────── */
function Today({ edit }) {
  const { data: d, reload } = useData('/hr/overview'); const [day, setDay] = useState(null); const nav = useNavigate();
  if (!d) return <Loading />;
  const n = (f) => d.team.filter(f).length; const top = Math.max(1, ...d.trend.map((t) => t.present + t.absent));
  return (
    <div className="stack loose">
      <div className="grid g4">
        <Stat icon="users" label="Checked in today" value={`${n((t) => t.day.rec?.in_at)} / ${d.team.length}`} sub={`${n((t) => t.day.open)} working now`} />
        <Stat icon="alert" label="Not in yet" value={n((t) => t.day.code === 'wait')} sub={`${n((t) => t.day.late)} came late`} tone={n((t) => t.day.code === 'wait') ? 'warn' : ''} />
        <Stat icon="calendar" label="On leave or off" value={n((t) => ['L', 'UL', 'WO', 'H'].includes(t.day.code))} sub={`${d.pending_leaves.length} request${d.pending_leaves.length === 1 ? '' : 's'} waiting`} />
        <Stat icon="wallet" label="Monthly salaries" value={inrShort(d.month.gross)} sub={`${monthName(d.month.last)}: ${inrShort(d.month.last_paid.v)} paid${d.month.last_open ? `, ${d.month.last_open} to pay` : ''}`} />
      </div>
      <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
        <div className="card"><div className="card-head"><h3>Team today</h3><span className="small muted">{fmtDate(d.today)}</span></div><DayTable rows={d.team} onRow={setDay} /></div>
        <div className="stack loose">
          {d.pending_leaves.length > 0 && <div className="card"><div className="card-head"><h3>Leave requests</h3></div>{d.pending_leaves.map((l) => <LeaveRequest key={l.id} l={l} edit={edit} onDone={reload} />)}</div>}
          {d.trend.length > 1 && <div className="card pad stack tight"><h3>Present, last {d.trend.length} days</h3><div className="hr-bars" role="img" aria-label="People present each day">{d.trend.map((t) => <span key={t.date} title={`${fmtDay(t.date)}: ${t.present} present, ${t.absent} absent`}><i style={{ height: `${(t.present / top) * 100}%` }} /><small>{t.present}</small></span>)}</div><div className="row between tiny dim"><span>{fmtDay(d.trend[0].date)}</span><span>Today</span></div></div>}
          {d.missed.length > 0 && <div className="card"><div className="card-head"><h3>Forgot to check out</h3></div>{d.missed.slice(0, 8).map((m) => <button key={m.id} className="alert-row warning hr-row" onClick={() => nav(`/admin/hr/${m.user_id}?month=${m.date.slice(0, 7)}`)}><span className="dot"><Icon name="clock" size={16} /></span><div className="grow"><b>{m.name}</b><div className="small muted">{fmtDate(m.date)}, in at {fmtTime(m.in_at)}. Counted as a full day until corrected.</div></div></button>)}</div>}
          {(d.incomplete.length > 0 || d.no_exit.length > 0) && <div className="card"><div className="card-head"><h3>Details to complete</h3></div>
            {d.incomplete.map((x) => <Link key={x.id} to={`/admin/hr/${x.id}?tab=pay`} className="alert-row info"><span className="dot"><Icon name="id" size={16} /></span><div className="grow"><b>{x.name}</b><div className="small muted">Missing: {x.missing.join(', ')}</div></div></Link>)}
            {d.no_exit.map((x) => <Link key={x.id} to={`/admin/hr/${x.id}?tab=pay`} className="alert-row warning"><span className="dot"><Icon name="alert" size={16} /></span><div className="grow"><b>{x.name}</b><div className="small muted">Sign-in is switched off, but there is no last working day. Not included in payroll.</div></div></Link>)}</div>}
        </div>
      </div>
      {day && <EditDay person={day} d={day.day} edit={edit} onClose={() => setDay(null)} onDone={() => { setDay(null); reload(); }} />}
    </div>
  );
}
const Punch = ({ d, side }) => { const r = d.rec; if (!r?.[side + '_at']) return <span className="dim">—</span>; const id = r[side + '_file_id'];
  return <span className="row" style={{ gap: 8 }}>{id ? <img className="hr-thumb" src={fileUrl(id, 320)} alt="" loading="lazy" /> : <span className="hr-thumb" />}<span><b>{fmtTime(r[side + '_at'])}</b>{r[side + '_lat'] !== null && <div className={'tiny ' + (r[side + '_inside'] === 0 ? 'warn' : 'dim')}><Icon name="pin" size={11} /> {r[side + '_site'] ? (r[side + '_inside'] ? r[side + '_site'] : far(r[side + '_distance']) + ' away') : 'Location saved'}</div>}</span></span>; };
const DayTable = ({ rows, onRow }) => <Table rows={rows} onRow={onRow} empty={<Empty icon="users" title="No employees with attendance" />} columns={[{ label: 'Employee', render: (e) => <Person e={e} /> }, { label: 'Status', render: (e) => <><DayBadge d={e.day} />{e.day.late > 0 && <div className="tiny warn">{e.day.late} min late</div>}{e.day.missed_out && !e.day.manual && <div className="tiny warn">No check-out</div>}</> }, { label: 'Check-in', render: (e) => <Punch d={e.day} side="in" />, nowrap: true }, { label: 'Check-out', render: (e) => <Punch d={e.day} side="out" />, nowrap: true }, { label: 'Hours', render: (e) => fmtHours(e.day.hours), nowrap: true }]} />;

const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
function EditDay({ person, d, edit, onClose, onDone }) {
  const { user } = useAdmin(); const [open, setOpen] = useState(false);
  const may = edit && (person.id !== user.id || user.perms.includes('*'));
  return (
    <DayModal d={d} name={person.name} onClose={onClose}>
      {may && !open && <button className="btn" onClick={() => setOpen(true)}><Icon name="edit" size={16} />Correct this day</button>}
      {may && open && <Form initial={{ in_time: hm(d.rec?.in_at), out_time: hm(d.rec?.out_at), status: d.manual || '' }} submitLabel="Save correction" onCancel={() => setOpen(false)}
        onSubmit={async (v) => { await put(`/hr/attendance/${person.id}/${d.date}`, v); toast('Attendance corrected'); onDone(); }}
        fields={[{ name: 'in_time', label: 'Check-in time', type: 'time' }, { name: 'out_time', label: 'Check-out time', type: 'time' },
          { name: 'status', label: 'Count this day as', type: 'select', full: true, placeholder: 'Automatic (from the times)', options: [['present', 'Present'], ['half', 'Half day'], ['absent', 'Absent'], ['off', 'Paid day off'], ['paid_leave', 'Paid leave'], ['unpaid_leave', 'Unpaid leave']].map(([value, label]) => ({ value, label })) }, { name: 'note', label: 'Reason', required: true, full: true }]} />}
    </DayModal>
  );
}

/* ───────── Employees ───────── */
function Employees() {
  const { data } = useData('/hr/employees'); const [q, setQ] = useState(''); const nav = useNavigate();
  if (!data) return <Loading />;
  const rows = data.filter((e) => [e.name, e.phone, e.designation, e.department, e.emp_code, e.role].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="stack">
      <div className="row wrap"><Search value={q} onChange={setQ} placeholder="Name, mobile, department…" style={{ width: 280 }} /></div>
      <div className="card"><Table rows={rows} onRow={(e) => nav('/admin/hr/' + e.id)} columns={[{ label: 'Employee', render: (e) => <Person e={e} /> }, { label: 'Mobile', render: (e) => e.phone || '—' }, { label: 'Department', render: (e) => e.department || '—' }, { label: 'Joined', render: (e) => fmtDate(e.joined_on), nowrap: true },
        { label: 'This month', render: (e) => (e.summary ? <span className="nowrap">{e.summary.present} present · <span className={e.summary.absent ? 'crit' : ''}>{e.summary.absent} absent</span></span> : <span className="dim">Not tracked</span>) }, { label: 'Bank', render: (e) => (e.account_no ? e.account_no : <span className="warn">Missing</span>), nowrap: true },
        { label: 'Salary', right: true, render: (e) => (e.gross ? inr(e.gross) : <span className="warn">Not set</span>) }, { label: 'Status', render: (e) => <Badge tone={e.active ? 'good' : ''}>{e.active ? (e.exit_date ? 'Leaving ' + fmtDay(e.exit_date) : 'Active') : 'Left'}</Badge> }]} /></div>
    </div>
  );
}

export function EmployeeDetail() {
  const { id } = useParams(); const { can, user, company } = useAdmin(); const [q, setQ] = useSearchParams(); const tab = q.get('tab') || 'attendance'; const month = q.get('month') || today().slice(0, 7);
  const { data: d, error, reload } = useData(`/hr/employees/${id}?month=${month}`, [id]); const [day, setDay] = useState(null); const [modal, setModal] = useState(null);
  if (error) return <Empty icon="users" title={error} />; if (!d) return <Loading />;
  const e = d.employee; const own = e.id === user.id && !user.perms.includes('*'); const edit = can('hr.edit') && !own;
  const save = async (v) => { await put('/hr/employees/' + e.id, v); toast('Saved'); setModal(null); reload(); };
  const shut = () => { setModal(null); reload(); };
  const pick = (f) => Object.fromEntries(f.map((x) => [x.name, e[x.name]]));
  const FORMS = {
    job: ['Job details', [{ name: 'emp_code', label: 'Employee ID', required: true, hint: '4 digits, different for each person' }, { name: 'designation', label: 'Designation' }, { name: 'department', label: 'Department' }, { name: 'employment_type', label: 'Employment', type: 'select', options: ['Full time', 'Part time', 'Contract', 'Trainee'] }, { name: 'joined_on', label: 'Joining date', type: 'date' }, { name: 'exit_date', label: 'Last working day', type: 'date', hint: 'Only when the person leaves' },
      { name: 'work_address', label: 'Office working address', full: true }, { name: 'work_site_id', label: 'Office for attendance', type: 'select', placeholder: 'Nearest office', full: true, options: d.sites.map((s) => ({ value: s.id, label: s.name })) },
      { name: 'shift_start', label: 'Shift starts', type: 'time' }, { name: 'shift_end', label: 'Shift ends', type: 'time' }, { name: 'weekly_off', label: 'Weekly off', type: 'select', options: OFFS, placeholder: 'No weekly off' }, { name: 'paid_leave_year', label: 'Paid leave per year (days)', type: 'number', min: 0 }, { name: 'track', label: 'Keep attendance and payroll', type: 'checkbox', full: true }]],
    pay: ['Monthly salary', [{ name: 'basic', label: 'Basic salary', type: 'number', min: 0 }, { name: 'hra', label: 'House rent allowance (HRA)', type: 'number', min: 0 }, { name: 'conveyance', label: 'Conveyance', type: 'number', min: 0 }, { name: 'other_allowance', label: 'Other allowance', type: 'number', min: 0 },
      { name: 'pf', label: 'PF deduction per month', type: 'number', min: 0, hint: 'Enter the amounts your accountant gives you' }, { name: 'esi', label: 'ESI deduction per month', type: 'number', min: 0 }, { name: 'prof_tax', label: 'Professional tax per month', type: 'number', min: 0 }, { name: 'other_deduction', label: 'Other monthly deduction', type: 'number', min: 0 }]],
    bank: ['Bank details', [{ name: 'account_name', label: 'Account holder name' }, { name: 'account_no', label: 'Account number' }, { name: 'ifsc', label: 'IFSC code', placeholder: 'HDFC0001234' }, { name: 'bank_name', label: 'Bank' }, { name: 'branch', label: 'Branch' }, { name: 'upi', label: 'UPI ID' }, { name: 'pan', label: 'PAN' }, { name: 'uan', label: 'PF number (UAN)' }, { name: 'esi_no', label: 'ESI number' }]],
  };
  const Head = ({ k }) => <div className="row between"><h3>{FORMS[k][0]}</h3>{edit && <button className="btn sm" onClick={() => setModal(k)}><Icon name="edit" size={14} />Edit</button>}</div>;
  return (
    <>
      <Link to="/admin/hr?tab=employees" className="small muted">← Employees</Link>
      <div className="row between wrap" style={{ margin: '14px 0 18px' }}><span className="row" style={{ gap: 14 }}><Face e={e} size={58} /><span><h1 style={{ fontSize: 26 }}>{e.name}</h1><span className="muted">{[e.designation || e.role, e.department, e.phone].filter(Boolean).join(' · ')}</span></span></span>
        {edit && <div className="row wrap"><button className="btn" onClick={() => setModal('advance')}><Icon name="wallet" size={16} />Give advance</button><button className="btn" onClick={() => setModal('leave')}><Icon name="calendar" size={16} />Add leave</button></div>}</div>
      <Tabs tabs={[['attendance', 'Attendance'], ['pay', 'Job, salary & bank'], ['slips', 'Payslips & advances'], ['leave', 'Leave'], ['docs', 'Documents']]} value={tab} onChange={(t) => setQ({ tab: t, month })} />
      <div className="stack loose" style={{ marginTop: 18 }}>
        {tab === 'attendance' && (e.track ? <><SummaryStats s={d.summary} balance={d.balance} /><div className="card"><div className="card-head"><h3>Attendance</h3><MonthPicker value={month} onChange={(m) => setQ({ tab, month: m })} /></div><Calendar days={d.days} onDay={setDay} /></div></> : <Empty icon="clock" title="Attendance is not kept for this person">Switch it on under Job, salary & bank → Job details.</Empty>)}
        {tab === 'pay' && <>
          <div className="card pad stack"><Head k="job" /><KV items={[['Employee ID', e.emp_code], ['Employment', e.employment_type], ['Joining date', e.joined_on && fmtDate(e.joined_on)], ['Last working day', e.exit_date && fmtDate(e.exit_date)], ['Shift', `${e.shift_start} to ${e.shift_end}`], ['Office working address', e.work_address], ['Office for attendance', d.sites.find((s) => s.id === e.work_site_id)?.name || 'Nearest office'], ['Weekly off', offName(e.weekly_off)], ['Paid leave per year', e.paid_leave_year], ['Attendance and payroll', e.track ? 'On' : 'Off'], ['Email', e.email], ['Emergency contact', e.emergency_phone], ['Home address', e.address]]} /></div>
          <div className="card pad stack"><Head k="pay" /><div className="big">{inr(e.gross)} <span className="small muted">per month before deductions</span></div><KV items={FORMS.pay[1].map((f) => [f.label, inr(e[f.name])])} /></div>
          <div className="card pad stack"><Head k="bank" /><KV items={FORMS.bank[1].map((f) => [f.label, e[f.name]])} /></div></>}
        {tab === 'slips' && <><div className="card"><div className="card-head"><h3>Payslips</h3></div><PayslipTable rows={d.payslips} onRow={(p) => setModal(p)} /></div>
          <div className="card"><div className="card-head"><h3>Salary advances</h3><span className="small">Still to recover: <b className={d.advance_balance ? 'warn' : ''}>{inr(d.advance_balance)}</b></span></div><Table rows={d.advances} empty={<Empty icon="wallet" title="No advances" />} columns={[{ label: 'Date', render: (a) => fmtDate(a.date) }, { label: 'Paid by', render: (a) => cap(a.mode) }, { label: 'Note', render: (a) => a.note || '—' }, { label: 'Amount', right: true, render: (a) => <b>{inr(a.amount)}</b> }, { label: '', render: (a) => edit && <button className="linkbtn crit small" onClick={async () => { if (await confirmBox('Delete this advance and its expense entry?', { danger: true, yes: 'Delete' })) act(async () => { await del('/hr/advances/' + a.id); reload(); }, 'Advance deleted'); }}>Delete</button> }]} /></div></>}
        {tab === 'leave' && <div className="card"><div className="card-head"><h3>Leave</h3><span className="small muted">{d.balance.left} of {d.balance.quota} paid days left this year</span></div>{d.leaves.length ? d.leaves.map((l) => <LeaveRequest key={l.id} l={l} edit={edit} onDone={reload} />) : <Empty icon="calendar" title="No leave" />}</div>}
        {tab === 'docs' && <div className="card pad stack"><h3>Documents</h3><p className="small muted">{e.id_type ? `${e.id_type}: ${e.id_number || 'number not entered'}. ` : 'No ID proof yet. '}ID proof and the employee photo are changed in Team & Roles.</p>
          <div className="photo-grid">{[['ID front', e.id_front_file_id], ['ID back', e.id_back_file_id], ['Photo', e.photo_file_id]].filter(([, f]) => f).map(([n, f]) => <a key={n} className="photo has" href={fileUrl(f)} target="_blank" rel="noreferrer"><img src={fileUrl(f, 320)} alt="" /><span className="cap">{n}</span></a>)}
            {d.docs.map((x) => <div key={x.id} className="stack tight"><a className="photo has" href={fileUrl(x.file_id)} target="_blank" rel="noreferrer"><img src={fileUrl(x.file_id, 320)} alt="" onError={(ev) => { ev.target.style.display = 'none'; }} /><span className="cap">{x.name}</span></a>{edit && <button className="linkbtn crit tiny" onClick={async () => { if (await confirmBox(`Remove ${x.name}?`, { danger: true, yes: 'Remove' })) act(async () => { await del('/hr/docs/' + x.id); reload(); }); }}>Remove</button>}</div>)}</div>
          {edit && <button className="btn" style={{ alignSelf: 'start' }} onClick={() => setModal('doc')}><Icon name="plus" size={16} />Add document</button>}</div>}
      </div>
      {day && <EditDay person={e} d={day} edit={edit} onClose={() => setDay(null)} onDone={() => { setDay(null); reload(); }} />}
      {FORMS[modal] && <FormModal title={`${FORMS[modal][0]} · ${e.name}`} fields={FORMS[modal][1]} initial={pick(FORMS[modal][1])} onClose={() => setModal(null)} onSubmit={save} />}
      {modal === 'leave' && <LeaveForm onClose={() => setModal(null)} onSave={async (v) => { await post('/hr/leaves', { ...v, user_id: e.id }); toast('Leave added'); shut(); }} />}
      {modal === 'advance' && <FormModal title={`Salary advance · ${e.name}`} onClose={() => setModal(null)} submitLabel="Save advance" onSubmit={async (v) => { await post('/hr/advances', { ...v, user_id: e.id }); toast('Advance saved'); shut(); }} fields={[{ name: 'amount', label: 'Amount', type: 'number', min: 1, required: true, hint: 'Taken back from the next salary, and added to Expenses' }, { name: 'date', label: 'Date', type: 'date', default: today(), required: true }, { name: 'mode', label: 'Paid by', type: 'select', options: MODES, required: true }, { name: 'note', label: 'Note' }]} />}
      {modal === 'doc' && <DocModal id={e.id} onClose={() => setModal(null)} onDone={shut} />}
      {modal?.detail && <PayslipModal slip={modal} company={company} onClose={() => setModal(null)} />}
    </>
  );
}
function DocModal({ id, onClose, onDone }) {
  const [name, setName] = useState(''); const [file, setFile] = useState(null);
  return <Modal title="Add document" size="sm" onClose={onClose} footer={<button className="btn primary" disabled={!name.trim() || !file} onClick={() => act(async () => { await post(`/hr/employees/${id}/docs`, { name, file_id: file }); onDone(); }, 'Document added')}>Save</button>}>
    <div className="stack"><div className="field"><label htmlFor="dn">Document name</label><input id="dn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Offer letter, bank passbook…" /></div><div style={{ maxWidth: 160 }}><PhotoInput label="Photo or PDF" value={file} onChange={setFile} visibility="hr" /></div>{file && <span className="small good">File uploaded</span>}</div></Modal>;
}

/* ───────── Attendance ───────── */
function Attendance({ edit }) {
  const [mode, setMode] = useState('day'); const [date, setDate] = useState(today()); const [month, setMonth] = useState(today().slice(0, 7)); const [open, setOpen] = useState(null);
  const { data: dd, reload: r1 } = useData(mode === 'day' ? `/hr/attendance?date=${date}` : null); const { data: mm, reload: r2 } = useData(mode === 'month' ? `/hr/register?month=${month}` : null);
  const short = { P: 'P', HD: '½', A: 'A', L: 'L', UL: 'UL', WO: 'WO', H: 'H', wait: '·', before: '–', na: '', future: '' };
  const S = [['Present', 'present'], ['Absent', 'absent'], ['Paid leave', 'paid_leave'], ['Unpaid leave', 'unpaid_leave'], ['Off', 'off'], ['Holidays', 'holiday'], ['Late', 'late'], ['Days paid', 'payable']];
  return (
    <div className="stack">
      <div className="row wrap between">
        <div className="row"><button className={'chip' + (mode === 'day' ? ' active' : '')} onClick={() => setMode('day')}>One day</button><button className={'chip' + (mode === 'month' ? ' active' : '')} onClick={() => setMode('month')}>Whole month</button></div>
        {mode === 'day' ? <input className="input" type="date" style={{ width: 170 }} value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
          : <div className="row wrap"><MonthPicker value={month} onChange={setMonth} /><ExportButton name={`attendance-${month}`} rows={mm?.rows} cols={[['Employee ID', 'emp_code'], ['Name', 'name'], ...(mm?.rows[0]?.days || []).map((d, i) => [d.date.slice(8), (r) => short[r.days[i].code]]), ...S.map(([l, k]) => [l, (r) => r.summary[k]]), ['Hours', (r) => r.summary.hours]]} /></div>}
      </div>
      {mode === 'day' ? (!dd ? <Loading /> : <div className="card"><DayTable rows={dd.rows} onRow={(e) => setOpen({ person: e, d: e.day })} /></div>) : !mm ? <Loading /> : !mm.rows.length ? <Empty icon="users" title="Nobody worked in this month" /> : (
        <div className="card">
          <div className="table-wrap"><table className="table hr-reg"><thead><tr><th>Employee</th>{mm.rows[0].days.map((d) => <th key={d.date} title={mm.holidays[d.date]}>{Number(d.date.slice(8))}</th>)}{S.map(([l]) => <th key={l} className="right">{l}</th>)}</tr></thead>
            <tbody>{mm.rows.map((r) => <tr key={r.id}><td><Link to={`/admin/hr/${r.id}?month=${month}`}><b>{r.name}</b></Link></td>{r.days.map((d) => <td key={d.date}>{short[d.code] && <button className={'hr-cell ' + CODES[d.code][1]} title={`${fmtDate(d.date)}: ${CODES[d.code][0]}`} onClick={() => setOpen({ person: r, d })}>{short[d.code]}</button>}</td>)}{S.map(([l, k]) => <td key={l} className="right num">{r.summary[k]}</td>)}</tr>)}</tbody></table></div>
          <div className="row wrap small muted" style={{ padding: '12px 16px', gap: 14 }}><span>P present</span><span>½ half day</span><span>A absent</span><span>L paid leave</span><span>UL unpaid leave</span><span>WO weekly off</span><span>H holiday</span><span>– before attendance started (paid)</span></div>
        </div>
      )}
      {open && <EditDay {...open} edit={edit} onClose={() => setOpen(null)} onDone={() => { setOpen(null); r1(); r2(); }} />}
    </div>
  );
}

/* ───────── Leave ───────── */
function LeaveRequest({ l, edit, onDone }) {
  const { user } = useAdmin(); const [type, setType] = useState(l.type); const may = edit && (l.user_id !== user.id || user.perms.includes('*'));
  const set = (status) => act(async () => { await put('/hr/leaves/' + l.id, { status, type }); onDone(); }, status === 'approved' ? 'Leave approved' : 'Leave rejected');
  return (
    <div className="alert-row" style={{ flexWrap: 'wrap' }}>
      <div className="grow" style={{ minWidth: 190 }}><b>{l.name}</b> <Badge tone={LEAVE_TONE[l.status]}>{cap(l.status)}</Badge><div className="small">{leaveDates(l)} · {l.days} working day{l.days === 1 ? '' : 's'} · {LEAVE_LABEL[l.type]}</div>{l.reason && <div className="small muted">{l.reason}</div>}<div className={'tiny ' + (l.status === 'pending' && l.type !== 'unpaid' && l.balance < l.days ? 'warn' : 'dim')}>{l.balance} paid days left this year{l.decided_name ? ` · decided by ${l.decided_name}` : ''}</div></div>
      {may && <div className="row wrap">{l.status === 'pending' && <><select className="input" style={{ width: 150, height: 34 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type of leave">{LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select><button className="btn sm primary" onClick={() => set('approved')}>Approve</button></>}{l.status !== 'rejected' && <button className="btn sm danger" onClick={() => set('rejected')}>{l.status === 'pending' ? 'Reject' : 'Cancel leave'}</button>}</div>}
    </div>
  );
}
function Leaves({ edit }) {
  const { data: d, reload } = useData('/hr/leaves'); const { data: emps } = useData('/hr/employees'); const [modal, setModal] = useState(null); const done = () => { setModal(null); reload(); };
  if (!d || !emps) return <Loading />;
  return (
    <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
      <div className="card"><div className="card-head"><h3>Leave</h3>{edit && <button className="btn sm" onClick={() => setModal('leave')}><Icon name="plus" size={14} />Add leave</button>}</div>{d.leaves.length ? d.leaves.map((l) => <LeaveRequest key={l.id + l.status} l={l} edit={edit} onDone={reload} />) : <Empty icon="calendar" title="No leave yet">Employees ask for leave under My attendance.</Empty>}</div>
      <div className="card"><div className="card-head"><h3>Paid holidays</h3>{edit && <button className="btn sm" onClick={() => setModal('holiday')}><Icon name="plus" size={14} />Add holiday</button>}</div><Table rows={d.holidays} empty={<Empty icon="calendar" title="No holidays yet">Add festivals and national holidays so they count as paid days.</Empty>} columns={[{ label: 'Date', render: (x) => fmtDate(x.date), nowrap: true }, { label: 'Holiday', key: 'name' }, { label: '', render: (x) => edit && <button className="linkbtn crit small" onClick={async () => { if (await confirmBox(`Remove ${x.name}?`, { danger: true, yes: 'Remove' })) act(async () => { await del('/hr/holidays/' + x.id); reload(); }); }}>Remove</button> }]} /></div>
      {modal === 'leave' && <LeaveForm onClose={() => setModal(null)} extra={[{ name: 'user_id', label: 'Employee', type: 'select', required: true, full: true, options: emps.filter((e) => e.active && e.track).map((e) => ({ value: e.id, label: e.name })) }]} onSave={async (v) => { await post('/hr/leaves', v); toast('Leave added'); done(); }} />}
      {modal === 'holiday' && <FormModal title="Paid holiday" onClose={() => setModal(null)} fields={[{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'name', label: 'Name', required: true }]} onSubmit={async (v) => { await post('/hr/holidays', v); toast('Holiday added'); done(); }} />}
    </div>
  );
}

/* ───────── Payroll ───────── */
function Payroll({ edit }) {
  const { company, user } = useAdmin(); const [month, setMonth] = useState(today().slice(0, 7)); const { data: d, reload } = useData(`/hr/payroll?month=${month}`); const [modal, setModal] = useState(null);
  if (!d || d.month !== month) return <Loading />;
  const sum = (f) => d.rows.reduce((s, r) => s + f(r), 0); const may = (r) => edit && (r.id !== user.id || user.perms.includes('*')); const done = () => { setModal(null); reload(); };
  const state = (r) => (r.slip ? (r.slip.status === 'paid' ? ['Paid', 'good'] : ['To be paid', 'warn']) : !r.calc.gross ? ['Salary not set', 'crit'] : r.ready ? ['To finalise', 'info'] : ['Running', '']);
  const toPay = d.rows.filter((r) => r.slip?.status === 'final');
  return (
    <div className="stack loose">
      <div className="row wrap between"><MonthPicker value={month} onChange={setMonth} /><div className="row wrap">
        {edit && <ExportButton name={`bank-transfer-${month}`} rows={toPay} cols={[['Name', (r) => r.bank.account_name], ['Account number', (r) => asText(r.bank.account_no)], ['IFSC', (r) => r.bank.ifsc], ['Bank', (r) => r.bank.bank_name], ['UPI', (r) => r.bank.upi], ['Amount', (r) => r.slip.net], ['Remark', () => `Salary ${month}`]]} />}</div></div>
      <div className="grid g4"><Stat icon="users" label="Employees" value={d.rows.length} sub={`${d.rows.filter((r) => r.slip).length} finalised`} /><Stat icon="wallet" label="Earned" value={inr(sum((r) => r.calc.earned))} sub={`Full salaries ${inr(sum((r) => r.calc.gross))}`} /><Stat icon="receipt" label="Deductions" value={inr(sum((r) => r.calc.deductions))} /><Stat icon="bank" label="Net to pay" value={inr(sum((r) => r.calc.net))} sub={`${inr(sum((r) => (r.slip?.status === 'paid' ? r.slip.net : 0)))} paid`} /></div>
      <div className="card"><Table rows={d.rows} onRow={(r) => setModal({ kind: 'review', r })} empty={<Empty icon="wallet" title="Nobody on the payroll this month" />} columns={[{ label: 'Employee', render: (e) => <Person e={e} /> }, { label: 'Present', right: true, render: (r) => r.calc.present }, { label: 'Absent', right: true, render: (r) => <span className={r.calc.absent ? 'crit' : ''}>{r.calc.absent}</span> }, { label: 'Leave', right: true, render: (r) => r.calc.paid_leave + r.calc.unpaid_leave }, { label: 'Days paid', right: true, render: (r) => `${r.calc.payable} / ${r.calc.days}` },
        { label: 'Salary', right: true, render: (r) => inr(r.calc.gross) }, { label: 'Earned', right: true, render: (r) => inr(r.calc.earned) }, { label: 'Deductions', right: true, render: (r) => inr(r.calc.deductions) }, { label: 'Net', right: true, render: (r) => <b>{inr(r.calc.net)}</b> }, { label: 'Status', render: (r) => <Badge tone={state(r)[1]}>{state(r)[0]}</Badge> },
        { label: '', render: (r) => may(r) && <span onClick={(e) => e.stopPropagation()}>{!r.slip && r.ready && r.calc.gross > 0 && <button className="btn sm" onClick={() => setModal({ kind: 'review', r })}>Review</button>}{r.slip?.status === 'final' && <button className="btn sm primary" onClick={() => setModal({ kind: 'pay', r })}>Mark paid</button>}</span> }]} /></div>
      <p className="small dim">Salary for the month × days paid ÷ days in the month, less deductions. Weekly offs, holidays and paid leave are paid days; absence and unpaid leave are not. {monthName(month) === monthName(today().slice(0, 7)) ? 'This month is still running, so amounts grow every day. Payslips can be finalised from the last day of the month.' : ''} The Excel button makes a transfer list of finalised salaries that are not paid yet.</p>
      {modal?.kind === 'review' && <Review r={modal.r} month={month} may={may(modal.r)} onClose={() => setModal(null)} onDone={done} onSlip={() => setModal({ kind: 'slip', r: modal.r })} />}
      {modal?.kind === 'slip' && <PayslipModal slip={modal.r.slip} company={company} onClose={() => setModal(null)} />}
      {modal?.kind === 'pay' && <FormModal title={`Pay ${modal.r.name} ${inr(modal.r.slip.net)}`} onClose={() => setModal(null)} submitLabel="Mark as paid" onSubmit={async (v) => { await post(`/hr/payslips/${modal.r.slip.id}/pay`, v); toast('Salary marked as paid'); done(); }} fields={[{ name: 'mode', label: 'Paid by', type: 'select', options: MODES, required: true, default: modal.r.bank.account_no ? 'bank' : '' }, { name: 'paid_on', label: 'Paid on', type: 'date', default: today(), required: true }, { name: 'txn_id', label: 'Transaction ID', full: true }]}>
        <div className="note small">{modal.r.bank.account_no ? <>{modal.r.bank.account_name} · {modal.r.bank.account_no} · {modal.r.bank.ifsc}</> : 'No bank account is saved for this person.'}<br />This records the payment and adds it to Expenses. It does not send any money.</div></FormModal>}
    </div>
  );
}
function Review({ r, month, may, onClose, onDone, onSlip }) {
  const c = r.calc; const [v, setV] = useState({ bonus: '', extra_deduction: '', advance_recovery: String(c.advance_recovery), note: '' }); const n = (k) => Math.round(Number(v[k]) || 0);
  const open = !r.slip && may && r.ready && c.gross > 0;
  const net = r.slip ? r.slip.net : c.net + c.advance_recovery + n('bonus') - n('extra_deduction') - n('advance_recovery');
  const go = (fn, msg) => act(async () => { await fn(); onDone(); }, msg);
  const Line = ({ l, x, minus }) => <div className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)' }}><span>{l}</span><b className="num">{minus ? '− ' : ''}{inr(x)}</b></div>;
  return (
    <Modal title={`${r.name} · ${monthName(month)}`} onClose={onClose} footer={r.slip ? <>{may && (r.slip.status === 'paid' ? <button className="btn danger" onClick={async () => { if (await confirmBox('Undo this payment? Its expense entry is removed too.', { danger: true, yes: 'Undo payment' })) go(() => post(`/hr/payslips/${r.slip.id}/unpay`), 'Payment undone'); }}>Undo payment</button> : <button className="btn danger" onClick={() => go(() => del(`/hr/payslips/${r.slip.id}`), 'Payslip reopened')}>Reopen</button>)}<button className="btn primary" onClick={onSlip}>View payslip</button></> : open ? <button className="btn primary" onClick={() => go(() => post(`/hr/payroll/${month}/${r.id}`, v), 'Payslip finalised')}>Finalise payslip</button> : null}>
      <div className="stack">
        <KV items={[['Days in month', c.days], ['Present', c.present], ['Absent', c.absent], ['Paid leave', c.paid_leave], ['Unpaid leave', c.unpaid_leave], ['Weekly off', c.off], ['Holidays', c.holiday], ['Late', c.late], c.before ? ['Before records (paid)', c.before] : null, c.not_employed ? ['Not employed', c.not_employed] : null, ['Days paid', c.payable]]} />
        {c.missed_out > 0 && !r.slip && <div className="error">{c.missed_out} day{c.missed_out === 1 ? ' has' : 's have'} no check-out and {c.missed_out === 1 ? 'is' : 'are'} counted as worked. Check the attendance before you finalise.</div>}
        {!c.gross && <div className="error">The salary is not set. <Link className="gold" to={`/admin/hr/${r.id}?tab=pay`}>Set it now</Link></div>}
        <div>{LINES.filter(([k]) => c[k]).map(([k, l]) => <Line key={k} l={l} x={c[k]} />)}{CUTS.filter(([k]) => c[k] && !(open && k === 'advance_recovery')).map(([k, l]) => <Line key={k} l={l} x={c[k]} minus />)}</div>
        {open && <div className="form-grid">{[['bonus', 'Bonus / incentive'], ['extra_deduction', 'One-time deduction'], ...(c.advance_balance > 0 ? [['advance_recovery', `Recover advance (of ${inr(c.advance_balance)})`]] : []), ['note', 'Note on payslip']].map(([k, l]) => <div key={k} className="field"><label htmlFor={'pr-' + k}>{l}</label><input id={'pr-' + k} className="input" type={k === 'note' ? 'text' : 'number'} min="0" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>)}</div>}
        <div className="row between"><h3>Net salary</h3><span className="big gold num">{inr(net)}</span></div>
        {!r.slip && !r.ready && <p className="small muted">Earned so far. The payslip can be finalised on the last day of the month.</p>}
      </div>
    </Modal>
  );
}

/* ───────── Rules & offices ───────── */
function Rules({ edit }) {
  const { data: d, reload } = useData('/hr/settings'); const [modal, setModal] = useState(null); const [busy, setBusy] = useState(false);
  if (!d) return <Loading />;
  const here = () => { setBusy(true); navigator.geolocation.getCurrentPosition((p) => { setBusy(false); setModal({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6), radius: 150 }); }, () => { setBusy(false); toast('Could not get your location. Allow location access, or type the coordinates.', 'error'); setModal({ radius: 150 }); }, { enableHighAccuracy: true, timeout: 15000 }); };
  const saved = async (v) => { modal.id ? await put('/hr/sites/' + modal.id, v) : await post('/hr/sites', v); toast('Office saved'); setModal(null); reload(); };
  const remove = async () => { if (await confirmBox(`Remove ${modal.name}?`, { danger: true, yes: 'Remove' })) act(async () => { await del('/hr/sites/' + modal.id); setModal(null); reload(); }); };
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card pad stack"><div><h3>Attendance rules</h3><p className="small muted">A shift or weekly off set on an employee is used instead of these. Changes also apply to months that are not finalised.</p></div>
        {edit ? <Form initial={d.rules} submitLabel="Save rules" onSubmit={async (v) => { await put('/hr/settings', v); toast('Rules saved'); reload(); }} fields={[{ name: 'hr_shift_start', label: 'Shift starts', type: 'time', required: true }, { name: 'hr_shift_end', label: 'Shift ends', type: 'time', required: true }, { name: 'hr_grace', label: 'Late after (minutes)', type: 'number', min: 0 }, { name: 'hr_weekly_off', label: 'Weekly off', type: 'select', options: OFFS, placeholder: 'No weekly off' }, { name: 'hr_full_hours', label: 'Full day from (hours)', type: 'number', min: 0, step: '0.5' }, { name: 'hr_half_hours', label: 'Half day from (hours)', type: 'number', min: 0, step: '0.5', hint: 'Less than this counts as absent' }, { name: 'hr_paid_leave', label: 'Paid leave per year (days)', type: 'number', min: 0 }, { name: 'hr_start', label: 'Attendance counts from', type: 'date', hint: 'Earlier days are treated as paid' },
          { name: 'hr_geofence', label: 'Check-in away from the office', type: 'select', required: true, options: [{ value: 'flag', label: 'Allow, and show the distance' }, { value: 'block', label: 'Do not allow' }] }, { name: 'hr_extra_day_pay', label: 'Working on a day off', type: 'select', required: true, options: [{ value: '0', label: 'No extra pay' }, { value: '1', label: 'Pay an extra day' }] }]} />
          : <KV items={[['Shift', `${d.rules.hr_shift_start} to ${d.rules.hr_shift_end}`], ['Late after', d.rules.hr_grace + ' min'], ['Weekly off', offName(d.rules.hr_weekly_off)], ['Full day', d.rules.hr_full_hours + ' h'], ['Half day', d.rules.hr_half_hours + ' h'], ['Paid leave', d.rules.hr_paid_leave + ' days']]} />}</div>
      <div className="card"><div className="card-head"><h3>Offices and yards</h3>{edit && <div className="row wrap"><button className="btn sm" disabled={busy} onClick={here}><Icon name="pin" size={14} />{busy ? 'Finding…' : 'Add where I am now'}</button><button className="btn sm" onClick={() => setModal({ radius: 150 })}>Type it</button></div>}</div>
        <Table rows={d.sites} onRow={edit ? setModal : undefined} empty={<Empty icon="pin" title="No office yet">Add your office so each check-in shows whether the person was there.</Empty>} columns={[{ label: 'Place', render: (s) => <b>{s.name}</b> }, { label: 'Location', render: (s) => `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}` }, { label: 'Within', right: true, render: (s) => far(s.radius) }]} /></div>
      {modal && <FormModal title="Office or yard" initial={modal} onClose={() => setModal(null)} onSubmit={saved} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'radius', label: 'Counts as "at the office" within (metres)', type: 'number', min: 20, required: true }, { name: 'lat', label: 'Latitude', type: 'number', step: 'any', required: true }, { name: 'lng', label: 'Longitude', type: 'number', step: 'any', required: true, hint: 'In Google Maps, press and hold the place to see both numbers' }]}>{modal.id && <button type="button" className="btn danger sm" style={{ alignSelf: 'start' }} onClick={remove}>Remove office</button>}</FormModal>}
    </div>
  );
}
