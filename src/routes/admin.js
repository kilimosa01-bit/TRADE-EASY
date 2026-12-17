const express = require('express');
const db = require('../db');
const { wrap, intId } = require('../util');
const { requireRole } = require('../middleware');

const router = express.Router();

router.get('/admin', requireRole('admin'), wrap(async (req, res) => {
  const pending = await db.many(`SELECT * FROM users WHERE status = 'pending' ORDER BY created_at`);
  const members = await db.many(`SELECT * FROM users WHERE role <> 'admin' ORDER BY created_at DESC LIMIT 300`);
  const trades = await db.many(
    `SELECT t.*, s.company AS supplier_company, s.name AS supplier_name, b.company AS buyer_company, b.name AS buyer_name
       FROM trades t JOIN users s ON s.id = t.supplier_id JOIN users b ON b.id = t.buyer_id
      ORDER BY t.updated_at DESC LIMIT 200`
  );
  const totals = await db.one(
    `SELECT (SELECT COUNT(*) FROM users WHERE role <> 'admin')::int AS members,
            (SELECT COUNT(*) FROM listings WHERE status = 'open')::int AS listings,
            (SELECT COUNT(*) FROM trades WHERE status NOT IN ('completed','cancelled'))::int AS active`
  );
  totals.held = await db.many(
    `SELECT currency, SUM(value) AS total FROM trades WHERE status IN ('payment_held','inspected','shipped','delivered') GROUP BY currency`
  );
  res.render('admin', { title: 'Admin', pending, members, trades, totals });
}));

router.post('/admin/users/:id/status', requireRole('admin'), wrap(async (req, res) => {
  const status = req.body.status;
  if (['pending', 'verified', 'suspended'].includes(status)) {
    await db.query(`UPDATE users SET status = $2 WHERE id = $1 AND role <> 'admin'`, [intId(req.params.id), status]);
    req.flash('success', `Member marked as ${status}.`);
  }
  res.redirect('/admin');
}));

module.exports = router;
