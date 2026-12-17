// Admin management of Insights: articles, videos, competitions, entries, subscribers.
const express = require('express');
const db = require('../db');
const content = require('../content');
const { CURRENCIES, AUDIENCES, VIDEO_ACCESS, ARTICLE_ACCESS } = require('../helpers');
const { wrap, str, posNum, intId } = require('../util');
const { requireRole } = require('../middleware');

const router = express.Router();
router.use('/admin/insights', requireRole('admin'));
router.use('/admin/posts', requireRole('admin'));
router.use('/admin/videos', requireRole('admin'));
router.use('/admin/competitions', requireRole('admin'));
router.use('/admin/entries', requireRole('admin'));
router.use('/admin/subscribers', requireRole('admin'));
router.use('/admin/premium', requireRole('admin'));

const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const notFound = (res) => res.status(404).render('error', { title: 'Not found', message: 'That item does not exist.' });

// ---------- Overview ----------
router.get('/admin/insights', wrap(async (req, res) => {
  const posts = await db.many(`SELECT id, slug, title, category, status, access, published_at, updated_at FROM posts ORDER BY updated_at DESC LIMIT 200`);
  const videos = await db.many(`SELECT id, title, access, status, published_at FROM videos ORDER BY created_at DESC LIMIT 200`);
  const comps = await db.many(
    `SELECT c.*, (SELECT COUNT(*) FROM competition_entries e WHERE e.competition_id = c.id)::int AS entries
       FROM competitions c ORDER BY c.created_at DESC LIMIT 100`
  );
  const subs = await db.one(`SELECT COUNT(*)::int AS n FROM subscribers`);
  res.render('admin-insights', { title: 'Insights', posts, videos, comps, subscriberCount: subs.n });
}));

// ---------- Articles ----------
function postForm(body) {
  return {
    title: str(body.title, 200),
    summary: str(body.summary, 400),
    body: String(body.body || '').slice(0, 100000),
    category: str(body.category, 60),
    author_name: str(body.author_name, 100),
    cover_url: content.safeImageUrl(body.cover_url),
    cover_raw: str(body.cover_url, 500),
    access: ARTICLE_ACCESS[body.access] ? body.access : 'free',
  };
}

router.get('/admin/posts/new', (req, res) => {
  res.render('admin-post-form', { title: 'New article', post: { author_name: 'KilimoSA', access: 'premium' }, error: null });
});

router.get('/admin/posts/:id/edit', wrap(async (req, res) => {
  const post = await db.one(`SELECT * FROM posts WHERE id = $1`, [intId(req.params.id)]);
  if (!post) return notFound(res);
  res.render('admin-post-form', { title: 'Edit article', post, error: null });
}));

router.post('/admin/posts/:id?', wrap(async (req, res) => {
  const id = req.params.id ? intId(req.params.id) : null;
  const f = postForm(req.body);
  const action = req.body.action; // save | publish | unpublish
  const fail = (error) => res.status(400).render('admin-post-form', { title: id ? 'Edit article' : 'New article', post: { ...f, id, cover_url: f.cover_raw }, error });
  if (!f.title) return fail('Give the article a title.');
  if (f.cover_raw && !f.cover_url) return fail('The cover image link must start with https://');
  if (action === 'publish' && f.body.trim().length < 50) return fail('Write the article before publishing it.');

  let post;
  if (id) {
    post = await db.one(`SELECT * FROM posts WHERE id = $1`, [id]);
    if (!post) return notFound(res);
    const slug = post.status === 'published' ? post.slug : await content.uniqueSlug(db, 'posts', f.title, id);
    await db.query(
      `UPDATE posts SET title=$2, summary=$3, body=$4, category=$5, author_name=$6, cover_url=$7, slug=$8, access=$9, updated_at=now() WHERE id=$1`,
      [id, f.title, f.summary, f.body, f.category, f.author_name, f.cover_url, slug, f.access]
    );
  } else {
    const slug = await content.uniqueSlug(db, 'posts', f.title);
    post = await db.one(
      `INSERT INTO posts (slug, title, summary, body, category, author_name, cover_url, access) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [slug, f.title, f.summary, f.body, f.category, f.author_name, f.cover_url, f.access]
    );
  }
  if (action === 'publish') {
    await db.query(`UPDATE posts SET status='published', published_at=COALESCE(published_at, now()) WHERE id=$1`, [post.id]);
    req.flash('success', 'Article published.');
  } else if (action === 'unpublish') {
    await db.query(`UPDATE posts SET status='draft' WHERE id=$1`, [post.id]);
    req.flash('info', 'Article moved back to drafts.');
  } else {
    req.flash('success', 'Article saved.');
  }
  res.redirect(`/admin/posts/${post.id}/edit`);
}));

router.post('/admin/posts/:id/delete', wrap(async (req, res) => {
  await db.query(`DELETE FROM posts WHERE id = $1`, [intId(req.params.id)]);
  req.flash('info', 'Article deleted.');
  res.redirect('/admin/insights');
}));

// ---------- Videos ----------
function videoForm(body) {
  return {
    title: str(body.title, 200),
    description: str(body.description, 1000),
    url: str(body.url, 500),
    category: str(body.category, 60),
    access: VIDEO_ACCESS[body.access] ? body.access : 'free',
  };
}

router.get('/admin/videos/new', (req, res) => {
  res.render('admin-video-form', { title: 'Add video', video: { access: 'free' }, error: null });
});

router.get('/admin/videos/:id/edit', wrap(async (req, res) => {
  const video = await db.one(`SELECT * FROM videos WHERE id = $1`, [intId(req.params.id)]);
  if (!video) return notFound(res);
  res.render('admin-video-form', { title: 'Edit video', video, error: null });
}));

router.post('/admin/videos/:id?', wrap(async (req, res) => {
  const id = req.params.id ? intId(req.params.id) : null;
  const f = videoForm(req.body);
  const parsed = content.parseVideo(f.url);
  const fail = (error) => res.status(400).render('admin-video-form', { title: id ? 'Edit video' : 'Add video', video: { ...f, id }, error });
  if (!f.title) return fail('Give the video a title.');
  if (!parsed) return fail('Paste a YouTube or Vimeo link, for example https://www.youtube.com/watch?v=…');
  const status = req.body.action === 'publish' ? 'published' : req.body.action === 'unpublish' ? 'draft' : null;
  let vid;
  if (id) {
    const r = await db.query(
      `UPDATE videos SET title=$2, description=$3, url=$4, provider=$5, video_key=$6, category=$7, access=$8,
              status=COALESCE($9, status), published_at=CASE WHEN $9='published' THEN COALESCE(published_at, now()) ELSE published_at END
        WHERE id=$1 RETURNING id`,
      [id, f.title, f.description, f.url, parsed.provider, parsed.key, f.category, f.access, status]
    );
    if (!r.rowCount) return notFound(res);
    vid = id;
  } else {
    const r = await db.one(
      `INSERT INTO videos (title, description, url, provider, video_key, category, access, status, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $8='published' THEN now() END) RETURNING id`,
      [f.title, f.description, f.url, parsed.provider, parsed.key, f.category, f.access, status || 'draft']
    );
    vid = r.id;
  }
  req.flash('success', status === 'published' ? 'Video published.' : status === 'draft' ? 'Video hidden.' : 'Video saved.');
  res.redirect(`/admin/videos/${vid}/edit`);
}));

router.post('/admin/videos/:id/delete', wrap(async (req, res) => {
  await db.query(`DELETE FROM videos WHERE id = $1`, [intId(req.params.id)]);
  req.flash('info', 'Video deleted.');
  res.redirect('/admin/insights');
}));

// ---------- Competitions ----------
function compForm(body) {
  return {
    title: str(body.title, 200),
    theme: str(body.theme, 300),
    description: String(body.description || '').slice(0, 20000),
    rules: String(body.rules || '').slice(0, 20000),
    prize_amount: posNum(body.prize_amount),
    prize_currency: CURRENCIES.includes(body.prize_currency) ? body.prize_currency : 'TZS',
    audience: AUDIENCES[body.audience] ? body.audience : 'both',
    opens_on: isoDate(body.opens_on),
    closes_on: isoDate(body.closes_on),
    status: ['draft', 'open', 'judging', 'closed'].includes(body.status) ? body.status : 'draft',
  };
}

const DEFAULT_RULES = [
  '1. One entry per person per competition.',
  '2. Entries must be your own original work, written for this competition, and at least 300 words.',
  '3. Entrants must be 18 or older. University category entrants may be asked for proof of enrolment.',
  '4. KilimoSA judges on originality, insight, accuracy and clarity. The judges’ decision is final.',
  '5. Winners are contacted by email and announced on this page. Prizes are paid by bank or mobile money transfer.',
  '6. By entering, you allow KilimoSA to publish your entry with your name on KilimoSA Insights.',
].join('\n');

router.get('/admin/competitions/new', (req, res) => {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0));
  const monthName = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  res.render('admin-competition-form', {
    title: 'New competition', error: null,
    comp: { title: `${monthName} writing competition`, audience: 'both', prize_currency: 'TZS', status: 'draft',
      opens_on: first.toISOString().slice(0, 10), closes_on: last.toISOString().slice(0, 10), rules: DEFAULT_RULES },
  });
});

router.get('/admin/competitions/:id/edit', wrap(async (req, res) => {
  const comp = await db.one(`SELECT * FROM competitions WHERE id = $1`, [intId(req.params.id)]);
  if (!comp) return notFound(res);
  res.render('admin-competition-form', { title: 'Edit competition', comp, error: null });
}));

router.post('/admin/competitions/:id?', wrap(async (req, res) => {
  const id = req.params.id ? intId(req.params.id) : null;
  const f = compForm(req.body);
  const fail = (error) => res.status(400).render('admin-competition-form', { title: id ? 'Edit competition' : 'New competition', comp: { ...f, id }, error });
  if (!f.title) return fail('Give the competition a title.');
  if (f.opens_on && f.closes_on && f.closes_on < f.opens_on) return fail('The closing date must be after the opening date.');
  let cid = id;
  if (id) {
    const r = await db.query(
      `UPDATE competitions SET title=$2, theme=$3, description=$4, rules=$5, prize_amount=$6, prize_currency=$7, audience=$8,
              opens_on=$9, closes_on=$10, status=$11, updated_at=now() WHERE id=$1 RETURNING id`,
      [id, f.title, f.theme, f.description, f.rules, f.prize_amount, f.prize_currency, f.audience, f.opens_on, f.closes_on, f.status]
    );
    if (!r.rowCount) return notFound(res);
  } else {
    const slug = await content.uniqueSlug(db, 'competitions', f.title);
    const r = await db.one(
      `INSERT INTO competitions (slug, title, theme, description, rules, prize_amount, prize_currency, audience, opens_on, closes_on, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [slug, f.title, f.theme, f.description, f.rules, f.prize_amount, f.prize_currency, f.audience, f.opens_on, f.closes_on, f.status]
    );
    cid = r.id;
  }
  req.flash('success', 'Competition saved.');
  res.redirect(`/admin/competitions/${cid}`);
}));

// Entries for one competition.
router.get('/admin/competitions/:id', wrap(async (req, res) => {
  const comp = await db.one(`SELECT * FROM competitions WHERE id = $1`, [intId(req.params.id)]);
  if (!comp) return notFound(res);
  const entries = await db.many(
    `SELECT e.id, e.name, e.email, e.category, e.university, e.title, e.status, e.created_at, e.prize_paid_note,
            array_length(regexp_split_to_array(trim(e.body), '\\s+'), 1) AS words,
            (SELECT p.id FROM posts p WHERE p.entry_id = e.id LIMIT 1) AS post_id
       FROM competition_entries e WHERE e.competition_id = $1
      ORDER BY CASE e.status WHEN 'winner' THEN 0 WHEN 'shortlisted' THEN 1 WHEN 'submitted' THEN 2 ELSE 3 END, e.created_at`, [comp.id]
  );
  res.render('admin-competition', { title: comp.title, comp, entries });
}));

// ---------- Entries ----------
router.get('/admin/entries/:id', wrap(async (req, res) => {
  const entry = await db.one(
    `SELECT e.*, c.title AS comp_title, c.id AS comp_id, c.prize_amount, c.prize_currency,
            (SELECT p.id FROM posts p WHERE p.entry_id = e.id LIMIT 1) AS post_id
       FROM competition_entries e JOIN competitions c ON c.id = e.competition_id WHERE e.id = $1`, [intId(req.params.id)]
  );
  if (!entry) return notFound(res);
  res.render('admin-entry', { title: entry.title, entry, html: content.renderMarkdown(entry.body) });
}));

router.post('/admin/entries/:id/status', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const status = req.body.status;
  if (['submitted', 'shortlisted', 'winner', 'rejected'].includes(status)) {
    await db.query(`UPDATE competition_entries SET status = $2 WHERE id = $1`, [id, status]);
  }
  if (req.body.prize_paid_note !== undefined) {
    await db.query(`UPDATE competition_entries SET prize_paid_note = $2 WHERE id = $1`, [id, str(req.body.prize_paid_note, 300)]);
  }
  req.flash('success', 'Entry updated.');
  res.redirect(`/admin/entries/${id}`);
}));

// Turns an entry into a draft article, credited to the writer.
router.post('/admin/entries/:id/to-article', wrap(async (req, res) => {
  const entry = await db.one(
    `SELECT e.*, c.title AS comp_title FROM competition_entries e JOIN competitions c ON c.id = e.competition_id WHERE e.id = $1`,
    [intId(req.params.id)]
  );
  if (!entry) return notFound(res);
  const existing = await db.one(`SELECT id FROM posts WHERE entry_id = $1`, [entry.id]);
  if (existing) return res.redirect(`/admin/posts/${existing.id}/edit`);
  const slug = await content.uniqueSlug(db, 'posts', entry.title);
  const post = await db.one(
    `INSERT INTO posts (slug, title, summary, body, category, author_name, entry_id, access)
     VALUES ($1,$2,$3,$4,'Competition winners',$5,$6,'premium') RETURNING id`,
    [slug, entry.title, `A winning entry in the ${entry.comp_title}.`, entry.body, entry.name, entry.id]
  );
  req.flash('success', 'Draft article created from the entry. Check it, then click Publish.');
  res.redirect(`/admin/posts/${post.id}/edit`);
}));

// ---------- Subscribers ----------
router.get('/admin/subscribers', wrap(async (req, res) => {
  const subs = await db.many(`SELECT * FROM subscribers ORDER BY created_at DESC LIMIT 5000`);
  res.render('admin-subscribers', { title: 'Subscribers', subs });
}));

router.get('/admin/subscribers.csv', requireRole('admin'), wrap(async (req, res) => {
  const subs = await db.many(`SELECT email, name, interest, created_at FROM subscribers ORDER BY created_at`);
  // Prefix cells that a spreadsheet could read as a formula.
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v instanceof Date ? v.toISOString() : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const csv = ['email,name,interest,joined', ...subs.map((s) => [s.email, s.name, s.interest, s.created_at].map(cell).join(','))].join('\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="kilimosa-subscribers.csv"');
  res.send(csv);
}));

// ---------- Premium subscriptions ----------
router.get('/admin/premium', wrap(async (req, res) => {
  const settings = await db.getSettings();
  const pending = await db.many(
    `SELECT r.*, u.name, u.email, u.phone, u.premium_until FROM premium_requests r JOIN users u ON u.id = r.user_id
      WHERE r.status = 'pending' ORDER BY r.created_at`
  );
  const active = await db.many(
    `SELECT id, name, email, role, premium_until FROM users WHERE premium_until > now() AND role <> 'admin' ORDER BY premium_until`
  );
  const history = await db.many(
    `SELECT r.*, u.name, u.email FROM premium_requests r JOIN users u ON u.id = r.user_id
      WHERE r.status <> 'pending' ORDER BY r.handled_at DESC LIMIT 100`
  );
  const revenue = await db.many(
    `SELECT currency, SUM(amount) AS total FROM premium_requests
      WHERE status = 'activated' AND handled_at >= date_trunc('month', now()) GROUP BY currency`
  );
  res.render('admin-premium', { title: 'Premium', settings, pending, active, history, revenue });
}));

router.post('/admin/premium/settings', wrap(async (req, res) => {
  const monthly = posNum(req.body.premium_monthly);
  const yearly = posNum(req.body.premium_yearly);
  await db.setSetting('premium_monthly', monthly ? String(monthly) : '');
  await db.setSetting('premium_yearly', yearly ? String(yearly) : '');
  await db.setSetting('premium_currency', CURRENCIES.includes(req.body.premium_currency) ? req.body.premium_currency : 'TZS');
  await db.setSetting('premium_instructions', String(req.body.premium_instructions || '').slice(0, 2000));
  req.flash('success', 'Premium prices and payment instructions saved.');
  res.redirect('/admin/premium');
}));

// Extends Premium from today, or from the current end date if still active.
async function extendPremium(client, userId, interval) {
  await client.query(
    `UPDATE users SET premium_until = GREATEST(COALESCE(premium_until, now()), now()) + $2::interval WHERE id = $1`,
    [userId, interval]
  );
}

router.post('/admin/premium/requests/:id/activate', wrap(async (req, res) => {
  const id = intId(req.params.id);
  const done = await db.tx(async (c) => {
    const r = await c.query(`SELECT * FROM premium_requests WHERE id = $1 AND status = 'pending' FOR UPDATE`, [id]);
    const reqRow = r.rows[0];
    if (!reqRow) return false;
    await extendPremium(c, reqRow.user_id, reqRow.plan === 'yearly' ? '1 year' : '1 month');
    await c.query(`UPDATE premium_requests SET status='activated', handled_at=now(), admin_note=$2 WHERE id=$1`, [id, str(req.body.note, 300)]);
    return true;
  });
  req.flash(done ? 'success' : 'error', done ? 'Payment confirmed. Premium is now on for this reader.' : 'This request was already handled.');
  res.redirect('/admin/premium');
}));

router.post('/admin/premium/requests/:id/decline', wrap(async (req, res) => {
  await db.query(
    `UPDATE premium_requests SET status='declined', handled_at=now(), admin_note=$2 WHERE id=$1 AND status='pending'`,
    [intId(req.params.id), str(req.body.note, 300)]
  );
  req.flash('info', 'Request marked as not confirmed.');
  res.redirect('/admin/premium');
}));

// Free Premium, e.g. for competition winners or partners.
router.post('/admin/premium/grant', wrap(async (req, res) => {
  const email = str(req.body.email, 150).toLowerCase();
  const months = Math.min(Math.max(Number.parseInt(req.body.months, 10) || 0, 1), 24);
  const u = await db.one(`SELECT id FROM users WHERE email = $1`, [email]);
  if (!u) {
    req.flash('error', 'No account with that email. Ask them to create a free reader account first.');
    return res.redirect('/admin/premium');
  }
  await extendPremium(db, u.id, `${months} months`);
  req.flash('success', `Premium given to ${email} for ${months} month${months === 1 ? '' : 's'}.`);
  res.redirect('/admin/premium');
}));

router.post('/admin/premium/users/:id/revoke', wrap(async (req, res) => {
  await db.query(`UPDATE users SET premium_until = now() WHERE id = $1 AND role <> 'admin'`, [intId(req.params.id)]);
  req.flash('info', 'Premium switched off for this account.');
  res.redirect('/admin/premium');
}));

module.exports = router;
