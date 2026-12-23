import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './icons.jsx';
import { toast } from './ui.jsx';
import { uploadVideo, fileUrl } from '../lib/api.js';

export const MAX_VIDEO_SECONDS = 30;
const MAX_VIDEO_MB = 150; // same limit as the server; only phone-camera or gallery videos get anywhere near it
// MP4 first: it plays on every phone and computer. WebM is for browsers that cannot record MP4.
const TYPES = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
const clock = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;

// Escape closes only this layer, not the handover form underneath it.
function useEscape(onEscape) {
  const fn = useRef(onEscape); fn.current = onEscape;
  const on = !!onEscape;
  useEffect(() => {
    if (!on) return undefined;
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fn.current?.(); } };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [on]);
}

// Length in seconds, or null when the browser cannot tell.
const videoLength = (file) => new Promise((resolve) => {
  const v = document.createElement('video'); const url = URL.createObjectURL(file);
  const done = (n) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(Number.isFinite(n) && n > 0 ? n : null); };
  const timer = setTimeout(() => done(null), 8000);
  v.preload = 'metadata'; v.onloadedmetadata = () => done(v.duration); v.onerror = () => done(null); v.src = url;
});

/* Full-screen camera. Stops by itself at 30 seconds, then shows the clip before it is uploaded.
   Recorded at 720p without sound: a clip is about 10 MB, and no microphone permission is needed. */
function Recorder({ label, onDone, onClose, onPhoneCamera }) {
  const [phase, setPhase] = useState('opening'); // opening → ready → rec → review, or error
  const [take, setTake] = useState(1);
  const [secs, setSecs] = useState(0);
  const [clip, setClip] = useState(null); // { file, url }
  const [error, setError] = useState('');
  const live = useRef(null); const stream = useRef(null); const rec = useRef(null);
  useEscape(onClose);

  useEffect(() => {
    let gone = false; setPhase('opening'); setSecs(0);
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } })
      .then((s) => {
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s; live.current.srcObject = s; live.current.play().catch(() => {}); setPhase('ready');
      })
      .catch((e) => {
        if (gone) return;
        setError(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow the camera for this app in the phone settings, or use the phone camera instead.' : 'The camera could not be opened here. Use the phone camera instead.');
        setPhase('error');
      });
    return () => {
      gone = true;
      if (rec.current) { rec.current.onstop = null; if (rec.current.state !== 'inactive') rec.current.stop(); rec.current = null; }
      stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    };
  }, [take]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  useEffect(() => {
    if (phase !== 'rec') return undefined;
    const from = performance.now();
    const tick = setInterval(() => setSecs(Math.min(MAX_VIDEO_SECONDS, (performance.now() - from) / 1000)), 200);
    const end = setTimeout(stop, MAX_VIDEO_SECONDS * 1000);
    return () => { clearInterval(tick); clearTimeout(end); };
  }, [phase]);

  const start = () => {
    try {
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream.current, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 2500000 });
      const parts = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = () => {
        stream.current?.getTracks().forEach((t) => t.stop());
        const type = (r.mimeType || mimeType || 'video/webm').split(';')[0];
        const blob = new Blob(parts, { type });
        if (!blob.size) { setError('Nothing was recorded. Try again, or use the phone camera instead.'); setPhase('error'); return; }
        setClip({ file: new File([blob], `${label.toLowerCase().replace(/\W+/g, '-')}.${type === 'video/mp4' ? 'mp4' : 'webm'}`, { type }), url: URL.createObjectURL(blob) });
        setPhase('review');
      };
      rec.current = r; r.start(1000); setPhase('rec');
    } catch { setError('Recording does not work on this phone. Use the phone camera instead.'); setPhase('error'); }
  };
  const again = () => { setClip(null); setTake((n) => n + 1); };

  return createPortal(
    <div className="vrec" role="dialog" aria-modal="true" aria-label={`Record ${label}`}>
      <div className="vrec-top"><b>{label}</b>
        {phase === 'rec' ? <span className="vrec-time on"><i />{clock(secs)} / {clock(MAX_VIDEO_SECONDS)}</span> : phase === 'ready' && <span className="vrec-time">Up to {MAX_VIDEO_SECONDS} seconds</span>}
        <button type="button" className="iconbtn" onClick={onClose} aria-label="Close camera"><Icon name="x" /></button></div>
      <div className="vrec-view">
        {phase === 'review' ? <video key="clip" src={clip.url} controls autoPlay muted playsInline />
          : phase === 'error' ? <div className="vrec-msg"><Icon name="alert" size={30} /><p role="alert">{error}</p></div>
            : <video key="live" ref={live} muted playsInline autoPlay />}
        {phase === 'opening' && <div className="vrec-msg over">Opening camera…</div>}
      </div>
      {phase === 'rec' && <div className="vrec-bar"><i style={{ width: `${(secs / MAX_VIDEO_SECONDS) * 100}%` }} /></div>}
      <div className="vrec-foot">
        {phase === 'review' ? <><button type="button" className="btn" onClick={again}><Icon name="video" size={16} />Record again</button><button type="button" className="btn primary" onClick={() => onDone(clip.file)}><Icon name="check" size={16} />Use video</button></>
          : phase === 'error' ? <><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn primary" onClick={onPhoneCamera}><Icon name="camera" size={16} />Use phone camera</button></>
            : <button type="button" className={'vrec-btn' + (phase === 'rec' ? ' on' : '')} disabled={phase === 'opening'} onClick={phase === 'rec' ? stop : start} aria-label={phase === 'rec' ? 'Stop recording' : 'Start recording'}><i /></button>}
      </div>
    </div>, document.body);
}

/* One video tile. value: a file id, 'busy' while it uploads, 'failed' when it did not go through, or nothing. */
export default function VideoInput({ label, value, onChange }) {
  const [ask, setAsk] = useState(false);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pct, setPct] = useState(0);
  const [failed, setFailed] = useState(null); // kept so a clip is not lost when the network drops
  const cam = useRef(null); const gal = useRef(null);
  const saved = Number(value) > 0;
  useEscape(ask ? () => setAsk(false) : playing ? () => setPlaying(false) : null);

  const send = async (file) => {
    const before = saved ? value : null; setPct(0); onChange('busy');
    try { const id = await uploadVideo(file, setPct); setFailed(null); onChange(id); } catch (e) { toast(e.message, 'error'); setFailed({ file, before }); onChange('failed'); }
  };
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    if (!f.type.startsWith('video/')) { toast('Choose a video file', 'error'); return; }
    if (f.size > MAX_VIDEO_MB * 1024 * 1024) { toast(`This video is over ${MAX_VIDEO_MB} MB. Record it in the app instead.`, 'error'); return; }
    const len = await videoLength(f);
    if (len > MAX_VIDEO_SECONDS + 1.5) { toast(`This video is ${Math.round(len)} seconds long. The limit is ${MAX_VIDEO_SECONDS} seconds.`, 'error'); return; }
    send(f);
  };
  const record = () => { setAsk(false); if (canRecord()) setRecording(true); else cam.current?.click(); };
  const opt = (icon, title, text, onClick, first) => <button type="button" className="sheet-opt" onClick={onClick} autoFocus={first}><span className="sheet-ico"><Icon name={icon} size={22} /></span><span><b>{title}</b><small>{text}</small></span><Icon name="chevR" size={18} /></button>;

  return (
    <>
      <button type="button" className={'photo' + (saved ? ' has' : '') + (value === 'failed' ? ' failed' : '')} onClick={() => value !== 'busy' && setAsk(true)} aria-haspopup="dialog">
        {saved ? <><video src={fileUrl(value) + '#t=0.1'} muted playsInline preload="metadata" tabIndex={-1} /><span className="vid-play" aria-hidden="true"><Icon name="play" size={16} /></span><span className="cap">{label}</span></>
          : value === 'busy' ? <span>Uploading…<br />{pct}%</span>
            : value === 'failed' ? <span><Icon name="alert" size={20} /><br />Not uploaded<br />Tap to retry</span>
              : <span><Icon name="video" size={20} /><br />{label}</span>}
      </button>
      <input ref={cam} type="file" accept="video/*" capture="environment" onChange={pick} hidden />
      <input ref={gal} type="file" accept="video/*" onChange={pick} hidden />
      {ask && createPortal(
        <div className="sheet-back" onClick={() => setAsk(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" aria-hidden="true" />
            <div className="sheet-title">{label}</div>
            {value === 'failed' && failed && opt('trend', 'Try the upload again', 'Your video is still here', () => { setAsk(false); send(failed.file); }, true)}
            {saved && opt('play', 'Play video', 'Check what was recorded', () => { setAsk(false); setPlaying(true); }, true)}
            {opt('video', saved ? 'Record again' : 'Record a video', canRecord() ? `Stops by itself at ${MAX_VIDEO_SECONDS} seconds, no sound` : `Opens the phone camera. Keep it under ${MAX_VIDEO_SECONDS} seconds`, record, !saved && value !== 'failed')}
            {opt('image', 'Choose from gallery', `A saved video of ${MAX_VIDEO_SECONDS} seconds or less`, () => { setAsk(false); gal.current?.click(); })}
            {(saved || value === 'failed') && opt('trash', 'Remove', value === 'failed' && failed?.before ? 'Go back to the earlier video' : 'Leave this video out', () => { setAsk(false); onChange((value === 'failed' && failed?.before) || null); setFailed(null); })}
            <button type="button" className="btn sheet-cancel" onClick={() => setAsk(false)}>Cancel</button>
          </div>
        </div>, document.body)}
      {recording && <Recorder label={label} onClose={() => setRecording(false)} onDone={(f) => { setRecording(false); send(f); }} onPhoneCamera={() => { cam.current?.click(); setRecording(false); }} />}
      {playing && saved && createPortal(
        <div className="vrec" role="dialog" aria-modal="true" aria-label={label}>
          <div className="vrec-top"><b>{label}</b><button type="button" className="iconbtn" onClick={() => setPlaying(false)} aria-label="Close video"><Icon name="x" /></button></div>
          <div className="vrec-view"><video src={fileUrl(value)} controls autoPlay muted playsInline /></div>
        </div>, document.body)}
    </>
  );
}
