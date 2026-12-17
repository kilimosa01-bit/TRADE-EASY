// Demo data for previewing the platform. Runs only when SEED_DEMO=true,
// and only once (skipped if the demo accounts already exist).
const bcrypt = require('bcryptjs');
const db = require('./db');

const DEMO_DOMAIN = '@demo.kilimosa.com';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'KilimoDemo2026';

const DEMO_ACCOUNTS = [
  { key: 'sup1', role: 'supplier', name: 'Asha Mwakyusa', company: 'Mbeya Grain Cooperative (demo)', email: 'supplier' + DEMO_DOMAIN, country: 'Tanzania', region: 'Mbeya' },
  { key: 'sup2', role: 'supplier', name: 'Juma Nnauye', company: 'Mtwara Cashew Processors (demo)', email: 'supplier2' + DEMO_DOMAIN, country: 'Tanzania', region: 'Mtwara' },
  { key: 'buy1', role: 'buyer', name: 'Neema Kimaro', company: 'Kariakoo Wholesalers (demo)', email: 'buyer' + DEMO_DOMAIN, country: 'Tanzania', region: 'Dar es Salaam' },
  { key: 'buy2', role: 'buyer', name: 'Peter Otieno', company: 'Nairobi Millers (demo)', email: 'buyer2' + DEMO_DOMAIN, country: 'Kenya', region: 'Nairobi' },
  { key: 'fin1', role: 'financier', name: 'Salma Hassan', company: 'Dar Agri Capital (demo)', email: 'financier' + DEMO_DOMAIN, country: 'Tanzania', region: 'Dar es Salaam' },
  { key: 'rdr1', role: 'reader', name: 'Baraka Mollel', company: 'Insights reader (demo)', email: 'reader' + DEMO_DOMAIN, country: 'Tanzania', region: 'Arusha' },
];

function demoEnabled() {
  return process.env.SEED_DEMO === 'true';
}

async function seedDemo() {
  if (!demoEnabled()) return;
  if (await db.one('SELECT id FROM users WHERE email = $1', [DEMO_ACCOUNTS[0].email])) return;

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  await db.tx(async (c) => {
    const id = {};
    for (const a of DEMO_ACCOUNTS) {
      const r = await c.query(
        `INSERT INTO users (role, name, company, email, phone, country, region, password_hash, status)
         VALUES ($1,$2,$3,$4,'+255 700 000 000',$5,$6,$7,'verified') RETURNING id`,
        [a.role, a.name, a.company, a.email, a.country, a.region, hash]
      );
      id[a.key] = r.rows[0].id;
    }

    const listing = async (sup, l, status = 'open') => (await c.query(
      `INSERT INTO listings (supplier_id, commodity, grade, quantity, unit, price_per_unit, currency, market_scope, location, notes, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [sup, l.commodity, l.grade, l.quantity, l.unit, l.price, l.currency, l.scope, l.location, l.notes, status]
    )).rows[0].id;

    // Open listings across all three markets.
    await listing(id.sup1, { commodity: 'Maize', grade: 'Grade 1, dry', quantity: 300, unit: 'bag', price: 95000, currency: 'TZS', scope: 'local', location: 'Mbeya', notes: '100 kg bags, moisture under 13.5%. Demo listing.' });
    const beans = await listing(id.sup1, { commodity: 'Red beans', grade: 'Sorted', quantity: 20, unit: 'MT', price: 2600000, currency: 'TZS', scope: 'regional', location: 'Mbeya', notes: 'Can deliver to Tunduma border. Demo listing.' });
    await listing(id.sup2, { commodity: 'Cashew kernels', grade: 'W320', quantity: 16, unit: 'MT', price: 6500, currency: 'USD', scope: 'international', location: 'Mtwara', notes: 'Vacuum packed, 2 x 22.68 kg per carton. Demo listing.' });
    await listing(id.sup2, { commodity: 'Sesame', grade: 'White, 99%', quantity: 50, unit: 'MT', price: 1600, currency: 'USD', scope: 'international', location: 'Lindi', notes: 'Demo listing.' });

    // Helper: offer + trade.
    const trade = async (listingId, sup, buy, t) => {
      const o = (await c.query(
        `INSERT INTO offers (listing_id, buyer_id, quantity, price_per_unit, delivery_term, destination, status)
         VALUES ($1,$2,$3,$4,$5,$6,'accepted') RETURNING id`,
        [listingId, buy, t.quantity, t.price, t.delivery, t.destination]
      )).rows[0].id;
      const r = await c.query(
        `INSERT INTO trades (listing_id, offer_id, supplier_id, buyer_id, commodity, grade, quantity, unit, price_per_unit, currency, value,
                             delivery_term, destination, status, funding_status, funding_amount, funding_term_days, funding_return_pct, financier_id, funded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [listingId, o, sup, buy, t.commodity, t.grade, t.quantity, t.unit, t.price, t.currency, t.quantity * t.price,
          t.delivery, t.destination, t.status, t.funding || 'none', t.fundAmount || null, t.fundDays || null, t.fundPct || null,
          t.financier || null, t.financier ? new Date() : null]
      );
      const tid = r.rows[0].id;
      for (const e of t.events) await c.query(`INSERT INTO trade_events (trade_id, user_id, event, note) VALUES ($1,$2,$3,$4)`, [tid, e[0], e[1], e[2] || null]);
      return tid;
    };

    // 1. Completed local trade, financed and rated by everyone.
    const oldMaize = await listing(id.sup1, { commodity: 'Maize', grade: 'Grade 1', quantity: 200, unit: 'bag', price: 92000, currency: 'TZS', scope: 'local', location: 'Mbeya', notes: 'Demo listing.' }, 'closed');
    const t1 = await trade(oldMaize, id.sup1, id.buy1, {
      commodity: 'Maize', grade: 'Grade 1', quantity: 200, unit: 'bag', price: 92000, currency: 'TZS', delivery: 'Delivered to buyer', destination: 'Kariakoo, Dar es Salaam',
      status: 'completed', funding: 'repaid', fundAmount: 10000000, fundDays: 45, fundPct: 4, financier: id.fin1,
      events: [[id.sup1, 'contracted'], [id.sup1, 'funding_requested', 'TZS 10,000,000 for 45 days at 4%'], [id.fin1, 'funded'], [null, 'payment_held', 'Demo bank ref'],
        [null, 'inspected', 'Moisture 12.9%'], [null, 'shipped', 'Truck T 123 ABC'], [id.buy1, 'delivered', 'Received in good order'], [null, 'completed', 'Payment released'], [null, 'repaid']],
    });
    const rate = (from, to, score, comment) => c.query(
      `INSERT INTO ratings (trade_id, rater_id, ratee_id, score, comment) VALUES ($1,$2,$3,$4,$5)`, [t1, from, to, score, comment]);
    await rate(id.buy1, id.sup1, 5, 'Good quality and delivered on the agreed day.');
    await rate(id.buy1, id.fin1, 5, 'Quick to fund.');
    await rate(id.sup1, id.buy1, 4, 'Paid as agreed, slightly slow to confirm delivery.');
    await rate(id.sup1, id.fin1, 5, 'Funding arrived in two days.');
    await rate(id.fin1, id.sup1, 5, 'Repaid on time.');
    await rate(id.fin1, id.buy1, 4, 'Reliable buyer.');

    // 2. Regional trade to Kenya, contracted and waiting for a financier.
    await c.query(`UPDATE listings SET status = 'closed' WHERE id = $1`, [beans]);
    await trade(beans, id.sup1, id.buy2, {
      commodity: 'Red beans', grade: 'Sorted', quantity: 20, unit: 'MT', price: 2600000, currency: 'TZS', delivery: 'Cross-border, delivered (DAP)', destination: 'Nairobi, Kenya',
      status: 'payment_held', funding: 'requested', fundAmount: 30000000, fundDays: 60, fundPct: 5,
      events: [[id.sup1, 'contracted'], [null, 'payment_held', 'Demo bank ref'], [id.sup1, 'funding_requested', 'TZS 30,000,000 for 60 days at 5%']],
    });

    // 3. An offer waiting for the cashew supplier to answer.
    const cashew = await c.query(`SELECT id FROM listings WHERE supplier_id = $1 AND commodity = 'Cashew kernels'`, [id.sup2]);
    await c.query(
      `INSERT INTO offers (listing_id, buyer_id, quantity, price_per_unit, delivery_term, destination, message)
       VALUES ($1,$2,16,6400,'FOB Dar es Salaam','Mombasa, Kenya','Can you ship in February?')`,
      [cashew.rows[0].id, id.buy2]
    );
  });
  console.log('Demo data added. Demo password: ' + DEMO_PASSWORD);
}

// Sample Insights content for the preview (articles and an open competition).
async function seedDemoInsights() {
  if (!demoEnabled()) return;
  if (await db.one(`SELECT id FROM posts LIMIT 1`)) return;
  const articles = [
    {
      slug: 'using-the-crop-calendar-to-plan-your-trades',
      title: 'Using the crop calendar to plan your trades',
      summary: 'Why harvest timing matters for prices, quality and transport, and how to plan around it.',
      category: 'Market news',
      body: `Every crop has a season, and the season shapes almost everything about a trade: how much is available, what it costs, and how easy it is to move.

## Supply rises at harvest
When a crop is being harvested, farmers and traders have the most to sell. More supply usually means more choice for buyers and more competition between sellers.

## Quality changes through the year
Freshly harvested grain and pulses need proper drying. Produce sold late in the season may have been stored for months, so ask about storage and check moisture and quality before you buy.

## Plan transport early
Roads and trucks are busiest during peak harvest. Agree delivery terms and dates early, especially for cross-border trades.

## How to use the calendar on KilimoSA
- **Buyers:** plan your purchases for the harvest window and agree contracts before it starts.
- **Suppliers:** list early so verified buyers can find you before the market fills up.
- **Financiers:** expect more funding requests just before and during harvest.

*This is a sample article for the KilimoSA preview.*`,
    },
    {
      access: 'members',
      slug: 'what-your-kilimosa-rating-means',
      title: 'What your KilimoSA rating means, and how to improve it',
      summary: 'Ratings are how trading partners decide who to trust. Here is how they work.',
      category: 'Trade basics',
      body: `After every trade on KilimoSA, the supplier, the buyer and the financier rate each other from one to five stars. Each member's average becomes their **trust score**.

## Why it matters
A new buyer has never met you. Your rating and your reviews tell them whether you deliver what you promise.

## How to earn a strong rating
1. **Describe your produce honestly.** Grade, moisture and packing should match what arrives.
2. **Deliver on the agreed date**, or tell your partner early if something changes.
3. **Communicate clearly** and answer questions quickly.
4. **Confirm deliveries promptly** if you are the buyer.

> A good rating takes many trades to build and only one bad trade to damage.

*This is a sample article for the KilimoSA preview.*`,
    },
    {
      access: 'premium',
      slug: 'trade-finance-explained',
      title: 'Trade finance explained in plain words',
      summary: 'How financing a contracted trade works, and what suppliers and financiers should check.',
      category: 'Trade finance',
      body: `Trade finance is money lent to complete a specific trade, for example to buy and transport produce that a buyer has already agreed to purchase.

## Why contracted trades are different
Because a verified buyer has already accepted the offer, the financier can see where repayment should come from: the buyer's payment when the goods are delivered.

## What a financier should check
- The **ratings and trade history** of both the supplier and the buyer
- The **delivery terms** and the timeline
- That the **amount, term and return** make sense for the trade

## Risks to understand
Trades can be delayed, quality can fall short, and prices can move. Returns are never guaranteed, so financiers should only commit money they can afford to have tied up.

*This is a sample article for the KilimoSA preview.*`,
    },
  ];
  for (const a of articles) {
    await db.query(
      `INSERT INTO posts (slug, title, summary, body, category, author_name, status, published_at, access)
       VALUES ($1,$2,$3,$4,$5,'KilimoSA','published', now(), $6) ON CONFLICT (slug) DO NOTHING`,
      [a.slug, a.title, a.summary, a.body, a.category, a.access || 'free']
    );
  }
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const month = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  await db.query(
    `INSERT INTO competitions (slug, title, theme, description, rules, prize_amount, prize_currency, audience, opens_on, closes_on, status)
     VALUES ($1,$2,$3,$4,$5,NULL,'TZS','both',$6,$7,'open') ON CONFLICT (slug) DO NOTHING`,
    [
      'sample-writing-competition',
      `${month} writing competition (sample)`,
      'How can young Tanzanians build a business in agricultural trade?',
      'Write an original essay of at least 300 words. Share practical ideas, real examples from your community, and what would help young people succeed.\n\nThis is a sample competition for the KilimoSA preview.',
      '1. One entry per person.\n2. Entries must be your own original work and at least 300 words.\n3. Entrants must be 18 or older.\n4. The judges’ decision is final.',
      first, last,
    ]
  );
  // Sample Premium settings, so the subscribe flow can be tried in the preview.
  const has = await db.one(`SELECT key FROM settings WHERE key = 'premium_monthly'`);
  if (!has) {
    await db.setSetting('premium_monthly', '10000');
    await db.setSetting('premium_yearly', '100000');
    await db.setSetting('premium_currency', 'TZS');
    await db.setSetting('premium_instructions', 'SAMPLE ONLY: this is a preview. Do not send money.\nIn the live site, your real M-Pesa Lipa Namba or bank details appear here.');
  }
  console.log('Sample Insights content added.');
}

module.exports = { seedDemo, seedDemoInsights, demoEnabled, DEMO_ACCOUNTS, DEMO_PASSWORD };
