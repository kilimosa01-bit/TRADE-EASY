const express = require('express');
const db = require('../db');
const { wrap } = require('../util');
const { requireLogin } = require('../middleware');

const router = express.Router();

router.get('/dashboard', requireLogin, wrap(async (req, res) => {
  const u = req.user;
  if (u.role === 'admin') return res.redirect('/admin');
  if (u.role === 'reader') {
    const posts = await db.many(
      `SELECT slug, title, summary, category, published_at, body, access, cover_url, author_name
         FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 6`
    );
    const requests = await db.many(`SELECT * FROM premium_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`, [u.id]);
    return res.render('dash-reader', { title: 'Dashboard', posts, requests, content: require('../content') });
  }
  const rating = await db.ratingFor(u.id);
  const pendingRatings = await db.many(
    `SELECT t.id, t.commodity FROM trades t
      WHERE t.status IN ('delivered','completed')
        AND $1 IN (t.supplier_id, t.buyer_id, t.financier_id)
        AND (SELECT COUNT(*) FROM ratings r WHERE r.trade_id = t.id AND r.rater_id = $1)
          < (CASE WHEN t.financier_id IS NULL THEN 1 ELSE 2 END)
      ORDER BY t.updated_at DESC`, [u.id]
  );
  const base = { title: 'Dashboard', rating, pendingRatings };

  if (u.role === 'supplier') {
    const listings = await db.many(
      `SELECT l.*, (SELECT COUNT(*) FROM offers o WHERE o.listing_id = l.id AND o.status = 'pending')::int AS open_offers
         FROM listings l WHERE l.supplier_id = $1 ORDER BY l.created_at DESC`, [u.id]
    );
    const offers = await db.many(
      `SELECT o.*, l.commodity, l.grade, l.unit, l.currency, b.name AS buyer_name, b.company AS buyer_company, b.country AS buyer_country, b.id AS buyer_id
         FROM offers o JOIN listings l ON l.id = o.listing_id JOIN users b ON b.id = o.buyer_id
        WHERE l.supplier_id = $1 AND o.status = 'pending' ORDER BY o.created_at DESC`, [u.id]
    );
    for (const o of offers) o.rating = await db.ratingFor(o.buyer_id);
    const trades = await db.many(`SELECT * FROM trades WHERE supplier_id = $1 ORDER BY updated_at DESC`, [u.id]);
    const held = await db.many(
      `SELECT currency, SUM(value) AS total FROM trades WHERE supplier_id = $1 AND status IN ('payment_held','inspected','shipped','delivered') GROUP BY currency`, [u.id]
    );
    return res.render('dash-supplier', { ...base, listings, offers, trades, held });
  }

  if (u.role === 'buyer') {
    const offers = await db.many(
      `SELECT o.*, l.commodity, l.grade, l.unit, l.currency, s.name AS supplier_name, s.company AS supplier_company
         FROM offers o JOIN listings l ON l.id = o.listing_id JOIN users s ON s.id = l.supplier_id
        WHERE o.buyer_id = $1 ORDER BY o.created_at DESC LIMIT 50`, [u.id]
    );
    const trades = await db.many(`SELECT * FROM trades WHERE buyer_id = $1 ORDER BY updated_at DESC`, [u.id]);
    const held = await db.many(
      `SELECT currency, SUM(value) AS total FROM trades WHERE buyer_id = $1 AND status IN ('payment_held','inspected','shipped','delivered') GROUP BY currency`, [u.id]
    );
    return res.render('dash-buyer', { ...base, offers, trades, held });
  }

  // financier
  const deals = await db.many(
    `SELECT t.*, s.name AS supplier_name, s.company AS supplier_company, b.name AS buyer_name, b.company AS buyer_company
       FROM trades t JOIN users s ON s.id = t.supplier_id JOIN users b ON b.id = t.buyer_id
      WHERE t.funding_status = 'requested' AND t.financier_id IS NULL AND t.status NOT IN ('completed','cancelled')
      ORDER BY t.created_at DESC`
  );
  for (const d of deals) {
    d.supplierRating = await db.ratingFor(d.supplier_id);
    d.buyerRating = await db.ratingFor(d.buyer_id);
  }
  const portfolio = await db.many(`SELECT * FROM trades WHERE financier_id = $1 ORDER BY updated_at DESC`, [u.id]);
  const deployed = await db.many(
    `SELECT currency, SUM(funding_amount) AS total FROM trades WHERE financier_id = $1 AND funding_status = 'funded' GROUP BY currency`, [u.id]
  );
  return res.render('dash-financier', { ...base, deals, portfolio, deployed });
}));

module.exports = router;
