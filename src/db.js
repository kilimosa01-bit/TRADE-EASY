const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. See README.md.');
  process.exit(1);
}

const useSsl = process.env.DATABASE_SSL === 'true' ||
  (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'false');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
});

const query = (text, params) => pool.query(text, params);

async function one(text, params) {
  const r = await pool.query(text, params);
  return r.rows[0] || null;
}

async function many(text, params) {
  const r = await pool.query(text, params);
  return r.rows;
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

// Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD if none exists yet.
async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return;
  const existing = await one('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) return;
  const hash = await bcrypt.hash(password, 12);
  await query(
    `INSERT INTO users (role, name, company, email, password_hash, status)
     VALUES ('admin', 'KilimoSA Admin', 'KilimoSA', $1, $2, 'verified')`,
    [email, hash]
  );
  console.log(`Admin account created for ${email}`);
}

// Average score and count for one member.
async function ratingFor(userId) {
  const r = await one(
    'SELECT ROUND(AVG(score)::numeric, 1) AS avg, COUNT(*)::int AS count FROM ratings WHERE ratee_id = $1',
    [userId]
  );
  return { avg: r && r.avg ? Number(r.avg) : null, count: r ? r.count : 0 };
}

// Simple key/value settings managed by the admin (e.g. Premium prices).
async function getSettings() {
  const rows = await many('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function setSetting(key, value) {
  await query(
    `INSERT INTO settings (key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]
  );
}

module.exports = { pool, query, one, many, tx, migrate, seedAdmin, ratingFor, getSettings, setSetting };
