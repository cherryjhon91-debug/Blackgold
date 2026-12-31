import CreditRow from '../components/CreditRow.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import DateFinder from './DateFinder.jsx';
import CorrectBill, { CorrectionLog } from './CorrectBill.jsx';
import { kmLooksRight } from './kmCheck.js';
import Icon from '../components/icons.jsx';
import CarArt from '../components/CarArt.jsx';
import DamageMap from '../components/DamageMap.jsx';
import VideoInput, { MAX_VIDEO_SECONDS } from '../components/VideoInput.jsx';
import { Badge, Empty, FormModal, KV, Loading, Modal, PhotoInput, Search, Table, Tabs, act, confirmBox, toast, ExportButton } from '../components/ui.jsx';
import { BookingStepper, Bill, PaymentList, InspectionView, InvoiceModal, ChargeList, CHARGE_LABEL } from '../components/BookingParts.jsx';
import { AgreementModal, AgreementSign } from '../components/Agreement.jsx';
import { api, post, put, useData, del } from '../lib/api.js';
import { inr, num, fmtDateTime, fmtDate, toLocalInput, toISO, PAY_MODES, CATEGORIES, waLink, cap, today } from '../lib/format.js';
import { quote, rentalDays, tierRate, pickTier } from '../../shared/pricing.js';

const ANGLES = ['Front', 'Rear', 'Left side', 'Right side', 'Front-left corner', 'Rear-right corner', 'Interior', 'Dashboard / odometer'];
const VIDEOS = [1, 2, 3, 4, 5].map((i) => `Damage video ${i}`);
const CHECKS = ['RC & insurance copy', 'Spare tyre', 'Jack & toolkit', 'Music system', 'Floor mats', 'AC working', 'Lights & indicators', 'Tyres OK'];
const PRESETS = [['1d', 1], ['3d', 3], ['1w', 7], ['1m', 30], ['3m', 90], ['6m', 180], ['1y', 365]];
const NumField = ({ label, value, onChange, hint, ...rest }) => (
  <div className="field"><label>{label}</label><input className="input" type="number" inputMode="decimal" min="0" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />{hint && <span className="tiny dim">{hint}</span>}</div>
);
const PayFields = ({ label, value, onChange, hint }) => (
  <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
    <NumField label={label} value={value.amount} onChange={(v) => onChange({ ...value, amount: v })} hint={hint} />
    <div className="field"><label>Mode</label><select className="input" value={value.mode || 'upi'} onChange={(e) => onChange({ ...value, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></div>
    <div className="field"><label>Transaction ID</label><input className="input" value={value.txn_id || ''} onChange={(e) => onChange({ ...value, txn_id: e.target.value })} placeholder="UPI ref / receipt no." /></div>
  </div>
);

export function Bookings() {
  const { can } = useAdmin();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(''); const [q, setQ] = useState('');
  const [dates, setDates] = useState({ from: '', to: '' }); const [cal, setCal] = useState(false);
  const { data, reload } = useData(`/bookings?status=${status}&q=${encodeURIComponent(q)}&from=${dates.from}&to=${dates.to}`);
  const [challan, setChallan] = useState(false);
  return (
    <>
      <PageHead title="Bookings" sub="Every rental from request to final settlement.">
        <Search value={q} onChange={setQ} placeholder="Name, mobile, reg no, code…" style={{ width: 260 }} />
        <button className={'btn' + (cal || dates.from ? ' on' : '')} onClick={() => setCal((c) => !c)} aria-expanded={cal}><Icon name="calendar" size={16} />{dates.from ? (dates.from === dates.to ? fmtDate(dates.from) : `${fmtDate(dates.from)} → ${fmtDate(dates.to)}`) : 'Find by date'}</button>
        <ExportButton name="bookings" rows={data || []} cols={[['Booking', 'code'], ['Status', 'status'], ['Customer', 'customer_name'], ['Mobile', 'customer_phone'], ['Vehicle', (b) => `${b.brand} ${b.model}`], ['Reg no', 'reg_no'], ['From', (b) => fmtDateTime(b.actual_start_at || b.start_at)], ['To', (b) => fmtDateTime(b.actual_end_at || b.end_at)],
          ['Days billed', 'bill_days'], ['Rate per day', 'rate_per_day'], ['Plan', 'tier_name'], ['Total', 'total_amount'], ['Paid', 'paid_amount'], ['Balance', 'balance'], ['Deposit held', 'deposit_held'], ['Start km', 'start_km'], ['End km', 'end_km']]} />
        {(can('bookings.edit') || can('payments.edit')) && <button className="btn" onClick={() => setChallan(true)}><Icon name="alert" size={16} />Add challan</button>}
        {can('bookings.edit') && <button className="btn primary" onClick={() => setParams({ new: 1 })}><Icon name="plus" size={16} />New booking</button>}
      </PageHead>
      {challan && <ChallanFinder onClose={() => setChallan(false)} />}
      <Tabs tabs={[['', 'All'], ['requested', 'Requests'], ['confirmed', 'Confirmed'], ['active', 'On trip'], ['completed', 'Completed'], ['cancelled', 'Cancelled']]} value={status} onChange={setStatus} />
      {cal && <DateFinder calendar={false} from={dates.from} to={dates.to} status={status} onChange={(from, to) => setDates({ from, to })} />}
      {data && (q || dates.from) ? <p className="small muted" style={{ margin: '14px 2px 0' }}><b>{data.length}</b> booking{data.length === 1 ? '' : 's'} found{q ? <> for “{q}”</> : null}{dates.from ? <> · {dates.from === dates.to ? fmtDate(dates.from) : `${fmtDate(dates.from)} → ${fmtDate(dates.to)}`}</> : null}{data.length >= 500 ? ' (showing the newest 500 — narrow the dates to see older ones)' : ''}</p> : null}
      <div className="card" style={{ marginTop: 16 }}>
        {!data ? <Loading /> : <Table rows={data} onRow={(b) => nav(`/admin/bookings/${b.id}`)} empty={<Empty icon="calendar" title="No bookings here" />} columns={[
          { label: 'Booking', render: (b) => <><b>{b.code}</b><div className="tiny dim">{cap(b.source)}</div></> },
          { label: 'Customer', render: (b) => <><b>{b.customer_name}</b><div className="small muted">{b.customer_phone}</div></> },
          { label: 'Vehicle', render: (b) => <>{b.brand} {b.model}<div className="small muted">{b.reg_no}</div></> },
          { label: 'Period', render: (b) => <span className="small">{fmtDateTime(b.actual_start_at || b.start_at)}<br /><span className="muted">→ {b.open_ended && b.status === 'active' ? 'Flexible' : fmtDateTime(b.actual_end_at || b.end_at)}</span></span>, nowrap: true },
          { label: 'Plan', render: (b) => <>{b.bill_days} d · {b.tier_name}<div className="small muted">{inr(b.rate_per_day)}/day</div></> },
          { label: 'Total', right: true, render: (b) => inr(b.total_amount) },
          { label: 'Balance', right: true, render: (b) => <span className={b.balance > 0 && b.status !== 'requested' && b.status !== 'confirmed' ? 'warn' : 'dim'}>{inr(Math.max(0, b.balance))}</span> },
          { label: 'Status', render: (b) => <>{<Badge value={b.status} />}{b.overdue && <div className="tiny crit">Overdue</div>}</> }]} />}
      </div>
      {params.get('new') && <NewBooking customerId={params.get('customer')} leadId={params.get('lead')} onClose={() => setParams({})} onDone={(id) => { reload(); nav(`/admin/bookings/${id}`); }} />}
    </>
  );
}

function NewBooking({ customerId, leadId, onClose, onDone }) {
  const { tiers } = useAdmin();
  const { data: customers, reload: reloadCustomers } = useData('/customers');
  const start0 = useMemo(() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d; }, []);
  const [cust, setCust] = useState(customerId ? Number(customerId) : null);
  const [cq, setCq] = useState(''); const [adding, setAdding] = useState(false);
  const [start, setStart] = useState(toLocalInput(start0)); const [end, setEnd] = useState(toLocalInput(new Date(start0.getTime() + 86400000)));
  const [flex, setFlex] = useState(false); const [cat, setCat] = useState(''); const [vid, setVid] = useState(null);
  const [rate, setRate] = useState(''); const [deposit, setDeposit] = useState(''); const [km, setKm] = useState(''); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false);
  const valid = start && end && new Date(end) > new Date(start);
  const { data: free } = useData(valid ? `/vehicles/available?start=${toISO(start)}&end=${toISO(end)}` : null);
  const days = valid ? rentalDays(toISO(start), toISO(end)) : 1;
  const vehicle = (free || []).find((v) => v.id === vid);
  const q = vehicle ? quote(vehicle, tiers, days, rate) : null;
  const selected = (customers || []).find((c) => c.id === cust);
  const matches = cq ? (customers || []).filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(cq.toLowerCase())).slice(0, 6) : [];
  const setDays = (n) => setEnd(toLocalInput(new Date(new Date(start).getTime() + n * 86400000)));
  useEffect(() => { setRate(''); setDeposit(''); setKm(''); }, [vid]);
  const create = async () => {
    setBusy(true);
    await act(async () => {
      const r = await post('/bookings', { customer_id: cust, vehicle_id: vid, lead_id: leadId || undefined, start_at: toISO(start), end_at: toISO(end), open_ended: flex, rate_per_day: rate, deposit_amount: deposit, km_per_day: km, notes });
      onDone(r.id);
    }, 'Booking created');
    setBusy(false);
  };
  return (
    <Modal title="New booking" size="lg" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !cust || !vehicle} onClick={create}>Create booking</button></>}>
      <div className="stack loose">
        <div className="stack tight">
          <h4>1 · Customer</h4>
          {selected ? (
            <div className="row between card pad" style={{ padding: 12 }}><div><b>{selected.name}</b> <span className="muted">· {selected.phone}</span> <Badge value={selected.kyc_status} /></div><button className="btn sm ghost" onClick={() => setCust(null)}>Change</button></div>
          ) : (
            <>
              <div className="row"><Search value={cq} onChange={setCq} placeholder="Search name or mobile number…" style={{ flex: 1 }} /><button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />New customer</button></div>
              {matches.map((c) => <button key={c.id} className="btn block" style={{ justifyContent: 'space-between' }} onClick={() => { setCust(c.id); setCq(''); }}><span>{c.name} · {c.phone}</span><Badge value={c.kyc_status} /></button>)}
              {cq && !matches.length && <div className="dim small">No customer found — add as new.</div>}
            </>
          )}
        </div>
        <div className="stack tight">
          <h4>2 · Period</h4>
          <div className="row wrap" style={{ gap: 6 }}>{PRESETS.map(([l, n]) => <button key={l} className={'chip' + (days === n ? ' active' : '')} style={{ height: 30, padding: '0 12px', fontSize: 12.5 }} onClick={() => setDays(n)}>{l}</button>)}<span className="muted small" style={{ marginLeft: 6 }}>{days} day{days > 1 ? 's' : ''}</span></div>
          <div className="form-grid">
            <div className="field"><label>Pickup</label><input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="field"><label>Return {flex && '(estimate)'}</label><input className="input" type="datetime-local" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
          <label className="check small"><input type="checkbox" checked={flex} onChange={(e) => setFlex(e.target.checked)} />Return date not fixed — keep it open and bill for the actual days</label>
        </div>
        <div className="stack tight">
          <h4>3 · Vehicle <span className="dim" style={{ fontWeight: 400 }}>· {free ? free.length + ' free for this period' : '…'}</span></h4>
          <div className="row wrap" style={{ gap: 6 }}><button className={'chip' + (!cat ? ' active' : '')} style={{ height: 30, fontSize: 12.5 }} onClick={() => setCat('')}>All</button>{CATEGORIES.map((c) => <button key={c.value} className={'chip' + (cat === c.value ? ' active' : '')} style={{ height: 30, fontSize: 12.5 }} onClick={() => setCat(c.value)}>{c.label}</button>)}</div>
          <select className="input" value={vid || ''} onChange={(e) => setVid(Number(e.target.value) || null)} aria-label="Vehicle">
            <option value="">Select a vehicle…</option>
            {(free || []).filter((v) => !cat || v.category === cat).map((v) => <option key={v.id} value={v.id}>{v.brand} {v.model} {v.variant} · {v.reg_no} · {inr(v.daily_rate)}/day</option>)}
          </select>
        </div>
        {q && (
          <div className="stack tight">
            <h4>4 · Price</h4>
            <div className="row wrap" style={{ gap: 6 }}>
              {tiers.filter((t) => t.active).map((t) => <button key={t.id} className={'chip' + (Number(rate || q.tier_rate) === tierRate(vehicle, t) ? ' active' : '')} style={{ height: 30, fontSize: 12.5 }} onClick={() => setRate(String(tierRate(vehicle, t)))} title={`${t.min_days}+ days`}>{t.name} {inr(tierRate(vehicle, t))}</button>)}
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
              <NumField label="Price per day (₹)" value={rate} onChange={setRate} placeholder={q.tier_rate} hint={`${q.tier_name} plan suggests ${inr(q.tier_rate)}. Change it to give a special price.`} />
              <NumField label="Deposit (₹)" value={deposit} onChange={setDeposit} placeholder={vehicle.deposit} />
              <NumField label="Km per day" value={km} onChange={setKm} placeholder={q.km_per_day} hint={`Extra km at ${inr(q.extra_km_rate)}/km`} />
            </div>
            <div className="card pad" style={{ padding: 14 }}>
              <div className="line-item"><span className="muted">{inr(q.rate_per_day)} × {days} days {q.discount_pct > 0 && <span className="good">({q.discount_pct}% below list price {inr(q.list_rate)})</span>}</span><b className="num">{inr(q.rental)}</b></div>
              <div className="line-item"><span className="muted">Deposit (refundable)</span><b className="num">{inr(deposit || q.deposit)}</b></div>
            </div>
            <input className="input" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes" />
          </div>
        )}
      </div>
      {adding && <FormModal title="New customer" size="sm" onClose={() => setAdding(false)} initial={{ phone: /^\d+$/.test(cq) ? cq : '', name: /^\d+$/.test(cq) ? '' : cq }} fields={[{ name: 'name', label: 'Full name', required: true, full: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true, full: true }]}
        onSubmit={async (v) => { const r = await post('/customers', v); await reloadCustomers(); setCust(r.id); setAdding(false); }} />}
    </Modal>
  );
}

const chargeFields = [{ name: 'kind', label: 'Type', type: 'select', required: true, options: Object.entries(CHARGE_LABEL).map(([value, label]) => ({ value, label })) }, { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, min: 1 },
  { name: 'incurred_on', label: 'Date of challan / toll', type: 'date' }, { name: 'ref_no', label: 'Challan / reference number' }, { name: 'note', label: 'Note', full: true, placeholder: 'e.g. Over-speeding at ORR, signal jump' },
  { name: 'file_id', label: 'Photo of the challan / receipt (optional)', type: 'photo', full: true }];

// Starts from what is printed on the challan (vehicle number + date), finds who had the car, and bills them.
function ChallanFinder({ onClose }) {
  const nav = useNavigate();
  const [reg, setReg] = useState(''); const [date, setDate] = useState(today());
  const [found, setFound] = useState(null); const [pick, setPick] = useState(null); const [busy, setBusy] = useState(false);
  const search = async (e) => { e.preventDefault(); setBusy(true); try { setFound(await api(`/challan/find?reg=${encodeURIComponent(reg)}&date=${date}`)); } catch (err) { toast(err.message, 'error'); } setBusy(false); };
  if (pick) return <FormModal title={`Challan for ${pick.customer_name} · ${pick.code}`} onClose={() => setPick(null)} submitLabel="Add to bill" initial={{ kind: 'challan', incurred_on: date }} fields={chargeFields}
    onSubmit={async (v) => { await post(`/bookings/${pick.id}/charges`, v); toast('Added to the bill'); nav(`/admin/bookings/${pick.id}`); }} />;
  return (
    <Modal title="Add challan / toll" onClose={onClose}>
      <div className="stack">
        <p className="muted small">Type the vehicle number and the date printed on the challan. We find who had the car that day.</p>
        <form className="form-grid" onSubmit={search} style={{ alignItems: 'end' }}>
          <div className="field"><label htmlFor="ch-reg">Vehicle number</label><input id="ch-reg" className="input" value={reg} onChange={(e) => setReg(e.target.value.toUpperCase())} placeholder="TS09AB1234 or last 4 digits" autoFocus /></div>
          <div className="field"><label htmlFor="ch-date">Date of challan</label><input id="ch-date" className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></div>
          <button className="btn primary span2" disabled={busy || reg.trim().length < 3 || !date}><Icon name="search" size={16} />{busy ? 'Searching…' : 'Find who had the car'}</button>
        </form>
        {found && !found.length && <Empty icon="car" title="No vehicle with that number">Check the number and try again.</Empty>}
        {found?.map((v) => (
          <div key={v.id} className="card pad stack tight" style={{ background: 'var(--bg2)' }}>
            <div className="row between"><b>{v.brand} {v.model}</b><span className="mono dim">{v.reg_no}</span></div>
            {!v.bookings.length ? <span className="small warn">Not on rent on {fmtDate(date)} — this challan is the company's own. Add it under Expenses.</span>
              : v.bookings.map((b) => (
                <div key={b.id} className="row between wrap small" style={{ padding: '9px 12px', background: 'var(--card)', borderRadius: 10 }}>
                  <div><b>{b.customer_name}</b> · {b.customer_phone}<div className="tiny dim">{b.code} · {fmtDateTime(b.from_at)} → {b.status === 'active' ? 'still on rent' : fmtDateTime(b.to_at)}</div></div>
                  <button className="btn sm primary" onClick={() => setPick(b)}>Bill this customer</button>
                </div>
              ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function BookingDetail() {
  const { id } = useParams();
  const { can, reloadAlerts } = useAdmin();
  const { data: b, reload, error } = useData(`/bookings/${id}`);
  const [modal, setModal] = useState(null);
  const refresh = () => { setModal(null); reload(); reloadAlerts(); };
  // the handover desk links here with ?do=handover / ?do=return so the step opens straight away
  const [params, setParams] = useSearchParams(); const want = params.get('do');
  useEffect(() => {
    if (!b || !want) return;
    if (can('bookings.edit') && ((want === 'handover' && b.status === 'confirmed') || (want === 'return' && b.status === 'active'))) setModal(want);
    setParams({}, { replace: true });
  }, [b?.id, want]);
  if (error) return <Empty icon="calendar" title="Booking not found" />;
  if (!b) return <Loading />;
  const edit = can('bookings.edit'); const payEdit = can('payments.edit');
  const pickup = b.inspections.find((i) => i.type === 'pickup'); const ret = b.inspections.find((i) => i.type === 'return');
  const confirm = () => act(async () => { await post(`/bookings/${id}/confirm`); refresh(); }, 'Booking confirmed');
  const removeCharge = async (c) => { if (await confirmBox(`Remove this ${inr(c.amount)} charge from the bill?`, { danger: true, yes: 'Remove' })) act(async () => { await del(`/booking-charges/${c.id}`); refresh(); }, 'Charge removed'); };
  const cancel = async () => { if (await confirmBox(b.status === 'active' ? 'This trip has already started. Cancel it and mark the car as back in the yard? Payments already recorded stay on the booking.' : 'Cancel this booking?', { danger: true, yes: 'Cancel booking' })) act(async () => { await post(`/bookings/${id}/cancel`); refresh(); }, 'Booking cancelled'); };
  const restore = () => act(async () => { await post(`/bookings/${id}/restore`); refresh(); }, 'Booking restored');
  const remind = b.balance > 0 ? `Hi ${b.customer_name.split(' ')[0]}, a balance of ${inr(b.status === 'active' ? b.accrued_due || b.balance : b.balance)} is pending for your ${b.brand} ${b.model} rental (${b.code}). Kindly pay at the earliest. — ${b.company.company_name}` : `Hi ${b.customer_name.split(' ')[0]}, this is about your booking ${b.code} (${b.brand} ${b.model}).`;
  return (
    <>
      <Link to="/admin/bookings" className="row muted small" style={{ marginBottom: 12 }}><Icon name="chevL" size={15} />Bookings</Link>
      <PageHead title={<>{b.code} <Badge value={b.status} />{b.overdue && <> <Badge tone="crit">Return overdue</Badge></>}</>} sub={`${b.brand} ${b.model} ${b.variant || ''} · ${b.reg_no} · ${b.customer_name}`}>
        <a className="btn wa" href={waLink(b.customer_phone, remind)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp</a>
        {edit && b.status === 'requested' && <button className="btn primary" onClick={confirm}><Icon name="check" size={16} />Confirm</button>}
        {edit && b.status === 'confirmed' && <button className="btn primary" onClick={() => setModal('handover')}><Icon name="key" size={16} />Hand over vehicle</button>}
        {edit && b.status === 'active' && <button className="btn primary" onClick={() => setModal('return')}><Icon name="car" size={16} />Take return</button>}
        {(payEdit || edit) && ['confirmed', 'active', 'completed'].includes(b.status) && <button className="btn" onClick={() => setModal('pay')}><Icon name="wallet" size={16} />Record payment</button>}
        {edit && ['requested', 'confirmed', 'active'].includes(b.status) && <button className="btn" onClick={() => setModal('terms')}><Icon name="edit" size={16} />{b.status === 'active' ? 'Extend / edit' : 'Edit terms'}</button>}
        {b.agreement ? <button className="btn" onClick={() => setModal('agreement')}><Icon name="file" size={16} />Agreement</button>
          : edit && ['confirmed', 'active'].includes(b.status) && <button className="btn" onClick={() => setModal('sign')}><Icon name="edit" size={16} />Sign agreement</button>}
        {b.status === 'completed' && <button className="btn" onClick={() => setModal('invoice')}><Icon name="printer" size={16} />Invoice</button>}
        {edit && b.status === 'completed' && <button className="btn" onClick={() => setModal(can('*') ? 'correct' : 'fix')}><Icon name="edit" size={16} />Correct bill</button>}
        {edit && b.status === 'cancelled' && <button className="btn" onClick={restore}>Restore booking</button>}
        {edit && ['requested', 'confirmed', 'active'].includes(b.status) && <button className="btn danger" onClick={cancel}>Cancel</button>}
      </PageHead>
      <div className="stack loose">
        <div className="card pad"><BookingStepper status={b.status} /></div>
        {b.status === 'confirmed' && b.customer.kyc_status !== 'verified' && <div className="note row between wrap"><span><Icon name="alert" size={15} /> KYC is <b>{b.customer.kyc_status}</b>. The vehicle cannot be handed over until licence and Aadhaar are verified.</span><Link className="btn sm" to={`/admin/customers/${b.customer_id}`}>Open KYC</Link></div>}
        <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }}>
          <div className="stack loose">
            <div className="card pad stack">
              <h3>Trip</h3>
              <KV items={[['Pickup', fmtDateTime(b.actual_start_at || b.start_at)], [b.open_ended && b.status !== 'completed' ? 'Return (flexible)' : 'Return', fmtDateTime(b.actual_end_at || b.end_at)], ['Days billed', `${b.bill_days}${b.status === 'active' ? ` (day ${b.elapsed_days} now)` : ''}`],
                ['Plan', `${b.tier_name} · ${inr(b.rate_per_day)}/day`], ['List price', `${inr(b.list_rate)}/day`], ['Km allowed', `${num(b.km_per_day * b.bill_days)} km (${b.km_per_day}/day)`], ['Extra km rate', `${inr(b.extra_km_rate)}/km`],
                b.start_km != null && ['Odometer out', num(b.start_km) + ' km'], b.end_km != null && ['Odometer in', `${num(b.end_km)} km (${num(b.end_km - b.start_km)} driven)`], ['Pickup point', b.pickup_location], ['Booked via', cap(b.source)], b.cancelled_reason && ['Cancelled', b.cancelled_reason]]} />
              {b.notes && <p className="muted small">Note: {b.notes}</p>}
            </div>
            {(pickup || ret) && <div className="card pad stack loose">{pickup && <InspectionView ins={pickup} earlier={[]} />}{pickup && ret && <hr />}{ret && <InspectionView ins={ret} earlier={pickup?.damages || []} />}</div>}
            {['active', 'completed'].includes(b.status) && <div className="card pad stack">
              <div className="row between wrap"><div><h3>Challans & tolls</h3><span className="small muted">Traffic fines, tolls and parking from this rental. They are added to the customer's bill, even after the car is back.</span></div>{(edit || payEdit) && <button className="btn sm" onClick={() => setModal('charge')}><Icon name="plus" size={14} />Add</button>}</div>
              <ChargeList charges={b.charges} onRemove={edit || payEdit ? removeCharge : undefined} />
              {b.status === 'completed' && b.balance > 0 && b.charges_amount > 0 && <div className="note row between wrap"><span>{inr(b.balance)} is now pending from {b.customer_name.split(' ')[0]}.</span><a className="btn sm" href={waLink(b.customer_phone, remind)} target="_blank" rel="noreferrer">Ask on WhatsApp</a></div>}
            </div>}
            <div className="card pad stack"><div className="row between"><h3>Payments</h3>{can('*') && b.payments.length > 0 && <button className="btn sm" onClick={() => setModal('correct')}><Icon name="edit" size={14} />Correct</button>}</div><PaymentList payments={b.payments} /></div>
            {b.corrections?.length > 0 && <CorrectionLog rows={b.corrections} />}
          </div>
          <div className="stack loose">
            <div className="card pad stack"><h3>Bill</h3><Bill b={b} />
              {edit && <CreditRow b={b} path="/bookings" onChange={refresh} mayEnd />}
              {b.status === 'active' && b.accrued_due > 0 && <div className="note">Rent due till today: <b>{inr(b.accrued_due)}</b></div>}</div>
            <Link to={`/admin/customers/${b.customer_id}`} className="card pad hover stack tight">
              <div className="row between"><h3>Customer</h3><Badge value={b.customer.kyc_status}>KYC {b.customer.kyc_status}</Badge></div>
              <b>{b.customer.name}</b><span className="muted small">{b.customer.phone}{b.customer.dl_number ? ' · DL ' + b.customer.dl_number : ''}</span>
            </Link>
            <Link to={`/admin/fleet/${b.vehicle_id}`} className="card hover" style={{ overflow: 'hidden' }}>
              <div className="car-stage" style={{ aspectRatio: '16/8' }}><CarArt vehicle={b.vehicle} /></div>
              <div className="stack tight" style={{ padding: 16 }}><b>{b.brand} {b.model} {b.variant}</b><span className="muted small">{b.reg_no} · {b.vehicle.color} · {num(b.vehicle.odometer)} km</span></div>
            </Link>
          </div>
        </div>
      </div>
      {modal === 'handover' && <Handover b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'return' && <Return b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'invoice' && <InvoiceModal b={b} onClose={() => setModal(null)} />}
      {modal === 'agreement' && <AgreementModal b={b} onClose={() => setModal(null)} />}
      {modal === 'sign' && <SignLater b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'charge' && <FormModal title="Add challan / toll" onClose={() => setModal(null)} submitLabel="Add to bill" initial={{ kind: 'challan', incurred_on: today() }}
        fields={chargeFields}
        onSubmit={async (v) => { await post(`/bookings/${id}/charges`, v); refresh(); toast('Added to the bill'); }} />}
      {modal === 'terms' && <Terms b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'correct' && <CorrectBill b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'fix' && <FormModal title="Correct the final bill" onClose={() => setModal(null)} submitLabel="Save bill"
        initial={{ extra_km_charge: b.extra_km_charge, late_charge: b.late_charge, damage_charge: b.damage_charge, fuel_charge: b.fuel_charge, other_charge: b.other_charge, other_charge_note: b.other_charge_note, discount_amount: b.discount_amount }}
        fields={[{ name: 'extra_km_charge', label: 'Extra km charge (₹)', type: 'number', min: 0 }, { name: 'late_charge', label: 'Late charge (₹)', type: 'number', min: 0 }, { name: 'damage_charge', label: 'Damage charge (₹)', type: 'number', min: 0 }, { name: 'fuel_charge', label: 'Fuel charge (₹)', type: 'number', min: 0 },
          { name: 'other_charge', label: 'Other charge (₹)', type: 'number', min: 0 }, { name: 'other_charge_note', label: 'Other charge is for' }, { name: 'discount_amount', label: 'Discount (₹)', type: 'number', min: 0 }]}
        onSubmit={async (v) => { await put(`/bookings/${id}`, v); toast('Bill corrected'); refresh(); }} />}
      {modal === 'pay' && <FormModal title="Record payment" onClose={() => setModal(null)} submitLabel="Save payment"
        initial={{ type: b.deposit_paid < b.deposit_amount && b.status !== 'completed' ? 'deposit' : 'rental', amount: b.status === 'active' ? b.accrued_due || '' : Math.max(0, b.balance) || '', mode: 'upi', paid_at: toLocalInput(new Date()) }}
        fields={[{ name: 'type', label: 'Payment for', type: 'select', required: true, options: [{ value: 'rental', label: 'Rent / charges' }, { value: 'deposit', label: 'Security deposit' }, { value: 'deposit_refund', label: 'Deposit refund (paid out)' }, { value: 'refund', label: 'Refund (paid out)' }] },
          { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, min: 1 }, { name: 'mode', label: 'Mode', type: 'select', options: PAY_MODES, required: true }, { name: 'txn_id', label: 'Transaction ID', placeholder: 'UPI ref / receipt no.' },
          { name: 'paid_at', label: 'Paid at', type: 'datetime-local', required: true }, { name: 'note', label: 'Note' }]}
        onSubmit={async (v) => { await post('/payments', { ...v, booking_id: b.id, paid_at: toISO(v.paid_at) }); toast('Payment recorded'); refresh(); }} />}
    </>
  );
}

function Terms({ b, onClose, onDone }) {
  const { tiers } = useAdmin();
  const active = b.status === 'active';
  const [end, setEnd] = useState(toLocalInput(b.end_at)); const [start, setStart] = useState(toLocalInput(b.start_at));
  const [rate, setRate] = useState(b.rate_per_day); const [deposit, setDeposit] = useState(b.deposit_amount); const [km, setKm] = useState(b.km_per_day); const [flex, setFlex] = useState(!!b.open_ended); const [vid, setVid] = useState(b.vehicle_id);
  const { data: free } = useData(!active && start && end ? `/vehicles/available?start=${toISO(start)}&end=${toISO(end)}&except=${b.id}` : null);
  const vehicle = (free || []).find((v) => v.id === Number(vid)) || b.vehicle;
  const days = rentalDays(b.actual_start_at || toISO(start), toISO(end));
  const tier = pickTier(tiers, days); const suggested = tierRate(vehicle, tier);
  const save = () => act(async () => { await put(`/bookings/${b.id}`, { start_at: toISO(start), end_at: toISO(end), rate_per_day: rate, deposit_amount: deposit, km_per_day: km, open_ended: flex, vehicle_id: vid, tier_name: tier?.name }); onDone(); }, 'Booking updated');
  return (
    <Modal title={active ? 'Extend or edit rental' : 'Edit terms'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save changes</button></>}>
      <div className="stack">
        <div className="form-grid">
          <div className="field"><label>Pickup</label><input className="input" type="datetime-local" value={start} disabled={active} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="field"><label>Return</label><input className="input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        {active && <div className="row wrap" style={{ gap: 6 }}><span className="small muted">Extend by</span>{[['+1 day', 1], ['+1 week', 7], ['+1 month', 30], ['+3 months', 90]].map(([l, n]) => <button key={l} className="chip" style={{ height: 30, fontSize: 12.5 }} onClick={() => setEnd(toLocalInput(new Date(new Date(end).getTime() + n * 86400000)))}>{l}</button>)}</div>}
        <label className="check small"><input type="checkbox" checked={flex} onChange={(e) => setFlex(e.target.checked)} />Return date not fixed (bill for actual days)</label>
        {!active && <div className="field"><label>Vehicle</label><select className="input" value={vid} onChange={(e) => setVid(Number(e.target.value))}>{[b.vehicle, ...(free || []).filter((v) => v.id !== b.vehicle_id)].map((v) => <option key={v.id} value={v.id}>{v.brand} {v.model} · {v.reg_no} · {inr(v.daily_rate)}/day</option>)}</select></div>}
        <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <NumField label="Price per day (₹)" value={rate} onChange={setRate} /><NumField label="Deposit (₹)" value={deposit} onChange={setDeposit} /><NumField label="Km per day" value={km} onChange={setKm} />
        </div>
        <div className="note row between wrap"><span>{days} days → <b>{tier?.name}</b> plan suggests <b>{inr(suggested)}/day</b>. New rent: <b>{inr(days * rate)}</b></span>{Number(rate) !== suggested && <button className="btn sm" onClick={() => setRate(suggested)}>Apply {inr(suggested)}</button>}</div>
      </div>
    </Modal>
  );
}

// FASTag and pending-challan check, done at handover and again when the car comes back.
function TagChallan({ ins, up, b, pickup }) {
  const isReturn = !!pickup || b.status === 'active';
  const before = pickup?.fastag_balance;
  const setBalance = (v) => { const patch = { fastag_balance: v }; if (isReturn && before != null && v !== '') patch.fastag_used = Math.max(0, before - Number(v)); up(patch); };
  const copy = () => navigator.clipboard?.writeText(b.reg_no).then(() => toast('Vehicle number copied'), () => {});
  return (
    <div className="stack">
      <div className="checkcard">
        <div className="row between wrap"><h4><Icon name="tag" size={16} style={{ color: 'var(--gold)' }} /> FASTag</h4><span className="tiny dim">{b.vehicle?.fastag_id ? 'Tag ID ' + b.vehicle.fastag_id : 'No tag ID saved for this car'}</span></div>
        <div className="seg2" role="group" aria-label="FASTag condition">
          <button type="button" className={ins.fastag_ok === true ? 'on' : ''} onClick={() => up({ fastag_ok: true })}>On windscreen, working</button>
          <button type="button" className={ins.fastag_ok === false ? 'on bad' : ''} onClick={() => up({ fastag_ok: false })}>Missing / damaged</button>
        </div>
        <div className="form-grid">
          <NumField label={isReturn ? 'FASTag balance now (₹)' : 'FASTag balance at handover (₹)'} value={ins.fastag_balance} onChange={setBalance} hint={isReturn && before != null ? `Was ${inr(before)} at handover` : 'From the FASTag app or bank SMS'} />
          {isReturn && <NumField label="Tolls used by customer (₹)" value={ins.fastag_used} onChange={(v) => up({ fastag_used: v })} hint="Added to the final bill. Change it if the tag was recharged during the trip." />}
        </div>
        <div style={{ maxWidth: 150 }}><PhotoInput label="Balance screenshot" value={ins.photos['FASTag balance']} onChange={(id) => up((c) => ({ photos: { ...c.photos, 'FASTag balance': id } }))} /></div>
      </div>
      <div className="checkcard">
        <div className="row between wrap"><h4><Icon name="alert" size={16} style={{ color: 'var(--gold)' }} /> Traffic challans</h4><button type="button" className="btn sm" onClick={copy}>Copy {b.reg_no}</button></div>
        <p className="small muted">Search this vehicle number on the e-challan site and note what is pending {isReturn ? 'now. Anything new since handover belongs to this customer.' : 'before the customer takes the car, so old challans are not mixed with theirs.'}</p>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn sm" href="https://echallan.tspolice.gov.in/publicview/" target="_blank" rel="noreferrer">Telangana e-challan</a>
          <a className="btn sm" href="https://echallan.parivahan.gov.in/index/accused-challan" target="_blank" rel="noreferrer">Parivahan e-challan</a>
        </div>
        <div className="form-grid">
          <NumField label={isReturn ? 'New challans in this trip' : 'Pending challans now'} value={ins.challan_count} onChange={(v) => up({ challan_count: v })} hint="0 if none" />
          <NumField label={isReturn ? 'New challan amount (₹)' : 'Pending amount (₹)'} value={ins.challan_amount} onChange={(v) => up({ challan_amount: v })} hint={isReturn ? 'Added to the final bill' : 'For our record only, not billed to this customer'} />
        </div>
        {isReturn && pickup?.challan_count > 0 && <p className="tiny dim">At handover: {pickup.challan_count} pending, {inr(pickup.challan_amount)}. Do not count those again.</p>}
        <input className="input" value={ins.challan_note} onChange={(e) => up({ challan_note: e.target.value })} placeholder="Challan numbers / remarks (optional)" aria-label="Challan numbers or remarks" />
        <div style={{ maxWidth: 150 }}><PhotoInput label="Challan page screenshot" value={ins.photos['Challan check']} onChange={(id) => up((c) => ({ photos: { ...c.photos, 'Challan check': id } }))} /></div>
        <label className="check small"><input type="checkbox" checked={!!ins.challan_checked} onChange={(e) => up({ challan_checked: e.target.checked })} />I checked the pending challans for {b.reg_no} just now</label>
      </div>
    </div>
  );
}
const tagChallanOk = (ins) => ins.challan_checked && ins.fastag_ok !== null;

function InspectionFields({ ins, set, existing, minKm, b, pickup }) {
  // Uploads finish later, so always change the newest form, not the one that was on screen when the upload began.
  const up = (patch) => set((cur) => ({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) }));
  return (
    <div className="stack loose">
      <div className="stack tight"><h4>Photos <span className="dim" style={{ fontWeight: 400 }}>· walk around the car</span></h4>
        <div className="photo-grid">{ANGLES.map((a) => <PhotoInput key={a} label={a} capture value={ins.photos[a]} onChange={(id) => up((c) => ({ photos: { ...c.photos, [a]: id } }))} />)}</div></div>
      <div className="stack tight"><h4>Damage videos <span className="dim" style={{ fontWeight: 400 }}>· optional, up to {VIDEOS.length} videos of {MAX_VIDEO_SECONDS} seconds</span></h4>
        <div className="photo-grid">{VIDEOS.map((l) => <VideoInput key={l} label={l} value={ins.videos[l]} onChange={(id) => up((c) => ({ videos: { ...c.videos, [l]: id } }))} />)}</div></div>
      <div className="form-grid">
        <NumField label="Odometer reading (km) *" value={ins.odometer} onChange={(v) => up({ odometer: v })} hint={minKm ? `Pickup reading was ${num(minKm)} km` : undefined} />
        <div className="field"><label>Fuel level: {ins.fuel_level}%</label><input type="range" min="0" max="100" step="5" value={ins.fuel_level} onChange={(e) => up({ fuel_level: Number(e.target.value) })} style={{ accentColor: 'var(--gold)', height: 44 }} /></div>
      </div>
      <div className="stack tight"><h4>Checklist</h4>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 8 }}>{CHECKS.map((c) => <label key={c} className="check small"><input type="checkbox" checked={ins.checklist[c] !== false} onChange={(e) => up({ checklist: { ...ins.checklist, [c]: e.target.checked } })} />{c}</label>)}</div></div>
      {b && <TagChallan ins={ins} up={up} b={b} pickup={pickup} />}
      <div className="stack tight"><h4>Scratches & dents</h4><DamageMap existing={existing} value={ins.damages} onChange={(d) => up({ damages: d })} /></div>
      <textarea className="input" rows={2} placeholder="Remarks (optional)" value={ins.notes} onChange={(e) => up({ notes: e.target.value })} aria-label="Remarks" />
    </div>
  );
}
const blankInspection = (odometer = '') => ({ odometer, fuel_level: 75, checklist: Object.fromEntries(CHECKS.map((c) => [c, true])), notes: '', photos: {}, videos: {}, damages: [], fastag_ok: null, fastag_balance: '', fastag_used: '', challan_checked: false, challan_count: '', challan_amount: '', challan_note: '' });
const inspectionBody = (ins) => ({ ...ins, photos: Object.entries(ins.photos).map(([angle, file_id]) => ({ angle, file_id })), videos: Object.entries(ins.videos).filter(([, id]) => id > 0).map(([label, file_id]) => ({ label, file_id })) });
// The form cannot be finished while a video is still uploading or did not go through.
const videoWait = (ins) => { const v = Object.values(ins.videos); return v.includes('busy') ? 'Video uploading, please wait' : v.includes('failed') ? 'A video did not upload: retry or remove it' : ''; };

// Signing for a booking that was handed over without an agreement (or before this feature existed).
function SignLater({ b, onClose, onDone }) {
  const [ag, setAg] = useState({ signature: null, name: b.customer.name });
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); await act(async () => { await post(`/bookings/${b.id}/agreement`, ag); onDone(); }, 'Agreement signed'); setBusy(false); };
  return (
    <Modal title={`Rental agreement · ${b.code}`} size="lg" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !ag.signature} onClick={save}><Icon name="check" size={16} />Save signed agreement</button></>}>
      <AgreementSign b={b} terms={b.agreement_terms} value={ag} onChange={setAg} />
    </Modal>
  );
}

function Handover({ b, onClose, onDone }) {
  const [ag, setAg] = useState({ signature: null, name: b.customer.name });
  const [ins, setIns] = useState(() => blankInspection(b.vehicle.odometer));
  const [deposit, setDeposit] = useState({ amount: Math.max(0, b.deposit_amount - b.deposit_paid), mode: 'upi' });
  const [advance, setAdvance] = useState({ amount: '', mode: 'upi' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    let ok = false;
    await act(async () => { ok = await kmLooksRight(b.id, Number(ins.odometer), 0); });
    if (ok) await act(async () => { await post(`/bookings/${b.id}/handover`, { ...inspectionBody(ins), at: new Date().toISOString(), deposit, advance, agreement: ag }); onDone(); }, 'Vehicle handed over');
    setBusy(false);
  };
  return (
    <Modal title={`Hand over ${b.brand} ${b.model} · ${b.reg_no}`} size="lg" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button>{videoWait(ins) ? <span className="small warn">{videoWait(ins)}</span> : !tagChallanOk(ins) ? <span className="small warn">FASTag & challan check needed</span> : !ag.signature && <span className="small warn">Customer signature needed</span>}<button className="btn primary" disabled={busy || !ins.odometer || !ag.signature || !tagChallanOk(ins) || !!videoWait(ins)} onClick={submit}><Icon name="key" size={16} />Complete handover</button></>}>
      <div className="stack loose">
        <div className={b.customer.kyc_status === 'verified' ? 'note' : 'error'}>{b.customer.kyc_status === 'verified' ? <>KYC verified for <b>{b.customer.name}</b> · DL {b.customer.dl_number || '—'}. Check the original licence before giving the keys.</> : <>KYC is not verified for {b.customer.name}. <Link to={`/admin/customers/${b.customer_id}`} className="gold">Verify it first</Link>.</>}</div>
        <InspectionFields ins={ins} set={setIns} existing={b.open_damages} b={b} />
        <div className="stack tight"><h4>Collect now</h4>
          <PayFields label="Security deposit (₹)" value={deposit} onChange={setDeposit} hint={`Agreed deposit ${inr(b.deposit_amount)}`} />
          <PayFields label="Advance rent (₹)" value={advance} onChange={setAdvance} hint={`Total rent ${inr(b.rental_amount)}`} /></div>
        <AgreementSign b={b} terms={b.agreement_terms} value={ag} onChange={setAg} />
      </div>
    </Modal>
  );
}

function Return({ b, onClose, onDone }) {
  const { tiers } = useAdmin();
  const [step, setStep] = useState(1);
  const [ins, setIns] = useState(() => blankInspection(''));
  const [at] = useState(() => new Date().toISOString());
  const [s, setS] = useState(null);
  const [bill, setBill] = useState({ fuel_charge: '', late_charge: '', other_charge: '', other_charge_note: '', discount_amount: '' });
  const [settle, setSettle] = useState({ adjust: true, refund: true, collect: { mode: 'upi' }, refundPay: { mode: 'upi' } });
  const [busy, setBusy] = useState(false);
  const n = (v) => Number(v) || 0;
  const toBill = () => act(async () => {
    if (n(ins.odometer) < b.start_km) throw new Error(`Odometer cannot be less than the pickup reading (${num(b.start_km)} km)`);
    const r = await api(`/bookings/${b.id}/settlement?return_at=${at}&end_km=${ins.odometer}`);
    if (!(await kmLooksRight(b.id, 0, n(ins.odometer)))) return;
    setS(r);
    setBill((x) => ({ ...x, days: r.days, rate_per_day: r.agreed_rate, extra_km_charge: r.extra_km_charge, damage_charge: ins.damages.reduce((t, d) => t + n(d.cost), 0) }));
    setStep(2);
  });
  const rental = n(bill.days) * n(bill.rate_per_day);
  const pickupIns = b.inspections?.find((i) => i.type === 'pickup');
  const tripCharges = n(ins.fastag_used) + n(ins.challan_amount); // FASTag tolls and challans found in the return check
  const gross = rental + n(bill.extra_km_charge) + n(bill.damage_charge) + n(bill.fuel_charge) + n(bill.late_charge) + n(bill.other_charge) + n(b.charges_amount) + tripCharges - n(bill.discount_amount);
  const credit = Math.min(n(b.credit_used), Math.max(0, gross - b.paid_amount)); // credit that is not needed goes back to the customer
  const total = gross - credit;
  const balance = total - b.paid_amount;
  const adjust = settle.adjust ? Math.min(Math.max(balance, 0), b.deposit_held) : 0;
  const toCollect = Math.max(0, balance - adjust); const refund = b.deposit_held - adjust;
  const submit = async () => {
    setBusy(true);
    await act(async () => {
      await post(`/bookings/${b.id}/return`, { ...inspectionBody(ins), at, ...bill, tier_name: pickTier(tiers, n(bill.days))?.name,
        settlement: { adjust_deposit: settle.adjust, collect: { ...settle.collect, amount: settle.collect.amount ?? toCollect }, refund_deposit: settle.refund, refund: settle.refundPay } });
      onDone();
    }, 'Return completed');
    setBusy(false);
  };
  const B = (k, label, extra) => <NumField label={label} value={bill[k]} onChange={(v) => setBill({ ...bill, [k]: v })} {...extra} />;
  return (
    <Modal title={`Return ${b.brand} ${b.model} · ${b.reg_no}`} size="lg" onClose={onClose}
      footer={step === 1 ? <><button className="btn ghost" onClick={onClose}>Cancel</button>{videoWait(ins) ? <span className="small warn">{videoWait(ins)}</span> : !tagChallanOk(ins) && <span className="small warn">FASTag & challan check needed</span>}<button className="btn primary" disabled={!ins.odometer || !tagChallanOk(ins) || !!videoWait(ins)} onClick={toBill}>Next: final bill <Icon name="arrow" size={16} /></button></>
        : <><button className="btn ghost" onClick={() => setStep(1)}><Icon name="chevL" size={16} />Back to inspection</button><button className="btn primary" disabled={busy} onClick={submit}><Icon name="check" size={16} />Close booking</button></>}>
      <div className="stepper" style={{ marginBottom: 20 }}><div className={'st ' + (step > 1 ? 'done' : 'now')}><div className="bar" /><span>1 · Inspect the car</span></div><div className={'st ' + (step === 2 ? 'now' : '')}><div className="bar" /><span>2 · Final bill & settlement</span></div></div>
      {step === 1 ? <InspectionFields ins={ins} set={setIns} existing={b.open_damages} minKm={b.start_km} b={b} pickup={pickupIns || {}} /> : (
        <div className="grid g2 cols-side" style={{ gap: 24 }}>
          <div className="stack">
            <div className="note">Kept for <b>{s.days} days</b> (planned {s.planned_days}). Drove <b>{num(s.km_driven)} km</b> of {num(s.km_allowed)} allowed{s.extra_km > 0 ? <> — <b>{num(s.extra_km)} km extra</b></> : ''}.
              {s.tier_rate !== n(bill.rate_per_day) && <div className="row between wrap" style={{ marginTop: 8 }}><span>{s.tier_name} plan for {s.days} days is {inr(s.tier_rate)}/day (agreed {inr(s.agreed_rate)}).</span><button className="btn sm" onClick={() => setBill({ ...bill, rate_per_day: s.tier_rate })}>Use {inr(s.tier_rate)}</button></div>}</div>
            <div className="form-grid">{B('days', 'Days to bill')}{B('rate_per_day', 'Price per day (₹)')}{B('extra_km_charge', 'Extra km charge (₹)', { hint: `${num(s.extra_km)} km × ${inr(b.extra_km_rate)}` })}{B('damage_charge', 'Damage charge (₹)', { hint: `${ins.damages.length} new mark${ins.damages.length === 1 ? '' : 's'}` })}
              {B('fuel_charge', 'Fuel charge (₹)')}{B('late_charge', 'Late fee (₹)')}{B('other_charge', 'Other charge (₹)')}<div className="field"><label>Other charge for</label><input className="input" value={bill.other_charge_note} onChange={(e) => setBill({ ...bill, other_charge_note: e.target.value })} placeholder="e.g. toll, challan, cleaning" /></div>{B('discount_amount', 'Discount (₹)')}</div>
          </div>
          <div className="stack">
            <div className="card pad" style={{ background: 'var(--bg2)' }}>
              <div className="line-item"><span className="muted">Rent ({n(bill.days)} × {inr(bill.rate_per_day)})</span><b className="num">{inr(rental)}</b></div>
              <div className="line-item"><span className="muted">Other charges</span><b className="num">{inr(gross - rental + n(bill.discount_amount) - n(b.charges_amount) - tripCharges)}</b></div>
              {n(ins.fastag_used) > 0 && <div className="line-item"><span className="muted">FASTag tolls used</span><b className="num">{inr(ins.fastag_used)}</b></div>}
              {n(ins.challan_amount) > 0 && <div className="line-item"><span className="muted">Challans in this trip ({n(ins.challan_count) || 1})</span><b className="num">{inr(ins.challan_amount)}</b></div>}
              {b.charges_amount > 0 && <div className="line-item"><span className="muted">Challans & tolls ({b.charges.length})</span><b className="num">{inr(b.charges_amount)}</b></div>}
              {n(bill.discount_amount) > 0 && <div className="line-item good"><span>Discount</span><b className="num">− {inr(bill.discount_amount)}</b></div>}
              {credit > 0 && <div className="line-item good"><span>Referral credit</span><b className="num">− {inr(credit)}</b></div>}
              <div className="line-item total"><span>Total</span><span className="num">{inr(total)}</span></div>
              <div className="line-item"><span className="muted">Already paid</span><b className="num good">{inr(b.paid_amount)}</b></div>
              <div className="line-item"><span className="muted">{balance >= 0 ? 'Balance' : 'Excess paid'}</span><b className={'num ' + (balance > 0 ? 'warn' : '')}>{inr(Math.abs(balance))}</b></div>
              <div className="line-item"><span className="muted">Deposit we hold</span><b className="num">{inr(b.deposit_held)}</b></div>
            </div>
            {balance > 0 && b.deposit_held > 0 && <label className="check small"><input type="checkbox" checked={settle.adjust} onChange={(e) => setSettle({ ...settle, adjust: e.target.checked, collect: { ...settle.collect, amount: undefined } })} />Take {inr(Math.min(balance, b.deposit_held))} from the deposit</label>}
            {toCollect > 0 && <PayFields label="Collect now (₹)" value={{ ...settle.collect, amount: settle.collect.amount ?? toCollect }} onChange={(v) => setSettle({ ...settle, collect: v })} hint={`To collect: ${inr(toCollect)}`} />}
            {refund > 0 && (<><label className="check small"><input type="checkbox" checked={settle.refund} onChange={(e) => setSettle({ ...settle, refund: e.target.checked })} />Refund deposit {inr(refund)} now</label>
              {settle.refund && <div className="form-grid"><div className="field"><label>Refund mode</label><select className="input" value={settle.refundPay.mode} onChange={(e) => setSettle({ ...settle, refundPay: { ...settle.refundPay, mode: e.target.value } })}>{PAY_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></div>
                <div className="field"><label>Transaction ID</label><input className="input" value={settle.refundPay.txn_id || ''} onChange={(e) => setSettle({ ...settle, refundPay: { ...settle.refundPay, txn_id: e.target.value } })} /></div></div>}</>)}
            <p className="tiny dim">Returned {fmtDate(at)}. Closing the booking frees the car for the next customer.</p>
          </div>
        </div>
      )}
    </Modal>
  );
}
