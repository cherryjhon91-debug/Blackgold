// Car viewer on the customer site.
//  • If the car has a 360° set (frames shot around it, made in the admin from a walk-around video or
//    a batch of photos), the first thing shown is the spinning car: drag it any way, it follows the finger.
//    After it come the single photos (front, side, rear, interior …).
//  • Without a 360° set the single photos are shown as a walk-around: drag, slider, arrows or thumbnails.
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/icons.jsx';
import CarArt from '../components/CarArt.jsx';
import { fileUrl } from '../lib/api.js';
import { ANGLES } from '../lib/format.js';

const ORDER = ANGLES.map((a) => a.value);
const rank = (a) => { const i = ORDER.indexOf(a); return i < 0 ? ORDER.length : i; };
const label = (a) => ANGLES.find((x) => x.value === a)?.label;
const MIN_FRAMES = 8; // this many unlabelled photos in a row count as a 360° set

// The spinning car. Drag left/right to turn it; it keeps a little momentum when released.
function Spin({ frames, alt, auto, onTouch }) {
  const n = frames.length;
  const [i, setI] = useState(0);
  const pos = useRef(0); const drag = useRef(null); const raf = useRef(0);
  const px = 520 / n; // one full turn per ~520px of drag
  const set = (p) => { pos.current = ((p % n) + n) % n; setI(Math.floor(pos.current)); };
  useEffect(() => { // gentle auto-turn until the customer takes over
    if (!auto) return undefined;
    const t = setInterval(() => set(pos.current + 1), Math.max(70, 3600 / n));
    return () => clearInterval(t);
  }, [auto, n]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const down = (e) => { cancelAnimationFrame(raf.current); drag.current = { x: e.clientX, from: pos.current, v: 0, lx: e.clientX, lt: performance.now() }; e.currentTarget.setPointerCapture(e.pointerId); onTouch(); };
  const move = (e) => {
    const d = drag.current; if (!d) return;
    const t = performance.now(); d.v = (d.lx - e.clientX) / Math.max(1, t - d.lt); d.lx = e.clientX; d.lt = t;
    set(d.from + (d.x - e.clientX) / px);
  };
  const up = () => {
    const d = drag.current; drag.current = null; if (!d) return;
    let v = (d.v * 16) / px; // frames per tick
    const glide = () => { if (Math.abs(v) < 0.02) return; set(pos.current + v); v *= 0.94; raf.current = requestAnimationFrame(glide); };
    glide();
  };
  const key = (e) => { if (e.key === 'ArrowRight') { set(pos.current + 1); onTouch(); } if (e.key === 'ArrowLeft') { set(pos.current - 1); onTouch(); } };
  return (
    <div className="v360 spin frames" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} tabIndex={0} role="img" aria-label={`${alt}, 360 degree view. Drag or use the arrow keys to turn the car.`}>
      {frames.map((p, k) => <img key={p.file_id} src={fileUrl(p.file_id, 800)} alt="" className={k === i ? 'on' : ''} draggable="false" />)}
      <span className="pill gold tl">360° view</span>
      <span className={'v360-hint' + (auto ? '' : ' off')} aria-hidden="true"><b>360°</b> Drag to turn the car</span>
      <div className="v360-ring" aria-hidden="true"><i style={{ transform: `rotate(${(pos.current / n) * 360}deg)` }} /></div>
    </div>
  );
}

export default function CarViewer({ v }) {
  const all = v.views || [];
  const loose = all.filter((p) => !p.angle);
  const frames = loose.length >= MIN_FRAMES ? loose : [];
  const singles = (frames.length ? all.filter((p) => p.angle) : [...all]).sort((a, b) => rank(a.angle) - rank(b.angle));
  const items = [...(frames.length ? [{ spin: true }] : []), ...singles];
  const n = items.length;
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);   // 360° turns by itself until touched
  const [play, setPlay] = useState(false);  // slideshow through the single photos
  const [touched, setTouched] = useState(false);
  const drag = useRef(null);
  const at = Math.min(i, Math.max(0, n - 1)); const cur = items[at];
  const go = (k) => { setI(((k % n) + n) % n); setTouched(true); };

  useEffect(() => {
    if (!play || n < 2) return undefined;
    const t = setInterval(() => setI((k) => (k + 1) % n), 1600);
    return () => clearInterval(t);
  }, [play, n]);

  if (!n) return <div className="car-stage rise" style={{ borderRadius: 20, border: '1px solid var(--line)', aspectRatio: '16/9' }}><CarArt vehicle={v} /></div>;

  const name = `${v.brand} ${v.model}`;
  const down = (e) => { if (n < 2 || e.target.closest('button')) return; drag.current = { x: e.clientX, from: at }; e.currentTarget.setPointerCapture(e.pointerId); setPlay(false); };
  const move = (e) => { if (!drag.current) return; const steps = Math.trunc((drag.current.x - e.clientX) / 64); if (steps) go(drag.current.from + steps); };
  const up = () => { drag.current = null; };
  const key = (e) => { if (e.key === 'ArrowRight') go(at + 1); if (e.key === 'ArrowLeft') go(at - 1); };

  return (
    <div className="stack tight rise">
      <div className="v360-wrap">
        {cur.spin ? <Spin frames={frames} alt={name} auto={auto} onTouch={() => setAuto(false)} /> : (
          <div className={'v360' + (n > 1 ? ' spin' : '')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} tabIndex={n > 1 ? 0 : -1} role="group" aria-label={`${name} photos`}>
            {singles.map((p) => <img key={p.file_id} src={fileUrl(p.file_id, 960)} alt={p === cur ? `${name} — ${label(p.angle) || 'photo'}` : ''} className={p === cur ? 'on' : ''} draggable="false" loading="lazy" />)}
            {v.featured ? <span className="pill gold tl"><Icon name="star" size={11} />Featured</span> : null}
            {n > 1 && <span className="pill tr">{label(cur.angle) ? `${label(cur.angle)} · ` : ''}{at + 1} / {n}</span>}
            {n > 1 && !frames.length && <span className={'v360-hint' + (touched ? ' off' : '')} aria-hidden="true">Drag to see the other sides</span>}
          </div>
        )}
        {n > 1 && <><button className="gal-nav l" onClick={() => go(at - 1)} aria-label="Previous view"><Icon name="chevL" /></button><button className="gal-nav r" onClick={() => go(at + 1)} aria-label="Next view"><Icon name="chevR" /></button></>}
      </div>
      {n > 1 && (
        <>
          <div className="v360-bar">
            <button className="btn sm" onClick={() => { setPlay((a) => !a); setTouched(true); }} aria-pressed={play}>{play ? 'Pause' : 'Play'}</button>
            <input type="range" min="0" max={n - 1} step="1" value={at} onChange={(e) => { setPlay(false); go(Number(e.target.value)); }} aria-label="Slide through the views" style={{ '--fill': `${(at / (n - 1)) * 100}%` }} />
          </div>
          <div className="gal-thumbs">
            {items.map((p, k) => (
              <button key={p.spin ? 'spin' : p.file_id} className={(k === at ? 'on' : '') + (p.spin ? ' is360' : '')} onClick={() => { setPlay(false); go(k); }} aria-label={p.spin ? '360 degree view' : label(p.angle) || `Photo ${k + 1}`}>
                <img src={fileUrl(p.spin ? frames[0].file_id : p.file_id, 320)} alt="" loading="lazy" /><span>{p.spin ? '360°' : label(p.angle) || 'Photo'}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
