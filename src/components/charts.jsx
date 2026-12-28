import { useState } from 'react';
import { useWidth } from './ui.jsx';

// Categorical slots (validated for the dark card surface). Colour follows the series, never its rank.
export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)'];
export const SCOPE_LINE = { key: 'scope', label: 'Business Scope', color: SERIES[3] };
const INK = '#a1a1ad', GRID = '#2a2a31', AXIS = '#45454f';

const niceMax = (v) => { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const Legend = ({ series }) => series.length > 1 && <div className="legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>;
function Tip({ x, y, title, rows }) {
  return (
    <div className="viz-tip" style={{ left: x, top: y - 8 }}>
      <div className="muted" style={{ marginBottom: 3 }}>{title}</div>
      {rows.map((r) => <div key={r.label} className="row" style={{ gap: 8 }}>{r.color && <i style={{ width: 8, height: 8, borderRadius: 2, background: r.color }} />}<span>{r.label}</span><b style={{ marginLeft: 'auto', paddingLeft: 12 }}>{r.value}</b></div>)}
    </div>
  );
}
function Frame({ height, children, tip, series, max, fmt, w, pad }) {
  const ticks = [0, 0.5, 1].map((k) => k * max);
  const y = (v) => pad.t + (height - pad.t - pad.b) * (1 - v / max);
  return (
    <div className="stack tight">
      <Legend series={series} />
      <div style={{ position: 'relative' }}>
        <svg width={w} height={height} style={{ display: 'block', overflow: 'visible' }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth="1" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t)}</text>
            </g>
          ))}
          {children(y)}
        </svg>
        {tip}
      </div>
    </div>
  );
}

/* Grouped vertical bars. data: [{ [xKey]: label, ...values }], series: [{ key, label, color }]. target: one more series, drawn as a dashed line over the bars. */
export function BarChart({ data, series, target, xKey = 'label', height = 250, fmt = (v) => v }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 54, r: 8, t: 10, b: 26 };
  const shown = target ? [...series, target] : series;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => shown.map((s) => d[s.key] || 0))));
  const band = data.length ? (w - pad.l - pad.r) / data.length : 0;
  const bw = Math.max(4, Math.min(22, (band - 14) / series.length - 2));
  const every = Math.max(1, Math.ceil(44 / (band || 44))); // skip labels that would run into each other
  return (
    <div ref={ref}>
      {w > 0 && (
        <Frame height={height} series={shown} max={max} fmt={fmt} w={w} pad={pad}
          tip={hover !== null && <Tip x={pad.l + band * (hover + 0.5)} y={pad.t} title={data[hover][xKey]} rows={shown.map((s) => ({ label: s.label, color: s.color, value: fmt(data[hover][s.key] || 0) }))} />}>
          {(y) => data.map((d, i) => {
            const x0 = pad.l + band * i + (band - (bw + 2) * series.length + 2) / 2;
            return (
              <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.l + band * i} y={pad.t} width={band} height={height - pad.t - pad.b} fill={hover === i ? '#ffffff08' : 'transparent'} />
                {series.map((s, k) => {
                  const v = d[s.key] || 0; const h = Math.max(0, y(0) - y(v)); const r = Math.min(4, h);
                  const x = x0 + k * (bw + 2);
                  return <path key={s.key} d={`M${x} ${y(0)}V${y(0) - h + r}Q${x} ${y(0) - h} ${x + r} ${y(0) - h}H${x + bw - r}Q${x + bw} ${y(0) - h} ${x + bw} ${y(0) - h + r}V${y(0)}Z`} fill={s.color} />;
                })}
                {target && <line x1={pad.l + band * i} x2={pad.l + band * (i + 1)} y1={y(d[target.key] || 0)} y2={y(d[target.key] || 0)} stroke={target.color} strokeWidth="2" strokeDasharray="5 4" />}
                {i % every === 0 && <text x={pad.l + band * (i + 0.5)} y={height - 7} textAnchor="middle" fontSize="11" fill={INK}>{d[xKey]}</text>}
              </g>
            );
          })}
        </Frame>
      )}
    </div>
  );
}

/* Lines with a crosshair tooltip. Same data shape as BarChart. */
export function LineChart({ data, series, xKey = 'label', height = 230, fmt = (v) => v, area = false }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 54, r: 14, t: 12, b: 26 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] || 0))));
  const step = data.length > 1 ? (w - pad.l - pad.r) / (data.length - 1) : 0;
  const x = (i) => pad.l + step * i;
  const every = Math.ceil(data.length / Math.max(1, Math.floor((w - pad.l) / 56)));
  const move = (e) => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(data.length - 1, Math.round((e.clientX - b.left - pad.l) / (step || 1))))); };
  return (
    <div ref={ref}>
      {w > 0 && (
        <Frame height={height} series={series} max={max} fmt={fmt} w={w} pad={pad}
          tip={hover !== null && <Tip x={x(hover)} y={pad.t} title={data[hover][xKey]} rows={series.map((s) => ({ label: s.label, color: s.color, value: fmt(data[hover][s.key] || 0) }))} />}>
          {(y) => (
            <g>
              {series.map((s) => {
                const pts = data.map((d, i) => `${x(i)} ${y(d[s.key] || 0)}`);
                return (
                  <g key={s.key}>
                    {area && <path d={`M${pts.join('L')}L${x(data.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={s.color} opacity="0.12" />}
                    <path d={`M${pts.join('L')}`} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                    {hover !== null && <circle cx={x(hover)} cy={y(data[hover][s.key] || 0)} r="4.5" fill={s.color} stroke="var(--card)" strokeWidth="2" />}
                  </g>
                );
              })}
              {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={y(0)} stroke={AXIS} strokeDasharray="3 3" />}
              {data.map((d, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 7} textAnchor="middle" fontSize="11" fill={INK}>{d[xKey]}</text>)}
              <rect x={pad.l - 8} y={0} width={w - pad.l - pad.r + 16} height={height} fill="transparent" onMouseMove={move} onMouseLeave={() => setHover(null)} />
            </g>
          )}
        </Frame>
      )}
    </div>
  );
}

/* Horizontal bars for ranked magnitudes: one hue, value labelled at the end of each row. */
export function HBars({ rows, color = SERIES[0], fmt = (v) => v, sub }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div>
      {rows.map((r) => (
        <div className="hbar-row" key={r.label} title={`${r.label}: ${fmt(r.value)}`}>
          <span className="ellipsis" style={{ textTransform: 'capitalize' }}>{r.label}</span>
          <div className="hbar-track"><div className="hbar-fill" style={{ width: (r.value / max) * 100 + '%', background: r.color || color }} /></div>
          <span className="num" style={{ fontWeight: 600 }}>{fmt(r.value)}{sub && <span className="dim" style={{ fontWeight: 400 }}> {sub(r)}</span>}</span>
        </div>
      ))}
    </div>
  );
}

/* One segmented bar with a legend that carries the numbers. parts: [{ label, value, color }] */
export function SegBar({ parts, fmt = (v) => v }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="stack tight">
      <div className="seg">{parts.filter((p) => p.value > 0).map((p) => <div key={p.label} style={{ flex: p.value, background: p.color }} title={`${p.label}: ${fmt(p.value)}`} />)}</div>
      <div className="legend">{parts.map((p) => <span key={p.label}><i style={{ background: p.color }} />{p.label} <b style={{ color: 'var(--text)' }}>{fmt(p.value)}</b> <span className="dim">({Math.round((p.value / total) * 100)}%)</span></span>)}</div>
    </div>
  );
}

export function Sparkline({ values, color = 'var(--gold)', height = 44 }) {
  const [ref, w] = useWidth();
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w} ${height - 3 - (v / max) * (height - 6)}`);
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} style={{ display: 'block' }} aria-hidden="true">
          <path d={`M${pts.join('L')}L${w} ${height}L0 ${height}Z`} fill={color} opacity="0.12" />
          <path d={`M${pts.join('L')}`} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
