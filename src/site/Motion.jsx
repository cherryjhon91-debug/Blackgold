// Motion for the customer site: the opening film when the site is first opened, the scroll-driven
// "drive" story, and the gentle reveal of sections as they scroll into view.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/icons.jsx';
import { RealCar, RoadLines } from '../components/CarArt.jsx';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/* ───────── Opening film: plays once each time the site is opened ───────── */
export function Intro() {
  // The opening film plays once a day on each phone or computer; after that the site opens straight away.
  const today = new Date().toDateString();
  const [stage, setStage] = useState(() => (sessionStorage.getItem('bg_intro') || localStorage.getItem('bg_intro_day') === today || calm() ? 'gone' : 'play'));
  useEffect(() => {
    if (stage !== 'play') return undefined;
    sessionStorage.setItem('bg_intro', '1'); localStorage.setItem('bg_intro_day', today);
    document.documentElement.classList.add('intro-on');
    const a = setTimeout(() => setStage('lift'), 2500);
    const b = setTimeout(() => { setStage('gone'); document.documentElement.classList.remove('intro-on'); }, 3200);
    return () => { clearTimeout(a); clearTimeout(b); document.documentElement.classList.remove('intro-on'); };
  }, []);
  if (stage === 'gone') return null;
  const skip = () => { setStage('gone'); document.documentElement.classList.remove('intro-on'); };
  return (
    <div className={'intro' + (stage === 'lift' ? ' lift' : '')} onClick={skip} role="presentation">
      <div className="intro-beam" />
      <div className="intro-sparks" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ left: `${(i * 43 + 7) % 100}%`, '--dx': `${((i * 29) % 80) - 40}px`, animationDelay: `${(i * 0.17) % 2.4}s`, animationDuration: `${2.2 + ((i * 7) % 10) / 6}s` }} />)}</div>
      <div className="intro-mark">
        <div className="intro-crown">
          <span className="intro-ring" /><span className="intro-ring r2" />
          <img className="intro-logo" src="/logo.webp?v=2" alt="Black Gold Rent A Car" width="844" height="260" draggable="false" />
        </div>
        <div className="intro-tag">Self-drive car rentals</div>
      </div>
      <div className="intro-road"><div className="intro-rig"><RoadLines wide /><div className="intro-car"><div className="intro-size"><RealCar spin glow /></div></div></div></div>
      <span className="intro-skip">Tap to skip</span>
      <div className="intro-load" />
    </div>
  );
}

/* ───────── Thin gold line at the very top that fills as the page is scrolled ───────── */
export function ScrollBar() {
  const ref = useRef(null);
  useEffect(() => {
    let raf = 0;
    const update = () => { raf = 0; const max = document.documentElement.scrollHeight - window.innerHeight; ref.current?.style.setProperty('--sp', max > 0 ? clamp(window.scrollY / max).toFixed(4) : 0); };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf); };
  }, []);
  return <div className="scrollbar-top" ref={ref} aria-hidden="true" />;
}

/* ───────── Sections fade up as they enter the screen ───────── */
export function Reveal({ children, delay = 0, as: Tag = 'div', className = '', ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (calm() || !('IntersectionObserver' in window)) { el.classList.add('in'); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('in'); io.disconnect(); } }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} className={'reveal ' + className} style={{ transitionDelay: delay + 's' }} {...rest}>{children}</Tag>;
}

/* ───────── Scroll story: scrolling drives the car through the four steps of a rental ───────── */
// Deterministic skyline so it looks the same on every visit.
function Skyline({ seed, height, fill, windows }) {
  const out = []; let x = 0; let s = seed;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  while (x < 2400) {
    const w = 46 + rnd() * 70; const h = height * (0.35 + rnd() * 0.65);
    out.push(<rect key={x} x={x} y={height - h} width={w} height={h} fill={fill} />);
    if (windows) for (let wy = height - h + 12; wy < height - 10; wy += 18) for (let wx = x + 9; wx < x + w - 10; wx += 16) if (rnd() < 0.3) out.push(<rect key={`${wx}-${wy}`} x={wx} y={wy} width="5" height="7" fill="#d9b23a" opacity={0.25 + rnd() * 0.5} />);
    x += w + 5 + rnd() * 16;
  }
  return <svg viewBox={`0 0 2400 ${height}`} preserveAspectRatio="none" aria-hidden="true">{out}</svg>;
}

const ROAD = 2600; // px the road slides back over the whole story (matches .story-lane / .story-lamps)

export function ScrollStory({ steps }) {
  const ref = useRef(null); const wrap = useRef(null); const gear = useRef(null); const speed = useRef(null);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState('start');
  useEffect(() => {
    const el = ref.current; const still = calm();
    let raf = 0; let cur = -1; let target = 0;
    const measure = () => { const r = el.getBoundingClientRect(); const span = r.height - window.innerHeight; target = clamp(-r.top / (span || 1)); };
    // The scene follows the scroll with a little glide. Everything is tied to the same progress, so
    // scrolling back up drives the car backwards: wheels, road and speed lines all reverse with it.
    const frame = () => {
      raf = 0;
      if (cur < 0 || still) cur = target;
      const gap = target - cur; const done = Math.abs(gap) < 0.0004;
      const move = done ? gap : gap * 0.11;
      cur = done ? target : cur + move;
      const v = done ? 0 : clamp(move * 95, -1, 1);
      const carW = wrap.current.offsetWidth || 400;
      const travel = cur * (ROAD + window.innerWidth - carW * 0.55); // px the wheels have covered on the road
      el.style.setProperty('--p', cur.toFixed(4));
      el.style.setProperty('--v', v.toFixed(3));
      el.style.setProperty('--s', Math.abs(v).toFixed(3));
      el.style.setProperty('--roll', ((travel / (carW * 0.085)) * 57.2958).toFixed(1));
      el.classList.toggle('rev', v < -0.012);
      if (gear.current) gear.current.textContent = v < -0.012 ? 'R' : v > 0.012 ? 'D' : 'P';
      if (speed.current) speed.current.textContent = Math.round(Math.abs(v) * 120);
      setStep(Math.min(steps.length - 1, Math.floor(cur * steps.length * 0.999)));
      setPhase(cur < 0.04 ? 'start' : cur > 0.86 ? 'end' : 'mid');
      if (!done) raf = requestAnimationFrame(frame);
    };
    const on = () => { measure(); if (!raf) raf = requestAnimationFrame(frame); };
    on(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf); };
  }, [steps.length]);
  return (
    <section className="story" id="how" ref={ref} style={{ height: `${steps.length * 90 + 100}vh` }}>
      <div className="story-pin">
        <div className="story-sky" />
        <div className="story-dawn" />
        <div className="story-stars" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 46}%`, opacity: 0.25 + ((i * 7) % 10) / 14, animationDelay: `${(i * 0.31) % 3}s` }} />)}</div>
        <div className="story-moon" aria-hidden="true" />
        <div className="story-ghost" key={step} aria-hidden="true">0{step + 1}</div>
        <div className="story-layer far"><Skyline seed={7} height={260} fill="#141419" /></div>
        <div className="story-layer near"><Skyline seed={23} height={200} fill="#1c1c22" windows /></div>
        <div className="story-fog" />
        <div className="story-ground" />
        <div className="story-lamps" aria-hidden="true">{Array.from({ length: 11 }, (_, i) => <i key={i} style={{ left: 260 + i * 470 }} />)}</div>
        <div className="story-road" aria-hidden="true"><i className="l1" /><i className="l2" /><i className="l3" /></div>
        <div className="story-streaks" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ top: `${(i * 23 + 5) % 100}%`, width: `${14 + ((i * 5) % 16)}%`, animationDelay: `${-(i * 0.13)}s`, animationDuration: `${0.55 + ((i * 3) % 5) / 10}s` }} />)}</div>
        <div className="story-wrap" ref={wrap}>
          <div className="story-mirror" aria-hidden="true"><RealCar spin="scroll" /></div>
          <div className="story-car"><RealCar spin="scroll" glow /></div>
        </div>

        <div className="story-text container">
          <div className="mono">How it works</div>
          <h2>On the road in <span className="gold">four steps</span></h2>
          <div className="story-steps">
            {steps.map(([icon, title, text], i) => (
              <div key={title} className={'story-step' + (i === step ? ' on' : i < step ? ' past' : '')}>
                <div className="row" style={{ gap: 12 }}><span className="step-n"><Icon name={icon} size={20} /></span><span className="mono dim">0{i + 1} / 0{steps.length}</span></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
          <div className="story-dots" aria-hidden="true">{steps.map((s, i) => <i key={s[1]} className={i <= step ? 'on' : ''} />)}</div>
        </div>
        <Link to="/fleet" className={'btn primary lg story-cta' + (phase === 'end' ? ' on' : '')} tabIndex={phase === 'end' ? 0 : -1}>Choose your car <Icon name="arrow" size={17} /></Link>
        <div className={'story-hud' + (phase === 'start' ? '' : ' on')} aria-hidden="true">
          <b className="hud-gear" ref={gear}>P</b>
          <div className="hud-read"><span className="hud-speed" ref={speed}>0</span><small>km/h</small></div>
          <div className="hud-trip"><small>Trip</small><span><i /></span></div>
        </div>
        <div className={'story-hint' + (phase === 'start' ? ' on' : '')} aria-hidden="true"><Icon name="chevD" size={18} />Scroll to drive</div>
      </div>
    </section>
  );
}
