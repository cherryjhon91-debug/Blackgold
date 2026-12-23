import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, Loading, act } from '../components/ui.jsx';
import { api, put } from '../lib/api.js';
import { ago, fmtDateTime } from '../lib/format.js';

export const WA_KIND = { booking: ['New booking', 'good', 'calendar'], request: ['Wants a car', 'gold', 'car'], change: ['Change or cancel', 'warn', 'edit'], trouble: ['Urgent help', 'crit', 'alert'], agent: ['Wants to talk', 'info', 'phone'], message: ['Message', '', 'chat'], failed: ['Not delivered', 'crit', 'alert'] };
const HOW = { reply: 'Replied', booked: 'Became a booking', done: 'Marked done' };

// What customers asked for on WhatsApp. Refreshes by itself every few seconds.
export default function WaAlerts() {
  const { can, reloadWa, reloadAlerts } = useAdmin(); const edit = can('leads.edit');
  const [view, setView] = useState('new'); const [kind, setKind] = useState(''); const [rows, setRows] = useState(null); const [error, setError] = useState('');
  const load = () => api('/whatsapp/alerts?view=' + view).then((r) => { setRows(r); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { setRows(null); setKind(''); load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, [view]);
  const mark = (a, done) => act(async () => { await put('/whatsapp/alerts/' + a.id, { done }); await load(); reloadWa?.(); reloadAlerts?.(); }, done ? 'Marked done' : 'Moved back to open');
  const kinds = Object.keys(WA_KIND).filter((k) => rows?.some((a) => a.kind === k)); const shown = (rows || []).filter((a) => !kind || a.kind === kind);
  return (
    <>
      <div className="row between wrap" style={{ marginBottom: 14 }}>
        <div className="row wrap">{kinds.length > 1 && <><button className={'chip' + (!kind ? ' active' : '')} onClick={() => setKind('')}>All ({rows.length})</button>{kinds.map((k) => <button key={k} className={'chip' + (kind === k ? ' active' : '')} onClick={() => setKind(k)}>{WA_KIND[k][0]} ({rows.filter((a) => a.kind === k).length})</button>)}</>}</div>
        <button className="btn sm" onClick={() => setView(view === 'new' ? 'done' : 'new')}>{view === 'new' ? 'Show handled' : 'Back to open alerts'}</button>
      </div>
      {error && <div className="error" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
      {!rows ? !error && <Loading /> : !shown.length ? <div className="card"><Empty icon="check" title={view === 'new' ? 'No open alerts' : 'Nothing handled yet'}>{view === 'new' ? 'Bookings and requests customers send on WhatsApp appear here.' : 'Alerts you finish are kept here for 60 days.'}</Empty></div> : (
        <ul className="card wa-alerts">
          {shown.map((a) => { const [label, tone, icon] = WA_KIND[a.kind] || WA_KIND.message; return (
            <li key={a.id} className={a.kind === 'trouble' && view === 'new' ? 'urgent' : ''}>
              <span className="key-ico"><Icon name={icon} size={18} /></span>
              <div className="grow">
                <div className="row wrap" style={{ gap: 10 }}><b>{a.name || '+' + a.chat}</b><Badge tone={tone}>{label}</Badge><span className="tiny dim" title={fmtDateTime(a.updated_at)}>{ago(a.updated_at)}{a.messages > 1 ? ` · ${a.messages} messages` : ''}</span></div>
                <p>{a.body}</p>{a.detail && <p className="small muted">{a.detail}</p>}
                {view === 'done' && <p className="tiny dim">{a.done_how ? HOW[a.done_how] : `Booking ${a.booking_status === 'active' ? 'handed over' : a.booking_status}`}{a.done_by_name ? ` by ${a.done_by_name}` : ''}{a.done_at ? ` · ${fmtDateTime(a.done_at)}` : ''}</p>}
              </div>
              <div className="row wrap wa-acts">
                {a.booking_id && can('bookings.view') && <Link className="btn sm primary" to={`/admin/bookings/${a.booking_id}`}>Open {a.booking_code}</Link>}
                <Link className={'btn sm' + (a.booking_id ? '' : ' primary')} to={`/admin/whatsapp?chat=${a.chat}`}>{a.booking_id || view === 'done' ? 'Open chat' : 'Reply'}</Link>
                <a className="btn sm" href={`tel:+${a.chat}`}>Call</a>
                {edit && (view === 'new' ? <button className="btn sm" onClick={() => mark(a, true)}>Done</button> : a.done_how && <button className="btn sm" onClick={() => mark(a, false)}>Reopen</button>)}
              </div>
            </li>); })}
        </ul>
      )}
    </>
  );
}
