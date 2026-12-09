require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { Client } = require('pg');
const bcrypt = require('bcryptjs');

const SCHEMA = `
CREATE TABLE panchayats (id SERIAL PRIMARY KEY, name TEXT NOT NULL, block TEXT, district TEXT);
CREATE TABLE users (
  id SERIAL PRIMARY KEY, panchayat_id INT REFERENCES panchayats(id),
  full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen','gram_sevak','sarpanch')));
CREATE TABLE categories (id SERIAL PRIMARY KEY, name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income','expense')));
CREATE TABLE transactions (
  id SERIAL PRIMARY KEY, panchayat_id INT NOT NULL REFERENCES panchayats(id),
  category_id INT NOT NULL REFERENCES categories(id), type TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0), description TEXT, voucher_no TEXT,
  txn_date DATE NOT NULL DEFAULT CURRENT_DATE, created_by INT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE grievances (
  id SERIAL PRIMARY KEY, panchayat_id INT NOT NULL REFERENCES panchayats(id),
  citizen_id INT NOT NULL REFERENCES users(id), title TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  created_at TIMESTAMPTZ DEFAULT now());`;

(async () => {
  const url = new URL(process.env.DATABASE_URL);
  const dbName = url.pathname.slice(1);
  url.pathname = '/postgres';
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [dbName])).rowCount)
    await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.query(SCHEMA);
  await db.query(`INSERT INTO panchayats (name, block, district) VALUES ('Test Gram','Nashik','Nashik')`);
  const cats = [['Finance Commission Grant','income'],['MGNREGA','income'],['House Tax','income'],['Water Tax','income'],
    ['Roads & Drainage','expense'],['Water Supply','expense'],['Street Lighting','expense'],['Sanitation','expense'],['Salaries & Admin','expense']];
  for (const c of cats) await db.query('INSERT INTO categories (name,type) VALUES ($1,$2)', c);
  const hash = await bcrypt.hash('test12345', 10);
  const users = [['Ramesh Patil','citizen@test.com','citizen'],['Sunita Pawar','sevak@test.com','gram_sevak'],['Suresh Kale','sarpanch@test.com','sarpanch']];
  for (const u of users)
    await db.query('INSERT INTO users (panchayat_id,full_name,email,password_hash,role) VALUES (1,$1,$2,$3,$4)', [u[0], u[1], hash, u[2]]);
  const txns = [[1,'income',500000,'Finance Commission installment','V-001'],[3,'income',85000,'House tax collection','V-002'],
    [5,'expense',120000,'Village road repair','V-003'],[6,'expense',60000,'Borewell pipeline','V-004'],[7,'expense',25000,'Street light LED fittings','V-005']];
  for (const t of txns)
    await db.query(`INSERT INTO transactions (panchayat_id,category_id,type,amount,description,voucher_no,created_by,status)
      VALUES (1,$1,$2,$3,$4,$5,3,'approved')`, t);
  await db.query(`INSERT INTO grievances (panchayat_id,citizen_id,title,description) VALUES (1,1,'No water supply','Water has not come in ward 3 for four days.')`);
  await db.end();
  console.log('Done. Database ready. Demo logins: citizen@test.com, sevak@test.com, sarpanch@test.com (password test12345)');
})().catch(e => { console.error('Setup failed:', e.message); process.exit(1); });
