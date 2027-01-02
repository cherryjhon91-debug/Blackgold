import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './icons.jsx';
import { STATUS_TONE, STATUS_LABEL, cap } from '../lib/format.js';
import { uploadFile, fileUrl } from '../lib/api.js';

/* Toasts and confirm dialog: call toast('Saved') or await confirmBox('Delete?') from anywhere. */
let pushToast = () => {};
let askConfirm = () => Promise.resolve(false);
export const toast = (msg, type = 'ok') => pushToast(msg, type);
export const confirmBox = (message, opts) => askConfirm(message, opts);
// Runs an action, shows the result as a toast, and returns true on success.
export async function act(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); return true; } catch (e) { toast(e.message, 'error'); return false; }
}

export function UiHost() {
  const [toasts, setToasts] = useState([]);
  const [ask, setAsk] = useState(null);
  useEffect(() => {
    pushToast = (msg, type) => {
      const id = Math.random();
      setToasts((t) => [...t, { id, msg, type }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 5000 : 2600);
    };
    askConfirm = (message, opts = {}) => new Promise((resolve) => setAsk({ message, resolve, ...opts }));
  }, []);
  const answer = (v) => { ask.resolve(v); setAsk(null); };
  return (
    <>
      <div className="toasts" role="status">
        {toasts.map((t) => <div key={t.id} className={'toast ' + t.type}><Icon name={t.type === 'error' ? 'alert' : 'check'} size={16} />{t.msg}</div>)}
      </div>
      {ask && (
        <Modal title={ask.title || 'Please confirm'} size="sm" onClose={() => answer(false)}
          footer={<><button className="btn ghost" onClick={() => answer(false)}>Cancel</button><button className={'btn ' + (ask.danger ? 'danger' : 'primary')} onClick={() => answer(true)} autoFocus>{ask.yes || 'Yes, continue'}</button></>}>
          <p className="muted">{ask.message}</p>
        </Modal>
      )}
    </>
  );
}

export function Modal({ title, children, footer, onClose, size = '' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'modal ' + size} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head"><h3>{title}</h3><button className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>, document.body);
}

export const Badge = ({ value, tone, children }) => <span className={'badge ' + (tone ?? STATUS_TONE[value] ?? '')}>{children || STATUS_LABEL[value] || cap(value)}</span>;
export const Loading = () => <div className="spinner" role="progressbar" aria-label="Loading" />;
export const Empty = ({ icon = 'inbox', title = 'Nothing here yet', children }) => (
  <div className="empty"><Icon name={icon} size={34} /><div style={{ fontWeight: 600, color: 'var(--muted)' }}>{title}</div>{children && <div className="small" style={{ marginTop: 4 }}>{children}</div>}</div>
);
export const Stat = ({ icon, label, value, sub, tone }) => (
  <div className="card stat">
    <div className="lbl">{icon && <span className="ic"><Icon name={icon} size={16} /></span>}{label}</div>
    <div className={'val num ' + (tone || '')}>{value}</div>
    {sub && <div className="sub">{sub}</div>}
  </div>
);
export const Tabs = ({ tabs, value, onChange }) => (
  <div className="tabs" role="tablist">
    {tabs.map((t) => { const [v, l] = Array.isArray(t) ? t : [t, cap(t)]; return <button key={v} role="tab" aria-selected={value === v} className={'tab' + (value === v ? ' active' : '')} onClick={() => onChange(v)}>{l}</button>; })}
  </div>
);
export const Search = ({ value, onChange, placeholder = 'Search…', style }) => (
  <div className="searchbox" style={style}><Icon name="search" size={16} /><input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
);
export const KV = ({ items }) => (
  <div className="kv">{items.filter(Boolean).map(([k, v]) => <div key={k}><span>{k}</span><b>{v === null || v === undefined || v === '' ? '—' : v}</b></div>)}</div>
);

/* Table: columns = [{ key, label, render?, right? }] */
// Downloads the rows on screen as a sheet that opens in Excel / Google Sheets. cols: [[heading, key or (row) => value]]
export function ExportButton({ name, rows, cols }) {
  const save = () => {
    const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.map(([h]) => cell(h)).join(','), ...rows.map((r) => cols.map(([, k]) => cell(typeof k === 'function' ? k(r) : r[k])).join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); // Safari reads the file a moment later
  };
  return <button className="btn" onClick={save} disabled={!rows?.length} title="Download as a sheet for Excel"><Icon name="file" size={16} />Excel</button>;
}

export function Table({ columns, rows, onRow, empty }) {
  if (!rows?.length) return empty || <Empty />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>{columns.map((c) => <th key={c.label} className={c.right ? 'right' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} className={onRow ? 'click' : ''} onClick={onRow ? () => onRow(r) : undefined}>
              {columns.map((c) => <td key={c.label} className={(c.right ? 'right num ' : '') + (c.nowrap ? 'nowrap' : '')}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* One upload tile. Tapping it asks how to add the photo: take it with the camera, or pick it from the gallery / files. */
export function PhotoInput({ label, value, onChange, visibility = 'private' }) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const cam = useRef(null); const gal = useRef(null);
  const pick = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setBusy(true);
    try { onChange(await uploadFile(f, visibility)); } catch (err) { toast(err.message, 'error'); }
    setBusy(false); e.target.value = '';
  };
  useEffect(() => {
    if (!ask) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setAsk(false); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [ask]);
  const open = (ref) => { setAsk(false); ref.current?.click(); };
  return (
    <>
      <button type="button" className={'photo' + (value ? ' has' : '')} onClick={() => !busy && setAsk(true)} aria-haspopup="dialog">
        {value ? <img src={fileUrl(value)} alt="" /> : busy ? <span>Uploading…</span> : <span><Icon name="camera" size={20} /><br />{label}</span>}
        {value && <span className="cap">{busy ? 'Uploading…' : label}</span>}
        {value && !busy && <span className="photo-edit" aria-hidden="true"><Icon name="edit" size={13} /></span>}
        {value && <span className="sr-only">Change photo</span>}
      </button>
      <input ref={cam} type="file" accept="image/*" capture="environment" onChange={pick} hidden />
      <input ref={gal} type="file" accept="image/*,application/pdf" onChange={pick} hidden />
      {ask && createPortal(
        <div className="sheet-back" onClick={() => setAsk(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={`Add photo: ${label}`} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" aria-hidden="true" />
            <div className="sheet-title">{label}</div>
            <button type="button" className="sheet-opt" onClick={() => open(cam)} autoFocus><span className="sheet-ico"><Icon name="camera" size={22} /></span><span><b>Take a photo</b><small>Open the camera</small></span><Icon name="chevR" size={18} /></button>
            <button type="button" className="sheet-opt" onClick={() => open(gal)}><span className="sheet-ico"><Icon name="image" size={22} /></span><span><b>Choose from gallery</b><small>Pick a saved photo or file</small></span><Icon name="chevR" size={18} /></button>
            <button type="button" className="btn sheet-cancel" onClick={() => setAsk(false)}>Cancel</button>
          </div>
        </div>, document.body)}
    </>
  );
}

/* Schema-driven form. fields: [{ name, label, type, options, required, full, show(values), hint, placeholder }] */
// A password box with an eye button to show or hide what was typed.
function PasswordInput(props) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw"><input {...props} type={show ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eyeOff' : 'eye'} size={18} /></button></div>
  );
}

export function Field({ f, value, set }) {
  const common = { id: 'f-' + f.name, className: 'input', required: f.required, placeholder: f.placeholder, value: value ?? '', onChange: (e) => set(f.name, e.target.value), disabled: f.disabled };
  let control;
  if (f.type === 'select') {
    control = (
      <select {...common}>
        {!f.required || value === undefined || value === null || value === '' ? <option value="">{f.placeholder || 'Select…'}</option> : null}
        {(f.options || []).map((o) => { const [v, l] = typeof o === 'object' ? [o.value, o.label] : [o, cap(o)]; return <option key={v} value={v}>{l}</option>; })}
      </select>
    );
  } else if (f.type === 'textarea') control = <textarea {...common} rows={f.rows || 3} />;
  else if (f.type === 'checkbox') return <label className={'check' + (f.full ? ' full' : '')} style={{ alignSelf: 'end', height: 44 }}><input type="checkbox" checked={!!value} onChange={(e) => set(f.name, e.target.checked ? 1 : 0)} />{f.label}</label>;
  else if (f.type === 'photo') return <div className={'field' + (f.full ? ' full' : '')}><label>{f.label}</label><div style={{ maxWidth: 150 }}><PhotoInput label={f.tile || 'Upload'} value={value} onChange={(id) => set(f.name, id)} visibility={f.visibility} /></div></div>;
  else if (f.type === 'password') control = <PasswordInput {...common} autoComplete={f.autoComplete || 'off'} />;
  else control = <input {...common} type={f.type || 'text'} min={f.min} max={f.max} step={f.step} inputMode={f.inputMode || (f.type === 'number' ? 'decimal' : undefined)} autoCapitalize={f.inputMode === 'email' ? 'none' : undefined} autoComplete={f.autoComplete || 'off'} />;
  return (
    <div className={'field' + (f.full ? ' full' : '')}>
      <label htmlFor={common.id}>{f.label}{f.required && <span className="gold"> *</span>}</label>
      {control}
      {f.hint && <span className="tiny dim">{f.hint}</span>}
    </div>
  );
}

export function Form({ fields, initial, onSubmit, submitLabel = 'Save', onCancel, children, onChange }) {
  const [v, setV] = useState(() => ({ ...Object.fromEntries(fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default])), ...(initial || {}) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, val) => setV((s) => { const n = { ...s, [k]: val }; onChange?.(n); return n; });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await onSubmit(v); } catch (ex) { setErr(ex.message); }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="stack">
      <div className="form-grid">{fields.filter((f) => !f.show || f.show(v)).map((f) => <Field key={f.name} f={f} value={v[f.name]} set={set} />)}</div>
      {typeof children === 'function' ? children(v, set) : children}
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
}
export const FormModal = ({ title, size, onClose, ...form }) => <Modal title={title} size={size} onClose={onClose}><Form {...form} onCancel={onClose} /></Modal>;

/* Measures an element's width so SVG charts can lay out in real pixels. */
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
