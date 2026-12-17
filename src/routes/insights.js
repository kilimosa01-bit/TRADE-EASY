// Public Insights section: articles, videos, competitions, crop calendar, newsletter.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { wrap, str } = require('../util');
const content = require('../content');

const { PAYMENT_METHODS } = require('../helpers');
const { requireLogin } = require('../middleware');

const router = express.Router();

async function premiumSettings() {
  const s = await db.getSettings();
  return {
    monthly: s.premium_monthly ? Number(s.premium_monthly) : null,
    yearly: s.premium_yearly ? Number(s.premium_yearly) : null,
    currency: s.premium_currency || 'TZS',
    instructions: s.premium_instructions || '',
  };
}
const formLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const publishedPosts = (limit, category) => db.many(
  `SELECT id, slug, title, summary, cover_url, category, author_name, published_at, body, access
     FROM posts WHERE status = 'published' AND ($2 = '' OR category = $2)
    ORDER BY published_at DESC LIMIT $1`, [limit, category || '']
);

const publishedVideos = (limit) => db.many(
  `SELECT * FROM videos WHERE status = 'published' ORDER BY published_at DESC LIMIT $1`, [limit]
);

const visibleCompetitions = () => db.many(
  `SELECT * FROM competitions WHERE status <> 'draft' ORDER BY COALESCE(opens_on, created_at::date) DESC LIMIT 60`
);

async function winnersFor(competitionId) {
  return db.many(
    `SELECT e.id, e.name, e.category, e.university, e.title, p.slug AS post_slug
       FROM competition_entries e LEFT JOIN posts p ON p.entry_id = e.id AND p.status = 'published'
      WHERE e.competition_id = $1 AND e.status = 'winner' ORDER BY e.category, e.id`, [competitionId]
  );
}

// Who can watch a video: free for all, members need to sign in, premium needs a subscription.
function videoAccess(video, user) {
  if (user && user.role === 'admin') return 'open';
  if (video.access === 'free') return 'open';
  if (video.access === 'members') return user ? 'open' : 'signin';
  return user && user.isPremium ? 'open' : 'premium';
}

router.get('/insights', wrap(async (req, res) => {
  const posts = await publishedPosts(6);
  const videos = await publishedVideos(3);
  const comps = await visibleCompetitions();
  const openComps = comps.filter((c) => content.isAcceptingEntries(c));
  res.render('insights', { title: 'Insights', posts, videos, openComps, videoAccess, content });
}));

router.get('/insights/articles', wrap(async (req, res) => {
  const category = str(req.query.category, 60);
  const posts = await publishedPosts(100, category);
  const cats = await db.many(`SELECT DISTINCT category FROM posts WHERE status = 'published' AND category <> '' ORDER BY category`);
  res.render('articles', { title: 'Articles', posts, category, categories: cats.map((c) => c.category), content });
}));

router.get('/insights/articles/:slug', wrap(async (req, res) => {
  const post = await db.one(`SELECT * FROM posts WHERE slug = $1`, [str(req.params.slug, 120)]);
  const isAdmin = req.user && req.user.role === 'admin';
  if (!post || (post.status !== 'published' && !isAdmin)) {
    return res.status(404).render('error', { title: 'Article not found', message: 'That article does not exist or is not published yet.' });
  }
  const more = await db.many(
    `SELECT slug, title, published_at FROM posts WHERE status = 'published' AND id <> $1 ORDER BY published_at DESC LIMIT 3`, [post.id]
  );
  let entry = null;
  if (post.entry_id) {
    entry = await db.one(
      `SELECT e.category, e.university, c.title AS competition_title, c.slug AS competition_slug
         FROM competition_entries e JOIN competitions c ON c.id = e.competition_id WHERE e.id = $1`, [post.entry_id]
    );
  }
  const access = content.articleAccess(post, req.user);
  const html = content.renderMarkdown(access === 'open' ? post.body : content.previewMarkdown(post.body));
  const premium = access === 'premium' ? await premiumSettings() : {};
  res.render('article', { title: post.title, post, html, access, premium, more, entry, content });
}));

router.get('/insights/videos', wrap(async (req, res) => {
  const videos = await publishedVideos(200);
  res.render('videos', { title: 'Videos', videos, videoAccess, content });
}));

router.get('/insights/competitions', wrap(async (req, res) => {
  const comps = await visibleCompetitions();
  for (const c of comps) {
    c.accepting = content.isAcceptingEntries(c);
    c.winners = c.status === 'closed' ? await winnersFor(c.id) : [];
  }
  res.render('competitions', { title: 'Writing competitions', comps });
}));

router.get('/insights/competitions/:slug', wrap(async (req, res) => {
  const comp = await db.one(`SELECT * FROM competitions WHERE slug = $1 AND status <> 'draft'`, [str(req.params.slug, 120)]);
  if (!comp) return res.status(404).render('error', { title: 'Competition not found', message: 'That competition does not exist.' });
  const winners = comp.status === 'closed' ? await winnersFor(comp.id) : [];
  res.render('competition', {
    title: comp.title, comp, winners, accepting: content.isAcceptingEntries(comp), content,
    form: {}, error: null, submitted: req.query.submitted === '1',
  });
}));

router.post('/insights/competitions/:slug/enter', formLimit, wrap(async (req, res) => {
  const comp = await db.one(`SELECT * FROM competitions WHERE slug = $1 AND status <> 'draft'`, [str(req.params.slug, 120)]);
  if (!comp) return res.status(404).render('error', { title: 'Competition not found', message: 'That competition does not exist.' });
  const form = {
    name: str(req.body.name, 100),
    email: str(req.body.email, 150).toLowerCase(),
    phone: str(req.body.phone, 40),
    category: str(req.body.category, 20),
    university: str(req.body.university, 150),
    title: str(req.body.title, 200),
    body: String(req.body.body || '').trim().slice(0, 30000),
  };
  const fail = (error) => res.status(400).render('competition', {
    title: comp.title, comp, winners: [], accepting: content.isAcceptingEntries(comp), content, form, error, submitted: false,
  });

  if (!content.isAcceptingEntries(comp)) return fail('This competition is not taking entries right now.');
  const allowed = comp.audience === 'both' ? ['public', 'university'] : [comp.audience];
  if (!allowed.includes(form.category)) return fail('Choose a valid entry category.');
  if (!form.name) return fail('Enter your full name.');
  if (!EMAIL_RE.test(form.email)) return fail('Enter a valid email address so we can contact you if you win.');
  if (form.category === 'university' && !form.university) return fail('Enter the name of your university.');
  if (!form.title) return fail('Give your entry a title.');
  const words = form.body.split(/\s+/).filter(Boolean).length;
  if (words < 300) return fail(`Your entry has ${words} words. Entries need at least 300 words.`);
  if (req.body.agree !== 'yes') return fail('Please confirm you accept the rules and that this is your own original work.');
  if (req.body.adult !== 'yes') return fail('Please confirm you are 18 or older.');

  const r = await db.query(
    `INSERT INTO competition_entries (competition_id, name, email, phone, category, university, title, body)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (competition_id, email) DO NOTHING RETURNING id`,
    [comp.id, form.name, form.email, form.phone, form.category, form.university, form.title, form.body]
  );
  if (!r.rowCount) return fail('We already have an entry from this email address for this competition. Only one entry per person.');
  res.redirect(`/insights/competitions/${comp.slug}?submitted=1#enter`);
}));

// ---------- Premium ----------
router.get('/insights/premium', wrap(async (req, res) => {
  const premium = await premiumSettings();
  const counts = await db.one(`SELECT COUNT(*) FILTER (WHERE access = 'premium')::int AS premium, COUNT(*)::int AS total FROM posts WHERE status = 'published'`);
  const latest = await db.many(
    `SELECT slug, title, summary, category, published_at, body, access, cover_url, author_name
       FROM posts WHERE status = 'published' AND access = 'premium' ORDER BY published_at DESC LIMIT 3`
  );
  const pending = req.user ? await db.one(
    `SELECT * FROM premium_requests WHERE user_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [req.user.id]
  ) : null;
  res.render('premium', { title: 'KilimoSA Premium', premium, counts, latest, pending, content, error: null });
}));

router.post('/insights/premium/request', requireLogin, formLimit, wrap(async (req, res) => {
  const premium = await premiumSettings();
  const plan = req.body.plan === 'yearly' ? 'yearly' : 'monthly';
  const amount = plan === 'yearly' ? premium.yearly : premium.monthly;
  const method = PAYMENT_METHODS.includes(req.body.method) ? req.body.method : null;
  const reference = str(req.body.reference, 100);
  if (!amount) {
    req.flash('error', 'This plan is not available yet.');
    return res.redirect('/insights/premium');
  }
  if (!method || !reference) {
    req.flash('error', 'Choose how you paid and enter the payment reference or transaction ID.');
    return res.redirect('/insights/premium#pay');
  }
  const open = await db.one(`SELECT id FROM premium_requests WHERE user_id = $1 AND status = 'pending'`, [req.user.id]);
  if (open) {
    req.flash('info', 'We already have a payment from you waiting to be confirmed.');
    return res.redirect('/insights/premium');
  }
  await db.query(
    `INSERT INTO premium_requests (user_id, plan, amount, currency, method, reference) VALUES ($1,$2,$3,$4,$5,$6)`,
    [req.user.id, plan, amount, premium.currency, method, reference]
  );
  req.flash('success', 'Thank you. We will check your payment and switch on Premium, usually within one working day.');
  res.redirect('/insights/premium');
}));

router.post('/insights/subscribe', formLimit, wrap(async (req, res) => {
  const email = str(req.body.email, 150).toLowerCase();
  const back = typeof req.body.back === 'string' && req.body.back.startsWith('/insights') ? req.body.back : '/insights';
  if (!EMAIL_RE.test(email)) {
    req.flash('error', 'Enter a valid email address to subscribe.');
    return res.redirect(back + '#subscribe');
  }
  await db.query(
    `INSERT INTO subscribers (email, name, interest) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING`,
    [email, str(req.body.name, 100), str(req.body.interest, 40)]
  );
  req.flash('success', 'Thank you for subscribing. We will let you know about new articles, videos, competitions and courses.');
  res.redirect(back + '#subscribe');
}));

module.exports = router;
