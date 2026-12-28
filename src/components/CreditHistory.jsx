import { inr, fmtDate } from '../lib/format.js';

const KIND = { referral: 'Referral bonus', welcome: 'Welcome bonus', used: 'Used on booking', returned: 'Returned from booking', adjust: 'Changed by our team' };
// Every change of a customer's referral credit, for the customer and for the office.
export default function CreditHistory({ rows }) {
  if (!rows?.length) return <div className="dim small">No credit yet.</div>;
  return (
    <div className="stack tight">
      {rows.map((k) => (
        <div key={k.id} className="row between small" style={{ padding: '9px 12px', background: 'var(--bg2)', borderRadius: 10 }}>
          <div><b>{KIND[k.kind] || k.kind}</b>{k.booking_code ? <span className="dim"> · {k.booking_code}</span> : null}{k.note ? <span className="dim"> · {k.note}</span> : null}<div className="tiny dim">{fmtDate(k.created_at)}{k.user_name ? ' · ' + k.user_name : ''}</div></div>
          <b className={'num ' + (k.amount < 0 ? 'warn' : 'good')}>{k.amount < 0 ? '− ' : '+ '}{inr(Math.abs(k.amount))}</b>
        </div>
      ))}
    </div>
  );
}
