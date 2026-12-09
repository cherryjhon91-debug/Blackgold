import { useState } from 'react';
import { Modal, Form, PhotoInput } from './ui.jsx';
import { fileUrl } from '../lib/api.js';
import { inr, cap } from '../lib/format.js';

export const DAMAGE_TYPES = ['scratch', 'dent', 'crack', 'broken', 'paint', 'stain', 'missing'];

// Top-down car outline. Tap anywhere on it to pin a scratch or dent at that exact spot.
// `existing` are older marks (shown in gold); `value` are the marks being added now (red).
export default function DamageMap({ existing = [], value = [], onChange, readOnly }) {
  const [draft, setDraft] = useState(null);
  const [view, setView] = useState(null);
  const click = (e) => {
    if (readOnly) return;
    const b = e.currentTarget.getBoundingClientRect();
    setDraft({ x: Math.round(((e.clientX - b.left) / b.width) * 1000) / 10, y: Math.round(((e.clientY - b.top) / b.height) * 1000) / 10 });
  };
  const Pin = ({ d, i, fresh }) => (
    <g style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setView({ ...d, i, fresh }); }}>
      <circle cx={d.x * 2} cy={d.y * 4} r="11" fill={fresh ? '#dc3c3d' : '#d9b23a'} stroke="#0b0b0d" strokeWidth="2">
        {fresh && <animate attributeName="r" values="11;13;11" dur="1.6s" repeatCount="indefinite" />}
      </circle>
      <text x={d.x * 2} y={d.y * 4 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={fresh ? '#fff' : '#17130a'}>{i + 1}</text>
    </g>
  );
  return (
    <div className="grid cols-side" style={{ gridTemplateColumns: '210px 1fr', alignItems: 'start' }}>
      <svg viewBox="0 0 200 400" onClick={click} style={{ width: '100%', maxWidth: 210, cursor: readOnly ? 'default' : 'crosshair', background: 'var(--bg2)', borderRadius: 14, border: '1px solid var(--line)', touchAction: 'manipulation' }} role="img" aria-label="Car damage diagram, top view">
        <text x="100" y="18" textAnchor="middle" fontSize="10" fill="#6f6f7b" letterSpacing="2">FRONT</text>
        <text x="100" y="394" textAnchor="middle" fontSize="10" fill="#6f6f7b" letterSpacing="2">REAR</text>
        <g fill="#0b0b0d" stroke="#45454f"><rect x="30" y="74" width="14" height="44" rx="5" /><rect x="156" y="74" width="14" height="44" rx="5" /><rect x="30" y="282" width="14" height="44" rx="5" /><rect x="156" y="282" width="14" height="44" rx="5" /></g>
        <path d="M62 30Q100 20 138 30Q160 36 162 70L164 330Q162 366 140 372Q100 380 60 372Q38 366 36 330L38 70Q40 36 62 30Z" fill="#1d1d23" stroke="#5a5a66" strokeWidth="1.5" />
        <path d="M54 122Q100 106 146 122L140 160Q100 150 60 160Z" fill="#2c3642" stroke="#5a5a66" />
        <path d="M60 300Q100 310 140 300L146 332Q100 344 54 332Z" fill="#2c3642" stroke="#5a5a66" />
        <path d="M60 166H140V294H60Z" fill="#232329" stroke="#45454f" /><path d="M48 130L56 164V296L48 326M152 130L144 164V296L152 326" fill="none" stroke="#45454f" />
        <path d="M38 228H56M144 228H162" stroke="#45454f" />
        <path d="M30 140l8 4M170 140l-8 4" stroke="#5a5a66" strokeWidth="4" strokeLinecap="round" />
        <g fill="#fff6d6" opacity="0.8"><rect x="52" y="30" width="22" height="6" rx="3" /><rect x="126" y="30" width="22" height="6" rx="3" /></g>
        <g fill="#e0262d" opacity="0.85"><rect x="50" y="366" width="22" height="5" rx="2.5" /><rect x="128" y="366" width="22" height="5" rx="2.5" /></g>
        {existing.map((d, i) => <Pin key={'e' + (d.id ?? i)} d={d} i={i} />)}
        {value.map((d, i) => <Pin key={'n' + i} d={d} i={existing.length + i} fresh />)}
      </svg>
      <div className="stack tight">
        {!readOnly && <div className="note">Tap the diagram where the damage is. Add a photo and an estimated cost for each mark.</div>}
        {!existing.length && !value.length && <div className="dim small" style={{ padding: '10px 0' }}>No damage marked.</div>}
        {[...existing.map((d) => ({ ...d, old: true })), ...value].map((d, i) => (
          <div key={i} className="row small" style={{ padding: '8px 10px', background: 'var(--bg2)', borderRadius: 10, border: '1px solid var(--line)' }}>
            <span className="avatar" style={{ width: 22, height: 22, fontSize: 11, background: d.old ? 'var(--gold)' : 'var(--crit)', color: d.old ? '#17130a' : '#fff' }}>{i + 1}</span>
            <span className="grow"><b>{cap(d.type)}</b> · {cap(d.severity)}{d.note ? ' — ' + d.note : ''} {d.old && <span className="dim">(already there)</span>}</span>
            {d.cost > 0 && <span className="num">{inr(d.cost)}</span>}
            {!d.old && !readOnly && <button type="button" className="btn sm ghost" onClick={() => onChange(value.filter((x) => x !== d))}>Remove</button>}
          </div>
        ))}
      </div>
      {draft && (
        <Modal title="Mark damage" size="sm" onClose={() => setDraft(null)}>
          <Form submitLabel="Add mark" onCancel={() => setDraft(null)} initial={{ type: 'scratch', severity: 'minor' }}
            fields={[{ name: 'type', label: 'Type', type: 'select', options: DAMAGE_TYPES, required: true }, { name: 'severity', label: 'Severity', type: 'select', options: ['minor', 'moderate', 'major'], required: true },
              { name: 'cost', label: 'Estimated cost (₹)', type: 'number', min: 0 }, { name: 'note', label: 'Note', placeholder: 'e.g. rear bumper, left corner' }]}
            onSubmit={(v) => { onChange([...value, { ...draft, ...v, cost: Number(v.cost) || 0 }]); setDraft(null); }}>
            {(v, set) => <div style={{ maxWidth: 140 }}><PhotoInput label="Close-up photo" value={v.file_id} onChange={(id) => set('file_id', id)} capture /></div>}
          </Form>
        </Modal>
      )}
      {view && (
        <Modal title={`${cap(view.type)} · ${cap(view.severity)}`} size="sm" onClose={() => setView(null)}>
          <div className="stack">
            {view.file_id ? <img src={fileUrl(view.file_id)} alt="Damage close-up" style={{ borderRadius: 12 }} /> : <div className="dim small">No photo attached.</div>}
            {view.note && <p>{view.note}</p>}
            {view.cost > 0 && <p className="muted">Estimated cost: <b style={{ color: 'var(--text)' }}>{inr(view.cost)}</b></p>}
          </div>
        </Modal>
      )}
    </div>
  );
}
