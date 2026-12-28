import { useState } from 'react';
import Icon from '../components/icons.jsx';
import CreditHistory from '../components/CreditHistory.jsx';
import { Badge, Loading, act, toast } from '../components/ui.jsx';
import { post, useData } from '../lib/api.js';
import { inr, fmtDate } from '../lib/format.js';

const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Press and hold the text to copy it', 'error'); } };

// Account → Refer & earn: the customer's code, what they have earned, and the friends who joined.
export default function Refer({ onChange }) {
  const { data: r, reload, error } = useData('/me/referral');
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  if (error && !r) return <div className="error" role="alert">{error}</div>;
  if (!r) return <Loading />;
  const text = `Rent a car from Black Gold. Use my code ${r.code} when you sign up${r.friend_bonus ? ` and get ${inr(r.friend_bonus)} off your first booking` : ''}: ${r.link}`;
  const join = async (e) => { e.preventDefault(); setBusy(true); if (await act(() => post('/me/referral/join', { code }), 'Referral code added')) { await reload(); onChange(); } setBusy(false); };
  return (
    <div className="stack loose">
      <div className="card pad row between wrap">
        <div><div className="small muted">Your credit</div><div className="price" style={{ fontSize: 34 }}>{inr(r.balance)}</div></div>
        <p className="small muted" style={{ maxWidth: 420 }}>{r.balance > 0 ? 'Choose “Use my credit” when you book your next car. It is taken off the rent. The deposit stays the same.' : 'Credit you earn shows here. It is taken off the rent of your next booking.'}</p>
      </div>
      {r.on && <div className="card pad stack">
        <div className="row top"><span className="step-n"><Icon name="gift" size={20} /></span><div><h3>Refer a friend, get {inr(r.bonus)}</h3>
          <p className="muted small">Share your code. When your friend finishes their first rental, you get {inr(r.bonus)} credit.{r.friend_bonus > 0 ? ` Your friend gets ${inr(r.friend_bonus)} off their first booking.` : ''}</p></div></div>
        <div className="ref-code"><span>{r.code}</span><button className="btn sm" onClick={() => copy(r.code)}>Copy code</button></div>
        <div className="row wrap"><a className="btn wa" href={'https://wa.me/?text=' + encodeURIComponent(text)} target="_blank" rel="noreferrer"><Icon name="chat" size={16} />Share on WhatsApp</a><button className="btn" onClick={() => copy(r.link)}>Copy link</button></div>
      </div>}
      {r.referred_by && <p className="small muted">You were referred by <b>{r.referred_by}</b>.</p>}
      {r.can_join && <form className="card pad stack" onSubmit={join}><div><h3>Did a friend refer you?</h3><p className="muted small">Enter their code before your first rental.</p></div>
        <div className="row"><input className="input" value={code} maxLength={20} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Referral code" aria-label="Referral code" autoCapitalize="characters" /><button className="btn" disabled={busy || code.trim().length < 4}>Add</button></div></form>}
      {r.friends.length > 0 && <div className="card pad stack"><h3>Friends who joined</h3>
        {r.friends.map((f) => <div key={f.id} className="row between small"><span><b>{f.name}</b> <span className="dim">· joined {fmtDate(f.created_at)}</span></span><Badge tone={f.status === 'earned' ? 'good' : f.status === 'joined' ? 'info' : ''}>{f.status === 'earned' ? `You got ${inr(f.bonus)}` : f.status === 'joined' ? 'Waiting for first rental' : 'No bonus'}</Badge></div>)}</div>}
      {r.history.length > 0 && <div className="card pad stack"><h3>Credit history</h3><CreditHistory rows={r.history} /></div>}
    </div>
  );
}
