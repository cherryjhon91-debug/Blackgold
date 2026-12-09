import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead, AlertRow } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, Loading, Stat, Table, Tabs, act, confirmBox, toast } from '../components/ui.jsx';
import { ExpiryBadge } from './Fleet.jsx';
import { post, put, del, fileUrl, useData } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtDay, daysUntil, cap, initials, DOC_TYPES } from '../lib/format.js';
import { docFields, maintFields } from './forms.js';

export function Maintenance() {
  const { can, alerts, reloadAlerts } = useAdmin();
  const { data, reload } = useData('/maintenance');
  const { data: vehicles } = useData('/vehicles');
  const [tab, setTab] = useState('open'); const [modal, setModal] = useState(null);
  if (!data) return <Loading />;
  const edit = can('maintenance.edit');
  const open = data.filter((m) => m.status !== 'done'); const done = data.filter((m) => m.status === 'done');
  const due = alerts.filter((a) => a.type === 'service');
  const month = new Date().toISOString().slice(0, 7);
  const refresh = (msg) => { setModal(null); reload(); reloadAlerts(); toast(msg); };
  const finish = (m) => act(async () => { await put(`/maintenance/${m.id}`, { status: 'done' }); refresh('Marked done and added to expenses'); });
  const remove = async (m) => { if (await confirmBox('Delete this maintenance record?', { danger: true, yes: 'Delete' })) { await del(`/maintenance/${m.id}`); refresh('Deleted'); } };
  return (
    <>
      <PageHead title="Maintenance" sub="Service schedule, repairs and what each vehicle costs to keep on the road.">{edit && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={16} />Schedule work</button>}</PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="wrench" label="Open jobs" value={open.length} sub={`${open.filter((m) => m.status === 'in_progress').length} in the workshop now`} />
          <Stat icon="alert" label="Service due by km / date" value={due.length} tone={due.length ? 'warn' : ''} />
          <Stat icon="receipt" label="Spent this month" value={inrShort(done.filter((m) => (m.done_date || '').startsWith(month)).reduce((s, m) => s + (m.cost || 0), 0))} />
          <Stat icon="calendar" label="Planned cost" value={inrShort(open.reduce((s, m) => s + (m.cost || 0), 0))} sub="Scheduled jobs" />
        </div>
        {due.length > 0 && <div className="card"><div className="card-head"><h3>Service due</h3><span className="small muted">Based on odometer and last service date</span></div>{due.map((a, i) => <AlertRow key={i} a={a} />)}</div>}
        <Tabs tabs={[['open', `Open (${open.length})`], ['done', `Completed (${done.length})`]]} value={tab} onChange={setTab} />
        <div className="card"><Table rows={tab === 'open' ? open : done} empty={<Empty icon="wrench" title={tab === 'open' ? 'Nothing scheduled' : 'No completed work yet'} />} columns={[
          { label: 'Vehicle', render: (m) => <Link to={`/admin/fleet/${m.vehicle_id}`}><b>{m.brand} {m.model}</b><div className="small muted">{m.reg_no}</div></Link> }, { label: 'Work', render: (m) => <>{m.title || cap(m.type)}<div className="small muted">{cap(m.type)}{m.vendor ? ' · ' + m.vendor : ''}</div></> },
          { label: tab === 'open' ? 'Scheduled' : 'Done on', render: (m) => <>{fmtDate(tab === 'open' ? m.scheduled_date : m.done_date)}{tab === 'open' && daysUntil(m.scheduled_date) < 0 && <div className="tiny crit">{-daysUntil(m.scheduled_date)} days late</div>}</>, nowrap: true },
          { label: 'Status', render: (m) => <Badge value={m.status} /> }, { label: 'Cost', right: true, render: (m) => (m.cost ? inr(m.cost) : '—') },
          { label: '', render: (m) => edit && <span className="row">{m.status !== 'done' && <button className="btn sm primary" onClick={() => finish(m)}>Done</button>}<button className="btn sm" onClick={() => setModal(m)}>Edit</button><button className="iconbtn" onClick={() => remove(m)} aria-label="Delete"><Icon name="trash" size={15} /></button></span> }]} /></div>
      </div>
      {modal && <FormModal title={modal.id ? 'Update maintenance' : 'Schedule maintenance'} fields={maintFields(vehicles)} initial={modal.id ? modal : undefined} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.id ? await put(`/maintenance/${modal.id}`, v) : await post('/maintenance', v); refresh('Maintenance saved'); }} />}
    </>
  );
}

export function Documents() {
  const { can, reloadAlerts } = useAdmin();
  const { data, reload } = useData('/vehicle-docs');
  const { data: vehicles } = useData('/vehicles');
  const [type, setType] = useState(''); const [only, setOnly] = useState('all'); const [modal, setModal] = useState(null);
  if (!data || !vehicles) return <Loading />;
  const edit = can('documents.edit');
  const expired = data.filter((d) => daysUntil(d.expiry_date) < 0); const soon = data.filter((d) => { const n = daysUntil(d.expiry_date); return n !== null && n >= 0 && n <= 30; });
  // Vehicles that have no insurance or pollution certificate on record at all.
  const missing = vehicles.filter((v) => v.status !== 'inactive').flatMap((v) => ['Insurance', 'Pollution (PUC)'].filter((t) => !data.some((d) => d.vehicle_id === v.id && d.type === t)).map((t) => ({ v, t })));
  const rows = data.filter((d) => (!type || d.type === type) && (only === 'all' || (only === 'expired' ? daysUntil(d.expiry_date) < 0 : soon.includes(d))));
  const refresh = (msg) => { setModal(null); reload(); reloadAlerts(); toast(msg); };
  return (
    <>
      <PageHead title="Documents" sub="Insurance, pollution, RC and other papers for every vehicle, with expiry alerts.">
        <select className="input" style={{ width: 180 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Document type"><option value="">All documents</option>{DOC_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        {edit && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={16} />Add / renew</button>}
      </PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="alert" label="Expired" value={expired.length} tone={expired.length ? 'crit' : ''} sub="Renew before the car goes out" />
          <Stat icon="clock" label="Expiring in 30 days" value={soon.length} tone={soon.length ? 'warn' : ''} sub={`About ${inrShort(soon.concat(expired).reduce((s, d) => s + (d.amount || 0), 0))} to renew`} />
          <Stat icon="file" label="Papers on record" value={data.length} sub={`${vehicles.length} vehicles`} />
          <Stat icon="info" label="Missing papers" value={missing.length} tone={missing.length ? 'warn' : ''} sub="Insurance or PUC not added" />
        </div>
        {missing.length > 0 && <div className="note">Not on record: {missing.slice(0, 8).map(({ v, t }) => `${v.reg_no} (${t})`).join(', ')}{missing.length > 8 ? ` and ${missing.length - 8} more` : ''}.</div>}
        <Tabs tabs={[['all', `All (${data.length})`], ['expired', `Expired (${expired.length})`], ['soon', `Expiring soon (${soon.length})`]]} value={only} onChange={setOnly} />
        <div className="card"><Table rows={rows} empty={<Empty icon="file" title="No documents here" />} columns={[
          { label: 'Vehicle', render: (d) => <Link to={`/admin/fleet/${d.vehicle_id}`}><b>{d.brand} {d.model}</b><div className="small muted">{d.reg_no}</div></Link> }, { label: 'Document', render: (d) => <>{d.type}<div className="small muted">{d.number || ''}</div></> },
          { label: 'Issued by', render: (d) => d.provider || '—' }, { label: 'Expiry', render: (d) => fmtDate(d.expiry_date), nowrap: true }, { label: 'Status', render: (d) => <ExpiryBadge date={d.expiry_date} /> },
          { label: 'Last paid', right: true, render: (d) => (d.amount ? inr(d.amount) : '—') },
          { label: '', render: (d) => <span className="row">{d.file_id && <a className="btn sm" href={fileUrl(d.file_id)} target="_blank" rel="noreferrer">View</a>}{edit && <button className="btn sm primary" onClick={() => setModal({ vehicle_id: d.vehicle_id, type: d.type, provider: d.provider })}>Renew</button>}</span> }]} /></div>
      </div>
      {modal && <FormModal title="Add / renew document" fields={docFields(vehicles, true)} initial={modal} onClose={() => setModal(null)} onSubmit={async (v) => { await post('/vehicle-docs', v); refresh('Document saved. Alerts updated.'); }} />}
    </>
  );
}

const COLS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
export function Tasks() {
  const { can, staff, user } = useAdmin();
  const { data, reload } = useData('/tasks');
  const [modal, setModal] = useState(null); const [who, setWho] = useState(''); const [over, setOver] = useState('');
  if (!data) return <Loading />;
  const manage = can('tasks.edit');
  const rows = data.filter((t) => !who || String(t.assigned_to) === who);
  const move = (id, status) => act(async () => { await put(`/tasks/${id}`, { status }); reload(); });
  const remove = async (t) => { if (await confirmBox('Delete this task?', { danger: true, yes: 'Delete' })) { await del(`/tasks/${t.id}`); setModal(null); reload(); } };
  const fields = [{ name: 'title', label: 'Task', required: true, full: true }, { name: 'description', label: 'Details', type: 'textarea', full: true },
    { name: 'assigned_to', label: 'Assign to', type: 'select', options: staff.map((s) => ({ value: s.id, label: `${s.name} (${s.role})` })), required: true, default: user.id }, { name: 'due_date', label: 'Due date', type: 'date' },
    { name: 'priority', label: 'Priority', type: 'select', options: ['high', 'normal', 'low'], default: 'normal', required: true }, { name: 'status', label: 'Status', type: 'select', options: COLS.map(([value, label]) => ({ value, label })), default: 'todo', required: true }];
  return (
    <>
      <PageHead title="Tasks" sub={manage ? 'Assign work to the team and follow it to done.' : 'Work assigned to you. Drag a card to update its status.'}>
        {manage && <select className="input" style={{ width: 190 }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Team member"><option value="">Everyone</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        {manage && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={16} />New task</button>}
      </PageHead>
      <div className="kanban" style={{ gridAutoColumns: 'minmax(280px,1fr)' }}>
        {COLS.map(([s, label]) => {
          const list = rows.filter((t) => t.status === s).slice(0, s === 'done' ? 20 : 200);
          return (
            <div key={s} className={'kcol' + (over === s ? ' over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver('')} onDrop={(e) => { setOver(''); const id = e.dataTransfer.getData('text/plain'); if (id) move(id, s); }}>
              <div className="kcol-head"><span>{label}</span><span className="dim small">{list.length}</span></div>
              <div className="kcol-body">
                {list.map((t) => {
                  const late = t.status !== 'done' && t.due_date && daysUntil(t.due_date) < 0;
                  return (
                    <div key={t.id} className="kcard" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)} onClick={() => manage && setModal(t)}>
                      <div className="row between top"><b style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>{t.title}</b>{t.priority === 'high' && <Badge value="high" />}</div>
                      {t.description && <div className="small muted" style={{ marginTop: 4 }}>{t.description}</div>}
                      <div className="row between tiny" style={{ marginTop: 10 }}><span className={late ? 'crit' : 'dim'}>{t.due_date ? (late ? 'Overdue · ' : 'Due ') + fmtDay(t.due_date) : 'No due date'}</span>
                        <span className="row" style={{ gap: 6 }}>{t.status !== 'done' && <button className="btn sm" style={{ height: 26, padding: '0 8px' }} onClick={(e) => { e.stopPropagation(); move(t.id, t.status === 'todo' ? 'doing' : 'done'); }}>{t.status === 'todo' ? 'Start' : 'Done'}</button>}{t.assignee && <span className="avatar" style={{ width: 22, height: 22, fontSize: 10 }} title={t.assignee}>{initials(t.assignee)}</span>}</span></div>
                    </div>
                  );
                })}
                {!list.length && <div className="dim small center" style={{ padding: 18 }}>Nothing here</div>}
              </div>
            </div>
          );
        })}
      </div>
      {modal && <FormModal title={modal.id ? 'Edit task' : 'New task'} fields={fields} initial={modal.id ? modal : undefined} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.id ? await put(`/tasks/${modal.id}`, v) : await post('/tasks', v); toast('Task saved'); setModal(null); reload(); }}>
        {modal.id && <button type="button" className="btn danger sm" style={{ alignSelf: 'start' }} onClick={() => remove(modal)}><Icon name="trash" size={14} />Delete task</button>}
      </FormModal>}
    </>
  );
}
