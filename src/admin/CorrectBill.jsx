import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/icons.jsx';
import { Modal, toast } from '../components/ui.jsx';
import { post } from '../lib/api.js';
import { kmLooksRight } from './kmCheck.js';
import { inr, num, fmtDateTime, cap } from '../lib/format.js';

const PAY = { rental: 'Rent / charges', deposit: 'Deposit', deposit_refund: 'Deposit refund (paid out)', refund: 'Refund (paid out)' };
const n = (v) => Math.round(Number(v) || 0);
const KEYS = ['start_km', 'end_km', 'days', 'rate_per_day', 'extra_km_charge', 'late_charge', 'damage_charge', 'fuel_charge', 'other_charge', 'discount_amount'];
const Num = ({ label, value, onChange, hint, disabled }) => (
  <label className="field"><span className="label">{label}</span><input className="input" type="number" inputMode="numeric" min="0" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />{hint && <span className="tiny dim">{hint}</span>}</label>
);

/* Owner and Manager only: put wrong km readings, bill amounts and recorded payments right. */
export default function CorrectBill({ b, onClose, onDone }) {
  const done = b.status === 'completed'; const active = b.status === 'active';
  const [v, setV] = useState(() => ({ ...Object.fromEntries(KEYS.map((k) => [k, b[k] ?? 0])), other_charge_note: b.other_charge_note || '' }));
  const [pay, setPay] = useState(() => Object.fromEntries(b.payments.map((p) => [p.id, p.amount])));
  const [reason, setReason] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [related, setRelated] = useState(null);

  const driven = n(v.end_km) - n(v.start_km);
  const autoExtra = (x) => Math.max(0, n(x.end_km) - n(x.start_km) - b.km_per_day * n(x.days)) * b.extra_km_rate;
  const set = (k, val) => setV((s) => { const x = { ...s, [k]: val }; if (['start_km', 'end_km', 'days'].includes(k)) x.extra_km_charge = autoExtra(x); return x; });
  const total = done ? n(v.days) * n(v.rate_per_day) + n(v.extra_km_charge) + n(v.late_charge) + n(v.damage_charge) + n(v.fuel_charge) + n(v.other_charge) + b.charges_amount - n(v.discount_amount) - (b.credit_used || 0) : b.total_amount;
  const paid = b.payments.reduce((s, p) => s + (p.type === 'rental' ? 1 : p.type === 'refund' ? -1 : 0) * n(pay[p.id]), 0);
  const left = total - paid;
  const changedPay = b.payments.filter((p) => n(pay[p.id]) !== p.amount);

  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const moved = (k) => (n(v[k]) !== n(b[k]) ? n(v[k]) : 0); // only a reading that was changed here is checked
      if ((done || active) && !(await kmLooksRight(b.id, moved('start_km'), done ? moved('end_km') : 0))) { setBusy(false); return; }
      const body = { reason, payments: changedPay.map((p) => ({ id: p.id, from: p.amount, amount: n(pay[p.id]) })) };
      if (done) Object.assign(body, v); else if (active) body.start_km = v.start_km;
      const r = await post(`/bookings/${b.id}/correct`, body);
      toast('Correction saved');
      if (r.related.length) setRelated(r.related); else onDone();
    } catch (ex) { setErr(ex.message); }
    setBusy(false);
  };
  if (related) return (
    <Modal title="Correction saved" onClose={onDone} footer={<button className="btn primary" onClick={onDone}>Done</button>}>
      <div className="stack"><p>The same wrong reading is also on {related.length === 1 ? 'another trip' : 'other trips'} of this car. Please correct {related.length === 1 ? 'it' : 'them'} too:</p>
        {related.map((r) => <Link key={r.id + '-' + r.km} className="btn" to={`/admin/bookings/${r.id}`} onClick={onDone}>{r.code} · {num(r.km)} km</Link>)}</div>
    </Modal>
  );
  return (
    <Modal title={done ? `Correct bill · ${b.code}` : `Correct ${active ? 'trip and payments' : 'payments'} · ${b.code}`} size="lg" onClose={onClose}>
      <form className="stack loose" onSubmit={save}>
        {(done || active) && <div className="stack"><h3>Odometer</h3>
          <div className="form-grid"><Num label="Odometer out (km)" value={v.start_km} onChange={(x) => set('start_km', x)} />
            {done && <Num label="Odometer in (km)" value={v.end_km} onChange={(x) => set('end_km', x)} hint={driven < 0 ? 'Less than the reading at pickup' : `${num(driven)} km driven · ${num(b.km_per_day * n(v.days))} km allowed`} />}</div></div>}
        {done && <div className="stack"><h3>Bill</h3>
          <div className="form-grid">
            <Num label="Days billed" value={v.days} onChange={(x) => set('days', x)} /><Num label="Rate per day (₹)" value={v.rate_per_day} onChange={(x) => set('rate_per_day', x)} />
            <Num label="Extra km charge (₹)" value={v.extra_km_charge} onChange={(x) => set('extra_km_charge', x)} hint={`By the readings: ${inr(autoExtra(v))}`} /><Num label="Late charge (₹)" value={v.late_charge} onChange={(x) => set('late_charge', x)} />
            <Num label="Damage charge (₹)" value={v.damage_charge} onChange={(x) => set('damage_charge', x)} /><Num label="Fuel charge (₹)" value={v.fuel_charge} onChange={(x) => set('fuel_charge', x)} />
            <Num label="Other charge (₹)" value={v.other_charge} onChange={(x) => set('other_charge', x)} /><label className="field"><span className="label">Other charge is for</span><input className="input" value={v.other_charge_note} onChange={(e) => set('other_charge_note', e.target.value)} /></label>
            <Num label="Discount (₹)" value={v.discount_amount} onChange={(x) => set('discount_amount', x)} />
          </div></div>}
        <div className="stack"><div><h3>Payments recorded</h3><p className="small muted">Enter the amount that was really received. Total Business and the dashboard follow it. 0 removes the payment.</p></div>
          {b.payments.map((p) => {
            const online = p.mode === 'razorpay'; const fit = n(pay[p.id]) + left;
            return (
              <div key={p.id} className="fix-pay">
                <div><b>{PAY[p.type] || cap(p.type)}</b>{p.note && <span className="dim"> · {p.note}</span>}<div className="tiny dim">{fmtDateTime(p.paid_at)} · {p.mode === 'deposit_adjust' ? 'From deposit' : cap(p.mode || '—')}{n(pay[p.id]) !== p.amount && ` · was ${inr(p.amount)}`}{online && ' · online payments cannot be changed'}</div></div>
                <div className="stack tight"><input className="input" type="number" inputMode="numeric" min="0" aria-label={`Amount of ${PAY[p.type]} ${p.id}`} value={pay[p.id]} disabled={online} onChange={(e) => setPay({ ...pay, [p.id]: e.target.value })} />
                  {done && !online && p.type === 'rental' && p.mode !== 'deposit_adjust' && left < 0 && fit > 0 && <button type="button" className="btn sm" onClick={() => setPay({ ...pay, [p.id]: fit })}>Set to {inr(fit)}</button>}</div>
              </div>
            );
          })}
          {!b.payments.length && <span className="dim small">No payments recorded yet.</span>}
        </div>
        <div className="card pad fix-sum">
          {[['Bill total', b.total_amount, total], ['Paid', b.paid_amount, paid]].map(([l, a, z]) => <div key={l}><span className="small muted">{l}</span><b className="num">{inr(z)}</b>{a !== z && <s className="small dim num">{inr(a)}</s>}</div>)}
          <div><span className="small muted">{left < 0 ? 'Excess paid' : 'Balance to collect'}</span><b className={'num ' + (left ? 'warn' : 'good')}>{inr(Math.abs(left))}</b></div>
        </div>
        <label className="field"><span className="label">Reason for the correction <span className="gold">*</span></span><input className="input" required maxLength={300} value={reason} placeholder="Example: extra digit typed in the odometer" onChange={(e) => setReason(e.target.value)} /></label>
        {err && <div className="error" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save correction'}</button></div>
      </form>
    </Modal>
  );
}

const show = (v, unit) => (unit === 'money' ? inr(v) : unit === 'km' ? num(v) + ' km' : String(v));
export const CorrectionLog = ({ rows }) => (
  <div className="card pad stack"><h3><Icon name="edit" size={16} /> Corrections</h3>
    {rows.map((r) => <div key={r.id} className="stack tight" style={{ padding: '10px 12px', background: 'var(--bg2)', borderRadius: 10 }}>
      <div className="small"><b>{r.reason}</b><div className="tiny dim">{fmtDateTime(r.created_at)} · {r.user_name}</div></div>
      {r.changes.map((c, i) => <div key={i} className="row between small wrap"><span className="muted">{c.label}</span><span className="num"><s className="dim">{show(c.from, c.unit)}</s> → <b>{c.payment && c.to === 0 ? 'removed' : show(c.to, c.unit)}</b></span></div>)}
    </div>)}
  </div>
);
