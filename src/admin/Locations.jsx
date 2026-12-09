// Pickup locations (branches). Every vehicle belongs to one; customers choose a location on the website.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, Loading, act, confirmBox, toast } from '../components/ui.jsx';
import { post, put, del, useData } from '../lib/api.js';

const fields = [
  { name: 'name', label: 'Location name', required: true, placeholder: 'e.g. Hyderabad', hint: 'Short name customers will see and choose.' },
  { name: 'phone', label: 'Phone at this location', placeholder: '+91 …' },
  { name: 'address', label: 'Full pickup address', type: 'textarea', full: true, required: true },
  { name: 'hours', label: 'Pickup hours', placeholder: '6 am – 10 pm, all days' },
  { name: 'map_url', label: 'Google Maps link', placeholder: 'https://maps.app.goo.gl/…', hint: 'Open the place in Google Maps → Share → Copy link.' },
  { name: 'active', label: 'Shown to customers', type: 'select', required: true, default: '1', options: [{ value: '1', label: 'Yes' }, { value: '0', label: 'No — hidden for now' }] },
];

export default function Locations() {
  const { can } = useAdmin();
  const { data, reload } = useData('/locations');
  const [modal, setModal] = useState(null);
  if (!data) return <Loading />;
  const edit = can('fleet.edit');
  const save = async (v) => { if (modal.id) await put(`/locations/${modal.id}`, v); else await post('/locations', v); toast(modal.id ? 'Location saved' : 'Location added'); setModal(null); reload(); };
  const remove = async (l) => { if (await confirmBox(`Remove the location “${l.name}”?`, { danger: true, yes: 'Remove' })) act(async () => { await del(`/locations/${l.id}`); reload(); }, 'Location removed'); };
  return (
    <>
      <PageHead title="Locations" sub="The places where customers pick up and return cars. Each vehicle is kept at one location.">
        {edit && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={16} />Add location</button>}
      </PageHead>
      {!data.length ? <div className="card"><Empty icon="pin" title="No locations yet">Add your first pickup location.</Empty></div> : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
          {data.map((l) => (
            <article className="card pad stack" key={l.id}>
              <div className="row between wrap"><h3 className="row" style={{ gap: 8, margin: 0 }}><Icon name="pin" size={18} style={{ color: 'var(--gold)' }} />{l.name}</h3><Badge tone={l.active ? 'good' : ''}>{l.active ? 'Shown to customers' : 'Hidden'}</Badge></div>
              <p className="muted small" style={{ margin: 0, whiteSpace: 'pre-line' }}>{l.address || 'No address added yet — customers will not know where to come.'}</p>
              <div className="small stack tight">
                {l.phone && <span><Icon name="phone" size={14} /> <a href={`tel:${l.phone}`} className="gold">{l.phone}</a></span>}
                {l.hours && <span className="muted"><Icon name="clock" size={14} /> {l.hours}</span>}
                {l.map_url && <a href={l.map_url} target="_blank" rel="noreferrer" className="gold">Open in Google Maps ↗</a>}
              </div>
              <div className="row between wrap" style={{ marginTop: 'auto' }}>
                <Link to={`/admin/fleet?loc=${encodeURIComponent(l.name)}`} className="btn sm"><Icon name="car" size={15} />{l.vehicles} vehicle{l.vehicles === 1 ? '' : 's'} · {l.available} available</Link>
                {edit && <span className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => setModal({ ...l, active: String(l.active) })}>Edit</button>{l.vehicles === 0 && <button className="btn sm danger" onClick={() => remove(l)}>Remove</button>}</span>}
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="small dim" style={{ marginTop: 14 }}>To move a car to another location, open the car in Vehicles → Edit → Pickup location. Renaming a location here renames it on all its vehicles. A location can be removed only when no vehicle is kept there.</p>
      {modal && <FormModal title={modal.id ? `Edit ${modal.name}` : 'Add location'} fields={fields} initial={modal.id ? modal : undefined} onClose={() => setModal(null)} submitLabel={modal.id ? 'Save location' : 'Add location'} onSubmit={save} />}
    </>
  );
}
