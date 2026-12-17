require('./env');
const path = require('path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const helmet = require('helmet');

const db = require('./db');
const helpers = require('./helpers');
const { seedDemo, seedDemoInsights, demoEnabled, DEMO_ACCOUNTS, DEMO_PASSWORD } = require('./seed');
const { loadUser, csrf, flash } = require('./middleware');

const app = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET must be set in production.');
  process.exit(1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      frameSrc: ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'],
      scriptSrc: ["'self'"],
      formAction: ["'self'"],
    },
  },
}));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: isProd ? '1d' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(session({
  store: new PgSession({ pool: db.pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'dev-only-secret',
  resave: false,
  saveUninitialized: false,
  name: 'kilimosa.sid',
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

app.locals.h = helpers;
Object.assign(app.locals, { user: null, flash: null, csrfToken: '', path: '' });
// Changes on every deploy, so browsers fetch the new stylesheet instead of an old saved copy.
app.locals.assetVersion = Date.now().toString(36);
app.locals.demo = demoEnabled() ? { accounts: DEMO_ACCOUNTS, password: DEMO_PASSWORD } : null;
app.locals.contact = {
  email: process.env.CONTACT_EMAIL || 'ops@kilimosa.com',
  whatsapp: process.env.CONTACT_WHATSAPP || '+255 765 416 345',
  address: '14109 91 Msanyasaji St, Dar es Salaam, Tanzania',
};

app.use(flash);
app.use((req, res, next) => loadUser(req, res, next).catch(next));
app.use(csrf);
app.use((req, res, next) => { res.locals.path = req.path; next(); });

app.use(require('./routes/public'));
app.use(require('./routes/auth'));
app.use(require('./routes/dashboard'));
app.use(require('./routes/listings'));
app.use(require('./routes/trades'));
app.use(require('./routes/admin'));
app.use(require('./routes/insights'));
app.use(require('./routes/admin-insights'));

app.get('/health', (req, res) => res.json({ ok: true }));

app.use((req, res) => res.status(404).render('error', { title: 'Page not found', message: 'That page does not exist.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', { title: 'Something went wrong', message: 'Please try again. If it keeps happening, contact KilimoSA.' });
});

(async () => {
  await db.migrate();
  await db.seedAdmin();
  await seedDemo();
  await seedDemoInsights();
  app.listen(PORT, () => console.log(`KilimoSA running on http://localhost:${PORT}`));
})().catch((e) => { console.error(e); process.exit(1); });
