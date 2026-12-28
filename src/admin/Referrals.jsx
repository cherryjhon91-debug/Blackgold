import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHead } from './Admin.jsx';
import CreditHistory from '../components/CreditHistory.jsx';
import { Badge, Empty, Form, FormModal, Loading, Stat, Table, toast } from '../components/ui.jsx';
import { post, put, useData } from '../lib/api.js';
import { inr, fmtDate } from '../lib/format.js';

const STATUS = { joined: ['Waiting for first rental', 'info'], earned: ['Bonus given', 'good'], refused: ['No bonus', 'crit'] };

// Refer and earn: the amounts, who referred whom, and the credit customers still hold.
export default function Referrals() {
  const nav = useNavigate();
  const { data: r, reload, error } = useData('/referrals');
  if (error && !r) return <div className="error" role="alert">{error}</div>;
  if (!r) return <Loading />;
  const save = async (v) => { await put('/referrals/settings', { on: v.on === 'yes', bonus: v.bonus, friend_bonus: v.friend_bonus }); await reload(); toast('Saved'); };
  return (
    <>
      <PageHead title="Referrals" sub="Customers who bring a friend get credit for their next booking."><Badge tone={r.on ? 'good' : 'warn'}>{r.on ? 'Program is on' : 'Program is off'}</Badge></PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="users" label="Friends joined" value={r.stats.joined} sub={`${r.stats.earned} finished a rental`} /><Stat icon="gift" label="Credit given" value={inr(r.stats.given)} />
          <Stat icon="check" label="Credit used" value={inr(r.stats.used)} sub="taken off bills" /><Stat icon="wallet" label="Credit still to use" value={inr(r.stats.left)} sub={`${r.balances.length} customer${r.balances.length === 1 ? '' : 's'}`} />
        </div>
        <div className="card pad stack">
          <div><h3>Bonus amounts</h3><p className="small muted">{r.can_edit ? 'New amounts apply to friends who join from now on. Friends who already joined keep the amount they were promised.' : 'Only the Owner and the Manager can change these.'}</p></div>
          <Form key={[r.on, r.bonus, r.friend_bonus].join()} submitLabel="Save" onSubmit={save} initial={{ on: r.on ? 'yes' : 'no', bonus: r.bonus || '', friend_bonus: r.friend_bonus || '' }}
            fields={[{ name: 'bonus', label: 'Bonus for the customer who refers (₹)', type: 'number', min: 0, hint: "Given when the friend's first rental is finished" }, { name: 'friend_bonus', label: 'Bonus for the new friend (₹)', type: 'number', min: 0, hint: 'Off their first booking. Leave empty for none.' },
              { name: 'on', label: 'Referral program', type: 'select', required: true, options: [{ value: 'yes', label: 'On: customers can see it' }, { value: 'no', label: 'Off' }] }].map((f) => ({ ...f, disabled: !r.can_edit }))} />
        </div>
        <div className="card"><div className="card-head"><h3>Who referred whom</h3></div>
          <Table rows={r.rows} empty={<Empty icon="gift" title="No referrals yet">Customers find their code in My account → Refer & earn.</Empty>} columns={[
            { label: 'Referred by', render: (x) => <Link className="gold" to={`/admin/customers/${x.referrer_id}`}>{x.referrer_name}<div className="small muted">{x.referrer_phone}</div></Link> }, { label: 'New customer', render: (x) => <Link className="gold" to={`/admin/customers/${x.friend_id}`}>{x.friend_name}<div className="small muted">{x.friend_phone}</div></Link> },
            { label: 'Joined', nowrap: true, render: (x) => fmtDate(x.created_at) }, { label: 'Bonus', right: true, render: (x) => inr(x.bonus) }, { label: 'First rental', render: (x) => x.booking_code || '—' },
            { label: 'Status', render: (x) => <><Badge tone={STATUS[x.status]?.[1]}>{STATUS[x.status]?.[0]}</Badge>{x.note && <div className="tiny dim">{x.note}</div>}</> }]} /></div>
        {r.balances.length > 0 && <div className="card"><div className="card-head"><h3>Customers with credit</h3></div>
          <Table rows={r.balances} onRow={(c) => nav(`/admin/customers/${c.id}`)} columns={[{ label: 'Customer', render: (c) => <><b>{c.name}</b><div className="small muted">{c.phone}</div></> }, { label: 'Credit', right: true, render: (c) => inr(c.balance) }]} /></div>}
      </div>
    </>
  );
}

// The referral part of one customer's page.
export function CustomerReferral({ id, edit }) {
  const { data: r, reload } = useData(`/customers/${id}/referral`);
  const [modal, setModal] = useState(null);
  if (!r || !(r.on || r.referred_by || r.friends.length || r.history.length || r.can_edit)) return null;
  const done = async (msg) => { setModal(null); await reload(); toast(msg); };
  return (
    <div className="card pad stack">
      <div className="row between wrap"><div><h3>Referral credit</h3><p className="small muted">Code <b className="mono">{r.code}</b>{r.referred_by && <> · referred by <Link className="gold" to={`/admin/customers/${r.referred_by.referrer_id}`}>{r.referred_by.name}</Link></>}</p></div>
        <div className="row wrap"><b className="price" style={{ fontSize: 24 }}>{inr(r.balance)}</b>{edit && r.can_join && <button className="btn sm" onClick={() => setModal('by')}>Add who referred</button>}{r.can_edit && <button className="btn sm" onClick={() => setModal('credit')}>Add or remove credit</button>}</div></div>
      {r.friends.length > 0 && <div className="small stack tight">{r.friends.map((f) => <div key={f.id} className="row between wrap"><span>Brought <Link className="gold" to={`/admin/customers/${f.friend_id}`}>{f.name}</Link> <span className="dim">· {fmtDate(f.created_at)}</span></span><Badge tone={STATUS[f.status]?.[1]}>{f.status === 'earned' ? `${inr(f.bonus)} given` : STATUS[f.status]?.[0]}</Badge></div>)}</div>}
      {r.history.length > 0 && <CreditHistory rows={r.history} />}
      {modal === 'by' && <FormModal title="Who referred this customer?" size="sm" onClose={() => setModal(null)} submitLabel="Save" fields={[{ name: 'code', label: 'Referral code or mobile number', required: true, full: true }]} onSubmit={async (v) => { await post(`/customers/${id}/referral`, v); await done('Referral saved'); }} />}
      {modal === 'credit' && <FormModal title="Add or remove credit" size="sm" onClose={() => setModal(null)} submitLabel="Save" fields={[{ name: 'amount', label: 'Amount (₹)', type: 'number', required: true, full: true, hint: `Now ${inr(r.balance)}. Use a minus sign to take credit away.` }, { name: 'note', label: 'Reason (the customer can see it)', required: true, full: true }]}
        onSubmit={async (v) => { await post(`/customers/${id}/credit`, { amount: Number(v.amount), note: v.note }); await done('Credit changed'); }} />}
    </div>
  );
}
