-- KilimoSA platform schema. Safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  role          TEXT NOT NULL CHECK (role IN ('supplier','buyer','financier','reader','admin')),
  name          TEXT NOT NULL,
  company       TEXT,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT,
  country       TEXT,
  region        TEXT,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','suspended')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS listings (
  id               SERIAL PRIMARY KEY,
  supplier_id      INTEGER NOT NULL REFERENCES users(id),
  commodity        TEXT NOT NULL,
  grade            TEXT,
  quantity         NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  unit             TEXT NOT NULL DEFAULT 'MT' CHECK (unit IN ('MT','kg','bag')),
  price_per_unit   NUMERIC(16,2) NOT NULL CHECK (price_per_unit > 0),
  currency         TEXT NOT NULL DEFAULT 'TZS',
  market_scope     TEXT NOT NULL DEFAULT 'local' CHECK (market_scope IN ('local','regional','international')),
  location         TEXT,
  available_from   DATE,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS offers (
  id               SERIAL PRIMARY KEY,
  listing_id       INTEGER NOT NULL REFERENCES listings(id),
  buyer_id         INTEGER NOT NULL REFERENCES users(id),
  quantity         NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  price_per_unit   NUMERIC(16,2) NOT NULL CHECK (price_per_unit > 0),
  delivery_term    TEXT,
  destination      TEXT,
  message          TEXT,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','withdrawn')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trades (
  id                 SERIAL PRIMARY KEY,
  listing_id         INTEGER NOT NULL REFERENCES listings(id),
  offer_id           INTEGER NOT NULL UNIQUE REFERENCES offers(id),
  supplier_id        INTEGER NOT NULL REFERENCES users(id),
  buyer_id           INTEGER NOT NULL REFERENCES users(id),
  financier_id       INTEGER REFERENCES users(id),
  commodity          TEXT NOT NULL,
  grade              TEXT,
  quantity           NUMERIC(14,2) NOT NULL,
  unit               TEXT NOT NULL DEFAULT 'MT',
  price_per_unit     NUMERIC(16,2) NOT NULL,
  currency           TEXT NOT NULL DEFAULT 'TZS',
  value              NUMERIC(18,2) NOT NULL,
  delivery_term      TEXT,
  destination        TEXT,
  status             TEXT NOT NULL DEFAULT 'contracted'
                     CHECK (status IN ('contracted','payment_held','inspected','shipped','delivered','completed','cancelled')),
  funding_status     TEXT NOT NULL DEFAULT 'none' CHECK (funding_status IN ('none','requested','funded','repaid')),
  funding_amount     NUMERIC(18,2),
  funding_term_days  INTEGER,
  funding_return_pct NUMERIC(5,2),
  funded_at          TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trade_events (
  id         SERIAL PRIMARY KEY,
  trade_id   INTEGER NOT NULL REFERENCES trades(id),
  user_id    INTEGER REFERENCES users(id),
  event      TEXT NOT NULL,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  id         SERIAL PRIMARY KEY,
  trade_id   INTEGER NOT NULL REFERENCES trades(id),
  rater_id   INTEGER NOT NULL REFERENCES users(id),
  ratee_id   INTEGER NOT NULL REFERENCES users(id),
  score      INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (trade_id, rater_id, ratee_id),
  CHECK (rater_id <> ratee_id)
);

CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
CREATE INDEX IF NOT EXISTS idx_listings_scope ON listings(market_scope);
CREATE INDEX IF NOT EXISTS idx_offers_listing ON offers(listing_id);
CREATE INDEX IF NOT EXISTS idx_ratings_ratee ON ratings(ratee_id);
CREATE INDEX IF NOT EXISTS idx_trade_events_trade ON trade_events(trade_id);

-- ===== Insights: articles, videos, competitions, newsletter =====

CREATE TABLE IF NOT EXISTS competitions (
  id             SERIAL PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL,
  theme          TEXT,
  description    TEXT,
  rules          TEXT,
  prize_amount   NUMERIC(16,2),
  prize_currency TEXT NOT NULL DEFAULT 'TZS',
  audience       TEXT NOT NULL DEFAULT 'both' CHECK (audience IN ('public','university','both')),
  opens_on       DATE,
  closes_on      DATE,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','judging','closed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS competition_entries (
  id             SERIAL PRIMARY KEY,
  competition_id INTEGER NOT NULL REFERENCES competitions(id),
  name           TEXT NOT NULL,
  email          TEXT NOT NULL,
  phone          TEXT,
  category       TEXT NOT NULL CHECK (category IN ('public','university')),
  university     TEXT,
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','shortlisted','winner','rejected')),
  prize_paid_note TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (competition_id, email)
);

CREATE TABLE IF NOT EXISTS posts (
  id           SERIAL PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  summary      TEXT,
  body         TEXT NOT NULL DEFAULT '',
  cover_url    TEXT,
  category     TEXT,
  author_name  TEXT,
  entry_id     INTEGER REFERENCES competition_entries(id),
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS videos (
  id           SERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  description  TEXT,
  url          TEXT NOT NULL,
  provider     TEXT NOT NULL CHECK (provider IN ('youtube','vimeo')),
  video_key    TEXT NOT NULL,
  category     TEXT,
  access       TEXT NOT NULL DEFAULT 'free' CHECK (access IN ('free','members','premium')),
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscribers (
  id         SERIAL PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  name       TEXT,
  interest   TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_entries_comp ON competition_entries(competition_id);

-- ===== Premium articles (added later; safe to re-run on an existing database) =====

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('supplier','buyer','financier','reader','admin'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_until TIMESTAMPTZ;

ALTER TABLE posts ADD COLUMN IF NOT EXISTS access TEXT NOT NULL DEFAULT 'free';
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_access_check;
ALTER TABLE posts ADD CONSTRAINT posts_access_check CHECK (access IN ('free','members','premium'));

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS premium_requests (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  plan       TEXT NOT NULL CHECK (plan IN ('monthly','yearly')),
  amount     NUMERIC(16,2),
  currency   TEXT,
  method     TEXT,
  reference  TEXT,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','activated','declined')),
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_premium_requests_status ON premium_requests(status, created_at);
