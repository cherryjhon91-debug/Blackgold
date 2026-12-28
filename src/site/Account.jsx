import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSite } from './Site.jsx';
import Icon from '../components/icons.jsx';
import CarArt from '../components/CarArt.jsx';
import { Badge, Loading, Modal, Tabs, Form, PhotoInput, toast, act, confirmBox } from '../components/ui.jsx';
import { BookingStepper, Bill, PaymentList, InspectionView, InvoiceModal, NoBookings, ChargeList } from '../components/BookingParts.jsx';
import CreditRow from '../components/CreditRow.jsx';
import Refer from './Refer.jsx';
import { AgreementModal } from '../components/Agreement.jsx';
import HappyDays from '../components/HappyDays.jsx';
import { api, post, put, useData } from '../lib/api.js';
import { inr, fmtDateTime, num } from '../lib/format.js';

const KYC_DOCS = [['dl_front', 'Licence — front'], ['dl_back', 'Licence — back'], ['aadhaar_front', 'Aadhaar — front'], ['aadhaar_back', 'Aadhaar — back'], ['selfie', 'Your photo']];
const KYC_TEXT = {
  pending: ['Complete your KYC', 'Upload your driving licence and Aadhaar once. It takes two minutes and is needed before your first pickup.', 'warn'],
  submitted: ['KYC under review', 'We have your documents and are verifying them. You can already request bookings.', 'info'],
  verified: ['KYC verified', 'You are all set to drive.', 'good'],
  rejected: ['KYC needs attention', 'Please correct the details below and submit again.', 'crit'],
};

// DigiLocker sends the customer back here with ?code=…&state=…. It is taken out of the address at once and kept for a
// moment, so it survives signing in (the phone app opens DigiLocker in the browser, where the customer may be signed out).
const DL_KEY = 'bg_digilocker';
function catchDigilocker() {
  const p = new URLSearchParams(location.search);
  if (p.get('state') && (p.get('code') || p.get('error'))) {
    sessionStorage.setItem(DL_KEY, JSON.stringify({ code: p.get('code'), state: p.get('state') }));
    history.replaceState(history.state, '', location.pathname);
  }
  return !!sessionStorage.getItem(DL_KEY);
}

export default function Account() {
  const { me, ready, refreshMe, signOut } = useSite();
  const nav = useNavigate();
  const [reading, setReading] = useState(catchDigilocker);
  const [tab, setTab] = useState(reading ? 'kyc' : new URLSearchParams(location.search).get('tab') === 'refer' ? 'refer' : 'bookings');
  useEffect(() => {
    const kept = me && sessionStorage.getItem(DL_KEY); if (!kept) return;
    sessionStorage.removeItem(DL_KEY); const back = JSON.parse(kept);
    (async () => {
      try {
        if (!back.code) throw new Error('DigiLocker was cancelled. You can try again or upload photos instead.');
        const r = await post('/me/digilocker/finish', back);
        toast(r.submitted ? 'Details received from DigiLocker and sent for verification' : `Details received. DigiLocker did not share your ${r.licence ? 'Aadhaar' : 'driving licence'}: please add it below.`);
      } catch (e) { toast(e.message, 'error'); }
      await refreshMe(); setReading(false);
    })();
  }, [me]);
  useEffect(() => { if (ready && !me) nav('/login', { replace: true }); }, [ready, me]);
  if (!me) return <Loading />;
  const [title, text, tone] = KYC_TEXT[me.kyc_status] || KYC_TEXT.pending;
  return (
    <section className="section" style={{ paddingTop: 40 }}>
      <div className="container stack loose" style={{ maxWidth: 980 }}>
        <div className="row between wrap">
          <div><div className="mono">My account</div><h1 style={{ marginTop: 6 }}>Hi, {me.name.split(' ')[0]}</h1></div>
          <button className="btn ghost" onClick={() => { signOut(); nav('/'); }}><Icon name="logout" size={16} />Sign out</button>
        </div>
        {me.kyc_status !== 'verified' && (
          <div className="card pad row between wrap" style={{ borderColor: 'rgba(217,178,58,.4)' }}>
            <div className="row top"><span className="step-n"><Icon name="id" size={20} /></span><div><h3>{title}</h3><p className="muted small">{me.kyc_note || text}</p></div></div>
            {tab !== 'kyc' && me.kyc_status !== 'submitted' && <button className="btn primary" onClick={() => setTab('kyc')}>Upload documents</button>}
          </div>
        )}
        <Tabs tabs={[['bookings', 'My bookings'], ['kyc', <span key="k">KYC <Badge value={me.kyc_status} tone={tone} /></span>], ...(me.referral?.show ? [['refer', <span key="r">Refer & earn{me.referral.balance > 0 ? <> <Badge tone="good">{inr(me.referral.balance)}</Badge></> : null}</span>]] : []), ['profile', 'Profile']]} value={tab} onChange={setTab} />
        {tab === 'bookings' && <Bookings />}
        {tab === 'refer' && <Refer onChange={refreshMe} />}
        {tab === 'kyc' && <div className="stack loose">
          <DigiLocker me={me} reading={reading} refresh={refreshMe} />
          <Kyc key={me.digilocker?.link?.linked_at || 'manual'} me={me} onSaved={refreshMe} />
          <HappyDays days={me.happy_days} addUrl="/me/happy-days" removeUrl={(d) => `/me/happy-days/${d.id}`} onChange={refreshMe}>
            <p className="small muted">Add your birthday, anniversary or any special date, as many as you like. We will send you greetings and special discounts on WhatsApp for these days. Remove a date any time to stop.</p>
          </HappyDays>
        </div>}
        {tab === 'profile' && (
          <div className="card pad">
            <Form initial={me} submitLabel="Save profile" onSubmit={async (v) => { await put('/me', v); await refreshMe(); toast('Profile saved'); }}
              fields={[{ name: 'name', label: 'Full name', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'dob', label: 'Date of birth', type: 'date' }, { name: 'city', label: 'City' },
                { name: 'address', label: 'Address', full: true }, { name: 'emergency_name', label: 'Emergency contact name' }, { name: 'emergency_phone', label: 'Emergency contact number', type: 'tel' }]} />
          </div>
        )}
      </div>
    </section>
  );
}

function Bookings() {
  const { refreshMe } = useSite();
  const { data, reload } = useData('/me/bookings');
  const [open, setOpen] = useState(null);
  if (!data) return <Loading />;
  if (!data.length) return <div className="card"><NoBookings><Link className="gold" to="/fleet">Browse the fleet</Link> and request your first car.</NoBookings></div>;
  return (
    <div className="stack">
      {data.map((b) => (
        <button key={b.id} className="card hover" style={{ textAlign: 'left', color: 'inherit', font: 'inherit', padding: 0, overflow: 'hidden' }} onClick={() => setOpen(b.id)}>
          <div className="grid cols-side" style={{ gridTemplateColumns: '190px 1fr', gap: 0 }}>
            <div className="car-stage" style={{ aspectRatio: 'auto', minHeight: 120 }}><CarArt vehicle={b} /></div>
            <div className="stack" style={{ padding: 18 }}>
              <div className="row between wrap"><div><div className="mono dim">{b.code} · {b.brand}</div><h3 style={{ marginTop: 2 }}>{b.model} {b.variant}</h3></div><div className="right"><div className="price" style={{ fontSize: 20 }}>{inr(b.total_amount)}</div><div className="tiny dim">{b.bill_days} day{b.bill_days > 1 ? 's' : ''} · {b.tier_name}</div></div></div>
              <div className="small muted row wrap"><Icon name="calendar" size={14} />{fmtDateTime(b.start_at)} → {fmtDateTime(b.actual_end_at || b.end_at)}{b.open_ended && b.status !== 'completed' ? ' (flexible)' : ''}</div>
              <BookingStepper status={b.status} />
            </div>
          </div>
        </button>
      ))}
      {open && <BookingModal id={open} onClose={() => { setOpen(null); reload(); refreshMe(); }} />}
    </div>
  );
}

const loadCheckout = () => new Promise((ok, fail) => {
  if (window.Razorpay) return ok();
  const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => fail(new Error('Could not open the payment screen. Check your internet connection.'));
  document.head.appendChild(s);
});

// Pay deposit or rent from the phone. Uses Razorpay Checkout; in demo mode a practice screen stands in for it.
function PayOnline({ b, onPaid }) {
  const { company } = useSite();
  const depositDue = ['confirmed', 'active'].includes(b.status) ? Math.max(0, b.deposit_amount - b.deposit_paid) : 0;
  const rentDue = Math.max(0, b.balance);
  const [ask, setAsk] = useState(null); // { purpose, max }
  const [amount, setAmount] = useState('');
  const [demo, setDemo] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!['confirmed', 'active', 'completed'].includes(b.status) || (!depositDue && !rentDue)) return null;
  const start = (purpose, max) => { setAsk({ purpose, max }); setAmount(String(max)); };
  const finish = async (body) => { await post('/me/pay/verify', body); toast('Payment received. Thank you!'); setAsk(null); setDemo(null); onPaid(); };
  const pay = async () => {
    setBusy(true);
    try {
      const o = await post(`/me/bookings/${b.id}/pay/order`, { purpose: ask.purpose, amount: Number(amount) });
      if (o.demo) setDemo(o);
      else {
        await loadCheckout();
        new window.Razorpay({ key: o.key_id, order_id: o.order_id, amount: o.amount * 100, currency: 'INR', name: company.company_name || 'Black Gold Rent A Car', description: o.description,
          prefill: { name: o.name, contact: o.phone, email: o.email || undefined }, theme: { color: '#d9b23a' },
          handler: (r) => finish({ order_id: r.razorpay_order_id, payment_id: r.razorpay_payment_id, signature: r.razorpay_signature }).catch((e) => toast(e.message, 'error')) }).open();
        setAsk(null);
      }
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="card pad stack" style={{ borderColor: 'rgba(217,178,58,.35)' }}>
      <div className="row between top"><div><h4>Pay online</h4><span className="small muted">UPI, cards, net banking and wallets — secured by Razorpay.</span></div><Icon name="shield" style={{ color: 'var(--gold)' }} /></div>
      <div className="row wrap">
        {depositDue > 0 && <button className="btn primary" onClick={() => start('deposit', depositDue)}>Pay deposit · {inr(depositDue)}</button>}
        {rentDue > 0 && <button className={'btn' + (depositDue ? '' : ' primary')} onClick={() => start('rental', rentDue)}>Pay rent · {inr(rentDue)}</button>}
      </div>
      {ask && !demo && (
        <Modal title={ask.purpose === 'deposit' ? 'Pay security deposit' : 'Pay rent'} size="sm" onClose={() => setAsk(null)} footer={<><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn primary" disabled={busy || !(Number(amount) >= 1) || Number(amount) > ask.max} onClick={pay}>{busy ? 'Opening…' : `Pay ${inr(amount)}`}</button></>}>
          <div className="field"><label htmlFor="pay-amt">Amount (₹)</label><input id="pay-amt" className="input" type="number" inputMode="numeric" min={1} max={ask.max} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <span className="tiny dim">Pending: {inr(ask.max)}. You can pay it in parts.</span></div>
        </Modal>
      )}
      {demo && (
        <Modal title="Practice payment" size="sm" onClose={() => { setDemo(null); setAsk(null); }} footer={<><button className="btn" onClick={() => { setDemo(null); setAsk(null); }}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await finish({ order_id: demo.order_id }); } catch (e) { toast(e.message, 'error'); } setBusy(false); }}>Mark {inr(demo.amount)} as paid</button></>}>
          <div className="stack"><div className="note">Demo mode — online payments are not switched on yet, so no money moves. This only shows how the payment will be recorded.</div>
            <div className="line-item"><span className="muted">{demo.description}</span><b className="num">{inr(demo.amount)}</b></div></div>
        </Modal>
      )}
    </div>
  );
}

function BookingModal({ id, onClose }) {
  const { data: b, reload } = useData(`/me/bookings/${id}`);
  const [invoice, setInvoice] = useState(false);
  const [agreement, setAgreement] = useState(false);
  if (invoice && b) return <InvoiceModal b={b} onClose={() => setInvoice(false)} />;
  if (agreement && b) return <AgreementModal b={b} onClose={() => setAgreement(false)} />;
  const cancel = async () => {
    if (!(await confirmBox('Cancel this booking?', { danger: true, yes: 'Cancel booking' }))) return;
    if (await act(() => post(`/me/bookings/${id}/cancel`), 'Booking cancelled')) onClose();
  };
  const pickup = b?.inspections?.find((i) => i.type === 'pickup'); const ret = b?.inspections?.find((i) => i.type === 'return');
  return (
    <Modal title={b ? `${b.brand} ${b.model} · ${b.code}` : 'Booking'} size="lg" onClose={onClose}
      footer={b && <>{['requested', 'confirmed'].includes(b.status) && <button className="btn danger" onClick={cancel}>Cancel booking</button>}{b.agreement && <button className="btn" onClick={() => setAgreement(true)}><Icon name="file" size={16} />Agreement</button>}{b.status === 'completed' && <button className="btn" onClick={() => setInvoice(true)}><Icon name="receipt" size={16} />Invoice</button>}<button className="btn primary" onClick={onClose}>Done</button></>}>
      {!b ? <Loading /> : (
        <div className="stack loose">
          <BookingStepper status={b.status} />
          {b.status === 'requested' && <div className="note">We received your request. Our team will call you on {b.customer_phone} to confirm.</div>}
          {b.status === 'confirmed' && <div className="note">Confirmed. Come to {b.pickup_location || 'our hub'} at {fmtDateTime(b.start_at)} with your original driving licence. Deposit of {inr(b.deposit_amount)} can be paid online below or at pickup.</div>}
          <div className="grid g2">
            <div className="stack"><h4>Trip</h4>
              <div className="small stack tight muted">
                <span className="row"><Icon name="calendar" size={15} />Pickup: <b style={{ color: 'var(--text)' }}>{fmtDateTime(b.actual_start_at || b.start_at)}</b></span>
                <span className="row"><Icon name="calendar" size={15} />Return: <b style={{ color: 'var(--text)' }}>{fmtDateTime(b.actual_end_at || b.end_at)}{b.open_ended && !b.actual_end_at ? ' (flexible)' : ''}</b></span>
                <span className="row"><Icon name="pin" size={15} />{b.pickup_location}</span>
                <span className="row"><Icon name="gauge" size={15} />{b.km_per_day} km/day included · extra {inr(b.extra_km_rate)}/km{b.end_km ? ` · driven ${num(b.end_km - b.start_km)} km` : ''}</span>
                {b.reg_no && b.status !== 'requested' && <span className="row"><Icon name="car" size={15} />{b.reg_no}</span>}
              </div>
            </div>
            <div><h4 style={{ marginBottom: 6 }}>Bill</h4><Bill b={b} /><CreditRow b={b} path="/me/bookings" onChange={reload} /></div>
          </div>
          {b.charges?.length > 0 && <div><h4 style={{ marginBottom: 10 }}>Challans & tolls during your rental</h4><ChargeList charges={b.charges} /></div>}
          <PayOnline b={b} onPaid={reload} />
          <div><h4 style={{ marginBottom: 10 }}>Payments</h4><PaymentList payments={b.payments} /></div>
          {pickup && <InspectionView ins={pickup} />}
          {ret && <InspectionView ins={ret} earlier={pickup?.damages || []} />}
        </div>
      )}
    </Modal>
  );
}

function DigiLocker({ me, reading, refresh }) {
  const [busy, setBusy] = useState(false);
  const [away, setAway] = useState(false); // phone app: DigiLocker is open in the browser, look for the result on return
  useEffect(() => {
    if (!away) return undefined;
    const back = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back);
  }, [away]);
  const { enabled, link } = me.digilocker || {};
  if (me.kyc_status === 'verified' && !link) return null;
  const start = async () => {
    setBusy(true);
    try { const r = await post('/me/digilocker/start'); if (window.Capacitor) { setAway(true); setBusy(false); } window.location.assign(r.url); } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  return (
    <div className="card pad row between wrap digi">
      <div className="row top grow"><span className="step-n"><Icon name={link ? 'check' : 'shield'} size={20} /></span>
        <div><h3>{link ? 'Added from DigiLocker' : 'Add details from DigiLocker'}</h3>
          <p className="muted small">{reading ? 'Reading your documents from DigiLocker…'
            : link ? [link.dl_number && `Driving licence ${link.dl_number}`, link.aadhaar_last4 && `Aadhaar ending ${link.aadhaar_last4}`].filter(Boolean).join(' · ')
              : enabled ? 'Sign in to DigiLocker and share your driving licence and Aadhaar. No typing and no photos needed.'
                : 'Available soon. For now, please fill in the details and upload photos below.'}</p>
          {away && <p className="small gold">Finish in the browser, then come back to this app.</p>}</div></div>
      {me.kyc_status !== 'verified' && <button className={'btn' + (link ? '' : ' primary')} disabled={!enabled || busy || reading} onClick={start}>{busy ? 'Opening…' : link ? 'Get again' : enabled ? 'Continue with DigiLocker' : 'Available soon'}</button>}
    </div>
  );
}

function Kyc({ me, onSaved }) {
  const [docs, setDocs] = useState(() => Object.fromEntries((me.docs || []).map((d) => [d.kind, d.file_id])));
  const locked = me.kyc_status === 'verified';
  // Details that came from DigiLocker are official and cannot be typed over, and need no photo.
  const link = me.digilocker?.link; const dlDone = !!link?.dl_number && link.dl_number === me.dl_number; const idDone = !!link?.aadhaar_last4 && /^X/.test(me.aadhaar_number || '');
  return (
    <div className="card pad stack">
      {locked && <div className="note">Your KYC is verified. Contact us if any detail needs to change.</div>}
      <Form initial={me} submitLabel={me.kyc_status === 'pending' ? 'Submit for verification' : 'Update documents'}
        fields={[{ name: 'dl_number', label: 'Driving licence number', required: true, disabled: locked || dlDone }, { name: 'dl_expiry', label: 'Licence valid till', type: 'date', disabled: locked || (dlDone && !!link.dl_expiry) },
          { name: 'aadhaar_number', label: 'Aadhaar number', required: true, placeholder: '12 digits', disabled: locked || idDone, full: true }]}
        onSubmit={async (v) => { await post('/me/kyc', { ...v, docs }); await onSaved(); toast('Documents submitted'); }}>
        <div><div className="label" style={{ marginBottom: 8 }}>Document photos <span className="dim">{dlDone && idDone ? '(not needed: your documents came from DigiLocker)' : dlDone ? '(only Aadhaar is needed, clear photo with all corners visible)' : idDone ? '(only the licence is needed, clear photo with all corners visible)' : '(clear photo, all corners visible)'}</span></div>
          <div className="photo-grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(130px,1fr))' }}>
            {KYC_DOCS.map(([k, l]) => <PhotoInput key={k} label={l} value={docs[k]} onChange={(id) => setDocs((d) => ({ ...d, [k]: id }))} />)}
          </div>
        </div>
        <p className="tiny dim">Your documents are stored privately and are only visible to our verification team.</p>
      </Form>
    </div>
  );
}
