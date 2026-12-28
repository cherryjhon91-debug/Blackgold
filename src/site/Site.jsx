import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { startTracking, trackPage, trackBooking } from '../lib/track.js';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Icon, { Logo } from '../components/icons.jsx';
import CarArt, { HeroScene } from '../components/CarArt.jsx';
import { Loading, Empty, Search, Form, toast, act } from '../components/ui.jsx';
import { api, post, token, fileUrl, useData } from '../lib/api.js';
import { inr, CATEGORIES, toLocalInput, toISO, fmtDateTime, waLink } from '../lib/format.js';
import { quote, rentalDays, tierRate } from '../../shared/pricing.js';
import { Intro, Reveal, ScrollBar, ScrollStory } from './Motion.jsx';
import CarViewer from './Viewer.jsx';
import { adCampaign } from '../lib/track.js';
import { invitedBy, forgetInvite } from '../lib/referral.js';
import AppDownloads from '../components/AppDownloads.jsx';

const SiteCtx = createContext(null);
export const useSite = () => useContext(SiteCtx);

export function SiteLayout() {
  const { data: config } = useData('/public/config');
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(!token.get('customer'));
  const refreshMe = () => (token.get('customer') ? api('/me').then(setMe).catch(() => setMe(null)).finally(() => setReady(true)) : (setMe(null), setReady(true), Promise.resolve()));
  useEffect(() => { refreshMe(); }, []);
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); trackPage(pathname); }, [pathname]);
  useEffect(() => { if (config?.tracking) startTracking(config.tracking); }, [config]);
  const company = config?.company || {};
  const ctx = useMemo(() => ({ company, locations: config?.locations || [], tiers: config?.tiers || [], referral: config?.referral || {}, me, ready, refreshMe, signOut: () => { token.set('customer', null); setMe(null); } }), [config, me, ready]);
  return (
    <SiteCtx.Provider value={ctx}>
      <Intro /><ScrollBar />
      <header className="nav">
        <div className="container">
          <Link to="/" aria-label="Black Gold home"><Logo /></Link>
          <nav className="nav-links"><NavLink to="/fleet">Fleet</NavLink><a href="/#locations">Locations</a><a href="/#plans">Plans</a><a href="/#how">How it works</a><a href="/#contact">Contact</a></nav>
          {me ? <Link className="btn" to="/account"><Icon name="user" size={16} />{me.name.split(' ')[0]}</Link> : <Link className="btn primary" to="/login">Sign In</Link>}
        </div>
      </header>
      <main style={{ minHeight: '70vh' }}><Outlet /></main>
      <footer className="footer">
        <div className="container row between wrap">
          <div className="stack tight"><Logo small /><span>{company.address}</span></div>
          <div className="row wrap" style={{ gap: 22 }}>
            {company.phone && <a href={'tel:' + company.phone}>{company.phone}</a>}
            {company.phone2 && <a href={'tel:' + company.phone2}>{company.phone2}</a>}
            {company.website && <a href={(/^https?:/.test(company.website) ? company.website : 'https://' + company.website)} target="_blank" rel="noreferrer">{company.website}</a>}
            {company.email && <a href={'mailto:' + company.email}>{company.email}</a>}
            <Link to="/fleet">Fleet</Link><Link to="/account">My bookings</Link><Link to="/admin">Staff login</Link>
          </div>
          <span>© {new Date().getFullYear()} {company.company_name}</span>
          
        </div>
      </footer>
      {company.whatsapp_number && <a className="wa-float" href={waLink(company.whatsapp_number, 'Hi, I want to rent a car')} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp"><Icon name="chat" size={26} /></a>}
    </SiteCtx.Provider>
  );
}

// The trip a customer is planning: where, from when, until when. Kept in the address bar so it survives going from page to page.
const tripDefault = () => { const a = new Date(); a.setDate(a.getDate() + 1); a.setHours(10, 0, 0, 0); return [toLocalInput(a), toLocalInput(new Date(a.getTime() + 86400000))]; };
const nowLocal = () => toLocalInput(new Date());
function TripFields({ trip, set, locations }) {
  const onStart = (v) => set({ ...trip, start: v, end: v && (!trip.end || new Date(trip.end) <= new Date(v)) ? toLocalInput(new Date(new Date(v).getTime() + 86400000)) : trip.end });
  return (
    <div className="trip-fields">
      <label className="field"><span><Icon name="pin" size={13} />Pickup location</span>
        <select className="input" value={trip.loc} onChange={(e) => set({ ...trip, loc: e.target.value })}>{locations.length !== 1 && <option value="">All locations</option>}{locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}</select></label>
      <label className="field"><span><Icon name="calendar" size={13} />Pickup date & time</span><input className="input" type="datetime-local" value={trip.start} min={nowLocal()} onChange={(e) => onStart(e.target.value)} required /></label>
      <label className="field"><span><Icon name="calendar" size={13} />Return date & time</span><input className="input" type="datetime-local" value={trip.end} min={trip.start || nowLocal()} onChange={(e) => set({ ...trip, end: e.target.value })} required /></label>
    </div>
  );
}
const tripQuery = (t, extra = {}) => new URLSearchParams(Object.entries({ loc: t.loc, start: t.start, end: t.end, ...extra }).filter(([, v]) => v)).toString();
const tripOk = (t) => t.start && t.end && new Date(t.end) > new Date(t.start);

export function CarCard({ v, tiers = [], qs = '' }) {
  const [hover, setHover] = useState(false);
  const monthly = tiers.find((t) => t.min_days >= 30);
  return (
    <Link to={`/car/${v.id}${qs ? '?' + qs : ''}`} className="car-card rise" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="car-stage">
        <CarArt vehicle={v} spin={hover} />
        {v.featured ? <span className="pill gold tl"><Icon name="star" size={11} />Featured</span> : null}
        <span className="pill tr">{CATEGORIES.find((c) => c.value === v.category)?.label || v.category}</span>
        {v.year ? <span className="pill year bl">{v.year} model</span> : null}
      </div>
      <div className="car-body">
        <div className="row between top">
          <div><div className="mono dim">{v.brand}</div><h3 style={{ fontSize: 19, marginTop: 2 }}>{v.model} {v.variant}</h3></div>
          <div className="right"><div className="price">{inr(v.daily_rate)}</div><div className="tiny dim">/ day</div></div>
        </div>
        <div className="row wrap" style={{ gap: 14 }}>
          <span className="spec"><Icon name="gear" size={14} />{v.transmission}</span><span className="spec"><Icon name="users" size={14} />{v.seats}</span><span className="spec"><Icon name="fuel" size={14} />{v.fuel}</span>
        </div>
        <div className="row between">
          <span className="spec tiny"><Icon name="pin" size={13} style={{ color: 'var(--gold)' }} />{v.location || 'Hyderabad'}</span>
          {v.available > 0 ? (monthly && <span className="tiny good">{inr(tierRate(v, monthly))}/day monthly</span>) : <span className="tiny crit">{qs ? 'Booked for your dates' : 'Booked out'}</span>}
        </div>
      </div>
    </Link>
  );
}

// Only the categories that actually have cars are offered.
const CategoryChips = ({ value, onChange, all = true, cars }) => (
  <div className="row wrap" style={{ gap: 8 }}>
    {all && <button className={'chip' + (!value ? ' active' : '')} onClick={() => onChange('')}>All Cars</button>}
    {CATEGORIES.filter((c) => !cars || cars.some((v) => v.category === c.value)).map((c) => <button key={c.value} className={'chip' + (value === c.value ? ' active' : '')} onClick={() => onChange(c.value)}>{c.label}</button>)}
  </div>
);

export function Home() {
  const { company, tiers, locations } = useSite();
  const nav = useNavigate();
  const { data: cars } = useData('/public/vehicles');
  const [trip, setTrip] = useState(() => { const [start, end] = tripDefault(); return { loc: '', start, end }; });
  useEffect(() => { if (locations.length === 1 && !trip.loc) setTrip((t) => ({ ...t, loc: locations[0].name })); }, [locations]);
  const go = (cat) => { if (!tripOk(trip)) return toast('The return time must be after the pickup time', 'error'); nav('/fleet?' + tripQuery(trip, typeof cat === 'string' ? { cat } : {})); };
  const featured = (cars || []).filter((c) => c.featured).concat((cars || []).filter((c) => !c.featured)).slice(0, 6);
  const steps = [['search', 'Pick your car', 'Browse the fleet and choose dates — a day, a week, a month or a full year.'], ['id', 'Quick KYC', 'Upload driving licence and Aadhaar once. We verify it before your first trip.'],
    ['camera', 'Inspect & drive', 'We photograph the car with you at pickup, collect the refundable deposit, and you drive.'], ['receipt', 'Return & settle', 'Clear bill at return: days, kilometres, and your deposit refunded on the spot.']];
  return (
    <>
      <section className="hero">
        <div className="container">
          <div className="rise">
            <div className="mono">{company.tagline || 'Self-drive · Hyderabad'}</div>
            <h1>Drive luxury on <span className="gold">your own</span> terms.</h1>
            <p className="lead">Premium self-drive rentals — hatchbacks, SUVs and 7-seaters. Transparent pricing, refundable deposit, zero hassle.</p>
            <form className="hero-search stack" onSubmit={(e) => { e.preventDefault(); go(); }}>
              <TripFields trip={trip} set={setTrip} locations={locations} />
              <button className="btn primary lg" style={{ height: 48, justifyContent: 'center' }}><Icon name="search" size={18} />Find available cars</button>
              <CategoryChips all={false} onChange={go} cars={cars} />
            </form>
          </div>
          <div className="hero-art rise" style={{ animationDelay: '0.15s' }}><HeroScene /></div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <Reveal className="section-head row between wrap"><div><div className="mono">Our fleet</div><h2>Pick your drive</h2></div><Link to="/fleet" className="btn">View all cars <Icon name="arrow" size={16} /></Link></Reveal>
          {!cars ? <Loading /> : <div className="grid auto">{featured.map((v, i) => <Reveal key={v.id} delay={(i % 3) * 0.08}><CarCard v={v} tiers={tiers} /></Reveal>)}</div>}
        </div>
      </section>

      {locations.length > 0 && (
        <section className="section" id="locations">
          <div className="container">
            <Reveal className="section-head"><div className="mono">Where to find us</div><h2>Pickup locations</h2><p className="muted" style={{ marginTop: 8, maxWidth: 620 }}>Choose the location nearest to you. You pick up and return the car at the same place.</p></Reveal>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))' }}>
              {locations.map((l, i) => (
                <Reveal key={l.id} delay={(i % 3) * 0.08} className="card pad stack loc-card">
                  <div className="row between wrap"><h3 className="row" style={{ gap: 8 }}><Icon name="pin" size={20} style={{ color: 'var(--gold)' }} />{l.name}</h3><span className="pill">{l.vehicles} car{l.vehicles === 1 ? '' : 's'}</span></div>
                  {l.address ? <p className="muted small" style={{ whiteSpace: 'pre-line' }}>{l.address}</p> : null}
                  <div className="stack tight small">
                    {l.hours ? <span className="muted"><Icon name="clock" size={14} /> {l.hours}</span> : null}
                    {l.phone ? <a href={'tel:' + l.phone}><Icon name="phone" size={14} /> {l.phone}</a> : null}
                  </div>
                  <div className="row wrap" style={{ gap: 8, marginTop: 'auto' }}>
                    <Link className="btn primary sm" to={'/fleet?' + tripQuery({ ...trip, loc: l.name })}>See cars here <Icon name="arrow" size={15} /></Link>
                    {l.map_url ? <a className="btn sm" href={l.map_url} target="_blank" rel="noreferrer">Open in Maps</a> : null}
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section alt" id="plans">
        <div className="container">
          <Reveal className="section-head"><div className="mono">Flexible plans</div><h2>The longer you drive, the less you pay</h2><p className="muted" style={{ marginTop: 8, maxWidth: 620 }}>Take a car for a day or keep it for a year. The per-day price drops automatically as your rental gets longer.</p></Reveal>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            {tiers.map((t, i) => (
              <Reveal className="plan-card" key={t.id} delay={i * 0.07}>
                <div className="mono dim">{t.min_days === 1 ? '1+ day' : t.min_days + '+ days'}</div>
                <h3 style={{ margin: '6px 0 14px', fontSize: 20 }}>{t.name}</h3>
                {t.discount_pct > 0 ? <><div className="off">{t.discount_pct}%</div><div className="muted small">off the daily price</div></> : <><div className="off" style={{ color: 'var(--text)' }}>Flexi</div><div className="muted small">standard daily price</div></>}
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <ScrollStory steps={steps} />

      <ReferStrip />

      <section className="section alt" id="contact">
        <div className="container grid g2" style={{ alignItems: 'center', gap: 40 }}>
          <Reveal className="stack">
            <div className="mono">Contact</div><h2 style={{ fontSize: 'clamp(28px,3.4vw,40px)', fontWeight: 800 }}>Tell us what you need. We'll call you back.</h2>
            <p className="muted">Long-term rental, corporate requirement or a special car for an occasion — send a message and our team will get back with the best price.</p>
            <div className="stack tight muted">
              {company.address && <span className="row"><Icon name="pin" style={{ color: 'var(--gold)' }} />{company.address}</span>}
              {company.phone && <a className="row" href={'tel:' + company.phone}><Icon name="phone" style={{ color: 'var(--gold)' }} />{company.phone}{company.phone2 ? ' (toll-free)' : ''}</a>}
              {company.phone2 && <a className="row" href={'tel:' + company.phone2}><Icon name="phone" style={{ color: 'var(--gold)' }} />{company.phone2}</a>}
              {company.website && <a className="row" href={(/^https?:/.test(company.website) ? company.website : 'https://' + company.website)} target="_blank" rel="noreferrer"><Icon name="home" style={{ color: 'var(--gold)' }} />{company.website}</a>}
            </div>
            {company.whatsapp_number && <a className="btn wa lg" style={{ alignSelf: 'start' }} href={waLink(company.whatsapp_number, 'Hi, I want to rent a car')} target="_blank" rel="noreferrer"><Icon name="chat" />Chat on WhatsApp</a>}
          </Reveal>
          <Reveal className="card pad" delay={0.12}><EnquiryForm /></Reveal>
        </div>
      </section>
      <section className="section" id="apps" style={{ paddingTop: 40 }}><div className="container"><AppDownloads /></div></section>
    </>
  );
}

function EnquiryForm({ interest }) {
  const [done, setDone] = useState(false);
  if (done) return <Empty icon="check" title="Thank you — we got your message">Our team will call you shortly.</Empty>;
  return (
    <Form submitLabel="Request a call back" initial={{ interest }}
      fields={[{ name: 'name', label: 'Your name', required: true, autoComplete: 'name' }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true, placeholder: '10-digit number', autoComplete: 'tel' },
        { name: 'message', label: 'What do you need?', type: 'textarea', full: true, placeholder: 'e.g. Automatic SUV for 2 months from next week' }]}
      onSubmit={async (v) => { await post('/public/enquiry', v); setDone(true); }} />
  );
}

export function Fleet() {
  const { tiers, locations } = useSite();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const cat = params.get('cat') || '';
  const trip = { loc: params.get('loc') || '', start: params.get('start') || '', end: params.get('end') || '' };
  const setTrip = (t, c = cat) => setParams(Object.fromEntries(Object.entries({ loc: t.loc, start: t.start, end: t.end, cat: c }).filter(([, v]) => v)), { replace: true });
  const dated = tripOk(trip);
  const { data: cars } = useData(`/public/vehicles${dated ? `?start=${toISO(trip.start)}&end=${toISO(trip.end)}` : ''}`);
  const shown = (cars || []).filter((c) => (!cat || c.category === cat) && (!trip.loc || (c.location || 'Hyderabad') === trip.loc) && (!q || `${c.brand} ${c.model} ${c.variant}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.available > 0) - (a.available > 0));
  const free = shown.filter((c) => c.available > 0).length;
  const qs = tripQuery(trip);
  return (
    <section className="section">
      <div className="container stack loose">
        <div><div className="mono">{trip.loc || (locations.length ? locations.map((l) => l.name).join(' · ') : 'Hyderabad')}</div><h1 style={{ marginTop: 8 }}>Our Fleet</h1></div>
        <div className="card pad stack trip-bar">
          <TripFields trip={trip} set={(t) => setTrip(t)} locations={locations} />
          <div className="row between wrap small">
            <span className="muted">{!cars ? 'Checking…' : dated ? <><b className="gold">{free}</b> of {shown.length} car types free{trip.loc ? <> in <b>{trip.loc}</b></> : ''} for your dates</> : 'Choose pickup and return dates to see which cars are free.'}</span>
            {(trip.loc || trip.start || trip.end) && <button className="btn sm ghost" onClick={() => setTrip({ loc: '', start: '', end: '' })}>Clear</button>}
          </div>
        </div>
        <Search value={q} onChange={setQ} placeholder="Search brand or model…" style={{ maxWidth: 420 }} />
        <CategoryChips value={cat} onChange={(c) => setTrip(trip, c)} cars={cars} />
        {!cars ? <Loading /> : shown.length ? <div className="grid auto">{shown.map((v) => <CarCard key={v.id} v={v} tiers={tiers} qs={qs} />)}</div> : <Empty icon="car" title="No cars match your search">Try another category or clear the search.</Empty>}
      </div>
    </section>
  );
}

const PRESETS = [['1 day', 1], ['3 days', 3], ['1 week', 7], ['1 month', 30], ['3 months', 90], ['6 months', 180], ['1 year', 365]];

export function CarPage() {
  const { id } = useParams();
  const { tiers, me, company, refreshMe } = useSite();
  const nav = useNavigate();
  const [useCredit, setUseCredit] = useState(true);
  const tomorrow = useMemo(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; }, []);
  const [sp] = useSearchParams(); const fromTrip = tripOk({ start: sp.get('start'), end: sp.get('end') }) && new Date(sp.get('start')) > new Date();
  const [start, setStart] = useState(fromTrip ? sp.get('start') : toLocalInput(tomorrow));
  const [days, setDays] = useState(fromTrip ? rentalDays(toISO(sp.get('start')), toISO(sp.get('end'))) : 1);
  const [end, setEnd] = useState(fromTrip ? sp.get('end') : toLocalInput(new Date(tomorrow.getTime() + 86400000)));
  const [flexible, setFlexible] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = start && end && new Date(end) > new Date(start);
  const { data: v, error } = useData(`/public/vehicles/${id}${valid ? `?start=${toISO(start)}&end=${toISO(end)}` : ''}`);
  const applyDays = (n, from = start) => { setDays(n); if (from) setEnd(toLocalInput(new Date(new Date(from).getTime() + n * 86400000))); };
  if (error) return <div className="container section"><Empty icon="car" title="Car not found"><Link className="gold" to="/fleet">Back to the fleet</Link></Empty></div>;
  if (!v) return <Loading />;
  const nDays = valid ? rentalDays(toISO(start), toISO(end)) : 1;
  const q = quote(v, tiers, nDays);
  const credit = useCredit ? Math.min(me?.referral?.balance || 0, q.rental) : 0;
  const book = async () => {
    if (!me) return nav('/login?next=' + encodeURIComponent(`/car/${id}`));
    setBusy(true);
    const ok = await act(() => post('/me/bookings', { campaign_id: adCampaign(), vehicle_id: v.id, start_at: toISO(start), end_at: toISO(end), open_ended: flexible, notes, use_credit: credit > 0 }), 'Booking confirmed');
    setBusy(false);
    if (ok) { trackBooking(q.total ?? q.rental ?? 0, ok.id ?? ok.code); if (credit > 0) refreshMe(); nav('/account'); }
  };
  return (
    <section className="section" style={{ paddingTop: 34 }}>
      <div className="container grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1.35fr) minmax(340px,1fr)', gap: 30, alignItems: 'start' }}>
        <div className="stack loose">
          <Link to="/fleet" className="row muted small"><Icon name="chevL" size={15} />All cars</Link>
          <CarViewer v={v} />
          <div className="row between wrap top">
            <div><div className="mono">{v.brand}</div><h1 style={{ marginTop: 6 }}>{v.model} {v.variant}</h1><p className="muted row wrap" style={{ marginTop: 8, gap: 10 }}>{v.year ? <span className="pill year">{v.year} model</span> : null}<span>{(v.colors?.length ? v.colors.join(' / ') : v.color)} · {CATEGORIES.find((c) => c.value === v.category)?.label}</span></p></div>
            <span className={'badge ' + (v.available > 0 ? 'good' : 'crit')}>{v.available > 0 ? `${v.available} available for your dates` : 'Booked for these dates'}</span>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))' }}>
            {[...(v.year ? [['calendar', 'Model year', v.year]] : []), ['gear', 'Transmission', v.transmission], ['fuel', 'Fuel', v.fuel], ['users', 'Seats', v.seats], ['gauge', 'Included', `${q.km_per_day} km/day`]].map(([icon, k, val]) => (
              <div className="card pad" key={k} style={{ padding: 16 }}><Icon name={icon} style={{ color: 'var(--gold)' }} /><div className="tiny dim" style={{ marginTop: 8 }}>{k}</div><b>{val}</b></div>
            ))}
          </div>
          {v.description && <p className="muted">{v.description}</p>}
          <div className="card pad stack tight">
            <h3>Good to know</h3>
            {[`Refundable security deposit of ${inr(v.deposit)}, returned after the return inspection.`, `${q.km_per_day} km per day included. Extra kilometres at ${inr(v.extra_km_rate)}/km.`,
              'Fuel is not included — return with the same fuel level.', 'Valid driving licence and Aadhaar are required. KYC is verified before handover.', `Pickup and return at ${v.location || 'our hub'}.`]
              .map((t) => <div className="row top muted small" key={t}><Icon name="check" size={16} style={{ color: 'var(--good-t)', marginTop: 2 }} />{t}</div>)}
          </div>
        </div>

        <aside className="card pad stack sticky-side rise" style={{ animationDelay: '0.1s' }}>
          <div className="row between"><div><span className="price" style={{ fontSize: 30 }}>{inr(q.rate_per_day)}</span><span className="muted"> / day</span></div>{q.savings > 0 && <span className="badge good plain">{q.tier_name} · {q.discount_pct}% off</span>}</div>
          <div><div className="label" style={{ marginBottom: 8 }}>How long do you need it?</div>
            <div className="row wrap" style={{ gap: 6 }}>{PRESETS.map(([l, n]) => <button key={l} type="button" className={'chip' + (nDays === n ? ' active' : '')} style={{ height: 32, padding: '0 12px', fontSize: 13 }} onClick={() => applyDays(n)}>{l}</button>)}</div>
          </div>
          <div className="form-grid">
            <div className="field"><label htmlFor="pk">Pickup</label><input id="pk" className="input" type="datetime-local" value={start} min={toLocalInput(new Date())} onChange={(e) => { setStart(e.target.value); applyDays(days, e.target.value); }} /></div>
            <div className="field"><label htmlFor="rt">Return</label><input id="rt" className="input" type="datetime-local" value={end} min={start} onChange={(e) => { setEnd(e.target.value); setDays(rentalDays(toISO(start), toISO(e.target.value))); }} /></div>
          </div>
          <label className="check small"><input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} />I'm not sure about the return date (flexible, billed per day)</label>
          <div>
            {tiers.map((t) => (
              <div key={t.id} className={'tier-row' + (q.tier_name === t.name ? ' on' : '')}>
                <span>{t.name} <span className="dim">· {t.min_days}+ day{t.min_days > 1 ? 's' : ''}</span></span><b className="num">{inr(tierRate(v, t))}<span className="dim" style={{ fontWeight: 400 }}>/day</span></b>
              </div>
            ))}
          </div>
          <div>
            <div className="line-item"><span className="muted">{inr(q.rate_per_day)} × {nDays} day{nDays > 1 ? 's' : ''}</span><b className="num">{inr(q.rental)}</b></div>
            {q.savings > 0 && <div className="line-item good"><span>You save</span><b className="num">{inr(q.savings)}</b></div>}
            <div className="line-item"><span className="muted">Refundable deposit</span><b className="num">{inr(q.deposit)}</b></div>
            <div className="line-item"><span className="muted">Included kilometres</span><b className="num">{q.km_limit.toLocaleString('en-IN')} km</b></div>
            {credit > 0 && <div className="line-item good"><span>Referral credit</span><b className="num">− {inr(credit)}</b></div>}
            <div className="line-item total"><span>{flexible ? 'Estimated rent' : 'Total rent'}</span><span className="gold num">{inr(q.rental - credit)}</span></div>
          </div>
          {me?.referral?.balance > 0 && <label className="check small"><input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />Use my credit ({inr(me.referral.balance)} available)</label>}
          <input className="input" placeholder="Any note for us? (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Note" />
          <button className="btn primary lg block" disabled={busy || !valid || v.available < 1} onClick={book}>{v.available < 1 ? 'Not available for these dates' : me ? 'Book now' : 'Sign in to book'}</button>
          <p className="tiny dim center">Instant confirmation. No payment now — you pay at pickup{valid ? ` · ${fmtDateTime(toISO(start))}` : ''}.</p>
          {company.whatsapp_number && <a className="btn block" href={waLink(company.whatsapp_number, `Hi, I'm interested in ${v.brand} ${v.model} for ${nDays} days`)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />Ask on WhatsApp</a>}
        </aside>
      </div>
    </section>
  );
}

// Shown on the home page while the referral program runs.
function ReferStrip() {
  const { referral, me } = useSite();
  if (!referral.on) return null;
  const code = me ? '' : invitedBy();
  return (
    <section className="section" id="refer" style={{ paddingBlock: 40 }}><div className="container"><Reveal className="card pad row between wrap refer-strip">
      <div className="row top grow"><span className="step-n"><Icon name="gift" size={20} /></span><div>{code ? <><h3>A friend invited you</h3><p className="muted small">Sign up with code <b>{code}</b>{referral.friend_bonus > 0 ? ` and get ${inr(referral.friend_bonus)} off your first booking` : ''}.</p></>
        : <><h3>Refer a friend, get {inr(referral.bonus)}</h3><p className="muted small">When your friend finishes their first rental, you get {inr(referral.bonus)} off your next booking.{referral.friend_bonus > 0 ? ` Your friend gets ${inr(referral.friend_bonus)} off too.` : ''}</p></>}</div></div>
      <Link className="btn primary" to={me ? '/account?tab=refer' : '/login' + (code ? '' : '?next=' + encodeURIComponent('/account?tab=refer'))}>{code ? 'Sign up' : 'Get my code'}</Link>
    </Reveal></div></section>
  );
}

// Photos of the car when the owner has uploaded them, otherwise the illustration.
function Gallery({ v }) {
  const [i, setI] = useState(0);
  const photos = v.photos || [];
  if (!photos.length) return <div className="car-stage rise" style={{ borderRadius: 20, border: '1px solid var(--line)', aspectRatio: '16/9' }}><CarArt vehicle={v} glow />{v.featured ? <span className="pill gold tl"><Icon name="star" size={11} />Featured</span> : null}</div>;
  const n = photos.length; const at = Math.min(i, n - 1);
  return (
    <div className="stack tight rise">
      <div className="car-stage" style={{ borderRadius: 20, border: '1px solid var(--line)', aspectRatio: '16/9' }}>
        <img src={fileUrl(photos[at], 960)} alt={`${v.brand} ${v.model} photo ${at + 1}`} />
        {v.featured ? <span className="pill gold tl"><Icon name="star" size={11} />Featured</span> : null}
        {n > 1 && <><button className="gal-nav l" onClick={() => setI((at - 1 + n) % n)} aria-label="Previous photo"><Icon name="chevL" /></button><button className="gal-nav r" onClick={() => setI((at + 1) % n)} aria-label="Next photo"><Icon name="chevR" /></button><span className="pill tr">{at + 1} / {n}</span></>}
      </div>
      {n > 1 && <div className="gal-thumbs">{photos.map((p, k) => <button key={p} className={k === at ? 'on' : ''} onClick={() => setI(k)} aria-label={`Photo ${k + 1}`}><img src={fileUrl(p, 320)} alt="" loading="lazy" /></button>)}</div>}
    </div>
  );
}

export function AuthPage() {
  const { refreshMe, me, referral } = useSite();
  const [ref, setRef] = useState(invitedBy);
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [mode, setMode] = useState('otp'); // otp | login | register
  const [step, setStep] = useState('phone'); // phone | code | name
  const [phone, setPhone] = useState(''); const [code, setCode] = useState(''); const [name, setName] = useState('');
  const [testCode, setTestCode] = useState(null); const [busy, setBusy] = useState(false); const [wait, setWait] = useState(0);
  const next = params.get('next') || '/account';
  useEffect(() => { if (me) nav(next, { replace: true }); }, [me]);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const done = async (r, msg) => { token.set('customer', r.token); await refreshMe(); toast(msg); };
  const submit = async (v) => done(await post(`/auth/customer/${mode}`, v), mode === 'login' ? 'Welcome back' : 'Account created');
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e.message, 'error'); } setBusy(false); };
  const sendOtp = (e) => { e?.preventDefault(); run(async () => { const r = await post('/auth/otp/send', { phone }); setTestCode(r.test ? r.test_code : null); setCode(''); setStep('code'); setWait(30); }); };
  const verify = (e) => { e?.preventDefault(); run(async () => { const r = await post('/auth/otp/verify', { phone, code, name: step === 'name' ? name : undefined, ref: step === 'name' && referral.on && ref.trim() ? ref : undefined }); if (r.need_name) setStep('name'); else { if (step === 'name') forgetInvite(); await done(r, 'Signed in'); } }); };
  const head = mode === 'otp' ? (step === 'phone' ? ['Sign in or sign up', 'Enter your mobile number'] : step === 'code' ? ['Verify', 'Enter the OTP'] : ['One last thing', 'What is your name?']) : mode === 'login' ? ['Welcome back', 'Sign in with password'] : ['New here', 'Create your account'];
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 460 }}>
        <div className="card pad stack rise">
          <div><div className="mono">{head[0]}</div><h2 style={{ marginTop: 6 }}>{head[1]}</h2></div>
          {mode === 'otp' && step === 'phone' && (
            <form className="stack" onSubmit={sendOtp}>
              <div className="field"><label htmlFor="otp-phone">Mobile number</label>
                <div className="row" style={{ gap: 8 }}><span className="input" style={{ width: 62, display: 'grid', placeItems: 'center', flex: 'none' }}>+91</span>
                  <input id="otp-phone" className="input" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} autoFocus /></div>
              </div>
              <button className="btn primary lg block" disabled={busy || phone.length !== 10}>{busy ? 'Sending…' : 'Get OTP'}</button>
              <p className="tiny dim center">We send a 6-digit code by SMS. New customers get an account automatically.</p>
            </form>
          )}
          {mode === 'otp' && step === 'code' && (
            <form className="stack" onSubmit={verify}>
              <p className="muted small">Sent to <b style={{ color: 'var(--text)' }}>+91 {phone}</b> · <button type="button" className="gold linkbtn" onClick={() => setStep('phone')}>Change</button></p>
              {testCode && <div className="note">Test mode — SMS is not switched on yet. Use OTP <b className="mono" style={{ fontSize: 15 }}>{testCode}</b></div>}
              <input className="input otp-input" inputMode="numeric" autoComplete="one-time-code" placeholder="••••••" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="6-digit OTP" autoFocus />
              <button className="btn primary lg block" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify & continue'}</button>
              <button type="button" className="btn ghost" disabled={wait > 0 || busy} onClick={sendOtp}>{wait > 0 ? `Resend OTP in ${wait}s` : 'Resend OTP'}</button>
            </form>
          )}
          {mode === 'otp' && step === 'name' && (
            <form className="stack" onSubmit={verify}>
              <div className="field"><label htmlFor="otp-name">Full name (as on your driving licence)</label><input id="otp-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
              {referral.on && <div className="field"><label htmlFor="otp-ref">Referral code (optional)</label><input id="otp-ref" className="input" value={ref} maxLength={20} autoCapitalize="characters" onChange={(e) => setRef(e.target.value.toUpperCase())} />{referral.friend_bonus > 0 && <span className="tiny dim">Get {inr(referral.friend_bonus)} off your first booking with a friend's code.</span>}</div>}
              <button className="btn primary lg block" disabled={busy || name.trim().length < 2}>{busy ? 'Creating…' : 'Create my account'}</button>
            </form>
          )}
          {mode !== 'otp' && <Form key={mode} initial={{ ref: mode === 'register' && referral.on ? ref : undefined }} submitLabel={mode === 'login' ? 'Sign In' : 'Create account'} onSubmit={submit}
            fields={[...(mode === 'register' ? [{ name: 'name', label: 'Full name (as on licence)', required: true, full: true, autoComplete: 'name' }] : []),
              { name: 'phone', label: 'Mobile number', type: 'tel', required: true, full: true, placeholder: '10-digit number', autoComplete: 'tel' },
              { name: 'password', label: 'Password', type: 'password', required: true, full: true, autoComplete: mode === 'login' ? 'current-password' : 'new-password', hint: mode === 'register' ? 'At least 6 characters' : undefined }, ...(mode === 'register' && referral.on ? [{ name: 'ref', label: 'Referral code (optional)', full: true }] : [])]} />}
          <div className="stack tight" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            {mode !== 'otp' && <button className="btn ghost" onClick={() => { setMode('otp'); setStep('phone'); }}><Icon name="phone" size={15} />Sign in with OTP instead</button>}
            {mode !== 'login' && <button className="btn ghost" onClick={() => setMode('login')}><Icon name="key" size={15} />Sign in with password</button>}
            {mode === 'login' && <button className="btn ghost" onClick={() => setMode('register')}>New here? Create an account with a password</button>}
          </div>
        </div>
      </div>
    </section>
  );
}

// Who took the stock photos used on the site, and under which licence (required by those licences).
export function Credits() {
  const { data } = useData('/public/photo-credits');
  return (
    <section className="section">
      <div className="container stack" style={{ maxWidth: 860 }}>
        <div><div className="mono">Credits</div><h2>Photo credits</h2><p className="muted" style={{ marginTop: 8 }}>Some photos on this site show the car model, not the exact vehicle you will receive. They come from Wikimedia Commons and are used under the licences below.</p></div>
        {!data ? <Loading /> : (
          <div className="card pad stack tight">
            {data.map((c) => (
              <div key={c.source} className="small" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
                <a href={c.source} target="_blank" rel="noreferrer">{String(c.title).replace(/.(jpe?g|png)$/i, '')}</a>
                <div className="muted">Photo: {c.author} · {c.license_url ? <a href={c.license_url} target="_blank" rel="noreferrer">{c.license}</a> : c.license}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
