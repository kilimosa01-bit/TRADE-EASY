const express = require('express');
const db = require('../db');
const { TRADE_STEPS } = require('../helpers');
const { wrap, str, posNum, intId } = require('../util');
const { requireLogin, requireRole, requireVerified } = require('../middleware');

const router = express.Router();

async function loadTrade(id) {
  return db.one(
    `SELECT t.*,
            s.name AS supplier_name, s.company AS supplier_company,
            b.name AS buyer_name, b.company AS buyer_company,
            f.name AS financier_name, f.company AS financier_company
       FROM trades t
       JOIN users s ON s.id = t.supplier_id
       JOIN users b ON b.id = t.buyer_id
       LEFT JOIN users f ON f.id = t.financier_id
      WHERE t.id = $1`, [id]
  );
}

function partyOf(trade, userId) {
  if (trade.supplier_id === userId) return 'supplier';
  if (trade.buyer_id === userId) return 'buyer';
  if (trade.financier_id === userId) return 'financier';
  return null;
}

// Financiers may view trades that are open for funding; otherwise only parties and admins.
function canView(trade, user) {
  if (user.role === 'admin' || partyOf(trade, user.id)) return true;
  return user.role === 'financier' && trade.funding_status === 'requested' && !trade.financier_id;
}

async function addEvent(tradeId, userId, event, note) {
  await db.query(`INSERT INTO trade_events (trade_id, user_id, event, note) VALUES ($1,$2,$3,$4)`, [tradeId, userId, event, note || null]);
}

router.get('/trades/:id', requireLogin, wrap(async (req, res) => {
  const trade = await loadTrade(intId(req.params.id));
  if (!trade || !canView(trade, req.user)) return res.status(404).render('error', { title: 'Trade not found', message: 'That trade does not exist or is not yours.' });
  const party = partyOf(trade, req.user.id);
  const events = await db.many(
    `SELECT e.*, u.name AS user_name FROM trade_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.trade_id = $1 ORDER BY e.created_at`, [trade.id]
  );
  const ratings = {
    supplier: await db.ratingFor(trade.supplier_id),
    buyer: await db.ratingFor(trade.buyer_id),
    financier: trade.financier_id ? await db.ratingFor(trade.financier_id) : null,
  };
  // Who this user can still rate on this trade.
  let toRate = [];
  if (party && ['delivered', 'completed'].includes(trade.status)) {
    const others = [
      { id: trade.supplier_id, role: 'supplier', name: trade.supplier_company || trade.supplier_name },
      { id: trade.buyer_id, role: 'buyer', name: trade.buyer_company || trade.buyer_name },
    ];
    if (trade.financier_id) others.push({ id: trade.financier_id, role: 'financier', name: trade.financier_company || trade.financier_name });
    const done = await db.many(`SELECT ratee_id FROM ratings WHERE trade_id = $1 AND rater_id = $2`, [trade.id, req.user.id]);
    const doneIds = new Set(done.map((d) => d.ratee_id));
    toRate = others.filter((o) => o.id !== req.user.id && !doneIds.has(o.id));
  }
  res.render('trade', { title: `Trade KS-${String(trade.id).padStart(4, '0')}`, trade, party, events, ratings, toRate, steps: TRADE_STEPS });
}));

// Supplier asks for trade finance.
router.post('/trades/:id/request-funding', requireRole('supplier'), requireVerified, wrap(async (req, res) => {
  const trade = await loadTrade(intId(req.params.id));
  if (!trade || trade.supplier_id !== req.user.id || trade.funding_status !== 'none' || ['completed', 'cancelled'].includes(trade.status)) {
    req.flash('error', 'Funding cannot be requested for this trade.');
    return res.redirect('/dashboard');
  }
  const amount = posNum(req.body.amount);
  const term = Number.parseInt(req.body.term_days, 10);
  const ret = posNum(req.body.return_pct);
  if (!amount || amount > Number(trade.value) || !(term > 0 && term <= 365) || !ret || ret > 100) {
    req.flash('error', 'Enter an amount up to the trade value, a term of 1–365 days and a return between 0 and 100%.');
    return res.redirect('/trades/' + trade.id);
  }
  await db.query(
    `UPDATE trades SET funding_status = 'requested', funding_amount = $2, funding_term_days = $3, funding_return_pct = $4, updated_at = now() WHERE id = $1`,
    [trade.id, amount, term, ret]
  );
  await addEvent(trade.id, req.user.id, 'funding_requested', `${trade.currency} ${amount.toLocaleString('en-US')} for ${term} days at ${ret}%`);
  req.flash('success', 'Funding request published to verified financiers.');
  res.redirect('/trades/' + trade.id);
}));

// Financier commits to fund (recorded; money moves offline through KilimoSA).
router.post('/trades/:id/fund', requireRole('financier'), requireVerified, wrap(async (req, res) => {
  const id = intId(req.params.id);
  const r = await db.query(
    `UPDATE trades SET financier_id = $2, funding_status = 'funded', funded_at = now(), updated_at = now()
      WHERE id = $1 AND funding_status = 'requested' AND financier_id IS NULL AND status NOT IN ('completed','cancelled')
      RETURNING id`, [id, req.user.id]
  );
  if (!r.rowCount) {
    req.flash('error', 'This deal has already been funded or is no longer open.');
    return res.redirect('/dashboard');
  }
  await addEvent(id, req.user.id, 'funded');
  req.flash('success', 'You have committed to fund this deal. KilimoSA will contact you to arrange the transfer.');
  res.redirect('/trades/' + id);
}));

// Buyer confirms the goods arrived.
router.post('/trades/:id/confirm-delivery', requireRole('buyer'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  const r = await db.query(
    `UPDATE trades SET status = 'delivered', updated_at = now() WHERE id = $1 AND buyer_id = $2 AND status = 'shipped' RETURNING id`, [id, req.user.id]
  );
  if (r.rowCount) {
    await addEvent(id, req.user.id, 'delivered', str(req.body.note, 500));
    req.flash('success', 'Delivery confirmed. KilimoSA will release payment to the supplier. Please rate this trade.');
  }
  res.redirect('/trades/' + id);
}));

// Any party rates the other parties once the goods are delivered.
router.post('/trades/:id/rate', requireLogin, requireVerified, wrap(async (req, res) => {
  const trade = await loadTrade(intId(req.params.id));
  const party = trade && partyOf(trade, req.user.id);
  const rateeId = intId(req.body.ratee_id);
  const score = Number.parseInt(req.body.score, 10);
  const valid = party && ['delivered', 'completed'].includes(trade.status) && rateeId !== req.user.id &&
    [trade.supplier_id, trade.buyer_id, trade.financier_id].includes(rateeId) && score >= 1 && score <= 5;
  if (!valid) {
    req.flash('error', 'Choose a score from 1 to 5 stars.');
    return res.redirect(trade ? '/trades/' + trade.id : '/dashboard');
  }
  await db.query(
    `INSERT INTO ratings (trade_id, rater_id, ratee_id, score, comment) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (trade_id, rater_id, ratee_id) DO NOTHING`,
    [trade.id, req.user.id, rateeId, score, str(req.body.comment, 1000)]
  );
  req.flash('success', 'Thank you. Your rating now counts toward their trust score.');
  res.redirect('/trades/' + trade.id);
}));

// Admin moves the trade through its stages and records payments.
router.post('/trades/:id/status', requireRole('admin'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  const status = str(req.body.status, 20);
  if (![...TRADE_STEPS, 'cancelled'].includes(status)) return res.redirect('/trades/' + id);
  await db.query(`UPDATE trades SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
  await addEvent(id, req.user.id, status, str(req.body.note, 500));
  req.flash('success', 'Trade status updated.');
  res.redirect('/trades/' + id);
}));

router.post('/trades/:id/funding-status', requireRole('admin'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  const r = await db.query(
    `UPDATE trades SET funding_status = 'repaid', updated_at = now() WHERE id = $1 AND funding_status = 'funded' RETURNING id`, [id]
  );
  if (r.rowCount) await addEvent(id, req.user.id, 'repaid', str(req.body.note, 500));
  req.flash('success', 'Funding marked as repaid.');
  res.redirect('/trades/' + id);
}));

module.exports = router;
