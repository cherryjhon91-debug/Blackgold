// The list of a customer's special dates, with a small form to add more. Used in the customer's KYC page and by the team.
import { useState } from 'react';
import Icon from './icons.jsx';
import { act, confirmBox } from './ui.jsx';
import { post, del } from '../lib/api.js';
import { fmtDate, fmtDay } from '../lib/format.js';

const IDEAS = ['Birthday', 'Wedding anniversary', "Spouse's birthday", "Child's birthday", "Parent's birthday"];
export const inDays = (n) => (n === null || n === undefined ? 'passed' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

export default function HappyDays({ days = [], addUrl, removeUrl, onChange, edit = true, children }) {
  const empty = { label: '', date: '', yearly: 1 };
  const [v, setV] = useState(empty); const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault(); setBusy(true);
    await act(async () => { await post(addUrl, v); setV(empty); await onChange(); }, 'Happy day added'); setBusy(false);
  };
  const remove = async (d) => { if (await confirmBox(`Remove "${d.label}" (${fmtDay(d.date)})?`, { danger: true, yes: 'Remove' })) act(async () => { await del(removeUrl(d)); await onChange(); }, 'Happy day removed'); };
  return (
    <div className="card pad stack happy">
      <div className="row top"><span className="step-n"><Icon name="gift" size={20} /></span><div><h3>Happy Days</h3>{children}</div></div>
      {days.length > 0 && <ul className="happy-list">{days.map((d) => (
        <li key={d.id}>
          <span className="grow"><b>{d.label}</b><span className="small muted">{d.yearly ? `${fmtDay(d.date)} · every year` : fmtDate(d.date)}</span></span>
          <span className={'small ' + (d.in_days !== null && d.in_days <= 7 ? 'gold' : 'dim')}>{inDays(d.in_days)}</span>
          {edit && <button type="button" className="iconbtn" onClick={() => remove(d)} aria-label={`Remove ${d.label}`} title="Remove"><Icon name="trash" size={16} /></button>}
        </li>))}</ul>}
      {!days.length && !edit && <p className="small muted">No happy days added.</p>}
      {edit && (
        <form className="happy-add" onSubmit={add}>
          <div className="field"><label htmlFor="hd-label">Occasion</label><input id="hd-label" className="input" list="hd-ideas" required maxLength={60} placeholder="Birthday, anniversary…" autoComplete="off" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} />
            <datalist id="hd-ideas">{IDEAS.map((x) => <option key={x} value={x} />)}</datalist></div>
          <div className="field"><label htmlFor="hd-date">Date</label><input id="hd-date" className="input" type="date" required min="1900-01-01" max="2100-12-31" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></div>
          <label className="check"><input type="checkbox" checked={!!v.yearly} onChange={(e) => setV({ ...v, yearly: e.target.checked ? 1 : 0 })} />Every year</label>
          <button className="btn primary" disabled={busy}><Icon name="plus" size={16} />{busy ? 'Adding…' : 'Add day'}</button>
        </form>
      )}
    </div>
  );
}
