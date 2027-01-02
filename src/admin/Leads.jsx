import { openLink } from '../lib/ios.js';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, Loading, Modal, Search, Table, act, confirmBox, toast, ExportButton } from '../components/ui.jsx';
import { post, put, del, useData } from '../lib/api.js';
import { ago, cap, fmtDateTime, initials, LEAD_SOURCES, LEAD_STATUSES, toLocalInput, toISO, waLink } from '../lib/format.js';

const SOURCE_ICON = { whatsapp: 'chat', instagram: 'camera', facebook: 'megaphone', google: 'search', website: 'home', 'walk-in': 'user', referral: 'users', call: 'phone' };
const leadFields = (staff, campaigns) => [
  { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true },
  { name: 'source', label: 'Source', type: 'select', options: LEAD_SOURCES, required: true, default: 'walk-in' }, { name: 'campaign_id', label: 'Ad campaign', type: 'select', options: campaigns.map((c) => ({ value: c.id, label: c.name })), placeholder: 'None' },
  { name: 'interest', label: 'Interested in', placeholder: 'e.g. Thar, any SUV' }, { name: 'need_days', label: 'For how many days', type: 'number', min: 1 },
  { name: 'assigned_to', label: 'Assigned to', type: 'select', options: staff.map((s) => ({ value: s.id, label: `${s.name} (${s.role})` })), placeholder: 'Unassigned' },
  { name: 'follow_up_at', label: 'Follow up at', type: 'datetime-local' }, { name: 'message', label: 'Notes', type: 'textarea', full: true },
];

export default function Leads() {
  const { can, staff } = useAdmin();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(''); const [source, setSource] = useState(''); const [view, setView] = useState('board'); const [over, setOver] = useState('');
  const { data, reload } = useData(`/leads?q=${encodeURIComponent(q)}&source=${source}`);
  const { data: campaigns } = useData(can('marketing.view') ? '/campaigns' : null);
  const edit = can('leads.edit');
  const open = params.get('open'); const adding = params.get('new');
  const close = () => setParams({});
  const move = (id, status) => act(async () => { await put(`/leads/${id}`, { status }); reload(); });
  // Closed leads pile up for ever; the board shows only the most recent of them.
  const column = (s) => { const rows = (data || []).filter((l) => l.status === s); return ['converted', 'lost'].includes(s) ? rows.slice(0, 25) : rows; };
  return (
    <>
      <PageHead title="Leads" sub="WhatsApp, Instagram and Facebook ad enquiries land here automatically. Walk-ins and calls can be added by hand.">
        <Search value={q} onChange={setQ} placeholder="Name or number…" style={{ width: 210 }} />
        <select className="input" style={{ width: 150 }} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">All sources</option>{LEAD_SOURCES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select>
        <button className="btn" onClick={() => setView(view === 'board' ? 'list' : 'board')} aria-label="Switch view"><Icon name={view === 'board' ? 'list' : 'grid'} size={16} />{view === 'board' ? 'List' : 'Board'}</button>
        <ExportButton name="leads" rows={data || []} cols={[['Created', (l) => fmtDateTime(l.created_at)], ['Name', 'name'], ['Mobile', 'phone'], ['Source', 'source'], ['Campaign', 'campaign'], ['Status', 'status'], ['Interested in', 'interest'], ['Days', 'need_days'], ['Assigned to', 'assignee'], ['Message', 'message'], ['Lost reason', 'lost_reason']]} />
        {edit && <button className="btn primary" onClick={() => setParams({ new: 1 })}><Icon name="plus" size={16} />Add lead</button>}
      </PageHead>
      {!data ? <Loading /> : view === 'board' ? (
        <div className="kanban">
          {LEAD_STATUSES.map((s) => {
            const rows = column(s); const total = data.filter((l) => l.status === s).length;
            return (
              <div key={s} className={'kcol' + (over === s ? ' over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver('')}
                onDrop={(e) => { setOver(''); const id = e.dataTransfer.getData('text/plain'); if (id && edit) move(id, s); }}>
                <div className="kcol-head"><Badge value={s} /><span className="dim small">{total}</span></div>
                <div className="kcol-body">
                  {rows.map((l) => (
                    <div key={l.id} className="kcard" draggable={edit} onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)} onClick={() => setParams({ open: l.id })}>
                      <div className="row between"><b className="ellipsis">{l.name}</b><span className="tiny dim nowrap">{ago(l.updated_at || l.created_at)}</span></div>
                      <div className="small muted ellipsis" style={{ margin: '3px 0 8px' }}>{l.message || l.interest || l.phone}</div>
                      <div className="row between tiny"><span className="row muted" style={{ gap: 5 }}><Icon name={SOURCE_ICON[l.source] || 'inbox'} size={13} />{cap(l.source)}</span>{l.assignee ? <span className="avatar" style={{ width: 22, height: 22, fontSize: 10 }} title={l.assignee}>{initials(l.assignee)}</span> : <span className="dim">Unassigned</span>}</div>
                    </div>
                  ))}
                  {!rows.length && <div className="dim small center" style={{ padding: 18 }}>No leads</div>}
                  {total > rows.length && <button className="btn sm ghost" onClick={() => setView('list')}>+{total - rows.length} older</button>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card"><Table rows={data} onRow={(l) => setParams({ open: l.id })} columns={[
          { label: 'Lead', render: (l) => <><b>{l.name}</b><div className="small muted">{l.phone}</div></> }, { label: 'Source', render: (l) => <>{cap(l.source)}{l.campaign && <div className="tiny dim">{l.campaign}</div>}</> },
          { label: 'Interest', render: (l) => l.interest || '—' }, { label: 'Status', render: (l) => <Badge value={l.status} /> }, { label: 'Assigned', render: (l) => l.assignee || '—' }, { label: 'Updated', render: (l) => ago(l.updated_at || l.created_at), nowrap: true }]} /></div>
      )}
      {adding && <FormModal title="Add lead" onClose={close} fields={leadFields(staff, campaigns || [])} submitLabel="Add lead"
        onSubmit={async (v) => { await post('/leads', { ...v, follow_up_at: toISO(v.follow_up_at) }); toast('Lead added'); close(); reload(); }} />}
      {open && <LeadModal id={open} staff={staff} campaigns={campaigns || []} edit={edit} onClose={() => { close(); reload(); }} />}
    </>
  );
}

function LeadModal({ id, staff, campaigns, edit, onClose }) {
  const { data: l, reload } = useData(`/leads/${id}`);
  const { company, can } = useAdmin();
  const nav = useNavigate();
  const [note, setNote] = useState(''); const [editing, setEditing] = useState(false); const [lost, setLost] = useState(false);
  useEffect(() => { setNote(''); }, [id]);
  if (!l) return <Modal title="Lead" onClose={onClose}><Loading /></Modal>;
  const save = (patch, msg) => act(async () => { await put(`/leads/${id}`, patch); await reload(); }, msg);
  const addNote = (kind = 'note') => note.trim() && act(async () => { await post(`/leads/${id}/events`, { body: note, kind }); setNote(''); await reload(); });
  const sendWa = async () => {
    if (!note.trim()) return openLink(waLink(l.phone));
    // Use the Cloud API when it is set up; otherwise open WhatsApp with the text ready and log it.
    try { await post(`/leads/${id}/whatsapp`, { text: note }); toast('Sent on WhatsApp'); setNote(''); reload(); }
    catch { addNote('message_out'); openLink(waLink(l.phone, note)); }
  };
  const book = async () => {
    const r = await post(`/leads/${id}/convert`);
    nav(`/admin/bookings?new=1&customer=${r.customer_id}&lead=${id}`);
  };
  const remove = async () => { if (await confirmBox('Delete this lead permanently?', { danger: true, yes: 'Delete' })) { await del(`/leads/${id}`); onClose(); } };
  if (editing) return <FormModal title="Edit lead" onClose={() => setEditing(false)} initial={{ ...l, follow_up_at: toLocalInput(l.follow_up_at) }} fields={leadFields(staff, campaigns)}
    onSubmit={async (v) => { await put(`/leads/${id}`, { ...v, follow_up_at: toISO(v.follow_up_at), events: undefined }); await reload(); setEditing(false); }} />;
  if (lost) return <FormModal title="Mark as lost" size="sm" onClose={() => setLost(false)} submitLabel="Mark lost"
    fields={[{ name: 'lost_reason', label: 'Why did we lose it?', type: 'select', full: true, required: true, options: ['Price too high', 'No response', 'Booked elsewhere', 'Dates not available', 'No licence / KYC', 'Just enquiring', 'Other'] }]}
    onSubmit={async (v) => { await put(`/leads/${id}`, { status: 'lost', ...v }); await reload(); setLost(false); }} />;
  const icon = { message_in: 'chat', message_out: 'chat', status: 'trend', call: 'phone', note: 'edit' };
  return (
    <Modal title={<span className="row"><span className="avatar">{initials(l.name)}</span>{l.name}</span>} size="lg" onClose={onClose}
      footer={edit && <><button className="btn ghost danger" onClick={remove}><Icon name="trash" size={16} /></button><button className="btn" onClick={() => setEditing(true)}><Icon name="edit" size={16} />Edit</button>
        {l.status !== 'lost' && l.status !== 'converted' && <button className="btn danger" onClick={() => setLost(true)}>Lost</button>}
        {can('bookings.edit') && <button className="btn primary" onClick={book}><Icon name="calendar" size={16} />Create booking</button>}</>}>
      <div className="grid g2 cols-side" style={{ gap: 24 }}>
        <div className="stack">
          <div className="row wrap">
            <a className="btn sm" href={'tel:' + l.phone}><Icon name="phone" size={14} />{l.phone}</a>
            <a className="btn sm wa" href={waLink(l.phone)} target="_blank" rel="noreferrer"><Icon name="chat" size={14} />WhatsApp</a>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {LEAD_STATUSES.filter((s) => s !== 'lost').map((s) => <button key={s} disabled={!edit} className={'chip' + (l.status === s ? ' active' : '')} style={{ height: 30, padding: '0 11px', fontSize: 12.5, textTransform: 'capitalize' }} onClick={() => save({ status: s })}>{s}</button>)}
            {l.status === 'lost' && <Badge value="lost">Lost · {l.lost_reason}</Badge>}
          </div>
          <div className="kv" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div><span>Source</span><b>{cap(l.source)}</b></div><div><span>Campaign</span><b>{l.campaign || '—'}</b></div>
            <div><span>Interested in</span><b>{l.interest || '—'}</b></div><div><span>Duration</span><b>{l.need_days ? l.need_days + ' days' : '—'}</b></div>
            <div><span>Created</span><b>{fmtDateTime(l.created_at)}</b></div><div><span>Follow up</span><b className={l.follow_up_at && new Date(l.follow_up_at) < new Date() ? 'warn' : ''}>{l.follow_up_at ? fmtDateTime(l.follow_up_at) : '—'}</b></div>
          </div>
          <div className="field"><label htmlFor="asg">Assigned to</label>
            <select id="asg" className="input" disabled={!edit} value={l.assigned_to || ''} onChange={(e) => save({ assigned_to: e.target.value || null }, 'Assigned')}><option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}</select></div>
          <div className="field"><label htmlFor="fu">Next follow-up</label><input id="fu" className="input" type="datetime-local" disabled={!edit} defaultValue={toLocalInput(l.follow_up_at)} onBlur={(e) => e.target.value !== toLocalInput(l.follow_up_at) && save({ follow_up_at: toISO(e.target.value) }, 'Follow-up saved')} /></div>
        </div>
        <div className="stack">
          <h4>Conversation & notes</h4>
          {edit && (
            <div className="stack tight">
              <textarea className="input" rows={2} placeholder="Type a reply or a note…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note or reply" />
              <div className="row"><button className="btn sm" onClick={() => addNote('note')}>Save note</button><button className="btn sm" onClick={() => addNote('call')}><Icon name="phone" size={14} />Log call</button><button className="btn sm wa" onClick={sendWa}><Icon name="chat" size={14} />Send on WhatsApp</button></div>
            </div>
          )}
          <div className="timeline" style={{ maxHeight: 380, overflowY: 'auto' }}>
            {l.events.map((e) => (
              <div key={e.id} className={'tl-item ' + (e.kind === 'message_in' ? 'in' : e.kind === 'message_out' ? 'out' : '')}>
                <span className="tl-dot"><Icon name={icon[e.kind] || 'edit'} size={13} /></span>
                <div className="grow"><div className="bubble">{e.body}</div><div className="tiny dim" style={{ marginTop: 3 }}>{e.kind === 'message_in' ? 'Customer' : e.user_name || 'System'} · {ago(e.created_at)}</div></div>
              </div>
            ))}
            {!l.events.length && <Empty icon="chat" title="No activity yet" />}
          </div>
        </div>
      </div>
    </Modal>
  );
}
