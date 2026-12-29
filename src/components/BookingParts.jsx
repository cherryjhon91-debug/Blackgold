import { Badge, Empty, Modal } from './ui.jsx';
import DamageMap from './DamageMap.jsx';
import Icon from './icons.jsx';
import { fileUrl } from '../lib/api.js';
import { inr, fmtDateTime, fmtDate, cap, num } from '../lib/format.js';

const STEPS = [['requested', 'Requested'], ['confirmed', 'Confirmed'], ['active', 'On trip'], ['completed', 'Returned']];
export function BookingStepper({ status }) {
  if (status === 'cancelled') return <Badge value="cancelled" />;
  const at = STEPS.findIndex((s) => s[0] === status);
  return <div className="stepper">{STEPS.map(([k, l], i) => <div key={k} className={'st ' + (i < at || status === 'completed' ? 'done' : i === at ? 'now' : '')}><div className="bar" /><span>{l}</span></div>)}</div>;
}

// The money side of a booking, shared by the customer app, the admin screen and the invoice.
export function Bill({ b }) {
  const extra = [['Extra kilometres', b.extra_km_charge], ['Damage charges', b.damage_charge], ['Fuel charges', b.fuel_charge], ['Late return', b.late_charge], [b.other_charge_note || 'Other charges', b.other_charge], ['Challans & tolls', b.charges_amount]].filter(([, v]) => v > 0);
  return (
    <div>
      <div className="line-item"><span className="muted">{inr(b.rate_per_day)} × {b.bill_days} day{b.bill_days > 1 ? 's' : ''} <span className="dim">({b.tier_name}{b.discount_pct > 0 ? ` · ${b.discount_pct}% off` : ''})</span></span><b className="num">{inr(b.rental_amount)}</b></div>
      {extra.map(([k, v]) => <div className="line-item" key={k}><span className="muted">{k}</span><b className="num">{inr(v)}</b></div>)}
      {b.discount_amount > 0 && <div className="line-item good"><span>Discount</span><b className="num">− {inr(b.discount_amount)}</b></div>}
      {b.credit_used > 0 && <div className="line-item good"><span>Referral credit</span><b className="num">− {inr(b.credit_used)}</b></div>}
      <div className="line-item total"><span>Total{b.status === 'active' && b.open_ended ? ' so far' : ''}</span><span className="num">{inr(b.total_amount)}</span></div>
      <div className="line-item"><span className="muted">Paid</span><b className="num good">{inr(b.paid_amount)}</b></div>
      <div className="line-item"><span className="muted">{b.balance < 0 ? 'Excess paid' : 'Balance'}</span><b className={'num ' + (b.balance > 0 ? 'warn' : '')}>{inr(Math.abs(b.balance))}</b></div>
      <div className="line-item"><span className="muted">Deposit {b.deposit_held > 0 ? 'held' : b.deposit_paid > 0 ? 'settled' : 'to collect'}</span><b className="num">{inr(b.deposit_held > 0 ? b.deposit_held : b.deposit_paid > 0 ? b.deposit_paid : b.deposit_amount)}</b></div>
    </div>
  );
}

const PAY_LABEL = { deposit: 'Security deposit', rental: 'Rent', deposit_refund: 'Deposit refund', refund: 'Refund' };
export function PaymentList({ payments }) {
  if (!payments?.length) return <div className="dim small">No payments recorded yet.</div>;
  return (
    <div className="stack tight">
      {payments.map((p) => (
        <div key={p.id} className="row between small" style={{ padding: '9px 12px', background: 'var(--bg2)', borderRadius: 10 }}>
          <div><b>{PAY_LABEL[p.type] || cap(p.type)}</b>{p.note ? <span className="dim"> · {p.note}</span> : null}<div className="tiny dim">{fmtDateTime(p.paid_at)} · {p.mode === 'deposit_adjust' ? 'From deposit' : cap(p.mode || '—')}{p.txn_id ? ' · ' + p.txn_id : ''}</div></div>
          <b className={'num ' + (p.direction === 'out' ? 'warn' : 'good')}>{p.direction === 'out' ? '− ' : '+ '}{inr(p.amount)}</b>
        </div>
      ))}
    </div>
  );
}

export function InspectionView({ ins, earlier = [] }) {
  if (!ins) return null;
  const checks = Object.entries(ins.checklist || {});
  return (
    <div className="stack">
      <div className="row between wrap"><h4>{ins.type === 'pickup' ? 'Pickup inspection' : 'Return inspection'}</h4><span className="tiny dim">{fmtDateTime(ins.created_at)}{ins.user_name ? ' · ' + ins.user_name : ''}</span></div>
      <div className="row wrap small" style={{ gap: 18 }}>
        <span className="row"><Icon name="gauge" size={15} style={{ color: 'var(--gold)' }} />{num(ins.odometer)} km</span>
        <span className="row"><Icon name="fuel" size={15} style={{ color: 'var(--gold)' }} />Fuel {ins.fuel_level}%</span>
        {checks.filter(([, ok]) => !ok).map(([k]) => <span key={k} className="crit">✕ {k}</span>)}
      </div>
      {ins.challan_checked ? (
        <div className="row wrap small" style={{ gap: 18 }}>
          <span className={ins.fastag_ok ? '' : 'crit'}>FASTag {ins.fastag_ok ? 'working' : 'missing / damaged'}{ins.fastag_balance != null ? ` · balance ${inr(ins.fastag_balance)}` : ''}{ins.fastag_used > 0 ? ` · tolls used ${inr(ins.fastag_used)}` : ''}</span>
          <span className={ins.challan_count > 0 ? 'warn' : ''}>Challans checked · {ins.challan_count > 0 ? `${ins.challan_count} ${ins.type === 'return' ? 'new' : 'pending'}, ${inr(ins.challan_amount)}` : 'none'}{ins.challan_note ? ` · ${ins.challan_note}` : ''}</span>
        </div>
      ) : null}
      {ins.notes && <p className="muted small">{ins.notes}</p>}
      {ins.photos?.length > 0 && <div className="photo-grid">{ins.photos.map((p) => <a key={p.file_id} className="photo has" href={fileUrl(p.file_id)} target="_blank" rel="noreferrer"><img src={fileUrl(p.file_id)} alt={p.angle} loading="lazy" /><span className="cap">{p.angle}</span></a>)}</div>}
      {ins.videos?.length > 0 && <div className="stack tight"><h4>Damage videos</h4><div className="video-grid">{ins.videos.map((v) => <figure key={v.file_id}><video src={fileUrl(v.file_id) + '#t=0.1'} controls playsInline preload="metadata" aria-label={v.label} /><figcaption className="tiny dim">{v.label}</figcaption></figure>)}</div></div>}
      {(ins.damages?.length > 0 || earlier.length > 0) && <DamageMap readOnly existing={earlier} value={ins.damages} />}
    </div>
  );
}

export const CHARGE_LABEL = { challan: 'Traffic challan', toll: 'Toll / FASTag', parking: 'Parking', other: 'Other charge' };
// Challans and tolls recorded against a booking. onRemove is given only to staff who may edit.
export function ChargeList({ charges, onRemove }) {
  if (!charges?.length) return <div className="dim small">None recorded.</div>;
  return (
    <div className="stack tight">
      {charges.map((c) => (
        <div key={c.id} className="row between small" style={{ padding: '9px 12px', background: 'var(--bg2)', borderRadius: 10 }}>
          <div><b>{CHARGE_LABEL[c.kind] || 'Charge'}</b>{c.note ? <span className="dim"> · {c.note}</span> : null}<div className="tiny dim">{c.incurred_on ? fmtDate(c.incurred_on) : 'Date not given'}{c.ref_no ? ' · ' + c.ref_no : ''}{c.file_id && onRemove ? <> · <a className="gold" href={fileUrl(c.file_id)} target="_blank" rel="noreferrer">proof</a></> : null}</div></div>
          <div className="row" style={{ gap: 8 }}><b className="num warn">{inr(c.amount)}</b>{onRemove && <button className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => onRemove(c)} aria-label="Remove charge"><Icon name="trash" size={14} /></button>}</div>
        </div>
      ))}
    </div>
  );
}

export function InvoiceModal({ b, onClose }) {
  const c = b.company || {};
  const rows = [[`Rent — ${b.brand} ${b.model} (${b.reg_no}) · ${b.bill_days} day${b.bill_days > 1 ? 's' : ''} × ${inr(b.rate_per_day)}`, b.rental_amount], ['Extra kilometres', b.extra_km_charge], ['Damage charges', b.damage_charge], ['Fuel charges', b.fuel_charge], ['Late return', b.late_charge],
    [b.other_charge_note || 'Other charges', b.other_charge], ...(b.charges || []).map((c) => [`${CHARGE_LABEL[c.kind] || 'Charge'}${c.incurred_on ? ' · ' + fmtDate(c.incurred_on) : ''}${c.ref_no ? ' · ' + c.ref_no : ''} (#${c.id})`, c.amount]), ['Discount', -b.discount_amount], ['Referral credit', -(b.credit_used || 0)]].filter(([, v]) => v);
  return (
    <Modal title={`Invoice ${b.code}`} size="lg" onClose={onClose} footer={<button className="btn primary" onClick={() => window.print()}><Icon name="printer" size={16} />Print / Save PDF</button>}>
      <div className="invoice">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20 }}>
          <div><img className="doc-logo" src="/logo-paper.webp" alt="" /><h2>{c.company_name}</h2><div className="muted">{c.address}<br />{[c.phone, c.phone2, c.website, c.email].filter(Boolean).join(' · ')}{c.gstin ? <><br />GSTIN: {c.gstin}</> : null}</div></div>
          <div className="right"><h3>INVOICE</h3><div className="muted">{b.code}<br />{fmtDate(b.actual_end_at || new Date())}</div></div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, margin: '22px 0' }}>
          <div><div className="muted">Billed to</div><b>{b.customer_name}</b><br />{b.customer_phone}</div>
          <div className="right"><div className="muted">Rental period</div>{fmtDateTime(b.actual_start_at || b.start_at)}<br />to {fmtDateTime(b.actual_end_at || b.end_at)}{b.end_km ? <><br />{num(b.end_km - b.start_km)} km driven</> : null}</div>
        </div>
        <table>
          <thead><tr><th>Description</th><th className="right">Amount</th></tr></thead>
          <tbody>
            {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="right">{inr(v)}</td></tr>)}
            <tr><td><b>Total</b></td><td className="right"><b>{inr(b.total_amount)}</b></td></tr>
            <tr><td>Paid</td><td className="right">{inr(b.paid_amount)}</td></tr>
            <tr><td><b>Balance due</b></td><td className="right"><b>{inr(Math.max(0, b.balance))}</b></td></tr>
          </tbody>
        </table>
        {b.payments?.length > 0 && (
          <><h3 style={{ margin: '22px 0 6px', fontSize: 14 }}>Payments</h3>
            <table><tbody>{b.payments.map((p) => <tr key={p.id}><td>{fmtDateTime(p.paid_at)}</td><td>{PAY_LABEL[p.type] || p.type}</td><td>{p.mode === 'deposit_adjust' ? 'From deposit' : cap(p.mode || '')}{p.txn_id ? ' · ' + p.txn_id : ''}</td><td className="right">{p.direction === 'out' ? '− ' : ''}{inr(p.amount)}</td></tr>)}</tbody></table></>
        )}
        <p className="muted" style={{ marginTop: 22, fontSize: 12 }}>Thank you for choosing {c.company_name}.</p>
      </div>
    </Modal>
  );
}

export const NoBookings = ({ children }) => <Empty icon="calendar" title="No bookings yet">{children}</Empty>;
