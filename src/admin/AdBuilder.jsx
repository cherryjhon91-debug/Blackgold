// Marketing → "New campaign": the form for an ad that the app itself creates and runs on
// Meta (Facebook / Instagram) or Google Search through their APIs.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/icons.jsx';
import { Modal, PhotoInput, act, confirmBox, toast } from '../components/ui.jsx';
import { api, post, put } from '../lib/api.js';
import { inr, today } from '../lib/format.js';

export const isMeta = (c) => ['facebook', 'instagram', 'meta'].includes(c.platform);
export const PLATFORM_LABEL = { meta: 'Facebook + Instagram', facebook: 'Facebook', instagram: 'Instagram', google: 'Google Search', whatsapp: 'WhatsApp', other: 'Other' };
const lines = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);
const CTAS = [['BOOK_NOW', 'Book now'], ['LEARN_MORE', 'Learn more'], ['CONTACT_US', 'Contact us'], ['GET_QUOTE', 'Get quote']];
const blankSpec = (platform, site) => (platform === 'google'
  ? { final_url: site || '', keywords: '', match_type: 'PHRASE', negative_keywords: '', headlines: '', descriptions: '', path1: 'self-drive', path2: 'cars', geo: [], bidding: 'clicks', max_cpc: '', search_partners: false }
  : { destination: 'whatsapp', placements: ['facebook', 'instagram'], image_file_id: null, primary_text: '', headline: '', description: '', cta: 'BOOK_NOW', final_url: site || '', cities: [], age_min: 21, age_max: 55, gender: 'all', interests: [], advantage_audience: true });

// Search box that looks things up on the ad platform (cities, interests, locations) and keeps the picked ones as chips.
function Picker({ type, label, hint, value, onChange, idKey = 'id', radius }) {
  const [q, setQ] = useState(''); const [found, setFound] = useState(null); const [err, setErr] = useState(''); const timer = useRef(0);
  useEffect(() => {
    clearTimeout(timer.current); setErr('');
    if (q.trim().length < 2) { setFound(null); return undefined; }
    timer.current = setTimeout(async () => { try { setFound(await api(`/ads/search?type=${type}&q=${encodeURIComponent(q.trim())}`)); } catch (e) { setFound(null); setErr(e.message); } }, 350);
    return () => clearTimeout(timer.current);
  }, [q, type]);
  const add = (x) => { if (!value.some((v) => String(v[idKey]) === String(x[idKey]))) onChange([...value, { [idKey]: x[idKey], name: x.name, ...(radius ? { radius: 25 } : {}) }]); setQ(''); setFound(null); };
  return (
    <div className="field full">
      <label>{label}</label>
      {value.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{value.map((v, i) => (
        <span key={v[idKey]} className="pick">{v.name}{radius && <><input type="number" min="17" max="80" value={v.radius} onChange={(e) => onChange(value.map((o, k) => (k === i ? { ...o, radius: e.target.value } : o)))} aria-label={`Radius around ${v.name} in km`} /> km</>}
          <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label={`Remove ${v.name}`}>×</button></span>))}</div>}
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search…" aria-label={label} autoComplete="off" />
      {found && <div className="pick-list">{found.length ? found.map((x) => <button type="button" key={x[idKey]} onClick={() => add(x)}><b>{x.name}</b>{x.hint && <span className="tiny dim"> · {x.hint}</span>}</button>) : <span className="tiny dim" style={{ padding: 10 }}>Nothing found</span>}</div>}
      {err ? <span className="tiny warn">{err}</span> : hint && <span className="tiny dim">{hint}</span>}
    </div>
  );
}
// Text box with one item per line and a live check against the platform's limits.
function Lines({ label, value, onChange, max, min, most, rows = 5, hint, placeholder }) {
  const list = lines(value); const long = list.filter((x) => x.length > max);
  const bad = long.length || (min && list.length < min) || (most && list.length > most);
  return (
    <div className="field full">
      <label>{label}</label>
      <textarea className="input" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} />
      <span className={'tiny ' + (bad ? 'warn' : 'dim')}>{list.length}{most ? ` of ${min}–${most}` : ''} · one per line{max ? ` · max ${max} characters each` : ''}{long.length ? ` · too long: "${long[0].slice(0, 34)}…" (${long[0].length})` : ''}{hint ? ` · ${hint}` : ''}</span>
    </div>
  );
}
const F = ({ label, hint, full, children }) => <div className={'field' + (full ? ' full' : '')}><label>{label}</label>{children}{hint && <span className="tiny dim">{hint}</span>}</div>;
const Sec = ({ n, title, sub, children }) => <section className="ad-sec"><div className="ad-sec-h"><span>{n}</span><div><h4>{title}</h4>{sub && <p className="tiny dim">{sub}</p>}</div></div><div className="form-grid">{children}</div></section>;

export default function AdBuilder({ platform, row, staff, status, onClose, onDone }) {
  const kind = row ? (isMeta(row) ? 'meta' : 'google') : platform;
  const [v, setV] = useState(() => (row ? { ...row, spec: { ...blankSpec(kind, status.site_url), ...JSON.parse(row.spec || '{}') } } : { name: '', platform: kind, start_date: today(), end_date: '', daily_budget: kind === 'meta' ? 500 : 400, budget: '', run_by: '', notes: '', spec: blankSpec(kind, status.site_url) }));
  const [busy, setBusy] = useState(false);
  const s = v.spec; const up = (patch) => setV((o) => ({ ...o, ...patch })); const sp = (patch) => setV((o) => ({ ...o, spec: { ...o.spec, ...patch } }));
  const connected = status[kind]; const days = v.end_date && v.start_date ? Math.max(1, Math.round((new Date(v.end_date) - new Date(v.start_date)) / 86400000) + 1) : 0;
  const input = (key, props = {}) => <input className="input" value={s[key] ?? ''} onChange={(e) => sp({ [key]: e.target.value })} {...props} />;
  const suggest = () => act(async () => {
    const g = await api('/ads/suggest');
    if (kind === 'google') sp({ keywords: s.keywords || g.keywords.join('\n'), negative_keywords: s.negative_keywords || g.negative_keywords.join('\n'), headlines: s.headlines || g.headlines.join('\n'), descriptions: s.descriptions || g.descriptions.join('\n'), final_url: s.final_url || g.final_url });
    else sp({ primary_text: s.primary_text || g.primary_text, headline: s.headline || g.headline, description: s.description || g.description, final_url: s.final_url || g.final_url });
  }, 'Filled from your cars, prices and locations. Edit as you like.');
  const save = async (launch) => {
    if (launch && !(await confirmBox(`Start this ad now? ${kind === 'meta' ? 'Meta' : 'Google'} will charge your ad account up to about ${inr(v.daily_budget)} per day${v.budget ? `, and the app stops it at ${inr(v.budget)} in total` : v.end_date ? ` until ${v.end_date}` : ' until you pause it'}.`, { yes: 'Start the ad' }))) return;
    setBusy(true);
    await act(async () => {
      const id = row ? (await put(`/ads/campaigns/${row.id}`, v), row.id) : (await post('/ads/campaigns', v)).id;
      if (launch) { try { await post(`/ads/campaigns/${id}/launch`, { live: true }); } catch (e) { onDone(''); throw new Error(`Saved as a draft, but the ad could not start. ${e.message}`); } }
      onDone(launch ? 'Ad sent to the platform. It goes live after their review (usually within a day).' : 'Draft saved');
    });
    setBusy(false);
  };
  return (
    <Modal size="lg" title={`${row ? 'Edit' : 'New'} ${kind === 'meta' ? 'Facebook / Instagram' : 'Google Search'} ad`} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !v.name} onClick={() => save(false)}>Save draft</button><button className="btn primary" disabled={busy || !v.name || !connected} onClick={() => save(true)}><Icon name="megaphone" size={16} />Save & start ad</button></>}>
      <div className="stack loose">
        {!connected && <div className="note">The {kind === 'meta' ? 'Meta' : 'Google Ads'} account is not connected yet, so this can only be saved as a draft{kind === 'meta' ? ' and cities / interests cannot be searched' : ' and locations cannot be searched'}. <Link className="gold" to="/admin/settings?tab=keys">Add the keys in Settings → API keys</Link>.</div>}
        <div className="row between wrap"><span className="small muted">Not sure what to write?</span><button type="button" className="btn sm" onClick={suggest}><Icon name="star" size={14} />Fill suggestions from my fleet</button></div>

        <Sec n="1" title="Campaign & budget" sub="The platform spends about the daily budget each day. The total budget is a safety limit kept by this app.">
          <F label="Campaign name *" full><input className="input" value={v.name} onChange={(e) => up({ name: e.target.value })} placeholder={kind === 'meta' ? 'Instagram: weekend self-drive offer' : 'Google: self drive cars Hyderabad'} /></F>
          <F label="Daily budget (₹) *" hint={kind === 'meta' ? 'Minimum about ₹100 a day' : 'Typical start: ₹300–₹1,000 a day'}><input className="input" type="number" min="50" value={v.daily_budget} onChange={(e) => up({ daily_budget: e.target.value })} /></F>
          <F label="Total budget (₹)" hint={v.budget ? 'The ad is paused automatically when this much is spent' : days ? `About ${inr(days * v.daily_budget)} over ${days} days` : 'Optional. Leave empty to run until paused or the end date'}><input className="input" type="number" min="0" value={v.budget ?? ''} onChange={(e) => up({ budget: e.target.value })} /></F>
          <F label="Start date"><input className="input" type="date" value={v.start_date || ''} min={today()} onChange={(e) => up({ start_date: e.target.value })} /></F>
          <F label="End date" hint="Optional"><input className="input" type="date" value={v.end_date || ''} min={v.start_date || today()} onChange={(e) => up({ end_date: e.target.value })} /></F>
          <F label="Run by (team member)"><select className="input" value={v.run_by || ''} onChange={(e) => up({ run_by: e.target.value })}><option value="">Not set</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
        </Sec>

        {kind === 'meta' ? (
          <>
            <Sec n="2" title="Where the ad sends people">
              <F label="When someone taps the ad" full><div className="seg2"><button type="button" className={s.destination === 'whatsapp' ? 'on' : ''} onClick={() => sp({ destination: 'whatsapp' })}>Open a WhatsApp chat with us</button><button type="button" className={s.destination === 'website' ? 'on' : ''} onClick={() => sp({ destination: 'website' })}>Open our website</button></div></F>
              {s.destination === 'whatsapp' ? <p className="tiny dim full">Needs your WhatsApp Business number linked to the Facebook Page. Chats that start from this ad arrive in Leads with this campaign's name{' '}(and the booking assistant can answer them).</p> : (
                <><F label="Website link *" hint="Must start with https://">{input('final_url', { placeholder: 'https://www.yourdomain.com/fleet' })}</F>
                  <F label="Button on the ad"><select className="input" value={s.cta} onChange={(e) => sp({ cta: e.target.value })}>{CTAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F></>)}
              <F label="Show on" full><div className="row wrap" style={{ gap: 18 }}>{['facebook', 'instagram'].map((p) => <label key={p} className="check"><input type="checkbox" checked={s.placements.includes(p)} onChange={(e) => sp({ placements: e.target.checked ? [...s.placements, p] : s.placements.filter((x) => x !== p) })} />{PLATFORM_LABEL[p]}</label>)}</div></F>
            </Sec>
            <Sec n="3" title="The ad" sub="One photo with text. Use a real photo of your car: square (1080 × 1080) works on both apps.">
              <F label="Photo *"><div style={{ maxWidth: 170 }}><PhotoInput label="Ad photo (JPG / PNG)" value={s.image_file_id} onChange={(id) => sp({ image_file_id: id })} visibility="public" /></div></F>
              <F label="Headline *" hint={`${(s.headline || '').length} / 40 characters shown`}>{input('headline', { maxLength: 60, placeholder: 'Self Drive Cars In Hyderabad' })}</F>
              <F label="Main text *" full hint={`${(s.primary_text || '').length} characters · the first 125 show before "See more"`}><textarea className="input" rows={4} value={s.primary_text} onChange={(e) => sp({ primary_text: e.target.value })} placeholder="Self drive cars from ₹1,200/day…" /></F>
              <F label="Small line under the headline" full hint="Optional">{input('description', { maxLength: 60, placeholder: 'From ₹1,200/day · Book online' })}</F>
            </Sec>
            <Sec n="4" title="Who sees it">
              <Picker type="city" idKey="key" radius label="Cities *" value={s.cities} onChange={(cities) => sp({ cities })} hint="Search and pick the city, then set how far around it (17–80 km)." />
              <F label="Age from"><input className="input" type="number" min="18" max="65" value={s.age_min} onChange={(e) => sp({ age_min: e.target.value })} /></F>
              <F label="Age to" hint="65 means 65 and above"><input className="input" type="number" min="18" max="65" value={s.age_max} onChange={(e) => sp({ age_max: e.target.value })} /></F>
              <F label="Gender"><select className="input" value={s.gender} onChange={(e) => sp({ gender: e.target.value })}><option value="all">Everyone</option><option value="male">Men</option><option value="female">Women</option></select></F>
              <Picker type="interest" label="Interests" value={s.interests} onChange={(interests) => sp({ interests })} hint="Optional. Examples: Road trip, Car rental, Travel, Weekend getaways." />
              <label className="check small full"><input type="checkbox" checked={!!s.advantage_audience} onChange={(e) => sp({ advantage_audience: e.target.checked })} />Let Meta also show it to similar people outside these interests when that is likely to work better (Advantage+ audience)</label>
            </Sec>
          </>
        ) : (
          <>
            <Sec n="2" title="Keywords" sub={'People who search these words on Google see the ad. Write "in quotes" for phrase match or [in brackets] for exact match; a plain line uses the match type below.'}>
              <Lines label="Keywords *" value={s.keywords} onChange={(keywords) => sp({ keywords })} max={80} rows={7} placeholder={'self drive cars in hyderabad\n"car rental attapur"\n[self drive car rental hyderabad]'} />
              <F label="Match type for plain lines" hint="Phrase is a safe start; broad reaches more but wastes more"><select className="input" value={s.match_type} onChange={(e) => sp({ match_type: e.target.value })}><option value="PHRASE">Phrase match</option><option value="EXACT">Exact match</option><option value="BROAD">Broad match</option></select></F>
              <Lines label="Negative keywords (never show for these)" value={s.negative_keywords} onChange={(negative_keywords) => sp({ negative_keywords })} max={80} rows={4} placeholder={'with driver\ntaxi\njobs'} />
            </Sec>
            <Sec n="3" title="The ad" sub="Google mixes the headlines and descriptions and keeps the combinations that get the most clicks.">
              <F label="Website link *" full hint="Must start with https://. The campaign number is added so bookings are counted for this ad.">{input('final_url', { placeholder: 'https://www.yourdomain.com/fleet' })}</F>
              <Lines label="Headlines *" value={s.headlines} onChange={(headlines) => sp({ headlines })} max={30} min={3} most={15} rows={8} />
              <Lines label="Descriptions *" value={s.descriptions} onChange={(descriptions) => sp({ descriptions })} max={90} min={2} most={4} rows={5} />
              <F label="Display path 1" hint="Shown after your domain, max 15">{input('path1', { maxLength: 15 })}</F>
              <F label="Display path 2" hint="Max 15">{input('path2', { maxLength: 15 })}</F>
            </Sec>
            <Sec n="4" title="Where and how to bid">
              <Picker type="geo" label="Locations *" value={s.geo} onChange={(geo) => sp({ geo })} hint="Search a city, district or state, e.g. Hyderabad. Only people who are in these places see the ad." />
              <F label="Bidding"><select className="input" value={s.bidding} onChange={(e) => sp({ bidding: e.target.value })}><option value="clicks">Get the most clicks (recommended to start)</option><option value="manual">I set the price per click</option><option value="conversions">Get the most bookings (needs conversion tracking)</option></select></F>
              {s.bidding !== 'conversions' && <F label={s.bidding === 'manual' ? 'Price per click (₹) *' : 'Highest price per click (₹)'} hint={s.bidding === 'manual' ? 'What you pay at most for one click' : 'Optional limit'}>{input('max_cpc', { type: 'number', min: 1, step: '0.5' })}</F>}
              <label className="check small full"><input type="checkbox" checked={!!s.search_partners} onChange={(e) => sp({ search_partners: e.target.checked })} />Also show on Google search partner sites</label>
            </Sec>
          </>
        )}
        <F label="Notes (only for your team)" full><textarea className="input" rows={2} value={v.notes || ''} onChange={(e) => up({ notes: e.target.value })} /></F>
      </div>
    </Modal>
  );
}
