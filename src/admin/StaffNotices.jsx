import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/icons.jsx';
import { toast } from '../components/ui.jsx';
import { api, post } from '../lib/api.js';
import { ago, fmtDateTime } from '../lib/format.js';

const FROM = { app: 'Booked on the website or app', whatsapp: 'Booked on WhatsApp' };

// Two short tones. Phones and browsers allow sound only after the page has been touched once; until then it stays silent.
let audio;
function chime() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
    [[880, 0], [1175, 0.18]].forEach(([hz, at]) => {
      const o = audio.createOscillator(); const g = audio.createGain(); const t = audio.currentTime + at;
      o.frequency.value = hz; g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.36);
    });
  } catch { /* no sound on this device */ }
}

// Pop-ups for new bookings and finished handovers. The server decides who gets which; each stays until it is closed.
export default function StaffNotices() {
  const nav = useNavigate();
  const [rows, setRows] = useState([]);
  const known = useRef(new Set()); const closed = useRef(new Set());
  useEffect(() => {
    const load = () => api('/notices').then((list) => {
      const open = list.filter((n) => !closed.current.has(n.id));
      if (open.some((n) => !known.current.has(n.id))) chime();
      open.forEach((n) => known.current.add(n.id));
      setRows(open);
    }).catch(() => {});
    const back = () => document.visibilityState === 'visible' && load();
    load(); const t = setInterval(load, 10000);
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, []);
  const close = (list) => {
    const ids = list.map((n) => n.id);
    ids.forEach((id) => closed.current.add(id));
    setRows((r) => r.filter((n) => !ids.includes(n.id)));
    post('/notices/seen', { ids }).catch((e) => { ids.forEach((id) => closed.current.delete(id)); toast(e.message, 'error'); });
  };
  if (!rows.length) return null;
  const shown = rows.slice(0, 3);
  return (
    <div className="notices" role="alert">
      {shown.map((n) => (
        <div key={n.id} className={'notice ' + n.kind}>
          <div className="notice-top"><Icon name={n.kind === 'booking' ? 'calendar' : 'key'} size={16} /><b>{n.kind === 'booking' ? 'New booking' : 'Car handed over'}</b><span className="dim tiny">{ago(n.created_at)}</span></div>
          <div className="notice-reg">{n.reg_no}</div>
          <div><b>{n.brand} {n.model}</b> · {n.customer_name}</div>
          <div className="small muted">{n.kind === 'booking' ? 'Pickup ' + fmtDateTime(n.start_at) : 'Return ' + (n.open_ended ? 'date open' : fmtDateTime(n.end_at))}{n.kind === 'booking' && n.pickup_location ? ' · ' + n.pickup_location : ''}</div>
          <div className="tiny dim">{n.code} · {n.by_name ? (n.kind === 'booking' ? 'Booked by ' : 'Handed over by ') + n.by_name : FROM[n.source] || 'Booked by the customer'}</div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary sm" onClick={() => { close([n]); nav('/admin/bookings/' + n.booking_id); }}>Open booking</button>
            <button className="btn sm" onClick={() => close([n])}>OK</button>
          </div>
        </div>
      ))}
      {rows.length > 1 && <button className="btn sm notice-all" onClick={() => close(rows)}>{rows.length > 3 ? `${rows.length - 3} more · ` : ''}Close all {rows.length}</button>}
    </div>
  );
}
