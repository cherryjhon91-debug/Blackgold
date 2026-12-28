import { act } from './ui.jsx';
import { post } from '../lib/api.js';
import { inr } from '../lib/format.js';

// Under a bill: use the customer's referral credit on this booking, or keep it for later. mayEnd: the office may also use it on a finished booking.
export default function CreditRow({ b, path, onChange, mayEnd }) {
  const open = ['requested', 'confirmed', 'active'].includes(b.status); const n = Math.min(b.credit_available || 0, Math.max(0, b.balance));
  const set = (use, msg) => act(async () => { await post(`${path}/${b.id}/credit`, { use }); await onChange(); }, msg);
  if (n > 0 && (open || (mayEnd && b.status === 'completed'))) return <button className="btn sm" style={{ marginTop: 10 }} onClick={() => set(true, 'Credit used')}>Use referral credit · {inr(n)}</button>;
  if (b.credit_used > 0 && open) return <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => set(false, 'Credit kept for later')}>Keep the credit for later</button>;
  return null;
}
