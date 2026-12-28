// Handover desk: the three jobs of the person in the yard, on one phone-sized screen.
//   1. cars to hand over (confirmed bookings)   2. cars to take back (on trip)   3. customer KYC to check
// Each card opens the full step — inspection photos, odometer, fuel, checklist, deposit, signature, final bill.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import CarArt from '../components/CarArt.jsx';
import { Badge, Empty, Loading, Tabs } from '../components/ui.jsx';
import { useData } from '../lib/api.js';
import { inr, fmtDateTime } from '../lib/format.js';

// Newest on top: the latest booking made, and the latest car handed over.
const newest = (k) => (a, b) => new Date(b[k] || b.created_at) - new Date(a[k] || a.created_at) || b.id - a.id;

function Job({ b, kind }) {
  const out = kind === 'out';
  const when = out ? b.start_at : b.end_at; const late = new Date(when) < new Date();
  const kycOk = b.kyc_status === 'verified';
  return (
    <article className="card desk-job">
      <div className="desk-car"><CarArt vehicle={b} /></div>
      <div className="desk-body">
        <div className="row between wrap" style={{ gap: 6 }}><b>{b.brand} {b.model}</b><span className="mono">{b.reg_no}</span></div>
        <div className="small"><Icon name="users" size={14} /> {b.customer_name} · <a href={`tel:${b.customer_phone}`} className="gold">{b.customer_phone}</a></div>
        <div className={'small ' + (late ? 'warn' : 'muted')}><Icon name="calendar" size={14} /> {out ? 'Pickup' : 'Return due'} {fmtDateTime(when)}{late ? (out ? ' · time has passed' : ' · late') : ''}</div>
        <div className="row wrap" style={{ gap: 6 }}>
          {out && <Badge tone={kycOk ? 'good' : 'crit'}>{kycOk ? 'KYC verified' : `KYC ${b.kyc_status}`}</Badge>}
          {out && b.deposit_amount > 0 && <Badge tone={b.deposit_paid >= b.deposit_amount ? 'good' : 'warn'}>{b.deposit_paid >= b.deposit_amount ? 'Deposit paid' : `Deposit ${inr(b.deposit_amount - (b.deposit_paid || 0))} to collect`}</Badge>}
          {b.balance > 0 && <Badge tone="warn">Balance {inr(b.balance)}</Badge>}
          <Badge>{b.code}</Badge>
        </div>
        <div className="desk-actions">
          {out && !kycOk && <Link className="btn" to={`/admin/customers/${b.customer_id}`}><Icon name="shield" size={16} />Check KYC</Link>}
          <Link className="btn primary" to={`/admin/bookings/${b.id}?do=${out ? 'handover' : 'return'}`}><Icon name={out ? 'key' : 'car'} size={16} />{out ? 'Start handover' : 'Take return'}</Link>
        </div>
      </div>
    </article>
  );
}

export default function Desk() {
  const { can } = useAdmin();
  const [tab, setTab] = useState('out');
  const { data: out } = useData('/bookings?status=confirmed');
  const { data: back } = useData('/bookings?status=active');
  const seeKyc = can('customers.view');
  const { data: kyc } = useData(seeKyc ? '/customers?kyc=submitted' : null);
  const n = (d) => (d ? ` (${d.length})` : '');
  const list = tab === 'out' ? out && [...out].sort(newest('created_at')) : tab === 'back' ? back && [...back].sort(newest('actual_start_at')) : kyc;
  return (
    <>
      <PageHead title="Handover desk" sub="Check the customer, inspect the car, hand over the keys — and close the trip when it comes back." />
      <Tabs tabs={[['out', `To hand over${n(out)}`], ['back', `To take back${n(back)}`], ...(seeKyc ? [['kyc', `KYC to check${n(kyc)}`]] : [])]} value={tab} onChange={setTab} />
      <div className="desk-list">
        {!list ? <Loading /> : !list.length ? <div className="card"><Empty icon={tab === 'kyc' ? 'shield' : 'car'} title={tab === 'out' ? 'No cars waiting to be handed over' : tab === 'back' ? 'No cars out on a trip' : 'No KYC waiting'} /></div>
          : tab === 'kyc' ? list.map((c) => (
            <article className="card desk-job kyc" key={c.id}>
              <div className="desk-body">
                <div className="row between wrap"><b>{c.name}</b><Badge tone="warn">Documents sent</Badge></div>
                <div className="small"><a href={`tel:${c.phone}`} className="gold">{c.phone}</a>{c.city ? ` · ${c.city}` : ''}</div>
                <div className="desk-actions"><Link className="btn primary" to={`/admin/customers/${c.id}`}><Icon name="shield" size={16} />Check documents</Link></div>
              </div>
            </article>
          )) : list.map((b) => <Job key={b.id} b={b} kind={tab} />)}
      </div>
    </>
  );
}
