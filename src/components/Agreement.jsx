// Rental agreement: the terms, a box where the customer signs with a finger, and the printable signed copy.
import { useEffect, useRef, useState } from 'react';
import { Modal } from './ui.jsx';
import Icon from './icons.jsx';
import { inr, fmtDateTime, num } from '../lib/format.js';

export const termLines = (text) => String(text || '').split('\n').map((t) => t.trim()).filter(Boolean);

// A white box to sign in with a finger, stylus or mouse. Gives back a small PNG (data URL), or null when cleared.
export function SignaturePad({ onChange }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const c = ref.current; const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.offsetWidth * ratio; c.height = c.offsetHeight * ratio;
    const g = c.getContext('2d'); g.scale(ratio, ratio); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  }, []);
  const at = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { e.preventDefault(); ref.current.setPointerCapture(e.pointerId); drawing.current = true; const g = ref.current.getContext('2d'); const [x, y] = at(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y + 0.1); g.stroke(); };
  const move = (e) => { if (!drawing.current) return; const g = ref.current.getContext('2d'); const [x, y] = at(e); g.lineTo(x, y); g.stroke(); };
  const up = () => { if (!drawing.current) return; drawing.current = false; setEmpty(false); onChange(ref.current.toDataURL('image/png')); };
  const clear = () => { const c = ref.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); setEmpty(true); onChange(null); };
  return (
    <div className="sign-pad">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Signature box" />
      {empty && <span className="sign-hint">Customer signs here</span>}
      {!empty && <button type="button" className="btn sm sign-clear" onClick={clear}>Clear</button>}
    </div>
  );
}

// The part of the handover (or a later signing) where the customer reads the terms and signs.
export function AgreementSign({ b, terms, value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="stack tight">
      <h4>Rental agreement <span className="dim" style={{ fontWeight: 400 }}>· customer reads and signs</span></h4>
      <div className="terms-box">
        <p><b>{b.customer?.name || b.customer_name}</b> takes <b>{b.brand} {b.model} ({b.reg_no})</b> from {fmtDateTime(b.start_at)} to {fmtDateTime(b.end_at)}{b.open_ended ? ' (flexible return)' : ''} at <b>{inr(b.rate_per_day)}/day</b>, with a refundable deposit of <b>{inr(b.deposit_amount)}</b> and {b.km_per_day} km/day included (extra {inr(b.extra_km_rate)}/km).</p>
        <ol>{termLines(terms).map((t) => <li key={t}>{t}</li>)}</ol>
      </div>
      <SignaturePad onChange={(signature) => set({ signature })} />
      <div className="field"><label htmlFor="sign-name">Signed by (name)</label><input id="sign-name" className="input" value={value.name} onChange={(e) => set({ name: e.target.value })} /></div>
    </div>
  );
}

// Printable signed copy. Uses the same white "paper" style as the invoice.
export function AgreementModal({ b, onClose }) {
  const a = b.agreement; const c = b.company || {}; const cust = b.customer || {};
  return (
    <Modal title={`Rental agreement ${b.code}`} size="lg" onClose={onClose} footer={<button className="btn primary" onClick={() => window.print()}><Icon name="printer" size={16} />Print / Save PDF</button>}>
      <div className="invoice">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20 }}>
          <div><img className="doc-logo" src="/logo-paper.webp" alt="" /><h2>{c.company_name}</h2><div className="muted">{c.address}<br />{[c.phone, c.phone2, c.website, c.email].filter(Boolean).join(' · ')}{c.gstin ? <><br />GSTIN: {c.gstin}</> : null}</div></div>
          <div className="right"><h3>SELF-DRIVE RENTAL AGREEMENT</h3><div className="muted">{b.code}<br />{fmtDateTime(a.signed_at)}</div></div>
        </div>
        <table style={{ margin: '20px 0' }}>
          <tbody>
            <tr><td className="muted">Customer</td><td><b>{b.customer_name}</b> · {b.customer_phone}{cust.address ? <><br />{cust.address}</> : null}</td></tr>
            {(cust.dl_number || cust.aadhaar_number) && <tr><td className="muted">Identity</td><td>{cust.dl_number ? `Driving licence ${cust.dl_number}` : ''}{cust.dl_number && cust.aadhaar_number ? ' · ' : ''}{cust.aadhaar_number ? `Aadhaar ${cust.aadhaar_number}` : ''}</td></tr>}
            <tr><td className="muted">Vehicle</td><td><b>{b.brand} {b.model} {b.variant || ''}</b> · {b.reg_no}{b.start_km != null ? ` · odometer at handover ${num(b.start_km)} km` : ''}</td></tr>
            <tr><td className="muted">Rental period</td><td>{fmtDateTime(b.actual_start_at || b.start_at)} to {fmtDateTime(b.end_at)}{b.open_ended ? ' (flexible return, billed per day)' : ''}</td></tr>
            <tr><td className="muted">Rent</td><td>{inr(b.rate_per_day)} per day ({b.tier_name || 'Daily'} plan)</td></tr>
            <tr><td className="muted">Security deposit</td><td>{inr(b.deposit_amount)} (refundable)</td></tr>
            <tr><td className="muted">Kilometres</td><td>{b.km_per_day} km per day included · extra at {inr(b.extra_km_rate)}/km</td></tr>
          </tbody>
        </table>
        <h3 style={{ fontSize: 14, margin: '0 0 6px' }}>Terms</h3>
        <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 5 }}>{termLines(a.terms).map((t) => <li key={t}>{t}</li>)}</ol>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 30, marginTop: 28, alignItems: 'flex-end' }}>
          <div><img src={a.signature} alt="Customer signature" style={{ height: 90, maxWidth: 260, display: 'block' }} /><div style={{ borderTop: '1px solid #999', paddingTop: 4, minWidth: 220 }}><b>{a.signed_name}</b><div className="muted">Customer · signed {fmtDateTime(a.signed_at)}</div></div></div>
          <div className="right"><div style={{ height: 90 }} /><div style={{ borderTop: '1px solid #999', paddingTop: 4, minWidth: 220 }}><b>{c.company_name}</b><div className="muted">{a.staff_name ? `Handed over by ${a.staff_name}` : 'Authorised signatory'}</div></div></div>
        </div>
      </div>
    </Modal>
  );
}
