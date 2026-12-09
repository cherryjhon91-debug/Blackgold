import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin, PageHead } from './Admin.jsx';
import Icon from '../components/icons.jsx';
import { Badge, Empty, FormModal, KV, Loading, Modal, Stat, Table, act, confirmBox, toast, ExportButton } from '../components/ui.jsx';
import { HBars, SERIES } from '../components/charts.jsx';
import { post, put, del, useData } from '../lib/api.js';
import { inr, inrShort, fmtDate, fmtDateTime, daysUntil, cap, today, PAY_MODES, EXPENSE_CATEGORIES } from '../lib/format.js';
import { expenseFields, loanFields } from './forms.js';

const monthStart = () => today().slice(0, 8) + '01';
const DateRange = ({ from, to, setFrom, setTo }) => (
  <>
    <input className="input" type="date" style={{ width: 160 }} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
    <input className="input" type="date" style={{ width: 160 }} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
  </>
);
const PAY_LABEL = { deposit: 'Deposit', rental: 'Rent', deposit_refund: 'Deposit refund', refund: 'Refund' };

export function Payments() {
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today()); const [type, setType] = useState('');
  const { data } = useData(`/payments?from=${from}&to=${to}&type=${type}`);
  if (!data) return <Loading />;
  const sum = (f) => data.filter(f).reduce((s, p) => s + p.amount, 0);
  const rent = sum((p) => p.type === 'rental'); const cashRent = sum((p) => p.type === 'rental' && p.mode !== 'deposit_adjust');
  const byMode = PAY_MODES.map((m) => ({ label: m.label, value: sum((p) => p.direction === 'in' && p.mode === m.value) })).filter((r) => r.value > 0);
  return (
    <>
      <PageHead title="Payments" sub="Every rupee received or refunded, with mode and transaction ID.">
        <DateRange {...{ from, to, setFrom, setTo }} />
        <select className="input" style={{ width: 170 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option>{Object.entries(PAY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <ExportButton name="payments" rows={data} cols={[['Date', (p) => fmtDateTime(p.paid_at)], ['Booking', 'code'], ['Customer', 'customer_name'], ['For', (p) => PAY_LABEL[p.type] || p.type], ['Direction', (p) => (p.direction === 'out' ? 'Paid out' : 'Received')], ['Amount', 'amount'], ['Mode', 'mode'], ['Transaction ID', 'txn_id'], ['Note', 'note'], ['Entered by', 'user_name']]} />
      </PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="wallet" label="Rent collected" value={inr(rent)} sub={`${inr(rent - cashRent)} adjusted from deposits`} />
          <Stat icon="shield" label="Deposits received" value={inr(sum((p) => p.type === 'deposit'))} />
          <Stat icon="arrow" label="Deposits refunded" value={inr(sum((p) => p.type === 'deposit_refund'))} />
          <div className="card pad"><div className="small muted" style={{ marginBottom: 6 }}>Money in, by mode</div>{byMode.length ? <HBars rows={byMode} fmt={inrShort} color={SERIES[2]} /> : <span className="dim small">No payments in this period</span>}</div>
        </div>
        <div className="card"><Table rows={data} empty={<Empty icon="wallet" title="No payments in this period" />} columns={[
          { label: 'Date', render: (p) => fmtDateTime(p.paid_at), nowrap: true }, { label: 'Booking', render: (p) => (p.booking_id ? <Link className="gold" to={`/admin/bookings/${p.booking_id}`}>{p.code}</Link> : '—') },
          { label: 'Customer', render: (p) => p.customer_name || '—' }, { label: 'For', render: (p) => <>{PAY_LABEL[p.type] || cap(p.type)}{p.note && <div className="tiny dim">{p.note}</div>}</> },
          { label: 'Mode', render: (p) => (p.mode === 'deposit_adjust' ? 'From deposit' : cap(p.mode || '—')) }, { label: 'Transaction ID', render: (p) => <span className="small">{p.txn_id || '—'}</span> }, { label: 'By', render: (p) => p.user_name || '—' },
          { label: 'Amount', right: true, render: (p) => <b className={p.direction === 'out' ? 'warn' : 'good'}>{p.direction === 'out' ? '− ' : '+ '}{inr(p.amount)}</b> }]} /></div>
      </div>
    </>
  );
}

export function Expenses() {
  const { can } = useAdmin();
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today()); const [category, setCategory] = useState(''); const [modal, setModal] = useState(null);
  const { data, reload } = useData(`/expenses?from=${from}&to=${to}&category=${category}`);
  const { data: vehicles } = useData(can('fleet.view') ? '/vehicles' : null);
  const { data: campaigns } = useData(can('marketing.view') ? '/campaigns' : null);
  if (!data) return <Loading />;
  const edit = can('expenses.edit');
  const total = data.reduce((s, e) => s + e.amount, 0);
  const cats = Object.entries(data.reduce((o, e) => ({ ...o, [e.category]: (o[e.category] || 0) + e.amount }), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const remove = async (e) => { if (await confirmBox('Delete this expense?', { danger: true, yes: 'Delete' })) { await del(`/expenses/${e.id}`); setModal(null); reload(); } };
  return (
    <>
      <PageHead title="Expenses" sub="Maintenance, insurance, EMI and ad spend are added automatically. Add salaries, rent and anything else here.">
        <DateRange {...{ from, to, setFrom, setTo }} />
        <select className="input" style={{ width: 160 }} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"><option value="">All categories</option>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{cap(c)}</option>)}</select>
        <ExportButton name="expenses" rows={data} cols={[['Date', 'date'], ['Category', 'category'], ['Paid to', 'vendor'], ['Vehicle', 'reg_no'], ['Campaign', 'campaign'], ['Amount', 'amount'], ['Mode', 'mode'], ['Transaction ID', 'txn_id'], ['Note', 'note']]} />
        {edit && <button className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={16} />Add expense</button>}
      </PageHead>
      <div className="stack loose">
        <div className="grid cols-side" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)' }}>
          <Stat icon="receipt" label="Total spent in this period" value={inr(total)} sub={`${data.length} entries`} />
          <div className="card pad"><div className="small muted" style={{ marginBottom: 6 }}>By category</div>{cats.length ? <HBars rows={cats} fmt={inrShort} color={SERIES[1]} /> : <span className="dim small">No expenses in this period</span>}</div>
        </div>
        <div className="card"><Table rows={data} onRow={edit ? (e) => setModal(e) : undefined} empty={<Empty icon="receipt" title="No expenses in this period" />} columns={[
          { label: 'Date', render: (e) => fmtDate(e.date), nowrap: true }, { label: 'Category', render: (e) => <Badge tone="">{cap(e.category)}</Badge> }, { label: 'Paid to', render: (e) => e.vendor || '—' },
          { label: 'For', render: (e) => <span className="small">{e.reg_no || e.campaign || ''}{e.note ? `${e.reg_no || e.campaign ? ' · ' : ''}${e.note}` : ''}</span> }, { label: 'Mode', render: (e) => cap(e.mode || '—') }, { label: 'Amount', right: true, render: (e) => <b>{inr(e.amount)}</b> }]} /></div>
      </div>
      {modal && <FormModal title={modal.id ? 'Edit expense' : 'Add expense'} fields={expenseFields(vehicles, campaigns)} initial={modal.id ? modal : undefined} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.id ? await put(`/expenses/${modal.id}`, v) : await post('/expenses', v); toast('Expense saved'); setModal(null); reload(); }}>
        {modal.id && <button type="button" className="btn danger sm" style={{ alignSelf: 'start' }} onClick={() => remove(modal)}><Icon name="trash" size={14} />Delete expense</button>}
      </FormModal>}
    </>
  );
}

export function Loans() {
  const { can, reloadAlerts } = useAdmin();
  const { data, reload } = useData('/loans');
  const { data: vehicles } = useData(can('fleet.view') ? '/vehicles' : null);
  const [modal, setModal] = useState(null); const [open, setOpen] = useState(null);
  if (!data) return <Loading />;
  const edit = can('loans.edit');
  const active = data.filter((l) => l.status === 'active');
  const dueSoon = active.flatMap((l) => l.payments.filter((p) => p.status === 'pending' && daysUntil(p.due_date) <= 30).map((p) => ({ ...p, loan: l }))).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const refresh = (msg) => { setModal(null); reload(); reloadAlerts(); toast(msg); };
  const remove = async (l) => { if (await confirmBox(`Delete the ${l.lender} loan and its schedule? Recorded EMI expenses stay.`, { danger: true, yes: 'Delete loan' })) { await del(`/loans/${l.id}`); setOpen(null); refresh('Loan deleted'); } };
  const payModal = (p) => setModal({ kind: 'pay', p });
  const current = open && data.find((l) => l.id === open);
  return (
    <>
      <PageHead title="Loans & EMI" sub="Vehicle loans, what is paid, and what is due next.">{edit && <button className="btn primary" onClick={() => setModal({ kind: 'loan' })}><Icon name="plus" size={16} />Add loan</button>}</PageHead>
      <div className="stack loose">
        <div className="grid g4">
          <Stat icon="bank" label="Active loans" value={active.length} sub={`${inrShort(active.reduce((s, l) => s + (l.principal || 0), 0))} borrowed`} />
          <Stat icon="calendar" label="EMI every month" value={inr(active.reduce((s, l) => s + l.emi_amount, 0))} />
          <Stat icon="check" label="Paid so far" value={inrShort(active.reduce((s, l) => s + l.paid_amount, 0))} sub={`${active.reduce((s, l) => s + l.paid_count, 0)} instalments`} />
          <Stat icon="clock" label="Still to pay" value={inrShort(active.reduce((s, l) => s + l.pending_amount, 0))} sub={`${dueSoon.filter((p) => daysUntil(p.due_date) < 0).length} overdue now`} tone={dueSoon.some((p) => daysUntil(p.due_date) < 0) ? 'crit' : ''} />
        </div>
        <div className="card">
          <div className="card-head"><h3>Due in the next 30 days</h3><b className="num">{inr(dueSoon.reduce((s, p) => s + p.amount, 0))}</b></div>
          <Table rows={dueSoon} empty={<Empty icon="check" title="No EMI due in the next 30 days" />} columns={[
            { label: 'Due', render: (p) => <>{fmtDate(p.due_date)}<div className={'tiny ' + (daysUntil(p.due_date) < 0 ? 'crit' : 'dim')}>{daysUntil(p.due_date) < 0 ? `${-daysUntil(p.due_date)} days overdue` : `in ${daysUntil(p.due_date)} days`}</div></>, nowrap: true },
            { label: 'Lender', render: (p) => <b>{p.loan.lender}</b> }, { label: 'Vehicle', render: (p) => (p.loan.reg_no ? `${p.loan.brand} ${p.loan.model} · ${p.loan.reg_no}` : '—') }, { label: 'EMI', render: (p) => `#${p.installment_no} of ${p.loan.tenure_months}` },
            { label: 'Amount', right: true, render: (p) => <b>{inr(p.amount)}</b> }, { label: '', render: (p) => edit && <button className="btn sm primary" onClick={() => payModal(p)}>Mark paid</button> }]} />
        </div>
        <div className="card">
          <div className="card-head"><h3>All loans</h3></div>
          <Table rows={data} onRow={(l) => setOpen(l.id)} empty={<Empty icon="bank" title="No loans added" />} columns={[
            { label: 'Lender', render: (l) => <><b>{l.lender}</b><div className="small muted">{l.account_no || ''}</div></> }, { label: 'Vehicle', render: (l) => (l.reg_no ? <>{l.brand} {l.model}<div className="small muted">{l.reg_no}</div></> : '—') },
            { label: 'EMI', right: true, render: (l) => inr(l.emi_amount) }, { label: 'Progress', render: (l) => <div style={{ minWidth: 130 }}><div className="seg" style={{ height: 8 }}><div style={{ flex: l.paid_count, background: 'var(--s3)' }} /><div style={{ flex: Math.max(0.01, l.tenure_months - l.paid_count), background: 'var(--line2)' }} /></div><div className="tiny dim" style={{ marginTop: 3 }}>{l.paid_count} of {l.tenure_months} paid</div></div> },
            { label: 'Remaining', right: true, render: (l) => inr(l.pending_amount) }, { label: 'Next due', render: (l) => (l.next_due ? fmtDate(l.next_due.due_date) : '—'), nowrap: true }, { label: 'Status', render: (l) => <Badge value={l.status} /> }]} />
        </div>
      </div>
      {current && !modal && (
        <Modal title={`${current.lender}${current.reg_no ? ' · ' + current.reg_no : ''}`} size="lg" onClose={() => setOpen(null)} footer={edit && <><button className="btn danger" onClick={() => remove(current)}>Delete loan</button><button className="btn" onClick={() => setModal({ kind: 'loan', row: current })}>Edit details</button></>}>
          <div className="stack">
            <KV items={[['Loan amount', inr(current.principal)], ['Interest', current.interest_rate ? current.interest_rate + '%' : '—'], ['EMI', inr(current.emi_amount)], ['Tenure', current.tenure_months + ' months'], ['Paid', inr(current.paid_amount)], ['Remaining', inr(current.pending_amount)]]} />
            <div style={{ maxHeight: 360, overflowY: 'auto' }}><Table rows={current.payments} columns={[{ label: '#', render: (p) => p.installment_no }, { label: 'Due date', render: (p) => fmtDate(p.due_date) }, { label: 'Amount', right: true, render: (p) => inr(p.amount) },
              { label: 'Status', render: (p) => <Badge tone={p.status === 'paid' ? 'good' : daysUntil(p.due_date) < 0 ? 'crit' : ''}>{p.status === 'paid' ? 'Paid' : daysUntil(p.due_date) < 0 ? 'Overdue' : 'Upcoming'}</Badge> },
              { label: 'Paid on', render: (p) => (p.paid_on ? `${fmtDate(p.paid_on)}${p.txn_id ? ' · ' + p.txn_id : ''}` : edit && daysUntil(p.due_date) <= 30 ? <button className="btn sm" onClick={() => payModal({ ...p, loan: current })}>Mark paid</button> : '—') }]} /></div>
          </div>
        </Modal>
      )}
      {modal?.kind === 'loan' && <FormModal title={modal.row ? 'Edit loan' : 'Add loan'} fields={loanFields(vehicles, !modal.row)} initial={modal.row} onClose={() => setModal(null)}
        onSubmit={async (v) => { modal.row ? await put(`/loans/${modal.row.id}`, v) : await post('/loans', v); refresh('Loan saved'); }} />}
      {modal?.kind === 'pay' && <FormModal title={`Pay EMI #${modal.p.installment_no} · ${modal.p.loan.lender}`} size="sm" submitLabel="Mark paid" onClose={() => setModal(null)} initial={{ amount: modal.p.amount, paid_on: today(), mode: 'bank' }}
        fields={[{ name: 'amount', label: 'Amount paid (₹)', type: 'number', required: true, full: true }, { name: 'paid_on', label: 'Paid on', type: 'date', required: true }, { name: 'mode', label: 'Mode', type: 'select', options: PAY_MODES, required: true }, { name: 'txn_id', label: 'Transaction / reference ID', full: true }]}
        onSubmit={async (v) => { await post(`/loan-payments/${modal.p.id}/pay`, v); refresh('EMI marked paid and added to expenses'); }} />}
    </>
  );
}
