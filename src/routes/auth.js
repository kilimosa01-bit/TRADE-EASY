const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { wrap, str } = require('../util');

const router = express.Router();
const ROLES = ['supplier', 'buyer', 'financier', 'reader'];

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });

function safeNext(n) {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard';
}

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  const role = ROLES.includes(req.query.role) ? req.query.role : 'supplier';
  res.render('register', { title: 'Create your account', form: { role }, next: safeNext(req.query.next), error: null });
});

router.post('/register', limiter, wrap(async (req, res, nextFn) => {
  const form = {
    role: str(req.body.role, 20),
    name: str(req.body.name, 100),
    company: str(req.body.company, 150),
    email: str(req.body.email, 150).toLowerCase(),
    phone: str(req.body.phone, 40),
    country: str(req.body.country, 80),
    region: str(req.body.region, 80),
  };
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  const fail = (error) => res.status(400).render('register', { title: 'Create your account', form, next, error });

  if (!ROLES.includes(form.role)) return fail('Choose supplier, buyer, financier or reader.');
  if (!form.name) return fail('Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return fail('Enter a valid email address.');
  if (password.length < 8) return fail('Use a password of at least 8 characters.');
  if (await db.one('SELECT id FROM users WHERE email = $1', [form.email])) return fail('An account with this email already exists. Sign in instead.');

  const hash = await bcrypt.hash(password, 12);
  // Readers only read Insights, so they need no trade verification.
  const status = form.role === 'reader' ? 'verified' : 'pending';
  const user = await db.one(
    `INSERT INTO users (role, name, company, email, phone, country, region, password_hash, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [form.role, form.name, form.company, form.email, form.phone, form.country, form.region, hash, status]
  );
  req.session.regenerate((err) => {
    if (err) return nextFn(err);
    req.session.userId = user.id;
    if (form.role === 'reader') {
      req.flash('success', 'Welcome to KilimoSA Insights. Your free reader account is ready.');
      return res.redirect(next);
    }
    req.flash('success', 'Account created. KilimoSA will verify your details before you can trade.');
    res.redirect('/dashboard');
  });
}));

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  res.render('login', { title: 'Sign in', email: '', next: safeNext(req.query.next), error: null });
});

router.post('/login', limiter, wrap(async (req, res, next) => {
  const email = str(req.body.email, 150).toLowerCase();
  const nextUrl = safeNext(req.body.next);
  const user = await db.one('SELECT id, password_hash, status FROM users WHERE email = $1', [email]);
  const ok = user && await bcrypt.compare(String(req.body.password || ''), user.password_hash);
  if (!ok) return res.status(401).render('login', { title: 'Sign in', email, next: nextUrl, error: 'Email or password is not correct.' });
  if (user.status === 'suspended') return res.status(403).render('login', { title: 'Sign in', email, next: nextUrl, error: 'This account is suspended. Contact KilimoSA.' });
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.userId = user.id;
    res.redirect(nextUrl);
  });
}));

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

module.exports = router;
