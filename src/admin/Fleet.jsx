import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import CarArt from '../components/CarArt.jsx';
import DamageMap from '../components/DamageMap.jsx';
import { Badge, Empty, FormModal, KV, Loading, Search, Stat, Table, Tabs, act, confirmBox, toast, ExportButton } from '../components/ui.jsx';
import { post, put, del, fileUrl, uploadFile, useData } from '../lib/api.js';
import { inr, inrShort, num, fmtDate, fmtDateTime, daysUntil, cap, CATEGORIES , ANGLES } from '../lib/format.js';
import { CarMoney } from './CarProfit.jsx';
import { vehicleFields, PAPERS, paperFields, docFields, maintFields, loanFields } from './forms.js';

export const ExpiryBadge = ({ date }) => {
  const d = daysUntil(date);
  if (d === null) return <span className="dim">—</span>;
  return <Badge tone={d < 0 ? 'crit' : d <= 30 ? 'warn' : 'good'}>{d < 0 ? `Expired ${-d}d ago` : d === 0 ? 'Expires today' : `${d} days left`}</Badge>;
};

// View buttons for a paper: one photo, or front and back.
export const DocLinks = ({ d }) => [[d.file_id, d.back_file_id ? 'Front' : 'View'], [d.back_file_id, 'Back']].filter(([f]) => f).map(([f, label]) => <a key={label} className="btn sm" href={fileUrl(f)} target="_blank" rel="noreferrer">{label}</a>);

// The vehicle form shows the photos of the newest record of each paper (the server sends the newest first).
const paperPhotos = (docs) => Object.fromEntries(PAPERS.flatMap((p) => { const d = docs.find((x) => x.type === p.type); return [[p.front, d?.file_id], [p.back, d?.back_file_id]]; }));
// Saves the paper photos that were changed in the vehicle form into the car's records, or starts a record.
// The car itself is already saved, so a paper that fails is named and the others still go through.
const savePapers = async (vehicleId, docs, x) => {
  const failed = [];
  for (const p of PAPERS) {
    const d = docs.find((y) => y.type === p.type); const body = { file_id: x[p.front] || null, back_file_id: x[p.back] || null };
    if (body.file_id === (d?.file_id || null) && body.back_file_id === (d?.back_file_id || null)) continue;
    try { if (d) await put(`/vehicle-docs/${d.id}`, body); else await post('/vehicle-docs', { ...body, vehicle_id: vehicleId, type: p.type, expiry_date: x[p.expiry], number: p.type === 'RC' ? x.reg_no : undefined }); }
    catch (e) { failed.push(`${p.type} (${e.message})`); }
  }
  if (failed.length) toast(`These photos were not saved: ${failed.join(', ')}. Add them again under Documents.`, 'error');
};

// The "Pickup location" box of a vehicle offers the locations set up in Fleet → Locations.
const withPlaces = (fields, places, current) => fields.map((f) => (f.name !== 'location' || !places?.length ? f : { ...f, type: 'select', required: true, default: places[0].name, hint: 'Add or rename locations in Fleet → Locations.',
  options: [...new Set([...places.map((l) => l.name), ...(current ? [current] : [])])].map((n) => ({ value: n, label: n })) }));

export function Vehicles() {
  const { can } = useAdmin();
  const nav = useNavigate();
  const { data, reload } = useData('/vehicles');
  const { data: places } = useData('/locations'); const [sp] = useSearchParams();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [cat, setCat] = useState(''); const [adding, setAdding] = useState(false); const [loc, setLoc] = useState(sp.get('loc') || '');
  if (!data) return <Loading />;
  const count = (s) => data.filter((v) => v.status === s).length;
  const rows = data.filter((v) => (!status || v.status === status) && (!cat || v.category === cat) && (!loc || v.location === loc) && (!q || `${v.brand} ${v.model} ${v.reg_no} ${v.rented_to || ''}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <PageHead title="Vehicles" sub={`${data.length} vehicles · ${count('rented')} on rent · ${count('available')} available · ${count('maintenance')} in workshop`}>
        <Search value={q} onChange={setQ} placeholder="Model, reg no, customer…" style={{ width: 240 }} />
        <select className="input" style={{ width: 160 }} value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location"><option value="">All locations</option>{(places || []).map((l) => <option key={l.id} value={l.name}>{l.name} ({l.vehicles})</option>)}</select>
        <select className="input" style={{ width: 160 }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
        <ExportButton name="vehicles" rows={rows} cols={[['Reg no', 'reg_no'], ['Brand', 'brand'], ['Model', 'model'], ['Variant', 'variant'], ['Category', 'category'], ['Status', 'status'], ['Rented to', 'rented_to'], ['Odometer', 'odometer'], ['Price per day', 'daily_rate'], ['Deposit', 'deposit'], ['Fuel', 'fuel'], ['Transmission', 'transmission'], ['Chassis no', 'chassis_no'], ['Engine no', 'engine_no'], ['FASTag', 'fastag_id'], ['GPS ID', 'gps_id']]} />
        {can('fleet.edit') && <button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add vehicle</button>}
      </PageHead>
      <Tabs tabs={[['', `All (${data.length})`], ['available', `Available (${count('available')})`], ['rented', `On rent (${count('rented')})`], ['maintenance', `Workshop (${count('maintenance')})`], ['inactive', `Inactive (${count('inactive')})`]]} value={status} onChange={setStatus} />
      {rows.length ? (
        <div className="grid auto" style={{ marginTop: 18 }}>
          {rows.map((v) => (
            <Link key={v.id} to={`/admin/fleet/${v.id}`} className="card hover" style={{ overflow: 'hidden' }}>
              <div className="car-stage" style={{ aspectRatio: '16/8' }}><CarArt vehicle={v} /><span className="tl"><Badge value={v.status} /></span><span className="pill tr">{v.reg_no}</span></div>
              <div className="stack tight" style={{ padding: '14px 16px 16px' }}>
                <div className="row between"><b>{v.brand} {v.model} <span className="muted" style={{ fontWeight: 400 }}>{v.variant}</span></b><b className="gold num">{inr(v.daily_rate)}</b></div>
                <div className="row between small muted"><span>{num(v.odometer)} km · {v.fuel} · {v.transmission}</span>{v.open_damages > 0 && <span className="warn">{v.open_damages} damage{v.open_damages > 1 ? 's' : ''}</span>}</div>
                {v.rented_to && <div className="small"><Icon name="user" size={13} /> {v.rented_to}</div>}
                <RecordMarks v={v} />
              </div>
            </Link>
          ))}
        </div>
      ) : <Empty icon="car" title="No vehicles match">Add your first vehicle to get started.</Empty>}
      {adding && <FormModal title="Add vehicle" size="lg" fields={[...withPlaces(vehicleFields, places), ...(can('documents.edit') ? paperFields() : [])]} onClose={() => setAdding(false)} submitLabel="Add vehicle" onSubmit={async (v) => { const r = await post('/vehicles', v); toast('Vehicle added'); if (can('documents.edit')) await savePapers(r.id, [], v); nav(`/admin/fleet/${r.id}`); }} />}
    </>
  );
}

// Photos are kept per model, so uploading once covers every vehicle of that model on the customer site.
// What the office should have on file for every car. Loan is optional (not every car is financed).
const RECORDS = [['Insurance', 'Insurance'], ['Pollution (PUC)', 'PUC'], ['RC', 'RC']];
const recordState = (v, docTypes) => [...RECORDS.map(([type, label]) => ({ label, ok: docTypes.includes(type), tab: 'docs' })), { label: 'Loan / EMI', ok: (v.loan_count ?? v.loans?.length) > 0, tab: 'loans', optional: true }, { label: 'Car photos', ok: (v.photo_count ?? v.photos?.length) > 0, tab: 'overview' }];
function RecordMarks({ v }) {
  return <div className="rec-marks">{recordState(v, String(v.doc_types || '').split(',')).map((r) => <span key={r.label} className={r.ok ? 'ok' : r.optional ? 'opt' : ''}>{r.ok ? '✓' : '○'} {r.label.replace(' / EMI', '').replace('Car photos', 'Photos')}</span>)}</div>;
}
function RecordChecklist({ v, go }) {
  const items = recordState(v, v.docs.map((d) => d.type)); const missing = items.filter((r) => !r.ok && !r.optional).length;
  return (
    <div className="card pad stack tight">
      <div className="row between"><h3>Records for this car</h3><Badge tone={missing ? 'warn' : 'good'}>{missing ? `${missing} missing` : 'Complete'}</Badge></div>
      {items.map((r) => (
        <div key={r.label} className="row between small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
          <span className={r.ok ? 'good' : r.optional ? 'muted' : 'warn'}>{r.ok ? '✓' : '○'} {r.label}{!r.ok && r.optional ? ' (only if financed)' : ''}</span>
          {r.tab !== 'overview' && <button className="btn sm" onClick={() => go(r.tab)}>{r.ok ? 'View' : 'Add'}</button>}
        </div>
      ))}
    </div>
  );
}

const AngleSelect = ({ p, url, reload }) => (
  <select className="photo-angle" value={p.angle || ''} aria-label="Which side this photo shows" onClick={(e) => e.stopPropagation()} onChange={(e) => act(async () => { await put(url, { angle: e.target.value }); reload(); }, 'Saved')}>
    <option value="">Side…</option>{ANGLES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
  </select>
);

// Takes evenly spaced still frames out of a walk-around video (done in the browser, nothing is installed).
async function videoFrames(file, count, onStep) {
  const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.preload = 'auto'; vid.src = URL.createObjectURL(file);
  const once = (ev) => new Promise((res, rej) => { vid.addEventListener(ev, res, { once: true }); vid.addEventListener('error', () => rej(new Error('This video could not be read. Please use an MP4 recorded on a phone.')), { once: true }); });
  await once('loadeddata');
  if (!Number.isFinite(vid.duration)) { vid.currentTime = 1e7; await once('seeked'); } // some recordings only learn their length after a seek to the end
  const dur = vid.duration; if (!(dur > 1)) throw new Error('The video is too short. Walk once around the car (15–30 seconds).');
  const k = Math.min(1, 1600 / Math.max(vid.videoWidth, vid.videoHeight)); const c = document.createElement('canvas'); c.width = Math.round(vid.videoWidth * k); c.height = Math.round(vid.videoHeight * k);
  const out = [];
  for (let i = 0; i < count; i++) {
    vid.currentTime = Math.min(dur - 0.05, (i / count) * dur + 0.02); await once('seeked');
    c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    out.push(new File([blob], `spin-${String(i + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' })); onStep?.(i + 1);
  }
  URL.revokeObjectURL(vid.src);
  return out;
}

// Photos of this one car. Each side has its own slot; whatever is uploaded here becomes the car's
// 360° walk-around on the customer site automatically — no extra step.
function CarPhotos({ v, edit, reload }) {
  const [busy, setBusy] = useState('');
  const outside = ANGLES.filter((a) => a.value !== 'interior');
  const send = async (files, angleOf, key) => {
    if (!files.length) return;
    setBusy(key);
    await act(async () => { for (const [i, f] of files.entries()) await post(`/vehicles/${v.id}/photos`, { file_id: await uploadFile(f, 'public'), angle: angleOf(i) }); }, `${files.length} photo${files.length > 1 ? 's' : ''} added to the 360° view`);
    setBusy(''); reload();
  };
  const pick = (e) => { const files = [...e.target.files]; e.target.value = ''; return files; };
  // one photo into a named side
  const addSide = (angle) => (e) => send(pick(e).slice(0, 1), () => angle, angle);
  // several photos taken while walking around the car, in order: up to 8 are spread over the sides,
  // more than that are kept in order as frames of a smooth spin
  const addMany = (e) => {
    const files = pick(e).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })); const n = files.length;
    send(files, (i) => (n <= outside.length ? outside[Math.floor((i * outside.length) / n)].value : null), 'many');
  };
  // a walk-around video becomes the 360° view: 36 frames are taken out of it and replace the previous 360° set
  const addVideo = async (e) => {
    const file = pick(e)[0]; if (!file) return;
    setBusy('video 0');
    await act(async () => {
      const files = await videoFrames(file, 36, (i) => setBusy(`video ${i}`));
      for (const p of v.photos.filter((x) => !x.angle)) await del(`/vehicle-photos/${p.id}`);
      for (const [i, f] of files.entries()) { setBusy(`upload ${i + 1}`); await post(`/vehicles/${v.id}/photos`, { file_id: await uploadFile(f, 'public'), angle: null }); }
    }, '360° view created from the video');
    setBusy(''); reload();
  };
  const clearSpin = async () => { if (await confirmBox('Remove the 360° view of this car? The single photos stay.', { danger: true, yes: 'Remove 360°' })) { await act(async () => { for (const p of v.photos.filter((x) => !x.angle)) await del(`/vehicle-photos/${p.id}`); }, '360° view removed'); reload(); } };
  const remove = async (p) => { if (await confirmBox('Remove this photo?', { danger: true, yes: 'Remove' })) { await del(`/vehicle-photos/${p.id}`); reload(); } };
  const cover = (p) => edit && p.file_id !== v.image_file_id && act(async () => { await post(`/vehicle-photos/${p.id}/cover`); reload(); }, 'Cover photo changed');
  const Tile = ({ p }) => (
    <div className="photo has" style={{ cursor: edit ? 'pointer' : 'default' }} onClick={() => cover(p)}>
      <img src={fileUrl(p.file_id, 480)} alt={ANGLES.find((x) => x.value === p.angle)?.label || 'Photo'} loading="lazy" />
      {p.file_id === v.image_file_id && <span className="cap top">Cover</span>}
      {edit && <AngleSelect p={p} url={`/vehicle-photos/${p.id}`} reload={reload} />}
      {edit && <button className="photo-x" onClick={(e) => { e.stopPropagation(); remove(p); }} aria-label="Remove photo"><Icon name="x" size={13} /></button>}
    </div>
  );
  const used = new Set(); const first = (angle) => { const p = v.photos.find((x) => x.angle === angle && !used.has(x.id)); if (p) used.add(p.id); return p; };
  const slots = ANGLES.map((a) => [a, first(a.value)]); const loose = v.photos.filter((p) => !used.has(p.id));
  const spin = loose.length >= 8 ? loose : []; const rest = spin.length ? [] : loose; // 8+ unlabelled photos in a row are the 360° set
  const sides = slots.filter(([a, p]) => p && a.value !== 'interior').length + rest.length;
  const working = busy.startsWith('video') ? `Reading the video… ${busy.split(' ')[1]} / 36` : busy.startsWith('upload') ? `Saving… ${busy.split(' ')[1]} / 36` : '';
  return (
    <div className="card pad stack">
      <div className="row between top" style={{ gap: 10 }}>
        <div><h3>360° view and photos of this car · {v.reg_no}</h3><span className="small muted">Customers first see the 360° view, then the single photos. Tap a single photo to make it the cover.</span></div>
        <Badge tone={spin.length ? 'good' : sides ? 'warn' : ''}>{spin.length ? `360° ready · ${spin.length} frames` : sides ? `${sides} side photo${sides > 1 ? 's' : ''} · no 360° yet` : 'No photos yet'}</Badge>
      </div>
      <div className="spin-box">
        {spin.length ? <img src={fileUrl(spin[0].file_id)} alt="First frame of the 360° view" /> : <div className="spin-empty"><b>360°</b></div>}
        <div className="stack tight" style={{ flex: 1, minWidth: 0 }}>
          <b>{spin.length ? 'This car has a 360° view' : 'Make the 360° view from a video'}</b>
          <span className="small muted">Stand a few steps away, start recording and walk one full circle around the car (15–30 seconds), keeping the whole car in the picture. Upload that video here — the 360° view is made from it automatically and shown first on the car's page.</span>
          {edit && <div className="row wrap">
            <label className="btn primary sm" style={{ cursor: 'pointer' }}><input type="file" accept="video/*" onChange={addVideo} style={{ display: 'none' }} disabled={!!busy} /><Icon name="camera" size={15} />{working || (spin.length ? 'Replace with a new video' : 'Upload walk-around video')}</label>
            {spin.length > 0 && !busy && <button className="btn sm danger" onClick={clearSpin}>Remove 360°</button>}
          </div>}
        </div>
      </div>
      <h4 style={{ margin: 0 }}>Single photos, side by side</h4>
      <div className="photo-grid">
        {slots.map(([a, p]) => (p ? <Tile key={a.value} p={p} /> : edit && (
          <label className="photo" key={a.value}><input type="file" accept="image/*" capture="environment" onChange={addSide(a.value)} /><span>{busy === a.value ? 'Uploading…' : <><Icon name="camera" size={18} /><br />{a.label}</>}</span></label>
        )))}
        {rest.map((p) => <Tile key={p.id} p={p} />)}
      </div>
      {edit && <label className="btn" style={{ alignSelf: 'start', cursor: 'pointer' }}><input type="file" accept="image/*" multiple onChange={addMany} style={{ display: 'none' }} /><Icon name="image" size={16} />{busy === 'many' ? 'Uploading…' : 'Upload several photos at once'}</label>}
      <span className="small dim">Several photos taken in order around the car: up to 8 are placed on the sides above; more than 8 become a 360° view.</span>
    </div>
  );
}

function ModelPhotos({ v, edit, reload }) {
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    await act(async () => { for (const f of files) await post('/model-photos', { brand: v.brand, model: v.model, variant: v.variant, file_id: await uploadFile(f, 'public') }); }, `${files.length} photo${files.length > 1 ? 's' : ''} added`);
    setBusy(false); reload();
  };
  const remove = async (p) => { if (await confirmBox('Remove this photo from the customer site?', { danger: true, yes: 'Remove' })) { await del(`/model-photos/${p.id}`); reload(); } };
  return (
    <div className="card pad stack">
      <div><h3>Photos of {v.brand} {v.model} {v.variant}</h3><span className="small muted">Shown to customers for every vehicle of this model. The first photo is the cover. Landscape photos look best.</span></div>
      <div className="photo-grid">
        {v.model_photos.map((p, i) => (
          <div className="photo has" key={p.id} style={{ cursor: 'default' }}>
            <img src={fileUrl(p.file_id, 480)} alt={`Photo ${i + 1}`} loading="lazy" />
            {i === 0 && <span className="cap top">Cover</span>}
            {edit && <AngleSelect p={p} url={`/model-photos/${p.id}`} reload={reload} />}
            {edit && <button className="photo-x" onClick={() => remove(p)} aria-label="Remove photo"><Icon name="x" size={13} /></button>}
          </div>
        ))}
        {edit && <label className="photo"><input type="file" accept="image/*" multiple onChange={add} /><span>{busy ? 'Uploading…' : <><Icon name="camera" size={20} /><br />Add photos</>}</span></label>}
      </div>
      {!v.model_photos.length && !edit && <span className="small dim">No photos yet — the illustration is shown.</span>}
    </div>
  );
}

export function VehicleDetail() {
  const { data: places } = useData('/locations'); // for the edit form
  const { id } = useParams();
  const { can, reloadAlerts } = useAdmin();
  const nav = useNavigate();
  const { data: v, reload, error } = useData(`/vehicles/${id}`);
  const [sp] = useSearchParams(); const [tab, setTab] = useState(sp.get('tab') === 'money' && can('analytics.view') ? 'money' : 'overview'); const [modal, setModal] = useState(null);
  if (error) return <Empty icon="car" title="Vehicle not found" />;
  if (!v) return <Loading />;
  const edit = can('fleet.edit');
  const done = (msg) => { setModal(null); reload(); reloadAlerts(); toast(msg); };
  const openDamages = v.damages.filter((d) => d.status === 'open');
  const kmLeft = (v.service_interval_km || 10000) - (v.odometer - (v.last_service_km || 0));
  const latestDoc = (type) => v.docs.find((d) => d.type === type);
  const repair = (d) => act(async () => { await put(`/damages/${d.id}`, { status: d.status === 'open' ? 'repaired' : 'open' }); reload(); }, 'Updated');
  const removeDoc = async (d) => { if (await confirmBox(`Delete this ${d.type} record?`, { danger: true, yes: 'Delete' })) { await del(`/vehicle-docs/${d.id}`); reload(); } };
  return (
    <>
      <Link to="/admin/fleet" className="row muted small" style={{ marginBottom: 12 }}><Icon name="chevL" size={15} />Vehicles</Link>
      <PageHead title={<>{v.brand} {v.model} <Badge value={v.status} /></>} sub={`${v.reg_no} · ${v.variant || ''} · ${v.color || ''} · ${v.year || ''}`}>
        {edit && v.status !== 'rented' && <select className="input" style={{ width: 170 }} value={v.status} aria-label="Status" onChange={(e) => act(async () => { await put(`/vehicles/${id}`, { status: e.target.value }); reload(); }, 'Status updated')}>{['available', 'maintenance', 'inactive'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select>}
        {edit && <button className="btn" onClick={() => setModal({ kind: 'edit' })}><Icon name="edit" size={16} />Edit</button>}
        {edit && v.status !== 'rented' && <button className="btn danger" onClick={async () => { if (await confirmBox(`Remove ${v.brand} ${v.model} (${v.reg_no}) from the fleet? Its papers, loan and photos are removed too.`, { danger: true, yes: 'Remove vehicle' })) act(async () => { await del(`/vehicles/${id}`); nav('/admin/fleet'); }, 'Vehicle removed'); }}>Remove</button>}
        {can('bookings.edit') && v.status === 'available' && <button className="btn primary" onClick={() => nav('/admin/bookings?new=1')}><Icon name="calendar" size={16} />Book</button>}
      </PageHead>
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Stat icon="wallet" label="Total Business earned" value={inrShort(v.revenue)} sub={`${v.bookings.filter((b) => b.status !== 'cancelled').length} bookings`} />
        <Stat icon="receipt" label="Spent on it" value={inrShort(v.expenses)} sub="Service, papers, EMI" />
        <Stat icon="gauge" label="Odometer" value={`${num(v.odometer)} km`} sub={kmLeft <= 0 ? 'Service overdue' : `${num(kmLeft)} km to next service`} tone={kmLeft <= 500 ? 'warn' : ''} />
        <Stat icon="shield" label="Insurance" value={latestDoc('Insurance') ? fmtDate(latestDoc('Insurance').expiry_date) : 'Not added'} sub={latestDoc('Insurance') ? `${daysUntil(latestDoc('Insurance').expiry_date)} days left` : 'Add the policy'} tone={!latestDoc('Insurance') || daysUntil(latestDoc('Insurance').expiry_date) <= 30 ? 'warn' : ''} />
      </div>
      <Tabs tabs={[['overview', 'Overview'], ...(can('analytics.view') ? [['money', 'Income & expenses']] : []), ['docs', `Documents (${v.docs.length})`], ['maint', `Maintenance (${v.maintenance.length})`], ...(can('loans.view') ? [['loans', `Loan (${v.loans.length})`]] : []), ['damages', `Damage (${openDamages.length})`], ['bookings', `Bookings (${v.bookings.length})`]]} value={tab} onChange={setTab} />
      <div style={{ marginTop: 18 }}>
        {tab === 'overview' && (
          <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)' }}>
            <div className="stack" style={{ alignSelf: 'start' }}>
              <div className="card" style={{ overflow: 'hidden' }}><div className="car-stage"><CarArt vehicle={v} glow /></div></div>
              <RecordChecklist v={v} go={setTab} />
              <CarPhotos v={v} edit={edit} reload={reload} />
              <ModelPhotos v={v} edit={edit} reload={reload} />
            </div>
            <div className="card pad"><KV items={[['Own or attached', { own: 'Own car', attached: 'Attached car' }[v.ownership] || 'Not marked yet'], ['Owner', v.owner_name], ['Owner phone', v.owner_phone], ['Owner address', v.owner_address], ['With us since', v.owner_since ? fmtDate(v.owner_since) : null], ['Payment to owner', v.owner_terms], ['Owner notes', v.owner_notes], ['Price per day', inr(v.daily_rate)], ['Deposit', inr(v.deposit)], ['Km per day', v.km_per_day], ['Extra km', inr(v.extra_km_rate) + '/km'], ['Category', cap(v.category)], ['Transmission', v.transmission], ['Fuel', v.fuel], ['Seats', v.seats],
              ['Last service', v.last_service_date ? `${fmtDate(v.last_service_date)} · ${num(v.last_service_km)} km` : '—'], ['Service interval', `${num(v.service_interval_km)} km / ${v.service_interval_days} days`], ['Purchased', fmtDate(v.purchase_date)], ['Purchase price', v.purchase_price ? inr(v.purchase_price) : '—'],
              ['Chassis no.', v.chassis_no], ['Engine no.', v.engine_no], ['FASTag', v.fastag_id], ['GPS device', v.gps_id], ['Location', v.location]]} /></div>
          </div>
        )}
        {tab === 'money' && <CarMoney vehicle={v} onChange={reload} />}
        {tab === 'docs' && (
          <div className="card">
            <div className="card-head"><h3>Papers</h3>{can('documents.edit') && <button className="btn sm primary" onClick={() => setModal({ kind: 'doc' })}><Icon name="plus" size={14} />Add / renew</button>}</div>
            <Table rows={v.docs} empty={<Empty icon="file" title="No documents yet">Add insurance, pollution certificate and RC to get expiry alerts.</Empty>} columns={[
              { label: 'Document', render: (d) => <b>{d.type}</b> }, { label: 'Number', render: (d) => d.number || '—' }, { label: 'Issued by', render: (d) => d.provider || '—' }, { label: 'Expiry', render: (d) => fmtDate(d.expiry_date), nowrap: true },
              { label: 'Status', render: (d) => <ExpiryBadge date={d.expiry_date} /> }, { label: 'Amount', right: true, render: (d) => (d.amount ? inr(d.amount) : '—') },
              { label: '', render: (d) => <span className="row"><DocLinks d={d} />{can('documents.edit') && <><button className="btn sm ghost" onClick={() => setModal({ kind: 'doc', row: d })}>Edit</button><button className="iconbtn" onClick={() => removeDoc(d)} aria-label="Delete"><Icon name="trash" size={15} /></button></>}</span> }]} />
          </div>
        )}
        {tab === 'maint' && (
          <div className="card">
            <div className="card-head"><h3>Service & repairs</h3>{can('maintenance.edit') && <button className="btn sm primary" onClick={() => setModal({ kind: 'maint' })}><Icon name="plus" size={14} />Add</button>}</div>
            <Table rows={v.maintenance} onRow={can('maintenance.edit') ? (m) => setModal({ kind: 'maint', row: m }) : undefined} empty={<Empty icon="wrench" title="No maintenance recorded" />} columns={[
              { label: 'Work', render: (m) => <><b>{m.title || cap(m.type)}</b><div className="small muted">{cap(m.type)}{m.vendor ? ' · ' + m.vendor : ''}</div></> }, { label: 'Date', render: (m) => fmtDate(m.done_date || m.scheduled_date), nowrap: true },
              { label: 'Odometer', render: (m) => (m.odometer ? num(m.odometer) + ' km' : '—') }, { label: 'Status', render: (m) => <Badge value={m.status} /> }, { label: 'Cost', right: true, render: (m) => (m.cost ? inr(m.cost) : '—') }]} />
          </div>
        )}
        {tab === 'loans' && (
          <div className="stack">
            {can('loans.edit') && <div><button className="btn primary" onClick={() => setModal({ kind: 'loan' })}><Icon name="plus" size={16} />Add loan</button></div>}
            {v.loans.length ? v.loans.map((l) => (
              <div key={l.id} className="card pad stack">
                <div className="row between wrap"><div><h3>{l.lender}</h3><span className="small muted">A/c {l.account_no || '—'} · {l.interest_rate || '—'}% · {l.tenure_months} months</span></div><Badge value={l.status} /></div>
                <KV items={[['EMI', inr(l.emi_amount)], ['Loan amount', inr(l.principal)], ['Paid', `${l.paid_count} of ${l.tenure_months} · ${inr(l.paid_amount)}`], ['Remaining', inr(l.pending_amount)], ['Next EMI', l.next_due ? fmtDate(l.next_due.due_date) : 'Closed']]} />
                <div className="seg"><div style={{ flex: l.paid_count, background: 'var(--s3)' }} /><div style={{ flex: Math.max(0.01, l.tenure_months - l.paid_count), background: 'var(--line2)' }} /></div>
                <Link to="/admin/loans" className="small gold">Open in Loans & EMI to pay instalments →</Link>
              </div>
            )) : <div className="card"><Empty icon="bank" title="No loan on this vehicle" /></div>}
          </div>
        )}
        {tab === 'damages' && (
          <div className="card pad stack loose">
            <DamageMap readOnly existing={openDamages} value={[]} />
            <Table rows={v.damages} empty={<Empty icon="check" title="No damage on record" />} columns={[
              { label: 'Damage', render: (d) => <><b>{cap(d.type)}</b> · {cap(d.severity)}<div className="small muted">{d.note}</div></> }, { label: 'Booking', render: (d) => (d.booking_id ? <Link className="gold" to={`/admin/bookings/${d.booking_id}`}>{d.code}</Link> : '—') },
              { label: 'Found', render: (d) => fmtDateTime(d.created_at), nowrap: true }, { label: 'Cost', right: true, render: (d) => (d.cost ? inr(d.cost) : '—') }, { label: 'Status', render: (d) => <Badge value={d.status} /> },
              { label: '', render: (d) => <span className="row">{d.file_id && <a className="btn sm" href={fileUrl(d.file_id)} target="_blank" rel="noreferrer">Photo</a>}{edit && <button className="btn sm" onClick={() => repair(d)}>{d.status === 'open' ? 'Mark repaired' : 'Reopen'}</button>}</span> }]} />
          </div>
        )}
        {tab === 'bookings' && (
          <div className="card"><Table rows={v.bookings} onRow={(b) => nav(`/admin/bookings/${b.id}`)} empty={<Empty icon="calendar" title="No bookings yet" />} columns={[
            { label: 'Booking', render: (b) => <b>{b.code}</b> }, { label: 'Customer', render: (b) => b.customer_name }, { label: 'From', render: (b) => fmtDateTime(b.actual_start_at || b.start_at), nowrap: true }, { label: 'Days', render: (b) => b.bill_days },
            { label: 'Km', render: (b) => (b.end_km ? num(b.end_km - b.start_km) : '—') }, { label: 'Total', right: true, render: (b) => inr(b.total_amount) }, { label: 'Status', render: (b) => <Badge value={b.status} /> }]} /></div>
        )}
      </div>
      {modal?.kind === 'edit' && <FormModal title="Edit vehicle" size="lg" fields={[...withPlaces(vehicleFields, places, v.location).filter((f) => f.name !== 'status'), ...(can('documents.edit') ? paperFields(v.docs) : [])]} initial={{ ...v, ...paperPhotos(v.docs) }} onClose={() => setModal(null)} onSubmit={async (x) => { const { docs, loans, maintenance, damages, bookings, revenue, expenses, status, ...body } = x; await put(`/vehicles/${id}`, body); if (can('documents.edit')) await savePapers(v.id, v.docs, x); done('Vehicle saved'); }} />}
      {modal?.kind === 'doc' && <FormModal title={modal.row ? 'Edit document' : 'Add / renew document'} fields={docFields(null, !modal.row)} initial={modal.row} onClose={() => setModal(null)}
        onSubmit={async (x) => { modal.row ? await put(`/vehicle-docs/${modal.row.id}`, x) : await post('/vehicle-docs', { ...x, vehicle_id: v.id }); done('Document saved'); }} />}
      {modal?.kind === 'maint' && <FormModal title={modal.row ? 'Update maintenance' : 'Add maintenance'} fields={maintFields(null)} initial={modal.row || { odometer: v.odometer }} onClose={() => setModal(null)}
        onSubmit={async (x) => { modal.row ? await put(`/maintenance/${modal.row.id}`, x) : await post('/maintenance', { ...x, vehicle_id: v.id }); done('Maintenance saved'); }} />}
      {modal?.kind === 'loan' && <FormModal title="Add loan" fields={loanFields(null, true)} onClose={() => setModal(null)} onSubmit={async (x) => { await post('/loans', { ...x, vehicle_id: v.id }); done('Loan added'); }} />}
    </>
  );
}
