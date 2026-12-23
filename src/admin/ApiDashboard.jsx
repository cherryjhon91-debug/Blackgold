import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import { ApiKeys } from './Setup.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Loading, Modal, act, confirmBox, toast } from '../components/ui.jsx';
import { api, post, put, useData } from '../lib/api.js';
import { fmtDate, fmtDateTime } from '../lib/format.js';

const TONE = { live: 'good', test: 'warn', partial: 'warn', error: 'crit', saved: 'info', off: '' };
const lastRun = (t) => (t.length > 10 ? fmtDateTime(t) : fmtDate(t));

// Every outside service on one page: is it connected, do its keys work, and which automations run on it.
export default function ApiDashboard() {
  const { can, reloadAlerts } = useAdmin(); const edit = can('settings.edit');
  const { data, error, reload } = useData('/connections');
  const { data: s, reload: reloadSettings } = useData('/settings');
  const [open, setOpen] = useState(null); const [busy, setBusy] = useState('');
  if (error && !data) return <div className="error" role="alert">{error}</div>;
  if (!data || !s) return <Loading />;
  const { services, automations } = data;
  const test = async (id) => { const r = await post(`/connections/${id}/test`); toast(r.message, r.ok ? 'ok' : 'error'); return r; };
  const run = (id, fn) => async () => { setBusy(id); await act(fn); await reload(); reloadAlerts?.(); setBusy(''); };
  const testAll = run('all', async () => {
    let good = 0; const wrong = [];
    for (const x of services.filter((y) => y.testable)) { try { (await post(`/connections/${x.id}/test`)).ok ? good++ : wrong.push(x.name); } catch { wrong.push(x.name); } }
    toast(wrong.length ? `Needs attention: ${wrong.join(', ')}` : `All ${good} working`, wrong.length ? 'error' : 'ok');
  });
  // Saving tests the new keys at once, so a wrong paste is noticed now and not by a customer.
  const save = async (v) => {
    await put('/settings', v); toast('Saved'); await reloadSettings();
    const { id } = open;
    if ((await api('/connections')).services.find((x) => x.id === id)?.testable) await act(() => test(id));
    await reload(); reloadAlerts?.();
  };
  const flip = async (a) => { if (!a.on && !(await confirmBox(a.ask, { yes: 'Turn on' }))) return; run(a.id, () => put(`/connections/automation/${a.id}`, { on: !a.on }))(); };
  const ready = services.filter((x) => x.group === 'required' && x.state === 'live').length; const need = services.filter((x) => x.group === 'required').length;
  const running = automations.filter((a) => a.on && !a.waiting).length; const broken = services.filter((x) => ['error', 'partial'].includes(x.state)).length;

  const card = (x) => (
    <section key={x.id} className="card pad api-card" aria-label={x.name}>
      <div className="row between"><span className="key-ico"><Icon name={x.icon} size={18} /></span><Badge tone={TONE[x.state]}>{x.label}</Badge></div>
      <h3>{x.name}</h3><p className="muted small">{x.does}</p>
      {x.detail && <p className="small">{x.detail}</p>}
      {x.check && <p className={'small ' + (x.check.ok ? 'dim' : 'crit')}>{x.check.message}<br /><span className="tiny dim">Checked {fmtDateTime(x.check.at)}</span></p>}
      {x.manual && x.state === 'saved' && <p className="tiny dim">{x.manual}</p>}
      <div className="row wrap api-acts">
        {x.tab ? <Link className="btn sm" to={`/admin/settings?tab=${x.tab}`}>{x.state === 'off' ? 'Link phone' : 'Manage'}</Link> : <button className={'btn sm' + (edit && x.state === 'off' && x.group === 'required' ? ' primary' : '')} onClick={() => setOpen(x)}>{!edit ? 'View' : x.state === 'off' ? 'Connect' : 'Edit keys'}</button>}
        {x.testable && <button className="btn sm" disabled={!!busy} onClick={run(x.id, () => test(x.id))}>{busy === x.id ? 'Testing…' : 'Test'}</button>}
      </div>
    </section>
  );
  return (
    <>
      <PageHead title="API Dashboard" sub="Connect the outside services, test their keys and see which automations are running."><button className="btn" disabled={!!busy || !services.some((x) => x.testable)} onClick={testAll}><Icon name="plug" size={16} />{busy === 'all' ? 'Testing…' : 'Test all'}</button></PageHead>
      <div className="api-sum"><span><b>{ready} of {need}</b> needed services working</span><span><b>{running} of {automations.length}</b> automations running</span>{broken > 0 && <span className="crit"><b>{broken}</b> need{broken === 1 ? 's' : ''} attention</span>}</div>
      <h2 className="api-h">Needed to run the business</h2><div className="api-grid">{services.filter((x) => x.group === 'required').map(card)}</div>
      <h2 className="api-h">Optional</h2><div className="api-grid">{services.filter((x) => x.group === 'optional').map(card)}</div>
      <h2 className="api-h">Automations</h2>
      <div className="card"><ul className="api-auto">
        {automations.map((a) => (
          <li key={a.id}>
            <div className="grow"><b>{a.name}</b><div className="small muted">{a.when}{a.last ? ` · last: ${lastRun(a.last)}` : ''}</div></div>
            <Badge tone={!a.on ? '' : a.waiting ? 'warn' : 'good'}>{!a.on ? 'Off' : a.waiting ? `Needs ${a.waiting}` : 'Running'}</Badge>
            {a.link && <Link className="btn sm ghost" to={a.link} aria-label={`Settings: ${a.name}`}>Settings</Link>}
            {a.toggle && edit && <button className="btn sm" role="switch" aria-checked={a.on} aria-label={a.name} disabled={!!busy} onClick={() => flip(a)}>{a.on ? 'Turn off' : 'Turn on'}</button>}
          </li>
        ))}
      </ul></div>
      {open && <Modal title={open.name} size="lg" onClose={() => setOpen(null)}><ApiKeys s={s} edit={edit} save={save} only={open.id} /></Modal>}
    </>
  );
}
