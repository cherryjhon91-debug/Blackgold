// Work attendance for every employee: punch in / punch out with a live photo and the GPS location, and "My attendance".
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, KV, Loading, Modal, Stat, Table, act, confirmBox, toast } from '../components/ui.jsx';
import { api, post, del, useData, uploadFile, fileUrl } from '../lib/api.js';
import { IOS } from '../lib/ios.js';
import { inr, fmtDate, fmtDay, cap, today } from '../lib/format.js';

export const CODES = { P: ['Present', 'good'], HD: ['Half day', 'warn'], A: ['Absent', 'crit'], L: ['Paid leave', 'info'], UL: ['Unpaid leave', 'crit'], WO: ['Weekly off', ''], H: ['Holiday', 'gold'], wait: ['Not in yet', 'warn'], before: ['Before records', ''], na: ['Not employed', ''], future: ['', ''] };
export const LEAVE_TYPES = [{ value: 'paid', label: 'Paid leave' }, { value: 'sick', label: 'Sick leave (paid)' }, { value: 'unpaid', label: 'Unpaid leave' }];
export const LEAVE_LABEL = Object.fromEntries(LEAVE_TYPES.map((t) => [t.value, t.label]));
export const LEAVE_TONE = { pending: 'warn', approved: 'good', rejected: 'crit' };
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—');
export const fmtHours = (n) => (n === null || n === undefined ? '—' : `${Math.floor(n)}h ${String(Math.round((n % 1) * 60)).padStart(2, '0')}m`);
export const monthName = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const far = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m');
export const DayBadge = ({ d }) => <Badge tone={CODES[d.code][1]}>{d.open ? 'Working now' : CODES[d.code][0] || '—'}</Badge>;
export const leaveDates = (l) => (l.from_date === l.to_date ? fmtDate(l.from_date) + (l.half ? ' (half day)' : '') : `${fmtDay(l.from_date)} – ${fmtDate(l.to_date)}`);

export function MonthPicker({ value, onChange }) {
  const move = (n) => { const [y, m] = value.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  return (
    <div className="row" style={{ gap: 4 }}>
      <button className="iconbtn" onClick={() => move(-1)} aria-label="Previous month"><Icon name="chevL" /></button>
      <b className="center" style={{ minWidth: 132 }}>{monthName(value)}</b>
      <button className="iconbtn" onClick={() => move(1)} disabled={value >= today().slice(0, 7)} aria-label="Next month"><Icon name="chevR" /></button>
    </div>
  );
}

/* ───────── Punch in / punch out ───────── */
const BLOCKED = IOS ? 'Location is blocked. On the iPhone open Settings → Privacy & Security → Location Services, turn it on, and choose "While Using" for Safari Websites. Then try again.' : 'Location is blocked. Allow location for this app in your phone or browser settings, then try again.';
const locate = () => new Promise((resolve, reject) => {
  if (!window.isSecureContext) { reject(new Error(`This page is not secure, so the phone does not give its location. Open https://${location.hostname}/admin instead.`)); return; }
  if (!navigator.geolocation) { reject(new Error('This device cannot give its location')); return; }
  const ok = (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) });
  const fail = (e) => reject(new Error(e.code === 1 ? BLOCKED : 'Could not find your location. Turn on GPS and try again.'));
  // Indoors the precise GPS fix can time out; the network position is then used.
  navigator.geolocation.getCurrentPosition(ok, (e) => (e.code === 1 ? fail(e) : navigator.geolocation.getCurrentPosition(ok, fail, { timeout: 15000, maximumAge: 0 })), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});

export function PunchModal({ action, onClose, onDone }) {
  const video = useRef(null); const stream = useRef(null); const input = useRef(null);
  const [cam, setCam] = useState('starting'); const [ready, setReady] = useState(false); const [shot, setShot] = useState(null); const [pos, setPos] = useState(null); const [geoErr, setGeoErr] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const find = () => { setGeoErr(''); setPos(null); locate().then(setPos).catch((e) => setGeoErr(e.message)); };
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => {
    let gone = false; find();
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s; setCam('on');
      } catch { if (!gone) setCam('off'); }
    })();
    return () => { gone = true; stop(); };
  }, []);
  useEffect(() => { if (cam === 'on' && !shot && video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } }, [cam, shot]);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);
  const snap = () => {
    const v = video.current; if (!v?.videoWidth) return; v.pause(); // the picture freezes at once
    const c = document.createElement('canvas'); const k = Math.min(1, 1000 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => setShot({ file: new File([b], 'attendance.jpg', { type: 'image/jpeg' }), url: URL.createObjectURL(b), live: true }), 'image/jpeg', 0.85);
  };
  const picked = (e) => { const f = e.target.files?.[0]; if (f) setShot({ file: f, url: URL.createObjectURL(f), live: false }); e.target.value = ''; };
  const send = async () => {
    setBusy(true); setErr('');
    try {
      const file_id = await uploadFile(shot.file, 'hr');
      await post('/hr/me/punch', { action, file_id, live: shot.live, ...pos });
      toast(action === 'in' ? 'Punched in. Have a good day!' : 'Punched out'); window.dispatchEvent(new Event('bg-punch')); onDone?.(); onClose();
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  const word = action === 'in' ? 'Punch in' : 'Punch out';
  return (
    <Modal title={word} size="sm" onClose={onClose} footer={shot
      ? <><button className="btn ghost" onClick={() => { setReady(false); setShot(null); }} disabled={busy}>Retake</button><button className="btn primary" onClick={send} disabled={busy || !pos}>{busy ? 'Saving…' : pos ? word : 'Waiting for location…'}</button></>
      : cam === 'on' ? <button className="btn primary" onClick={snap} disabled={!ready}><Icon name="camera" size={16} />Take photo</button> : null}>
      <div className="stack">
        <div className="punch-cam">
          {shot ? <img src={shot.url} alt="Your photo" /> : cam === 'on' ? <video ref={video} playsInline muted onLoadedData={() => setReady(true)} /> : cam === 'starting' ? <Loading /> : (
            <div className="stack center" style={{ padding: 20, alignItems: 'center' }}><Icon name="camera" size={30} /><span className="small muted">The camera did not open. Allow camera access and try again, or take the photo with your phone's camera app.</span><button className="btn" onClick={() => input.current?.click()}>Open camera app</button></div>
          )}
        </div>
        <input ref={input} type="file" accept="image/*" capture="user" onChange={picked} hidden />
        {geoErr ? <div className="error row between"><span>{geoErr}</span><button className="btn sm" onClick={find}>Try again</button></div>
          : <div className="row small"><Icon name="pin" size={16} style={{ color: 'var(--gold)' }} />{pos ? <span>Location found, accurate to about {far(pos.accuracy)}</span> : <span className="muted">Finding your location…</span>}</div>}
        {err && <div className="error" role="alert">{err}</div>}
        <p className="tiny dim">Your photo, the time and your location are saved with your attendance. HR can see them. Your location is read only now, not during the day.</p>
      </div>
    </Modal>
  );
}

const useToday = () => { const r = useData('/hr/me/today'); useEffect(() => { window.addEventListener('bg-punch', r.reload); return () => window.removeEventListener('bg-punch', r.reload); }, [r.reload]); return r.data; };

function PunchCard({ t, setAction }) {
  const old = t.open && t.open.date !== t.date; const rec = t.day.rec;
  return (
    <div className="punch-bar card">
      <span className="stat" style={{ padding: 0 }}><span className="ic"><Icon name="clock" size={16} /></span></span>
      <div className="grow">
        <b>{t.open ? `Punched in at ${fmtTime(t.open.in_at)}${old ? ', ' + fmtDay(t.open.date) : ''}` : rec?.out_at ? 'Done for today' : t.off ? 'Today is your day off' : 'You have not punched in yet'}</b>
        <div className="small muted">{t.open ? 'Punch out when you finish work.' : rec?.out_at ? `${fmtTime(rec.in_at)} to ${fmtTime(rec.out_at)} · ${fmtHours(t.day.hours)}` : `Shift ${fmtTime(`${t.date}T${t.shift_start}:00+05:30`)} to ${fmtTime(`${t.date}T${t.shift_end}:00+05:30`)}`}</div>
      </div>
      {t.open && <button className={'btn' + (old ? '' : ' primary')} onClick={() => setAction('out')}><Icon name="logout" size={16} />Punch out</button>}
      {t.can_in && <button className={'btn' + (t.off ? '' : ' primary')} onClick={() => setAction('in')}><Icon name="camera" size={16} />Punch in</button>}
    </div>
  );
}
// Shown above every admin page until the employee has punched in, and on the first pages while they are at work.
export function PunchBar({ pathname }) {
  const t = useToday(); const [action, setAction] = useState(null);
  const home = ['/admin', '/admin/', '/admin/desk'].includes(pathname);
  const show = t?.track && pathname !== '/admin/me' && ((t.can_in && !t.off && !t.open) || (home && t.open));
  return <>{show && <PunchCard t={t} setAction={setAction} />}{action && <PunchModal action={action} onClose={() => setAction(null)} />}</>;
}
// Signing out of the app is not the same as finishing work, so somebody still punched in is asked.
export function SignOutButton({ onSignOut }) {
  const [ask, setAsk] = useState('');
  const click = async () => { const t = await api('/hr/me/today').catch(() => null); if (t?.track && t.open) setAsk('ask'); else onSignOut(); };
  return (
    <>
      <button className="iconbtn" onClick={click} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
      {ask === 'ask' && <Modal title="Finished work?" size="sm" onClose={() => setAsk('')} footer={<><button className="btn ghost" onClick={onSignOut}>Only sign out</button><button className="btn primary" onClick={() => setAsk('punch')}>Punch out from work</button></>}><p className="muted">You are still punched in. Punch out with your photo and location if your work day is over.</p></Modal>}
      {ask === 'punch' && <PunchModal action="out" onClose={() => setAsk('')} onDone={onSignOut} />}
    </>
  );
}

/* ───────── Shared pieces ───────── */
export function MiniMap({ rec }) {
  const box = useRef(null);
  useEffect(() => {
    const m = L.map(box.current, { zoomControl: false, scrollWheelZoom: false }); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
    const pts = ['in', 'out'].filter((s) => rec[s + '_lat'] !== null).map((s) => { const p = [rec[s + '_lat'], rec[s + '_lng']]; L.circleMarker(p, { radius: 8, color: '#0b0b0d', weight: 2, fillColor: s === 'in' ? '#53c556' : '#d9b23a', fillOpacity: 1 }).bindTooltip(s === 'in' ? 'Punch-in' : 'Punch-out', { permanent: true, direction: 'right', offset: [8, 0] }).addTo(m); return p; });
    m.fitBounds(pts, { padding: [40, 40], maxZoom: 16 }); return () => m.remove();
  }, [rec]);
  return <div ref={box} style={{ height: 190, borderRadius: 12, isolation: 'isolate' }} />;
}
export function PunchProof({ rec, side }) {
  const v = (k) => rec?.[side + '_' + k]; const name = side === 'in' ? 'Punch-in' : 'Punch-out';
  if (!v('at')) return <div className="punch-proof empty-proof"><span className="dim small">No {name.toLowerCase()}</span></div>;
  return (
    <div className="punch-proof">
      {v('file_id') ? <a href={fileUrl(v('file_id'))} target="_blank" rel="noreferrer"><img src={fileUrl(v('file_id'), 480)} alt={`${name} photo`} /></a> : <div className="empty-proof"><span className="dim small">No photo</span></div>}
      <div className="stack tight small" style={{ padding: 12 }}>
        <div className="row between"><b>{name}</b><b>{fmtTime(v('at'))}</b></div>
        {v('lat') !== null && <a className="gold" href={`https://www.google.com/maps?q=${v('lat')},${v('lng')}`} target="_blank" rel="noreferrer"><Icon name="pin" size={13} /> {v('lat').toFixed(5)}, {v('lng').toFixed(5)}</a>}
        {v('site') && <span className={v('inside') ? 'good' : 'warn'}>{v('inside') ? `At ${v('site')}` : `${far(v('distance'))} from ${v('site')}`}</span>}
        {v('accuracy') > 0 && <span className="dim tiny">Accurate to about {far(v('accuracy'))}</span>}
        {v('file_id') && !v('live') ? <span className="warn tiny">Photo came from the camera app or gallery, not the live camera</span> : null}
        {v('edited') ? <span className="warn tiny">Time changed by HR</span> : null}
      </div>
    </div>
  );
}
export function Calendar({ days, onDay }) {
  const lead = (new Date(days[0].date + 'T00:00:00').getDay() + 6) % 7;
  return (
    <div className="hr-cal">
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="hd">{d}</span>)}
      {Array.from({ length: lead }, (_, i) => <span key={'x' + i} />)}
      {days.map((d) => (
        <button key={d.date} className={'day ' + CODES[d.code][1] + (d.date === today() ? ' now' : '')} disabled={['future', 'na'].includes(d.code)} onClick={() => onDay(d)}>
          <b>{Number(d.date.slice(8))}</b><span>{d.holiday || (d.open ? 'Working' : CODES[d.code][0])}</span>
          {d.rec?.in_at && <small>{fmtTime(d.rec.in_at)}{d.rec.out_at ? ' – ' + fmtTime(d.rec.out_at) : ''}</small>}
          {(d.late > 0 || (d.missed_out && !d.manual)) && <small className="warn">{d.missed_out && !d.manual ? 'No punch-out' : 'Late'}</small>}
        </button>
      ))}
    </div>
  );
}
export const SummaryStats = ({ s, balance }) => (
  <div className="grid g4">
    <Stat icon="check" label="Days present" value={s.present} sub={`${s.hours} hours worked`} />
    <Stat icon="x" label="Days absent" value={s.absent} sub={`${s.late} late · ${s.missed_out} without punch-out`} tone={s.absent ? 'crit' : ''} />
    <Stat icon="calendar" label="Leave" value={s.paid_leave + s.unpaid_leave} sub={`${s.paid_leave} paid · ${s.unpaid_leave} unpaid${balance ? ` · ${balance.left} of ${balance.quota} left this year` : ''}`} />
    <Stat icon="wallet" label="Days paid" value={`${s.payable} / ${s.days}`} sub={`${s.off} weekly off · ${s.holiday} holiday${s.extra ? ` · ${s.extra} extra worked` : ''}${s.before ? ` · ${s.before} before records` : ''}`} />
  </div>
);
export function DayModal({ d, name, onClose, children }) {
  const rec = d.rec; const mapped = rec && (rec.in_lat !== null || rec.out_lat !== null);
  return (
    <Modal title={`${name ? name + ' · ' : ''}${fmtDate(d.date)}`} onClose={onClose}>
      <div className="stack">
        <div className="row wrap"><DayBadge d={d} />{d.late > 0 && <Badge tone="warn">{d.late} min late</Badge>}{d.hours !== null && <span className="small muted">{fmtHours(d.hours)} worked</span>}{d.extra > 0 && <Badge tone="gold">Worked on a day off</Badge>}</div>
        {rec?.in_at || rec?.out_at ? <div className="grid g2 keep2"><PunchProof rec={rec} side="in" /><PunchProof rec={rec} side="out" /></div> : <p className="muted small">No punch-in on this day.</p>}
        {mapped && <MiniMap rec={rec} />}
        {rec?.note && <div className="note small">{rec.note}</div>}
        {children}
      </div>
    </Modal>
  );
}
export const LeaveForm = ({ onClose, onSave, extra = [], initial }) => <FormModal title="Leave" onClose={onClose} onSubmit={onSave} initial={initial} submitLabel="Save leave" fields={[...extra,
  { name: 'type', label: 'Type', type: 'select', options: LEAVE_TYPES, required: true, default: 'paid' }, { name: 'half', label: 'Half day only', type: 'checkbox' }, { name: 'from_date', label: 'From', type: 'date', required: true }, { name: 'to_date', label: 'To', type: 'date', show: (v) => !v.half, hint: 'Leave blank for one day' }, { name: 'reason', label: 'Reason', type: 'textarea', full: true }]} />;

export const LINES = [['basic', 'Basic salary'], ['hra', 'House rent allowance (HRA)'], ['conveyance', 'Conveyance'], ['other_allowance', 'Other allowance'], ['extra_pay', 'Extra days worked'], ['bonus', 'Bonus / incentive']];
export const CUTS = [['pf', 'Provident fund (PF)'], ['esi', 'ESI'], ['prof_tax', 'Professional tax'], ['other_deduction', 'Other deduction'], ['extra_deduction', 'One-time deduction'], ['advance_recovery', 'Advance recovered']];
export function PayslipModal({ slip, company, onClose }) {
  const c = slip.detail; const A = LINES.filter(([k]) => c[k]), B = CUTS.filter(([k]) => c[k]);
  return (
    <Modal title={`Payslip ${monthName(slip.month)}`} size="lg" onClose={onClose} footer={<button className="btn primary" onClick={() => window.print()}><Icon name="printer" size={16} />Print / Save PDF</button>}>
      <div className="invoice">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20 }}><div><img className="doc-logo" src="/logo-paper.webp" alt="" /><h2>{company.company_name}</h2><div className="muted">{company.address}</div></div><div className="right"><h3>PAYSLIP</h3><div className="muted">{monthName(slip.month)}</div></div></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, margin: '20px 0' }}>
          <div><b>{c.name}</b><br />{c.designation}{c.emp_code ? <><br />Employee ID: {c.emp_code}</> : null}{c.joined_on ? <><br />Joined: {fmtDate(c.joined_on)}</> : null}</div>
          <div className="right">{c.pan ? <>PAN: {c.pan}<br /></> : null}{c.uan ? <>UAN: {c.uan}<br /></> : null}{c.account_no ? <>{c.bank_name || 'Bank'} {c.account_no}<br /></> : null}</div>
        </div>
        <table><tbody><tr><td>Days in month<br /><b>{c.days}</b></td><td>Present<br /><b>{c.present}</b></td><td>Absent<br /><b>{c.absent}</b></td><td>Paid leave<br /><b>{c.paid_leave}</b></td><td>Unpaid leave<br /><b>{c.unpaid_leave}</b></td><td>Off + holidays<br /><b>{c.off + c.holiday}</b></td><td>Days paid<br /><b>{c.payable}</b></td></tr></tbody></table>
        <table style={{ marginTop: 18 }}><thead><tr><th>Earnings</th><th className="right">Amount</th></tr></thead><tbody>{A.map(([k, l]) => <tr key={k}><td>{l}</td><td className="right">{inr(c[k])}</td></tr>)}<tr><td><b>Total earnings</b></td><td className="right"><b>{inr(c.earned)}</b></td></tr></tbody></table>
        {B.length > 0 && <table style={{ marginTop: 18 }}><thead><tr><th>Deductions</th><th className="right">Amount</th></tr></thead><tbody>{B.map(([k, l]) => <tr key={k}><td>{l}</td><td className="right">{inr(c[k])}</td></tr>)}<tr><td><b>Total deductions</b></td><td className="right"><b>{inr(c.deductions)}</b></td></tr></tbody></table>}
        <h2 style={{ marginTop: 20 }}>Net salary {inr(slip.net)}</h2>
        <p className="muted">{slip.status === 'paid' ? `Paid on ${fmtDate(slip.paid_on)}${slip.mode ? ' by ' + cap(slip.mode) : ''}${slip.txn_id ? ' · ' + slip.txn_id : ''}` : 'Payment pending'}{c.note ? <><br />{c.note}</> : null}</p>
      </div>
    </Modal>
  );
}
export const PayslipTable = ({ rows, onRow }) => <Table rows={rows} onRow={onRow} empty={<Empty icon="receipt" title="No payslips yet" />} columns={[{ label: 'Month', render: (p) => <b>{monthName(p.month)}</b> }, { label: 'Days paid', render: (p) => `${p.detail.payable} / ${p.detail.days}` }, { label: 'Earned', right: true, render: (p) => inr(p.detail.earned) }, { label: 'Deductions', right: true, render: (p) => inr(p.detail.deductions) }, { label: 'Net', right: true, render: (p) => <b>{inr(p.net)}</b> }, { label: 'Status', render: (p) => <Badge tone={p.status === 'paid' ? 'good' : 'warn'}>{p.status === 'paid' ? 'Paid ' + fmtDay(p.paid_on) : 'To be paid'}</Badge> }]} />;

/* ───────── My attendance ───────── */
export function MyAttendance({ company }) {
  const [month, setMonth] = useState(today().slice(0, 7)); const { data, reload } = useData(`/hr/me?month=${month}`); const t = useToday();
  const [action, setAction] = useState(null); const [day, setDay] = useState(null); const [modal, setModal] = useState(null);
  useEffect(() => { window.addEventListener('bg-punch', reload); return () => window.removeEventListener('bg-punch', reload); }, [reload]);
  if (!data || !t) return <Loading />;
  const e = data.employee;
  const withdraw = async (l) => { if (await confirmBox('Withdraw this leave request?', { yes: 'Withdraw' })) act(async () => { await del(`/hr/me/leaves/${l.id}`); reload(); }, 'Request withdrawn'); };
  return (
    <>
      <PageHead title="My attendance" sub="Your punch-ins, leave and payslips."><button className="btn" onClick={() => setModal('leave')}><Icon name="calendar" size={16} />Ask for leave</button></PageHead>
      <div className="stack loose">
        {t.track ? <PunchCard t={t} setAction={setAction} /> : <div className="note">Attendance is not kept for your account.</div>}
        {e.track === 1 && <>
          <SummaryStats s={data.summary} balance={data.balance} />
          <div className="card"><div className="card-head"><h3>Attendance</h3><MonthPicker value={month} onChange={setMonth} /></div><Calendar days={data.days} onDay={setDay} /></div>
        </>}
        <div className="grid g2">
          <div className="card"><div className="card-head"><h3>My leave</h3></div><Table rows={data.leaves} empty={<Empty icon="calendar" title="No leave yet" />} columns={[{ label: 'Dates', render: leaveDates }, { label: 'Type', render: (l) => LEAVE_LABEL[l.type] }, { label: 'Status', render: (l) => <><Badge tone={LEAVE_TONE[l.status]}>{cap(l.status)}</Badge>{l.decision_note && <div className="tiny dim">{l.decision_note}</div>}</> }, { label: '', render: (l) => l.status === 'pending' && <button className="linkbtn crit small" onClick={() => withdraw(l)}>Withdraw</button> }]} /></div>
          <div className="card"><div className="card-head"><h3>Coming holidays</h3></div>{data.holidays.length ? <Table rows={data.holidays} columns={[{ label: 'Date', render: (x) => fmtDate(x.date) }, { label: 'Holiday', key: 'name' }]} /> : <Empty icon="calendar" title="No holidays added" />}</div>
        </div>
        <div className="card"><div className="card-head"><h3>My payslips</h3></div><PayslipTable rows={data.payslips} onRow={(p) => setModal(p)} /></div>
        <div className="card pad stack"><div><h3>My bank details</h3><p className="small muted">If something is wrong, tell HR.</p></div><KV items={[['Account holder', e.account_name], ['Bank', e.bank_name], ['Account number', e.account_no], ['IFSC', e.ifsc], ['UPI', e.upi], ['PAN', e.pan]]} /></div>
      </div>
      {action && <PunchModal action={action} onClose={() => setAction(null)} />}
      {day && <DayModal d={day} onClose={() => setDay(null)} />}
      {modal === 'leave' && <LeaveForm onClose={() => setModal(null)} onSave={async (v) => { await post('/hr/me/leaves', v); toast('Leave request sent'); setModal(null); reload(); }} />}
      {modal?.detail && <PayslipModal slip={modal} company={company} onClose={() => setModal(null)} />}
    </>
  );
}
