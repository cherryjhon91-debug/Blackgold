import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import DateFinder from './DateFinder.jsx';
import { useAdmin, PageHead } from './Admin.jsx';
import { CustomerReferral } from './Referrals.jsx';
import HappyDaysView from './HappyDays.jsx';
import HappyDays, { inDays } from '../components/HappyDays.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, KV, Loading, PhotoInput, Search, Stat, Table, Tabs, act, confirmBox, toast, ExportButton } from '../components/ui.jsx';
import { post, put, del, fileUrl, useData } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtDateTime, fmtDay, daysUntil, initials, waLink } from '../lib/format.js';

const KYC_DOCS = [['dl_front', 'Licence — front'], ['dl_back', 'Licence — back'], ['aadhaar_front', 'Aadhaar — front'], ['aadhaar_back', 'Aadhaar — back'], ['selfie', 'Customer photo']];
const customerFields = [
  { name: 'name', label: 'Full name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'dob', label: 'Date of birth', type: 'date' },
  { name: 'address', label: 'Address', full: true }, { name: 'city', label: 'City' }, { name: 'dl_number', label: 'Driving licence number' }, { name: 'dl_expiry', label: 'Licence valid till', type: 'date' }, { name: 'aadhaar_number', label: 'Aadhaar number' },
  { name: 'emergency_name', label: 'Emergency contact name' }, { name: 'emergency_phone', label: 'Emergency contact number', type: 'tel' }, { name: 'notes', label: 'Internal notes', type: 'textarea', full: true },
];

// "Ravi Kumar" and "RAVI KUMAR REDDY" count as the same person: every word of the shorter name is in the longer one.
const words = (n) => String(n).toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, ' ').split(/\s+/).filter(Boolean);
const sameName = (a, b) => { const [s, l] = [words(a), words(b)].sort((x, y) => x.length - y.length); return s.every((w) => l.includes(w)); };

export function Customers() {
  const { can } = useAdmin();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const kyc = params.get('kyc') || ''; const happy = params.get('view') === 'happy';
  const [q, setQ] = useState(''); const [adding, setAdding] = useState(false);
  const [dates, setDates] = useState({ from: '', to: '' }); const [cal, setCal] = useState(false);
  const { data } = useData(`/customers?q=${encodeURIComponent(q)}&kyc=${kyc}&from=${dates.from}&to=${dates.to}`);
  const span = dates.from ? (dates.from === dates.to ? fmtDate(dates.from) : `${fmtDate(dates.from)} → ${fmtDate(dates.to)}`) : '';
  return (
    <>
      <PageHead title="Customers" sub="Contact details, KYC documents and rental history.">
        <Search value={q} onChange={setQ} placeholder="Name, mobile, licence no…" style={{ width: 260 }} />
        <button className={'btn' + (cal || dates.from ? ' on' : '')} onClick={() => setCal((c) => !c)} aria-expanded={cal}><Icon name="calendar" size={16} />{span || 'Calendar'}</button>
        <ExportButton name="customers" rows={data || []} cols={[['Name', 'name'], ['Mobile', 'phone'], ['Email', 'email'], ['City', 'city'], ['KYC', 'kyc_status'], ['Next happy day', (c) => (c.happy?.next ? `${c.happy.label} ${c.happy.next}` : '')], ['Blocked', (c) => (c.blacklisted ? 'Yes' : '')], ['Joined', (c) => String(c.created_at || '').slice(0, 10)]]} />
        {can('customers.edit') && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add customer</button>}
      </PageHead>
      <Tabs tabs={[['', 'All'], ['submitted', 'KYC to verify'], ['verified', 'Verified'], ['pending', 'KYC pending'], ['rejected', 'Rejected'], ['happy', 'Happy Days']]} value={happy ? 'happy' : kyc} onChange={(k) => setParams(k === 'happy' ? { view: k } : k ? { kyc: k } : {})} />
      {happy ? <div style={{ marginTop: 16 }}><HappyDaysView /></div> : <>
      {cal && <DateFinder from={dates.from} to={dates.to} onChange={(from, to) => setDates({ from, to })} />}
      {data && (q || span) ? <p className="small muted" style={{ margin: '14px 2px 0' }}><b>{data.length}</b> customer{data.length === 1 ? '' : 's'} {span ? <>had a car on {span}</> : 'found'}{q ? <> · “{q}”</> : null}. Open a customer to see every booking they have made.</p> : null}
      <div className="card" style={{ marginTop: 16 }}>
        {!data ? <Loading /> : <Table rows={data} onRow={(c) => nav(`/admin/customers/${c.id}`)} empty={<Empty icon="users" title="No customers found" />} columns={[
          { label: 'Customer', render: (c) => <span className="row"><span className="avatar">{initials(c.name)}</span><span><b>{c.name}</b>{c.blacklisted ? <> <Badge tone="crit">Blocked</Badge></> : null}<div className="small muted">{c.phone}</div></span></span> },
          { label: 'City', render: (c) => c.city || '—' }, { label: 'KYC', render: (c) => <Badge value={c.kyc_status} /> }, { label: 'Bookings', right: true, render: (c) => c.bookings },
          { label: 'Last booking', render: (c) => (c.last_booking_at ? fmtDate(c.last_booking_at) : '—'), nowrap: true }, { label: 'Total spent', right: true, render: (c) => inr(c.spent) }, { label: 'Happy Days', nowrap: true, render: (c) => (c.happy ? <>{c.happy.label}{c.happy.next ? ` · ${fmtDay(c.happy.next)}` : ''}<div className={'small ' + (c.happy.in_days !== null && c.happy.in_days <= 7 ? 'gold' : 'muted')}>{inDays(c.happy.in_days)}{c.happy.count > 1 ? ` · +${c.happy.count - 1} more` : ''}</div></> : '—') },
          { label: 'Joined', render: (c) => fmtDate(c.created_at), nowrap: true }]} />}
      </div>
      </>}
      {adding && <FormModal title="Add customer" size="lg" fields={customerFields} onClose={() => setAdding(false)} submitLabel="Add customer" onSubmit={async (v) => { const r = await post('/customers', v); toast('Customer added'); nav(`/admin/customers/${r.id}`); }} />}
    </>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const { can, reloadAlerts } = useAdmin();
  const nav = useNavigate();
  const { data: c, reload, error } = useData(`/customers/${id}`);
  const [modal, setModal] = useState(null);
  if (error) return <Empty icon="users" title="Customer not found" />;
  if (!c) return <Loading />;
  const edit = can('customers.edit');
  const docs = Object.fromEntries(c.docs.map((d) => [d.kind, d.file_id]));
  const setKyc = (status, note) => act(async () => { await post(`/customers/${id}/kyc`, { status, note }); setModal(null); reload(); reloadAlerts(); }, status === 'verified' ? 'KYC verified' : 'KYC updated');
  const removeDoc = async (kind, label) => { if (!(await confirmBox(`Delete the photo "${label}"? It is erased for good and cannot be brought back.`, { danger: true, yes: 'Delete photo' }))) return; act(async () => { await del(`/customers/${id}/docs/${kind}`); reload(); }, 'Photo deleted'); };
  const removeDigilocker = async () => { if (await confirmBox('Delete everything that came from DigiLocker for this customer? The licence file and photo are erased for good. The licence number and date of birth already filled in stay.', { danger: true, yes: 'Delete' })) act(async () => { await del(`/customers/${id}/digilocker`); reload(); }, 'DigiLocker details deleted'); };
  const setDoc = (kind, fileId) => act(async () => { await put(`/customers/${id}`, { docs: { [kind]: fileId } }); reload(); }, 'Document saved');
  const block = async () => {
    if (!c.blacklisted && !(await confirmBox(`Block ${c.name}? They will not be able to make new bookings.`, { danger: true, yes: 'Block customer' }))) return;
    act(async () => { await put(`/customers/${id}`, { blacklisted: c.blacklisted ? 0 : 1 }); reload(); }, c.blacklisted ? 'Customer unblocked' : 'Customer blocked');
  };
  const live = c.bookings.filter((b) => b.status !== 'cancelled');
  const dlDays = daysUntil(c.dl_expiry);
  return (
    <>
      <Link to="/admin/customers" className="row muted small" style={{ marginBottom: 12 }}><Icon name="chevL" size={15} />Customers</Link>
      <PageHead title={<>{c.name} <Badge value={c.kyc_status}>KYC {c.kyc_status}</Badge>{c.blacklisted ? <> <Badge tone="crit">Blocked</Badge></> : null}</>} sub={`${c.phone}${c.email ? ' · ' + c.email : ''}${c.has_login ? ' · uses the customer app' : ''}`}>
        <a className="btn" href={'tel:' + c.phone}><Icon name="phone" size={16} />Call</a>
        <a className="btn wa" href={waLink(c.phone)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />WhatsApp</a>
        {edit && <button className="btn" onClick={() => setModal('edit')}><Icon name="edit" size={16} />Edit</button>}
        {edit && <button className="btn danger" onClick={block}>{c.blacklisted ? 'Unblock' : 'Block'}</button>}
        {can('bookings.edit') && !c.blacklisted && <button className="btn primary" onClick={() => nav(`/admin/bookings?new=1&customer=${c.id}`)}><Icon name="calendar" size={16} />New booking</button>}
      </PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="calendar" label="Bookings" value={live.length} sub={`${live.filter((b) => b.status === 'active').length} running now`} />
          <Stat icon="wallet" label="Total paid" value={inrShort(live.reduce((s, b) => s + b.paid_amount, 0))} />
          <Stat icon="receipt" label="Balance due" value={inr(live.filter((b) => ['active', 'completed'].includes(b.status)).reduce((s, b) => s + Math.max(0, b.status === 'active' ? b.accrued_due : b.balance), 0))} />
          <Stat icon="shield" label="Deposit with us" value={inr(live.reduce((s, b) => s + b.deposit_held, 0))} />
        </div>
        <div className="card pad stack">
          <div className="row between wrap">
            <div><h3>KYC verification</h3><p className="small muted">{c.kyc_status === 'verified' ? `Verified ${fmtDateTime(c.kyc_verified_at)}` : c.kyc_note || 'Compare the photos with the original documents, then verify.'}</p></div>
            {edit && <div className="row">{c.kyc_status !== 'verified' && <button className="btn primary" onClick={() => setKyc('verified')}><Icon name="check" size={16} />Verify KYC</button>}
              {c.kyc_status !== 'rejected' && <button className="btn danger" onClick={() => setModal('reject')}>Reject</button>}</div>}
          </div>
          <KV items={[['Driving licence', c.dl_number], ['Licence valid till', c.dl_expiry ? <span className={dlDays < 30 ? 'warn' : ''}>{fmtDate(c.dl_expiry)}{dlDays < 0 ? ' (expired)' : ''}</span> : null], ['Aadhaar', c.aadhaar_number], ['Date of birth', fmtDate(c.dob)], ['Address', c.address], ['Emergency contact', c.emergency_name ? `${c.emergency_name} · ${c.emergency_phone || ''}` : null]]} />
          <div className="photo-grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>
            {KYC_DOCS.map(([k, l]) => (edit ? <div key={k} className="stack tight"><div style={{ position: 'relative' }}><PhotoInput label={l} value={docs[k]} onChange={(fid) => setDoc(k, fid)} />{docs[k] && <button type="button" className="photo-del" onClick={() => removeDoc(k, l)} aria-label={`Delete photo: ${l}`} title="Delete photo"><Icon name="trash" size={14} /></button>}</div>{docs[k] && <div className="row between tiny"><a className="gold" href={fileUrl(docs[k])} target="_blank" rel="noreferrer">Open full size</a><button type="button" className="linkbtn crit" onClick={() => removeDoc(k, l)}>Delete</button></div>}</div>
              : docs[k] ? <a key={k} className="photo has" href={fileUrl(docs[k])} target="_blank" rel="noreferrer"><img src={fileUrl(docs[k])} alt={l} /><span className="cap">{l}</span></a> : <div key={k} className="photo">{l}<br />not uploaded</div>))}
          </div>
          {c.digilocker && <div className="note stack tight">
            <div className="row between wrap"><b className="row"><Icon name="shield" size={16} />From DigiLocker · {fmtDateTime(c.digilocker.linked_at)}</b>{edit && <button type="button" className="linkbtn crit small" onClick={removeDigilocker}>Delete</button>}</div>
            <KV items={[['Name', c.digilocker.name], ['Date of birth', c.digilocker.dob ? fmtDate(c.digilocker.dob) : null], ['Aadhaar', c.digilocker.aadhaar_last4 ? `ending ${c.digilocker.aadhaar_last4}` : 'not shared'], ['Licence', c.digilocker.dl_number || 'not shared'], ['Name on licence', c.digilocker.dl_name], ['Licence valid till', c.digilocker.dl_expiry ? fmtDate(c.digilocker.dl_expiry) : null], ['Aadhaar address', c.digilocker.address]]} />
            {[c.digilocker.name, c.digilocker.dl_name].some((n) => n && !sameName(n, c.name)) && <b className="warn">The name in DigiLocker is different from "{c.name}". Check that these documents belong to this customer.</b>}
            <div className="row wrap">{docs.digilocker_dl && <a className="btn sm" href={fileUrl(docs.digilocker_dl)} target="_blank" rel="noreferrer">Open licence</a>}{docs.digilocker_photo && <a className="btn sm" href={fileUrl(docs.digilocker_photo)} target="_blank" rel="noreferrer">Open Aadhaar photo</a>}</div>
          </div>}
          {c.notes && <p className="muted small">Notes: {c.notes}</p>}
        </div>
        <HappyDays days={c.happy_days} edit={edit} addUrl={`/customers/${id}/happy-days`} removeUrl={(d) => `/happy-days/${d.id}`} onChange={reload}>
          <p className="small muted">Special dates for greetings and offers. Send them from <Link className="gold" to="/admin/customers?view=happy">Customers → Happy Days</Link>.</p>
        </HappyDays>
        <CustomerReferral id={id} edit={edit} />
        <div className="card">
          <div className="card-head"><h3>Rental history</h3></div>
          <Table rows={c.bookings} onRow={(b) => nav(`/admin/bookings/${b.id}`)} empty={<Empty icon="calendar" title="No bookings yet" />} columns={[
            { label: 'Booking', render: (b) => <b>{b.code}</b> }, { label: 'Vehicle', render: (b) => <>{b.brand} {b.model}<div className="small muted">{b.reg_no}</div></> }, { label: 'From', render: (b) => fmtDateTime(b.actual_start_at || b.start_at), nowrap: true },
            { label: 'Days', render: (b) => b.bill_days }, { label: 'Total', right: true, render: (b) => inr(b.total_amount) }, { label: 'Balance', right: true, render: (b) => inr(Math.max(0, b.balance)) }, { label: 'Status', render: (b) => <Badge value={b.status} /> }]} />
        </div>
      </div>
      {modal === 'edit' && <FormModal title="Edit customer" size="lg" fields={customerFields.filter((f) => f.name !== 'aadhaar_number' || !String(c.aadhaar_number || '').startsWith('X'))} initial={c} onClose={() => setModal(null)}
        onSubmit={async (v) => { const { docs: _d, bookings, has_login, ...body } = v; await put(`/customers/${id}`, body); setModal(null); reload(); toast('Customer saved'); }} />}
      {modal === 'reject' && <FormModal title="Reject KYC" size="sm" onClose={() => setModal(null)} submitLabel="Reject" fields={[{ name: 'note', label: 'Reason shown to the customer', type: 'textarea', full: true, required: true, placeholder: 'e.g. Licence photo is not clear. Please upload again.' }]} onSubmit={(v) => setKyc('rejected', v.note)} />}
    </>
  );
}
