const pool = require('./db');
const express = require('express'), cors = require('cors');
const bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: 'Server error' }); });
const sign = (u) => jwt.sign({ id: u.id, role: u.role, panchayat_id: u.panchayat_id }, process.env.JWT_SECRET, { expiresIn: '7d' });
const auth = (req, res, next) => {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  try { req.user = jwt.verify(t, process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please log in again' }); }
};
const allow = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Your role cannot do this' });
const pub = (u) => ({ id: u.id, full_name: u.full_name, email: u.email, role: u.role, panchayat_id: u.panchayat_id });

app.get('/api/health', wrap(async (req, res) => res.json({ ok: true, time: (await pool.query('SELECT NOW()')).rows[0].now })));
app.get('/api/panchayats', wrap(async (req, res) => res.json((await pool.query('SELECT id, name FROM panchayats ORDER BY name')).rows)));
app.get('/api/categories', auth, wrap(async (req, res) => res.json((await pool.query('SELECT * FROM categories ORDER BY type, name')).rows)));

// Public transparency dashboard (no login)
app.get('/api/public/summary', wrap(async (req, res) => {
  const pid = +req.query.panchayat_id || 1;
  const t = await pool.query(`SELECT type, COALESCE(SUM(amount),0)::float AS total FROM transactions
    WHERE panchayat_id=$1 AND status='approved' GROUP BY type`, [pid]);
  const c = await pool.query(`SELECT c.name, SUM(t.amount)::float AS total FROM transactions t JOIN categories c ON c.id=t.category_id
    WHERE t.panchayat_id=$1 AND t.status='approved' AND t.type='expense' GROUP BY c.name ORDER BY total DESC`, [pid]);
  const get = (k) => (t.rows.find((r) => r.type === k) || { total: 0 }).total;
  res.json({ income: get('income'), expense: get('expense'), balance: get('income') - get('expense'), byCategory: c.rows });
}));

// Auth
app.post('/api/auth/register', wrap(async (req, res) => {
  const { full_name, email, password, panchayat_id } = req.body;
  if (!full_name || !email || !password || !panchayat_id) return res.status(400).json({ error: 'Fill in all fields' });
  if (password.length < 8) return res.status(400).json({ error: 'Password needs at least 8 characters' });
  if ((await pool.query('SELECT 1 FROM users WHERE email=$1', [email])).rowCount) return res.status(409).json({ error: 'This email is already registered' });
  const r = await pool.query('INSERT INTO users (full_name,email,password_hash,panchayat_id) VALUES ($1,$2,$3,$4) RETURNING *',
    [full_name, email, await bcrypt.hash(password, 10), panchayat_id]);
  res.status(201).json({ user: pub(r.rows[0]), token: sign(r.rows[0]) });
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const u = (await pool.query('SELECT * FROM users WHERE email=$1', [req.body.email])).rows[0];
  if (!u || !(await bcrypt.compare(req.body.password || '', u.password_hash))) return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ user: pub(u), token: sign(u) });
}));

// Transactions
app.get('/api/transactions', auth, wrap(async (req, res) => {
  const onlyApproved = req.user.role === 'citizen' ? "AND t.status='approved'" : '';
  res.json((await pool.query(`SELECT t.*, c.name AS category, u.full_name AS created_by_name FROM transactions t
    JOIN categories c ON c.id=t.category_id LEFT JOIN users u ON u.id=t.created_by
    WHERE t.panchayat_id=$1 ${onlyApproved} ORDER BY t.id DESC`, [req.user.panchayat_id])).rows);
}));
app.post('/api/transactions', auth, allow('gram_sevak', 'sarpanch'), wrap(async (req, res) => {
  const { category_id, amount, description, voucher_no, txn_date } = req.body;
  const cat = (await pool.query('SELECT type FROM categories WHERE id=$1', [category_id])).rows[0];
  if (!cat || !(+amount > 0)) return res.status(400).json({ error: 'Choose a category and enter an amount above 0' });
  const status = req.user.role === 'sarpanch' ? 'approved' : 'pending';
  res.status(201).json((await pool.query(`INSERT INTO transactions (panchayat_id,category_id,type,amount,description,voucher_no,txn_date,created_by,status)
    VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,CURRENT_DATE),$8,$9) RETURNING *`,
    [req.user.panchayat_id, category_id, cat.type, amount, description, voucher_no, txn_date || null, req.user.id, status])).rows[0]);
}));
app.patch('/api/transactions/:id', auth, allow('sarpanch'), wrap(async (req, res) => {
  if (!['approved', 'rejected'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  res.json((await pool.query('UPDATE transactions SET status=$1 WHERE id=$2 AND panchayat_id=$3 RETURNING *',
    [req.body.status, req.params.id, req.user.panchayat_id])).rows[0]);
}));

// Grievances
app.get('/api/grievances', auth, wrap(async (req, res) => {
  const own = req.user.role === 'citizen' ? 'AND g.citizen_id=$2' : 'AND $2::int IS NOT NULL';
  res.json((await pool.query(`SELECT g.*, u.full_name AS citizen FROM grievances g JOIN users u ON u.id=g.citizen_id
    WHERE g.panchayat_id=$1 ${own} ORDER BY g.id DESC`, [req.user.panchayat_id, req.user.id])).rows);
}));
app.post('/api/grievances', auth, allow('citizen'), wrap(async (req, res) => {
  const { title, description } = req.body;
  if (!title || !description) return res.status(400).json({ error: 'Add a title and a description' });
  res.status(201).json((await pool.query('INSERT INTO grievances (panchayat_id,citizen_id,title,description) VALUES ($1,$2,$3,$4) RETURNING *',
    [req.user.panchayat_id, req.user.id, title, description])).rows[0]);
}));
app.patch('/api/grievances/:id', auth, allow('gram_sevak', 'sarpanch'), wrap(async (req, res) => {
  if (!['open', 'in_progress', 'resolved'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  res.json((await pool.query('UPDATE grievances SET status=$1 WHERE id=$2 AND panchayat_id=$3 RETURNING *',
    [req.body.status, req.params.id, req.user.panchayat_id])).rows[0]);
}));

app.listen(process.env.PORT || 5000, () => console.log(`Server running on port ${process.env.PORT || 5000}`));
