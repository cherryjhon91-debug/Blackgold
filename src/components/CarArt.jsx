import { Fragment, useEffect, useId, useRef } from 'react';
import { fileUrl } from '../lib/api.js';
import Icon from './icons.jsx';
import carPhoto from '../assets/car-drive.webp';
import carPhotoSm from '../assets/car-drive-sm.webp';
// Phones get the small copy of the picture (a third of the size); wide screens the full one.
const CAR_SET = { srcSet: `${carPhotoSm} 760w, ${carPhoto} 1350w`, sizes: '(max-width: 800px) 92vw, 620px' };

// The owner's car picture, cut out of its studio background and facing right, so it can drive across the page.
// The wheels get a turning shine laid exactly over the rims (the photo is at an angle, so each one is an ellipse).
const PHOTO = { w: 1350, h: 461, wheels: [[80, 297, 50, 80], [667, 334, 72, 94]] }; // rim centre x, centre y, half-width, half-height (px in the picture)
// The tyre around each rim: the flat side facing us, and the tread, whose far edge sits a little further right (same four numbers as a rim).
const TYRES = [{ side: [79, 293, 51, 101], tread: [89, 291, 51, 99] }, { side: [654, 324, 82, 122], tread: [670, 324, 82, 121] }];
// Marks painted around a tyre as a ring of [size in degrees, strength 0-1]. Uneven on purpose: an even pattern looks still, or backwards, at speed.
const ring = (rgb, marks) => { let a = 0; return `conic-gradient(${marks.map(([deg, o]) => { const s = `rgba(${rgb}, ${o}) ${a}deg ${a + deg}deg`; a += deg; return s; }).join(', ')})`; };
const TREAD = ring('176, 176, 184', Array.from({ length: 36 }, (_, i) => [[6.5, [0.5, 0.2, 0.34, 0.14, 0.42][(i * 7) % 5] * (i % 12 < 7 ? 1 : 0.45)], [3.5, 0]]).flat());
const LETTERS = [5, 3, 6, 4, 5, 7, 3, 5].flatMap((d) => [[d, 0.6], [2, 0]]); // 54 degrees of raised lettering
const SIDE = ring('226, 214, 194', [...LETTERS, [76, 0.03], [14, 0.4], [36, 0.03], ...LETTERS, [58, 0.03], [9, 0.4], [59, 0.03]]);
const pct = (v) => (v * 100).toFixed(3) + '%';

// spin: true = wheels keep turning; 'scroll' = wheels follow the page scroll (see .rc-spin.roll). flip = face left.
export function RealCar({ spin = false, glow = false, flip = false }) {
  const { w, h, wheels } = PHOTO;
  const turn = 'rc-spin ' + (spin === 'scroll' ? 'roll' : 'auto');
  // A round box laid over an ellipse of the photo, and the photo itself lined up inside that box.
  const over = ([cx, cy, rx, ry]) => ({ left: pct((cx - ry) / w), top: pct((cy - ry) / h), width: pct((2 * ry) / w), transform: `scaleX(${(rx / ry).toFixed(3)})` });
  const crop = ([cx, cy, rx, ry]) => <img src={carPhoto} {...CAR_SET} alt="" draggable="false" style={{ position: 'absolute', maxWidth: 'none', width: pct(w / (2 * rx)), height: pct(h / (2 * ry)), left: pct(-(cx - rx) / (2 * rx)), top: pct(-(cy - ry) / (2 * ry)) }} />;
  return (
    <div className={'rc' + (flip ? ' flip' : '')} role="img" aria-label="Black sports car" style={{ aspectRatio: `${w} / ${h}` }}>
      {glow && <span className="rc-beam car-lamp" />}
      <img src={carPhoto} {...CAR_SET} alt="" draggable="false" width={w} height={h} decoding="async" />
      {spin && wheels.map((rim, i) => {
        const { side, tread } = TYRES[i];
        // Bottom to top: turning tread, the still photo of the tyre's side (its light must not turn), turning side marks, turning rim.
        return (
          <Fragment key={rim[0]}>
            <span className="rc-hub rc-tread" style={over(tread)}><i className={turn} style={{ background: TREAD }} /><b /></span>
            <span className="rc-hub" style={over(side)}>{crop(side)}<i className={turn + ' rc-side'} style={{ background: SIDE }} /></span>
            <span className="rc-hub" style={over(rim)}><i className={turn}>{crop(rim)}</i></span>
          </Fragment>
        );
      })}
      {glow && <><span className="rc-beam near car-lamp" /><span className="rc-lamp car-lamp" /><span className="rc-lamp far car-lamp" /><span className="rc-tail car-tail" /><span className="rc-rev car-rev" /></>}
    </div>
  );
}

// Road markings drawn in the same perspective as the car photo: they all run to the point on the horizon the car
// is driving away from, so the car reads as going straight down its lane. Sits in the same box as the car.
export function RoadLines({ flip = false, wide = false }) {
  return <div className={'rl' + (flip ? ' flip' : '') + (wide ? ' wide' : '')} aria-hidden="true"><i className="l1" /><i className="l2" /><i className="l3" /></div>;
}

// Side-view silhouettes, front of the car on the left. Each body has its own roofline and wheel positions.
const SHAPES = {
  hatchback: {
    body: 'M34 112Q34 96 52 92L112 84Q140 50 182 48L276 48Q300 48 316 70L330 84L350 88Q362 92 362 106L362 116Q362 122 354 122L325 122A30 30 0 0 0 265 122L135 122A30 30 0 0 0 75 122L42 122Q34 122 34 112Z',
    glass: 'M126 84Q148 56 184 54L272 54Q292 54 306 72L314 84Z', pillar: 208, w: [105, 295], r: 23, front: 44, rear: 356,
  },
  sedan: {
    body: 'M20 112Q20 96 40 92L110 84Q140 52 185 50L245 50Q285 52 312 82L360 88Q382 92 382 108L382 116Q382 122 374 122L335 122A30 30 0 0 0 275 122L125 122A30 30 0 0 0 65 122L28 122Q20 122 20 112Z',
    glass: 'M124 84Q148 58 186 56L243 56Q274 58 296 84Z', pillar: 208, w: [95, 305], r: 23, front: 31, rear: 376,
  },
  suv: {
    body: 'M18 110Q18 90 36 86L104 78Q128 40 170 38L300 38Q322 38 334 60L346 80L366 84Q382 88 382 104L382 114Q382 122 374 122L337 122A32 32 0 0 0 273 122L127 122A32 32 0 0 0 63 122L26 122Q18 122 18 110Z',
    glass: 'M118 78Q138 46 172 44L296 44Q314 44 324 62L332 78Z', pillar: 214, w: [95, 305], r: 26, front: 29, rear: 376,
  },
  luxury: {
    body: 'M14 112Q14 98 34 94L118 86Q150 56 200 54L240 54Q300 58 340 86L368 90Q386 94 386 108L386 116Q386 122 378 122L339 122A30 30 0 0 0 279 122L121 122A30 30 0 0 0 61 122L22 122Q14 122 14 112Z',
    glass: 'M134 86Q160 62 202 60L238 60Q284 62 318 86Z', pillar: 222, w: [91, 309], r: 24, front: 25, rear: 380,
  },
};

// spin: true = keeps turning (car "driving" on the spot); 'scroll' = turned by the page scroll (see .wheel-roll).
function Wheel({ cx, r, spin }) {
  const scroll = spin === 'scroll';
  return (
    <g>
      <circle cx={cx} cy={120} r={r} fill="#0b0b0d" />
      <circle cx={cx} cy={120} r={r - 6} fill="#2b2c31" stroke="#8d8f96" strokeWidth="1.2" />
      <circle cx={cx} cy={120} r={r - 2} fill="none" stroke="#2a2b30" strokeWidth="1" />
      <g className={scroll ? 'wheel-roll' : undefined} style={scroll ? { transformOrigin: `${cx}px 120px` } : undefined} stroke="#b9bbc2" strokeWidth="2.2" strokeLinecap="round">
        <circle cx={cx} cy={120} r={r - 10} fill="none" stroke="#6d6f76" strokeWidth="1" strokeDasharray="3 4.5" />
        {[0, 72, 144, 216, 288].map((a) => <line key={a} x1={cx} y1={120} x2={cx + (r - 8) * Math.cos((a * Math.PI) / 180)} y2={120 + (r - 8) * Math.sin((a * Math.PI) / 180)} />)}
        {spin === true && <animateTransform attributeName="transform" type="rotate" from={`0 ${cx} 120`} to={`-360 ${cx} 120`} dur="1.1s" repeatCount="indefinite" />}
      </g>
      <circle cx={cx} cy={120} r="3.6" fill="#d9b23a" />
    </g>
  );
}

// Pure-SVG car illustration, tinted with the vehicle's paint colour.
export function CarSvg({ category = 'sedan', color = '#1c1d22', spin = false, glow = false, style }) {
  const id = useId().replace(/:/g, '');
  const s = SHAPES[category === 'muv' ? 'suv' : category] || SHAPES.sedan;
  const light = /^#(f|e|d)/i.test(color || '');
  return (
    <svg viewBox="0 0 400 160" style={{ overflow: "visible", ...style }} role="img" aria-label={`${category} illustration`}>
      <defs>
        <linearGradient id={id + 'p'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={light ? 0.1 : 0.34} /><stop offset="0.42" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.45" />
        </linearGradient>
        <linearGradient id={id + 'g'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9fb4c9" stopOpacity="0.55" /><stop offset="1" stopColor="#10151c" stopOpacity="0.95" /></linearGradient>
        <radialGradient id={id + 's'}><stop offset="0" stopColor="#000" stopOpacity="0.7" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        <linearGradient id={id + 'b'} x1="1" y1="0" x2="0" y2="0"><stop offset="0" stopColor="#ffe9a8" stopOpacity="0.6" /><stop offset="1" stopColor="#ffe9a8" stopOpacity="0" /></linearGradient>
        <radialGradient id={id + 'h'}><stop offset="0" stopColor="#fff6d6" stopOpacity="0.95" /><stop offset="0.35" stopColor="#ffe9a8" stopOpacity="0.45" /><stop offset="1" stopColor="#ffe9a8" stopOpacity="0" /></radialGradient>
        <radialGradient id={id + 't'}><stop offset="0" stopColor="#ff3b42" stopOpacity="0.9" /><stop offset="1" stopColor="#ff3b42" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="200" cy="146" rx="178" ry="9" fill={`url(#${id}s)`} />
      {glow && <g className="car-lamp"><path d={`M${s.front} 97L-95 66L-95 142L${s.front} 109Z`} fill={`url(#${id}b)`} /><path d={`M${s.front} 99L-60 90L-60 122L${s.front} 107Z`} fill={`url(#${id}b)`} /></g>}
      <path d={s.body} fill={color || '#1c1d22'} />
      <path d={s.body} fill={`url(#${id}p)`} />
      <path d={s.body} fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="1" />
      <path d={s.glass} fill={`url(#${id}g)`} stroke="#000" strokeOpacity="0.5" />
      <line x1={s.pillar} y1="55" x2={s.pillar} y2="86" stroke={color || '#1c1d22'} strokeWidth="5" />
      <path d={`M${s.pillar} 88V119M${s.w[0] + 34} 104H${s.w[1] - 34}`} stroke="#000" strokeOpacity="0.38" strokeWidth="1" fill="none" />
      <rect x={s.pillar - 28} y="93" width="14" height="3" rx="1.5" fill="#fff" fillOpacity="0.5" /><rect x={s.pillar + 12} y="93" width="14" height="3" rx="1.5" fill="#fff" fillOpacity="0.5" />
      <ellipse cx={s.front + 8} cy="101" rx="9" ry="4.5" fill="#57533f" />
      <g className={glow ? 'car-lamp' : undefined}><ellipse cx={s.front + 8} cy="101" rx="9" ry="4.5" fill="#fff6d6" /><ellipse cx={s.front + 8} cy="101" rx="14" ry="7" fill="#ffe9a8" fillOpacity="0.25" />{glow && <circle cx={s.front + 6} cy="101" r="26" fill={`url(#${id}h)`} />}</g>
      <rect x={s.rear - 12} y="96" width="12" height="6" rx="3" fill="#e0262d" />
      {glow && <><ellipse className="car-tail" cx={s.rear - 5} cy="99" rx="22" ry="13" fill={`url(#${id}t)`} /><rect className="car-rev" x={s.rear - 11} y="104" width="9" height="3.5" rx="1.5" fill="#fff" /></>}
      <Wheel cx={s.w[0]} r={s.r} spin={spin} /><Wheel cx={s.w[1]} r={s.r} spin={spin} />
    </svg>
  );
}

// Shows the vehicle's real photo. A car with no photo yet gets a plain "photo not added" tile — never a drawing.
export default function CarArt({ vehicle, spin, glow, style }) {
  const photo = vehicle?.image_file_id || vehicle?.cover_file_id;
  if (photo) return <img src={fileUrl(photo, 480)} alt={`${vehicle.brand} ${vehicle.model}`} loading="lazy" decoding="async" style={style} />;
  return <div className="car-none" style={style}><Icon name="camera" size={26} /><span>Photo not added yet</span></div>;
}

// Hero scene: the car "driving" over an animated road.
export function HeroScene() {
  // Everything in the scene stops moving while it is scrolled out of view, so the rest of the page scrolls smoothly.
  const ref = useRef(null);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver(([e]) => ref.current?.classList.toggle('idle', !e.isIntersecting)); io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return (
    <div className="hero-scene" aria-hidden="true" ref={ref}>
      <div className="hero-halo" /><div className="hero-halo h2" />
      <div className="hero-streaks">{[12, 30, 46, 63].map((top, i) => <i key={top} style={{ top: top + '%', width: 18 + i * 3 + '%', animationDelay: i * 0.27 + 's', animationDuration: 1 + (i % 3) * 0.25 + 's' }} />)}</div>
      <div className="hero-road"><div className="hero-plane" /><div className="hero-pool" /></div>
      <div className="hero-rig"><RoadLines flip /><div className="hero-float"><RealCar spin glow flip /><div className="hero-mirror"><RealCar flip /></div></div></div>
    </div>
  );
}
