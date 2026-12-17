const express = require('express');
const db = require('../db');
const { wrap, str, posNum, intId } = require('../util');
const { requireLogin, requireRole, requireVerified } = require('../middleware');
const { CURRENCIES, UNITS, SCOPES } = require('../helpers');

const router = express.Router();

// Market: all open listings, with each supplier's rating.
router.get('/market', requireRole('supplier', 'buyer', 'financier', 'admin'), wrap(async (req, res) => {
  const q = str(req.query.q, 60);
  const scope = SCOPES[req.query.scope] ? req.query.scope : '';
  const listings = await db.many(
    `SELECT l.*, u.name AS supplier_name, u.company AS supplier_company, u.region AS supplier_region
       FROM listings l JOIN users u ON u.id = l.supplier_id
      WHERE l.status = 'open' AND u.status = 'verified'
        AND ($1 = '' OR l.commodity ILIKE '%' || $1 || '%' OR l.grade ILIKE '%' || $1 || '%' OR l.location ILIKE '%' || $1 || '%')
        AND ($2 = '' OR l.market_scope = $2)
      ORDER BY l.created_at DESC LIMIT 200`, [q, scope]
  );
  for (const l of listings) l.rating = await db.ratingFor(l.supplier_id);
  res.render('market', { title: 'Market', listings, q, scope });
}));

router.get('/listings/new', requireRole('supplier'), requireVerified, (req, res) => {
  res.render('listing-new', { title: 'New listing', form: { unit: 'MT', currency: 'TZS', market_scope: 'local' }, error: null });
});

router.post('/listings', requireRole('supplier'), requireVerified, wrap(async (req, res) => {
  const form = {
    commodity: str(req.body.commodity, 80),
    grade: str(req.body.grade, 80),
    quantity: posNum(req.body.quantity),
    unit: UNITS[req.body.unit] ? req.body.unit : null,
    price_per_unit: posNum(req.body.price_per_unit),
    currency: CURRENCIES.includes(req.body.currency) ? req.body.currency : null,
    market_scope: SCOPES[req.body.market_scope] ? req.body.market_scope : null,
    location: str(req.body.location, 100),
    available_from: /^\d{4}-\d{2}-\d{2}$/.test(req.body.available_from || '') ? req.body.available_from : null,
    notes: str(req.body.notes, 1000),
  };
  const fail = (error) => res.status(400).render('listing-new', { title: 'New listing', form: { ...form, ...req.body }, error });
  if (!form.commodity) return fail('Enter the commodity.');
  if (!form.quantity || !form.unit) return fail('Enter the quantity and choose a unit.');
  if (!form.price_per_unit || !form.currency) return fail('Enter your asking price and choose a currency.');
  if (!form.market_scope) return fail('Choose who can buy this listing.');
  const l = await db.one(
    `INSERT INTO listings (supplier_id, commodity, grade, quantity, unit, price_per_unit, currency, market_scope, location, available_from, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [req.user.id, form.commodity, form.grade, form.quantity, form.unit, form.price_per_unit, form.currency, form.market_scope, form.location, form.available_from, form.notes]
  );
  req.flash('success', 'Listing published. Verified buyers can now make offers.');
  res.redirect('/listings/' + l.id);
}));

router.get('/listings/:id', requireRole('supplier', 'buyer', 'financier', 'admin'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  const listing = id && await db.one(
    `SELECT l.*, u.name AS supplier_name, u.company AS supplier_company, u.region AS supplier_region, u.country AS supplier_country
       FROM listings l JOIN users u ON u.id = l.supplier_id WHERE l.id = $1`, [id]
  );
  if (!listing) return res.status(404).render('error', { title: 'Listing not found', message: 'That listing does not exist.' });
  const isOwner = req.user.id === listing.supplier_id;
  listing.rating = await db.ratingFor(listing.supplier_id);
  let offers = [];
  if (isOwner || req.user.role === 'admin') {
    offers = await db.many(
      `SELECT o.*, b.name AS buyer_name, b.company AS buyer_company, b.country AS buyer_country
         FROM offers o JOIN users b ON b.id = o.buyer_id WHERE o.listing_id = $1 ORDER BY o.created_at DESC`, [id]
    );
    for (const o of offers) o.rating = await db.ratingFor(o.buyer_id);
  } else if (req.user.role === 'buyer') {
    offers = await db.many(`SELECT * FROM offers WHERE listing_id = $1 AND buyer_id = $2 ORDER BY created_at DESC`, [id, req.user.id]);
  }
  res.render('listing', { title: listing.commodity, listing, offers, isOwner, error: null });
}));

router.post('/listings/:id/close', requireRole('supplier'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  await db.query(`UPDATE listings SET status = 'closed' WHERE id = $1 AND supplier_id = $2`, [id, req.user.id]);
  await db.query(`UPDATE offers SET status = 'rejected' WHERE listing_id = $1 AND status = 'pending'`, [id]);
  req.flash('info', 'Listing closed.');
  res.redirect('/dashboard');
}));

// Buyer makes an offer.
router.post('/listings/:id/offers', requireRole('buyer'), requireVerified, wrap(async (req, res) => {
  const id = intId(req.params.id);
  const listing = id && await db.one(`SELECT * FROM listings WHERE id = $1 AND status = 'open'`, [id]);
  if (!listing) {
    req.flash('error', 'This listing is no longer open.');
    return res.redirect('/market');
  }
  const quantity = posNum(req.body.quantity);
  const price = posNum(req.body.price_per_unit);
  if (!quantity || !price || quantity > Number(listing.quantity)) {
    req.flash('error', `Enter a quantity up to ${Number(listing.quantity)} ${listing.unit} and a price above zero.`);
    return res.redirect('/listings/' + id);
  }
  await db.query(
    `INSERT INTO offers (listing_id, buyer_id, quantity, price_per_unit, delivery_term, destination, message)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, req.user.id, quantity, price, str(req.body.delivery_term, 60), str(req.body.destination, 100), str(req.body.message, 1000)]
  );
  req.flash('success', 'Offer sent. The supplier will review it.');
  res.redirect('/listings/' + id);
}));

router.post('/offers/:id/withdraw', requireRole('buyer'), wrap(async (req, res) => {
  await db.query(`UPDATE offers SET status = 'withdrawn' WHERE id = $1 AND buyer_id = $2 AND status = 'pending'`, [intId(req.params.id), req.user.id]);
  req.flash('info', 'Offer withdrawn.');
  res.redirect('/dashboard');
}));

router.post('/offers/:id/reject', requireRole('supplier'), wrap(async (req, res) => {
  await db.query(
    `UPDATE offers o SET status = 'rejected' FROM listings l
      WHERE o.id = $1 AND o.listing_id = l.id AND l.supplier_id = $2 AND o.status = 'pending'`,
    [intId(req.params.id), req.user.id]
  );
  req.flash('info', 'Offer declined.');
  res.redirect('/dashboard');
}));

// Supplier accepts: the offer becomes a trade, the listing closes, other offers are declined.
router.post('/offers/:id/accept', requireRole('supplier'), requireVerified, wrap(async (req, res) => {
  const offerId = intId(req.params.id);
  const tradeId = await db.tx(async (c) => {
    const r = await c.query(
      `SELECT o.*, l.supplier_id, l.commodity, l.grade, l.unit, l.currency, l.status AS listing_status
         FROM offers o JOIN listings l ON l.id = o.listing_id
        WHERE o.id = $1 FOR UPDATE OF o, l`, [offerId]
    );
    const o = r.rows[0];
    if (!o || o.supplier_id !== req.user.id || o.status !== 'pending' || o.listing_status !== 'open') return null;
    await c.query(`UPDATE offers SET status = 'accepted' WHERE id = $1`, [o.id]);
    await c.query(`UPDATE offers SET status = 'rejected' WHERE listing_id = $1 AND id <> $2 AND status = 'pending'`, [o.listing_id, o.id]);
    await c.query(`UPDATE listings SET status = 'closed' WHERE id = $1`, [o.listing_id]);
    const value = Math.round(Number(o.quantity) * Number(o.price_per_unit) * 100) / 100;
    const t = await c.query(
      `INSERT INTO trades (listing_id, offer_id, supplier_id, buyer_id, commodity, grade, quantity, unit, price_per_unit, currency, value, delivery_term, destination)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [o.listing_id, o.id, o.supplier_id, o.buyer_id, o.commodity, o.grade, o.quantity, o.unit, o.price_per_unit, o.currency, value, o.delivery_term, o.destination]
    );
    await c.query(`INSERT INTO trade_events (trade_id, user_id, event) VALUES ($1,$2,'contracted')`, [t.rows[0].id, req.user.id]);
    return t.rows[0].id;
  });
  if (!tradeId) {
    req.flash('error', 'This offer can no longer be accepted.');
    return res.redirect('/dashboard');
  }
  req.flash('success', 'Offer accepted. A trade has been created and KilimoSA has been notified.');
  res.redirect('/trades/' + tradeId);
}));

module.exports = router;
