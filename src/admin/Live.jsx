// Two live screens: the WhatsApp inbox (chats of the linked number, inside the admin panel) and the GPS map.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import WaAlerts from './WaAlerts.jsx';
import { Badge, Empty, Loading, Search, Stat, Tabs, act } from '../components/ui.jsx';
import { api, post } from '../lib/api.js';
import { ago, initials, fmtDateTime } from '../lib/format.js';

const prettyPhone = (c) => (c.length === 12 && c.startsWith('91') ? `+91 ${c.slice(2, 7)} ${c.slice(7)}` : '+' + c);
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const dayLabel = (d) => { const x = new Date(d), t = new Date(); if (sameDay(x, t)) return 'Today'; t.setDate(t.getDate() - 1); return sameDay(x, t) ? 'Yesterday' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
const clock = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/* ───────── WhatsApp inbox ───────── */
export function WhatsAppInbox() {
  const { can, reloadWa, waOpen } = useAdmin();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const open = params.get('chat'); const view = open || params.get('view') === 'chats' ? 'chats' : 'alerts';
  const [status, setStatus] = useState(null);
  const [chats, setChats] = useState(null);
  const [conv, setConv] = useState(null);
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const count = useRef(0);
  const edit = can('leads.edit');

  const loadChats = () => api('/whatsapp/chats').then(setChats).catch(() => {});
  const loadConv = () => (open ? api('/whatsapp/chats/' + open).then(setConv).catch(() => {}) : setConv(null));
  useEffect(() => {
    const tick = () => { api('/whatsapp/status').then(setStatus).catch(() => {}); loadChats(); };
    tick(); const t = setInterval(tick, 4000); return () => clearInterval(t);
  }, []);
  useEffect(() => { setConv(null); count.current = 0; loadConv(); if (!open) return undefined; const t = setInterval(loadConv, 3000); return () => clearInterval(t); }, [open]);
  useEffect(() => { const n = conv?.messages.length || 0; if (n !== count.current) { count.current = n; endRef.current?.scrollIntoView({ block: 'end' }); } }, [conv]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    if (await act(() => post(`/whatsapp/chats/${open}/send`, { text }))) { setText(''); await loadConv(); loadChats(); reloadWa?.(); }
    setSending(false);
  };
  const toLead = () => act(async () => { const r = await post(`/whatsapp/chats/${open}/lead`); nav('/admin/leads?open=' + r.id); });
  const list = useMemo(() => (chats || []).filter((c) => !q || `${c.name || ''} ${c.chat} ${c.lead?.name || ''} ${c.customer?.name || ''}`.toLowerCase().includes(q.toLowerCase())), [chats, q]);
  const current = (chats || []).find((c) => c.chat === open);
  const title = (c) => c?.customer?.name || c?.lead?.name || c?.name || (c ? prettyPhone(c.chat) : '');
  const phone = status?.status === 'connected'; const linked = phone || !!status?.api; const unread = (chats || []).reduce((n, c) => n + c.unread, 0);

  return (
    <>
      <PageHead title="WhatsApp" sub="Bookings, requests and chats from your WhatsApp number. Every new chat also becomes a lead on its own.">
        {status && <Badge tone={linked ? 'good' : 'warn'}>{phone ? `Linked · +${status.me?.number || ''}` : linked ? 'WhatsApp API connected' : status.status === 'disconnected' ? 'Not linked' : 'Connecting…'}</Badge>}
      </PageHead>
      {status && !linked && (
        <div className="note row between wrap" style={{ marginBottom: 14 }}>
          <span>{status.status === 'disconnected' ? 'WhatsApp is not linked yet. Scan the QR code once with the business phone, the same way you open WhatsApp Web.' : 'Connecting to WhatsApp…'}</span>
          {status.status === 'disconnected' && <Link className="btn primary sm" to="/admin/settings?tab=whatsapp">Link WhatsApp</Link>}
        </div>
      )}
      <Tabs tabs={[['alerts', `Alerts${waOpen ? ` (${waOpen})` : ''}`], ['chats', `Chats${unread ? ` (${unread})` : ''}`]]} value={view} onChange={(v) => setParams({ view: v })} />
      <div style={{ height: 16 }} />
      {view === 'alerts' && <WaAlerts />}
      {view === 'chats' && <div className={'wa-box card' + (open ? ' has-open' : '') + (status && !linked ? ' with-note' : '')}>
        <div className="wa-list">
          <div style={{ padding: 12, borderBottom: '1px solid var(--line)' }}><Search value={q} onChange={setQ} placeholder="Search name or number…" style={{ width: '100%' }} /></div>
          <div className="wa-scroll">
            {!chats ? <Loading /> : !list.length ? <Empty icon="chat" title={q ? 'No chat matches' : 'No chats yet'}>{q ? 'Try another name or number.' : 'Messages customers send to the linked number appear here.'}</Empty>
              : list.map((c) => (
                <button key={c.chat} className={'wa-chat' + (c.chat === open ? ' on' : '')} onClick={() => setParams({ chat: c.chat })}>
                  <span className="avatar">{initials(title(c).replace(/[^A-Za-z ]/g, '') || 'W')}</span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="row between" style={{ gap: 8 }}><b className="ellipsis">{title(c)}</b><span className="tiny dim" style={{ flex: 'none' }}>{ago(c.at)}</span></span>
                    <span className="row between" style={{ gap: 8 }}><span className="small muted ellipsis">{c.from_me ? 'You: ' : ''}{c.body}</span>{c.unread > 0 && <span className="wa-unread">{c.unread}</span>}</span>
                  </span>
                </button>
              ))}
          </div>
        </div>
        <div className="wa-main">
          {!open ? <Empty icon="chat" title="Select a chat">Pick a conversation on the left to read and reply.</Empty> : (
            <>
              <div className="wa-head">
                <button className="iconbtn only-mobile" onClick={() => setParams({ view: 'chats' })} aria-label="Back to chats"><Icon name="chevL" /></button>
                <span className="avatar">{initials(title(current || conv).replace(/[^A-Za-z ]/g, '') || 'W')}</span>
                <div className="grow" style={{ minWidth: 0 }}><b className="ellipsis" style={{ display: 'block' }}>{title(current || conv) || prettyPhone(open)}</b><span className="tiny dim">{prettyPhone(open)}</span></div>
                {conv?.customer && can('customers.view') && <Link className="btn sm" to={`/admin/customers/${conv.customer.id}`}><Icon name="user" size={14} />Customer</Link>}
                {conv?.lead ? <Link className="btn sm" to={`/admin/leads?open=${conv.lead.id}`}><Icon name="inbox" size={14} />Lead · {conv.lead.status}</Link>
                  : edit && conv && <button className="btn sm primary" onClick={toLead}><Icon name="plus" size={14} />Make lead</button>}
                <a className="iconbtn" href={`tel:+${open}`} aria-label="Call"><Icon name="phone" /></a>
              </div>
              <div className="wa-scroll wa-msgs">
                {!conv ? <Loading /> : conv.messages.map((m, i) => (
                  <div key={m.id} style={{ display: 'contents' }}>
                    {(i === 0 || !sameDay(conv.messages[i - 1].at, m.at)) && <div className="wa-day">{dayLabel(m.at)}</div>}
                    <div className={'wa-msg' + (m.from_me ? ' me' : '')}>{m.body}<span className="t">{clock(m.at)}</span></div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              {edit ? (
                <form className="wa-send" onSubmit={send}>
                  <textarea className="input" rows={1} value={text} placeholder={linked ? 'Type a message' : 'Link WhatsApp to reply'} disabled={!linked} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} aria-label="Message" />
                  <button className="btn primary" disabled={!linked || sending || !text.trim()} aria-label="Send"><Icon name="arrow" size={17} /></button>
                </form>
              ) : <div className="wa-send small dim">Your role can read chats but not reply.</div>}
            </>
          )}
        </div>
      </div>}
    </>
  );
}

/* ───────── GPS live map ───────── */
const STATE = { moving: ['Moving', '#53c556'], idle: ['Engine on, standing', '#fbb315'], parked: ['Parked', '#8a8a96'], offline: ['No signal', '#dc3c3d'], none: ['No GPS data', '#55555f'] };
function gpsState(v) {
  if (!v.gps_at) return 'none';
  if (Date.now() - new Date(v.gps_at) > 30 * 60000) return 'offline';
  if (v.gps_speed > 3) return 'moving';
  return v.gps_ignition ? 'idle' : 'parked';
}

export function Tracking() {
  const { can } = useAdmin();
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(null);
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [trail, setTrail] = useState(null);
  const box = useRef(null); const map = useRef(null); const layer = useRef(null); const line = useRef(null); const fitted = useRef(false);

  const load = () => api('/gps/live').then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([17.385, 78.4867], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m);
    layer.current = L.layerGroup().addTo(m); line.current = L.layerGroup().addTo(m); map.current = m;
    setTimeout(() => m.invalidateSize(), 200);
    return () => m.remove();
  }, []);

  const vehicles = useMemo(() => (data?.vehicles || []).map((v) => ({ ...v, state: gpsState(v), over: v.gps_speed > (data.speed_limit || 100) })), [data]);
  const shown = vehicles.filter((v) => (!filter || (filter === 'over' ? v.over : v.state === filter)) && (!q || `${v.brand} ${v.model} ${v.reg_no} ${v.rented_to || ''}`.toLowerCase().includes(q.toLowerCase())));
  const tracked = vehicles.filter((v) => v.gps_at);

  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    const pts = [];
    for (const v of shown) {
      if (!v.gps_at) continue;
      const color = v.over ? '#dc3c3d' : STATE[v.state][1];
      const icon = L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: `<div class="gps-pin${v.id === sel ? ' sel' : ''}${v.state === 'moving' ? ' live' : ''}" style="--c:${color}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0b0b0d" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3M3 16h18"/></svg></div>` });
      L.marker([v.gps_lat, v.gps_lng], { icon, title: `${v.reg_no} · ${v.brand} ${v.model}`, zIndexOffset: v.id === sel ? 1000 : 0 }).on('click', () => setSel(v.id)).addTo(layer.current);
      pts.push([v.gps_lat, v.gps_lng]);
    }
    if (pts.length && !fitted.current) { fitted.current = true; map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 14 }); }
  }, [shown.map((v) => `${v.id}:${v.gps_at}`).join(), sel]);

  useEffect(() => {
    line.current?.clearLayers(); setTrail(null);
    if (!sel) return;
    const v = vehicles.find((x) => x.id === sel);
    if (v?.gps_at) map.current.setView([v.gps_lat, v.gps_lng], Math.max(map.current.getZoom(), 14));
    api(`/gps/trail/${sel}?hours=24`).then((t) => {
      setTrail(t);
      if (t.length > 1) L.polyline(t.map((p) => [p.lat, p.lng]), { color: '#d9b23a', weight: 3, opacity: 0.9 }).addTo(line.current);
    }).catch(() => {});
  }, [sel]);

  const selected = vehicles.find((v) => v.id === sel);
  const km = useMemo(() => { if (!trail || trail.length < 2) return 0; let d = 0; for (let i = 1; i < trail.length; i++) d += L.latLng(trail[i - 1].lat, trail[i - 1].lng).distanceTo([trail[i].lat, trail[i].lng]); return d / 1000; }, [trail]);
  const topSpeed = trail?.length ? Math.max(...trail.map((p) => p.speed || 0)) : 0;
  const n = (s) => vehicles.filter((v) => (s === 'over' ? v.over : v.state === s)).length;
  const demo = () => act(async () => { await post('/gps/demo'); fitted.current = false; await load(); }, 'Sample positions loaded');

  return (
    <>
      <PageHead title="Live tracking" sub="Where every car is right now. Positions come from the GPS device fitted in each vehicle.">
        <Search value={q} onChange={setQ} placeholder="Reg no, model, customer…" style={{ width: 230 }} />
      </PageHead>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat icon="pin" label="Reporting" value={`${tracked.length} / ${vehicles.length}`} sub="vehicles with a position" />
        <Stat icon="trend" label="Moving now" value={n('moving')} sub={`${n('idle')} standing with engine on`} />
        <Stat icon="alert" label={`Over ${data?.speed_limit || 100} km/h`} value={n('over')} sub="right now" tone={n('over') ? 'crit' : ''} />
        <Stat icon="clock" label="No signal" value={n('offline')} sub="silent for 30+ minutes" tone={n('offline') ? 'warn' : ''} />
      </div>
      {data && !tracked.length && (
        <div className="note row between wrap" style={{ marginBottom: 14 }}>
          <span>No vehicle has sent a position yet. Fit GPS devices and connect them in Admin Settings → Integrations, or load sample positions to see how this screen works.</span>
          {can('settings.edit') && <button className="btn primary sm" onClick={demo}>Load sample positions</button>}
        </div>
      )}
      <div className="track card">
        <div className="track-list">
          <div className="row wrap" style={{ gap: 6, padding: 10, borderBottom: '1px solid var(--line)' }}>
            {[['', 'All'], ['moving', 'Moving'], ['idle', 'Standing'], ['parked', 'Parked'], ['offline', 'No signal'], ['over', 'Overspeed']].map(([k, l]) => <button key={k} className={'chip' + (filter === k ? ' active' : '')} style={{ height: 28, padding: '0 10px', fontSize: 12 }} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          <div className="wa-scroll">
            {!data ? <Loading /> : !shown.length ? <Empty icon="car" title="No vehicles match" /> : shown.map((v) => (
              <button key={v.id} className={'wa-chat' + (v.id === sel ? ' on' : '')} onClick={() => setSel(v.id === sel ? null : v.id)}>
                <span className="gps-dot" style={{ background: v.over ? '#dc3c3d' : STATE[v.state][1] }} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="row between" style={{ gap: 8 }}><b className="ellipsis">{v.brand} {v.model}</b><span className="tiny mono dim" style={{ flex: 'none' }}>{v.reg_no}</span></span>
                  <span className="row between small muted" style={{ gap: 8 }}><span className="ellipsis">{v.rented_to ? v.rented_to : STATE[v.state][0]}</span><span style={{ flex: 'none' }} className={v.over ? 'crit' : ''}>{v.gps_at ? (v.state === 'moving' ? `${Math.round(v.gps_speed)} km/h` : ago(v.gps_at)) : '—'}</span></span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="track-map">
          <div ref={box} className="map" />
          {selected && (
            <div className="track-info card pad stack tight">
              <div className="row between"><div><b>{selected.brand} {selected.model}</b><div className="tiny mono dim">{selected.reg_no}</div></div><button className="iconbtn" onClick={() => setSel(null)} aria-label="Close"><Icon name="x" size={16} /></button></div>
              <div className="row wrap" style={{ gap: 6 }}><span className="badge" style={{ color: STATE[selected.state][1] }}>{STATE[selected.state][0]}</span>{selected.over && <span className="badge crit">Overspeed</span>}</div>
              {selected.gps_at ? (
                <div className="kv small"><div><span>Speed</span><b>{Math.round(selected.gps_speed || 0)} km/h</b></div><div><span>Last update</span><b>{fmtDateTime(selected.gps_at)}</b></div>
                  <div><span>Last 24 h</span><b>{km.toFixed(1)} km</b></div><div><span>Top speed</span><b>{Math.round(topSpeed)} km/h</b></div></div>
              ) : <p className="small muted">{selected.gps_id ? 'The device has not reported yet.' : 'No GPS device ID is saved for this vehicle. Add it in the vehicle\'s Edit form.'}</p>}
              {selected.rented_to && <div className="small"><Icon name="user" size={13} /> {selected.rented_to} · <a className="gold" href={`tel:${selected.rented_phone}`}>{selected.rented_phone}</a></div>}
              <div className="row wrap" style={{ gap: 6 }}>
                <Link className="btn sm" to={`/admin/fleet/${selected.id}`}>Vehicle</Link>
                {selected.booking_id && can('bookings.view') && <Link className="btn sm" to={`/admin/bookings/${selected.booking_id}`}>Booking</Link>}
                {selected.gps_at && <a className="btn sm" href={`https://www.google.com/maps?q=${selected.gps_lat},${selected.gps_lng}`} target="_blank" rel="noreferrer"><Icon name="pin" size={13} />Google Maps</a>}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
