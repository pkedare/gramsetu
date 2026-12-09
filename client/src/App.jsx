import { useState, useEffect } from 'react';

const api = async (path, opts = {}, token) => {
  const r = await fetch('/api' + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
};
const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const ROLE = { citizen: 'Citizen', gram_sevak: 'Gram Sevak', sarpanch: 'Sarpanch' };

function Summary({ pid }) {
  const [s, setS] = useState(null);
  useEffect(() => { api('/public/summary?panchayat_id=' + pid).then(setS).catch(() => {}); }, [pid]);
  if (!s) return <p>Loading…</p>;
  const max = Math.max(...s.byCategory.map((c) => c.total), 1);
  return (
    <div>
      <div className="cards">
        <div className="card"><span>Total income</span><b>{money(s.income)}</b></div>
        <div className="card exp"><span>Total spent</span><b>{money(s.expense)}</b></div>
        <div className="card"><span>Balance</span><b>{money(s.balance)}</b></div>
      </div>
      <h3>Where the money went</h3>
      {s.byCategory.length === 0 && <p>No approved spending yet.</p>}
      {s.byCategory.map((c) => (
        <div className="bar" key={c.name}><span>{c.name}</span><div><i style={{ width: (c.total / max) * 100 + '%' }} /></div><em>{money(c.total)}</em></div>
      ))}
    </div>
  );
}

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ full_name: '', email: '', password: '', panchayat_id: '' });
  const [villages, setVillages] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => { api('/panchayats').then((v) => { setVillages(v); setF((x) => ({ ...x, panchayat_id: v[0]?.id || '' })); }).catch(() => {}); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    try { onAuth(await api('/auth/' + mode, { method: 'POST', body: f })); } catch (x) { setErr(x.message); }
  };
  return (
    <div className="wrap">
      <div className="panel">
        <h2>{mode === 'login' ? 'Log in to GramSetu' : 'Create a citizen account'}</h2>
        <form className="stack" onSubmit={submit}>
          {mode === 'register' && <input placeholder="Full name" value={f.full_name} onChange={set('full_name')} />}
          {mode === 'register' && (
            <select value={f.panchayat_id} onChange={set('panchayat_id')}>{villages.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          )}
          <input type="email" placeholder="Email" value={f.email} onChange={set('email')} />
          <input type="password" placeholder="Password (8+ characters)" value={f.password} onChange={set('password')} />
          {err && <div className="err">{err}</div>}
          <button className="btn">{mode === 'login' ? 'Log in' : 'Create account'}</button>
        </form>
        <p><button className="ghost" style={{ color: 'var(--teal)', borderColor: 'var(--line)' }} onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}</button></p>
        {mode === 'login' && <p style={{ fontSize: '.85rem', opacity: .75 }}>Demo: citizen@test.com, sevak@test.com or sarpanch@test.com, password test12345</p>}
      </div>
      <div className="panel"><h2>Village accounts, open to everyone</h2><Summary pid={1} /></div>
    </div>
  );
}

function Transactions({ user, token }) {
  const [rows, setRows] = useState([]);
  const [cats, setCats] = useState([]);
  const [f, setF] = useState({ category_id: '', amount: '', description: '', voucher_no: '' });
  const [err, setErr] = useState('');
  const staff = user.role !== 'citizen';
  const load = () => api('/transactions', {}, token).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); if (staff) api('/categories', {}, token).then((c) => { setCats(c); setF((x) => ({ ...x, category_id: c[0]?.id })); }); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const add = async (e) => {
    e.preventDefault(); setErr('');
    try { await api('/transactions', { method: 'POST', body: f }, token); setF({ ...f, amount: '', description: '', voucher_no: '' }); load(); } catch (x) { setErr(x.message); }
  };
  const decide = async (id, status) => { await api('/transactions/' + id, { method: 'PATCH', body: { status } }, token); load(); };
  return (
    <div className="panel">
      <h2>Income and expenses</h2>
      {staff && (
        <form className="row" onSubmit={add}>
          <select value={f.category_id} onChange={set('category_id')}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.type})</option>)}</select>
          <input type="number" placeholder="Amount (₹)" value={f.amount} onChange={set('amount')} />
          <input placeholder="Description" value={f.description} onChange={set('description')} />
          <input placeholder="Voucher no." value={f.voucher_no} onChange={set('voucher_no')} />
          <button className="btn">Add entry</button>
        </form>
      )}
      {err && <div className="err">{err}</div>}
      <div className="scroll"><table>
        <thead><tr><th>Date</th><th>Category</th><th>Details</th><th>Amount</th><th>Status</th>{user.role === 'sarpanch' && <th></th>}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan="6">No entries yet.</td></tr>}
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{String(t.txn_date).slice(0, 10)}</td><td>{t.category}</td><td>{t.description} {t.voucher_no && <small>({t.voucher_no})</small>}</td>
              <td>{t.type === 'expense' ? '−' : '+'}{money(t.amount)}</td><td><span className={'tag ' + t.status}>{t.status}</span></td>
              {user.role === 'sarpanch' && <td>{t.status === 'pending' && <>
                <button className="btn sm" onClick={() => decide(t.id, 'approved')}>Approve</button>{' '}
                <button className="btn sm no" onClick={() => decide(t.id, 'rejected')}>Reject</button></>}</td>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

function Grievances({ user, token }) {
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ title: '', description: '' });
  const [err, setErr] = useState('');
  const load = () => api('/grievances', {}, token).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const add = async (e) => {
    e.preventDefault(); setErr('');
    try { await api('/grievances', { method: 'POST', body: f }, token); setF({ title: '', description: '' }); load(); } catch (x) { setErr(x.message); }
  };
  const setStatus = async (id, status) => { await api('/grievances/' + id, { method: 'PATCH', body: { status } }, token); load(); };
  return (
    <div className="panel">
      <h2>{user.role === 'citizen' ? 'My complaints' : 'Complaints from villagers'}</h2>
      {user.role === 'citizen' && (
        <form className="stack" onSubmit={add} style={{ marginBottom: 16 }}>
          <input placeholder="Title, for example: Street light not working" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <textarea rows="3" placeholder="Describe the problem and where it is" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <button className="btn">Submit complaint</button>
        </form>
      )}
      {err && <div className="err">{err}</div>}
      {rows.length === 0 && <p>No complaints yet.</p>}
      {rows.map((g) => (
        <div key={g.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
          <b>{g.title}</b> <span className={'tag ' + g.status}>{g.status.replace('_', ' ')}</span>
          <div>{g.description}</div><small>By {g.citizen}</small>
          {user.role !== 'citizen' && (
            <div style={{ marginTop: 6 }}>
              <select value={g.status} onChange={(e) => setStatus(g.id, e.target.value)} style={{ width: 'auto' }}>
                <option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option>
              </select>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(() => { try { return JSON.parse(localStorage.getItem('gs') || 'null'); } catch { return null; } });
  const [tab, setTab] = useState('dashboard');
  const onAuth = (s) => { localStorage.setItem('gs', JSON.stringify(s)); setSession(s); };
  const logout = () => { localStorage.removeItem('gs'); setSession(null); };
  if (!session) return <AuthScreen onAuth={onAuth} />;
  const { user, token } = session;
  return (
    <>
      <header className="top"><div className="wrap">
        <div><h1>GramSetu</h1><small>{user.full_name}, {ROLE[user.role]}</small></div>
        <nav>
          {[['dashboard', 'Dashboard'], ['money', 'Accounts'], ['grievances', 'Complaints']].map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>))}
        </nav>
        <button className="ghost" onClick={logout}>Log out</button>
      </div></header>
      <div className="wrap">
        {tab === 'dashboard' && <div className="panel"><h2>Village accounts</h2><Summary pid={user.panchayat_id} /></div>}
        {tab === 'money' && <Transactions user={user} token={token} />}
        {tab === 'grievances' && <Grievances user={user} token={token} />}
      </div>
    </>
  );
}
