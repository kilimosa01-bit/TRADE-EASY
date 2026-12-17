const express = require('express');
const db = require('../db');
const content = require('../content');
const { wrap, intId } = require('../util');
const { requireRole } = require('../middleware');

const router = express.Router();

router.get('/', wrap(async (req, res) => {
  const stats = await db.one(
    `SELECT (SELECT COUNT(*) FROM users WHERE status = 'verified' AND role <> 'admin')::int AS members,
            (SELECT COUNT(*) FROM trades WHERE status = 'completed')::int AS trades`
  );
  const posts = await db.many(
    `SELECT slug, title, summary, category, access, published_at FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 4`
  );
  const comps = await db.many(`SELECT * FROM competitions WHERE status = 'open' ORDER BY opens_on DESC NULLS LAST LIMIT 5`);
  const openComp = comps.find((c) => content.isAcceptingEntries(c)) || null;
  res.render('home', { title: 'KilimoSA – Trade Easy', stats, posts, openComp });
}));

// Member trust profile: rating and reviews. Visible to signed-in members.
router.get('/members/:id', requireRole('supplier', 'buyer', 'financier', 'admin'), wrap(async (req, res) => {
  const id = intId(req.params.id);
  const member = id && await db.one(
    `SELECT id, role, name, company, country, region, status, created_at FROM users WHERE id = $1 AND role <> 'admin'`, [id]
  );
  if (!member) return res.status(404).render('error', { title: 'Member not found', message: 'That member does not exist.' });
  const rating = await db.ratingFor(id);
  const reviews = await db.many(
    `SELECT r.score, r.comment, r.created_at, u.name AS rater_name, u.role AS rater_role, t.commodity
       FROM ratings r JOIN users u ON u.id = r.rater_id JOIN trades t ON t.id = r.trade_id
      WHERE r.ratee_id = $1 ORDER BY r.created_at DESC LIMIT 50`, [id]
  );
  const done = await db.one(
    `SELECT COUNT(*)::int AS n FROM trades WHERE status = 'completed' AND (supplier_id = $1 OR buyer_id = $1 OR financier_id = $1)`, [id]
  );
  res.render('member', { title: member.company || member.name, member, rating, reviews, completed: done.n });
}));

module.exports = router;
