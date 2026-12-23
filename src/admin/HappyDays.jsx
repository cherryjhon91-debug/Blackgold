// Customers → Happy Days: whose special day is coming up, and the messages that go out for it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, Form, FormModal, Loading, Table, toast } from '../components/ui.jsx';
import { inDays } from '../components/HappyDays.jsx';
import { post, put, useData } from '../lib/api.js';
import { fmtDate } from '../lib/format.js';

export default function HappyDaysView() {
  const { can } = useAdmin();
  const [span, setSpan] = useState(30);
  const { data, reload } = useData(`/happy-days?days=${span}`);
  const [send, setSend] = useState(null); // { d, kind }
  if (!data) return <Loading />;
  const edit = can('customers.edit'); const s = data.settings;
  const Action = ({ d, kind, label }) => (d.sent[kind] ? <Badge tone="good">{label} sent</Badge> : edit ? <button className="btn sm" onClick={() => setSend({ d, kind })}>{label}</button> : null);
  return (
    <div className="stack loose">
      {!data.whatsapp && <div className="note">WhatsApp is not linked, so messages cannot be sent from here. Link it in Admin Settings → WhatsApp.</div>}
      <div className="card">
        <div className="card-head"><h3>Coming up</h3>
          <select className="input" style={{ width: 'auto' }} aria-label="Period" value={span} onChange={(e) => setSpan(Number(e.target.value))}><option value={7}>Next 7 days</option><option value={30}>Next 30 days</option><option value={90}>Next 3 months</option><option value={366}>Next 12 months</option></select></div>
        <Table rows={data.days} empty={<Empty icon="gift" title="No happy days in this period">Customers add them in their KYC page. You can also add them on a customer's page.</Empty>} columns={[
          { label: 'Customer', render: (d) => <><Link className="gold" to={`/admin/customers/${d.customer_id}`}>{d.customer_name}</Link><div className="small muted">{d.customer_phone}</div></> },
          { label: 'Occasion', render: (d) => d.label }, { label: 'Date', nowrap: true, render: (d) => <>{fmtDate(d.next)}<div className={'small ' + (d.in_days <= 1 ? 'gold' : 'muted')}>{inDays(d.in_days)}</div></> },
          { label: 'Messages', render: (d) => <div className="row wrap"><Action d={d} kind="offer" label="Offer" /><Action d={d} kind="greeting" label="Greeting" /></div> }]} />
      </div>
      <div className="card pad stack">
        <div className="row between wrap"><h3 className="row"><Icon name="chat" size={18} />Automatic messages</h3><Badge tone={s.auto ? 'good' : ''}>{s.auto ? 'On' : 'Off'}</Badge></div>
        <p className="small muted">When this is on, the linked WhatsApp sends the offer a few hours before the day begins and the greeting on the day itself, only between 9 AM and 9 PM. Each message goes out once. In the text, <b>{'{name}'}</b>, <b>{'{occasion}'}</b>, <b>{'{date}'}</b> and <b>{'{company}'}</b> are filled in for each customer.</p>
        {can('settings.edit') ? <Form key={JSON.stringify(s)} initial={{ ...s, auto: s.auto ? 1 : 0 }} submitLabel="Save messages" onSubmit={async (v) => { await put('/happy-days/settings', v); await reload(); toast('Messages saved'); }}
          fields={[{ name: 'auto', label: 'Send automatically', type: 'checkbox', full: true }, { name: 'greet_time', label: 'Greeting time on the day', type: 'time', required: true, min: '09:00', max: '20:59' },
            { name: 'offer_hours', label: 'Send the offer this many hours before the day starts', type: 'number', min: 4, max: 72, required: true, hint: '6 = 6 PM on the evening before' },
            { name: 'greeting', label: 'Greeting', type: 'textarea', full: true, required: true }, { name: 'offer', label: 'Special offer', type: 'textarea', full: true, placeholder: 'Hi {name}, your {occasion} is on {date}! Celebrate with …% off your next rental.', hint: 'Write your discount here. While this is empty, no offer is sent automatically.' }]} />
          : <p className="small muted">Only people who can change Admin Settings can edit these.</p>}
      </div>
      {send && <FormModal title={`${send.kind === 'offer' ? 'Special offer' : 'Greeting'} for ${send.d.customer_name}`} size="sm" submitLabel="Send on WhatsApp" onClose={() => setSend(null)} initial={{ text: send.d[send.kind] }}
        fields={[{ name: 'text', label: `Message to ${send.d.customer_phone}`, type: 'textarea', rows: 6, full: true, required: true, placeholder: 'Write the offer for this customer' }]}
        onSubmit={async (v) => { await post(`/happy-days/${send.d.id}/send`, { kind: send.kind, text: v.text }); setSend(null); reload(); toast('Message sent'); }} />}
    </div>
  );
}
