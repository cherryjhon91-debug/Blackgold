import { useState } from 'react';
import { PageHead } from './Admin.jsx';
import { Form, KV, Loading, toast } from '../components/ui.jsx';
import { fileUrl, put, useData } from '../lib/api.js';
import { fmtDate, initials } from '../lib/format.js';

/* Every employee: own details to look at, and the password to change. */
export default function Profile() {
  const { data: p, error } = useData('/auth/staff/profile');
  const [saved, setSaved] = useState(0); // a new key empties the password boxes after a change
  const change = async (v) => {
    if (v.next !== v.again) throw new Error('The two new passwords are not the same');
    if (v.next === v.current) throw new Error('The new password must be different from the current one');
    await put('/auth/staff/password', { current: v.current, next: v.next });
    toast('Password changed. Use it the next time you sign in.'); setSaved((n) => n + 1);
  };
  const none = <span className="dim">Not added yet</span>;
  return (
    <>
      <PageHead title="My profile" sub="Your details with the company" />
      <div className="stack loose" style={{ maxWidth: 620 }}>
        <div className="card pad stack loose">
          {error ? <div className="error" role="alert">{error}</div> : !p ? <Loading /> : <>
            <div className="profile-photo">{p.photo_file_id ? <img src={fileUrl(p.photo_file_id, 320)} alt={p.name} /> : <span>{initials(p.name)}</span>}</div>
            <KV items={[['Full name', p.name], ['Date of joining', p.joined_on ? fmtDate(p.joined_on) : none], ['Employee ID', p.emp_code || none], ['Mobile number', p.phone || none]]} />
            <p className="small muted">If anything here is wrong, ask the Owner or the Manager to correct it.</p></>}
        </div>
        <div className="card pad stack">
          <h3>Change password</h3>
          <Form key={saved} submitLabel="Change password" onSubmit={change} fields={[
            { name: 'current', label: 'Current password', type: 'password', required: true, full: true, autoComplete: 'current-password' },
            { name: 'next', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 8 characters', autoComplete: 'new-password' },
            { name: 'again', label: 'New password again', type: 'password', required: true, full: true, autoComplete: 'new-password' }]} />
        </div>
      </div>
    </>
  );
}
