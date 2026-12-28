// Own cars and attached cars, beside each other: on the dashboard (short) and on their own page (every detail).
// An attached car belongs to someone else and runs with the company, so its owner's details are kept with it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, ExportButton, FormModal, Loading, Search, act, confirmBox, toast } from '../components/ui.jsx';
import { post, put, useData } from '../lib/api.js';
import { cap, fmtDate, inr } from '../lib/format.js';
import { ownerFields } from './forms.js';

export const OWNERSHIP = { own: 'Own car', attached: 'Attached car' };
const OWNER_KEYS = ['ownership', ...ownerFields().map((f) => f.name)];

export function OwnerModal({ v, ownership, onClose, onSaved }) {
  const kind = ownership || v.ownership || 'own';
  const initial = Object.fromEntries(OWNER_KEYS.map((k) => [k, v[k]]));
  return <FormModal title={`${v.brand} ${v.model} · ${v.reg_no}`} fields={[{ name: 'year', label: 'Car year', type: 'number' }, ...ownerFields(true)]} initial={{ ...initial, year: v.year, ownership: kind }} onClose={onClose}
    onSubmit={async (x) => { await put(`/vehicles/${v.id}`, { year: x.year, ...Object.fromEntries(OWNER_KEYS.map((k) => [k, x[k]])) }); toast('Saved'); onSaved(); }} />;
}

function Car({ v, full, edit, onEdit }) {
  const lines = [['Owner', v.owner_name || (v.ownership === 'own' ? 'Company' : 'Not added')], ['Phone', v.owner_phone && <a className="gold" href={`tel:${v.owner_phone}`}>{v.owner_phone}</a>],
    ...(full ? [['Address', v.owner_address], [v.ownership === 'attached' ? 'Attached since' : 'Owned since', v.owner_since && fmtDate(v.owner_since)], ['Payment to owner', v.owner_terms], ['Notes', v.owner_notes],
      ['Colour', v.color], ['Fuel', [v.fuel, v.transmission].filter(Boolean).join(' · ')], ['Location', v.location], ['Price per day', inr(v.daily_rate)]] : [])].filter(([, x]) => x);
  return (
    <div className="own-car">
      <div className="own-top"><Link to={`/admin/fleet/${v.id}`}><b>{v.brand} {v.model}</b>{v.variant ? <span className="muted"> {v.variant}</span> : null}<div className="small muted">{v.reg_no} · {v.year || 'Year not added'}</div></Link>
        {edit && <button className="iconbtn" onClick={() => onEdit(v)} aria-label={`Edit owner details of ${v.reg_no}`} title="Edit owner details"><Icon name="edit" size={15} /></button>}</div>
      <dl>{lines.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>
      <Badge value={v.status} />
    </div>
  );
}

export function OwnershipBoard({ full }) {
  const { can } = useAdmin(); const edit = can('fleet.edit');
  const { data, error, reload } = useData('/vehicles');
  const [q, setQ] = useState(''); const [modal, setModal] = useState(null);
  if (error) return <div className="error" role="alert">{error}</div>;
  if (!data) return <Loading />;
  const hit = (v) => !q || `${v.brand} ${v.model} ${v.variant || ''} ${v.reg_no} ${v.year || ''} ${v.owner_name || ''} ${v.owner_phone || ''}`.toLowerCase().includes(q.toLowerCase());
  const of = (k) => data.filter((v) => (v.ownership || '') === k);
  const unmarked = of(''); const shownUnmarked = unmarked.filter(hit);
  const markOwn = (v) => act(async () => { await put(`/vehicles/${v.id}`, { ownership: 'own' }); reload(); }, `${v.reg_no} marked as own car`);
  const restOwn = async () => { if (await confirmBox(`Mark the remaining ${unmarked.length} cars as own cars of the company? You can change any car later.`, { yes: 'Mark as own' })) act(async () => { await post('/vehicles/mark-rest-own'); reload(); }, 'Marked as own cars'); };
  const column = (k, title, empty) => {
    const cars = of(k); const rows = cars.filter(hit);
    return <section className={'card own-col ' + k} aria-label={title}><div className="card-head"><h3>{title}</h3><b className="num own-count">{cars.length}</b></div>
      <div className={full ? '' : 'own-scroll'}>{rows.length ? rows.map((v) => <Car key={v.id} v={v} full={full} edit={edit} onEdit={(x) => setModal({ v: x })} />) : <Empty icon="car" title={cars.length ? 'No car matches' : 'None yet'}>{cars.length ? null : empty}</Empty>}</div></section>;
  };
  return (
    <div className="stack">
      {full && <div className="row wrap"><Search value={q} onChange={setQ} placeholder="Car, reg no, owner, phone…" style={{ width: 280 }} />
        <ExportButton name="own-and-attached-cars" rows={data.filter(hit)} cols={[['Type', (v) => OWNERSHIP[v.ownership] || 'Not marked'], ['Reg no', 'reg_no'], ['Brand', 'brand'], ['Model', 'model'], ['Variant', 'variant'], ['Year', 'year'], ['Owner', 'owner_name'], ['Owner phone', 'owner_phone'], ['Owner address', 'owner_address'], ['Since', 'owner_since'], ['Payment to owner', 'owner_terms'], ['Notes', 'owner_notes'], ['Status', 'status'], ['Location', 'location']]} /></div>}
      {unmarked.length > 0 && (
        <div className="card">
          <div className="card-head wrap"><div><h3>Not marked yet ({unmarked.length})</h3><p className="small muted">{edit ? 'Mark the attached cars first, then set the rest as own in one tap.' : 'Someone who can edit vehicles must mark these cars.'}</p></div>{edit && <button className="btn sm" onClick={restOwn}>Mark the rest as own</button>}</div>
          <div className="own-scroll short">{shownUnmarked.map((v) => <div key={v.id} className="own-mark"><Link to={`/admin/fleet/${v.id}`}><b>{v.brand} {v.model}</b><div className="small muted">{v.reg_no} · {v.year || 'Year not added'} · {cap(v.status)}</div></Link>
            {edit && <span className="row"><button className="btn sm" onClick={() => markOwn(v)}>Own</button><button className="btn sm primary" onClick={() => setModal({ v, ownership: 'attached' })}>Attached</button></span>}</div>)}</div>
        </div>
      )}
      <div className="own-grid">{column('own', 'Own cars', 'Cars that belong to the company.')}{column('attached', 'Attached cars', 'Cars of other owners that run with us.')}</div>
      {modal && <OwnerModal {...modal} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </div>
  );
}

export default function Ownership() {
  return <><PageHead title="Own & attached cars" sub="Which cars belong to the company, which are attached, and who owns them." /><OwnershipBoard full /></>;
}
