const crypto = require('crypto');
const db = require('./db');

// Loads the signed-in user on every request.
async function loadUser(req, res, next) {
  res.locals.user = null;
  if (req.session.userId) {
    const user = await db.one(
      'SELECT id, role, name, company, email, phone, country, region, status, premium_until FROM users WHERE id = $1',
      [req.session.userId]
    );
    if (user && user.status !== 'suspended') {
      user.isPremium = user.role === 'admin' || (user.premium_until && new Date(user.premium_until) > new Date());
      req.user = user;
      res.locals.user = user;
    } else {
      req.session.userId = null;
    }
  }
  next();
}

// One CSRF token per session, checked on every form post.
function csrf(req, res, next) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrf;
  if (req.method === 'POST') {
    const sent = (req.body && req.body._csrf) || '';
    const ok = sent.length === req.session.csrf.length &&
      crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(req.session.csrf));
    if (!ok) return res.status(403).render('error', { title: 'Form expired', message: 'Your form expired. Go back, refresh the page and try again.' });
  }
  next();
}

// Shows a one-time message on the next page.
function flash(req, res, next) {
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  req.flash = (type, text) => { req.session.flash = { type, text }; };
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', { title: 'Not allowed', message: 'This page is for a different type of account.' });
    }
    next();
  };
}

// Members must be verified by KilimoSA before they can trade.
function requireVerified(req, res, next) {
  if (req.user && (req.user.status === 'verified' || req.user.role === 'admin')) return next();
  req.flash('info', 'Your account is waiting for verification by KilimoSA. You can trade once it is approved.');
  return res.redirect('/dashboard');
}

module.exports = { loadUser, csrf, flash, requireLogin, requireRole, requireVerified };
