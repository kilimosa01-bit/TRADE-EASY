# KilimoSA platform — Trade Easy

The working version of the KilimoSA trade platform. Suppliers, buyers and financiers each get their own account. KilimoSA staff verify members and record payments, and every party rates the others after a trade.

## What it does

| Who | What they can do |
|---|---|
| **Supplier** | List produce (commodity, grade, quantity and unit, price and currency, location, who can buy), receive offers, accept or decline, request trade finance, rate partners |
| **Buyer** | Browse the market, filtering by local, regional or export, see supplier ratings, make offers, follow each trade, confirm delivery, rate partners |
| **Financier** | See contracted deals that need funding with both parties' ratings, commit to fund, follow the funded deals, rate partners |
| **KilimoSA admin** | Verify, reject or suspend members, move trades through each stage, record payments held and released, mark funding repaid |

**Markets:** each listing says who can buy it: **within Tanzania**, **across Africa** (EAC, SADC, AfCFTA) or **worldwide export**. Prices can be in TZS, USD, KES, UGX and other regional currencies, and quantities in tonnes, kilograms or bags. Delivery terms cover farm gate, ex-warehouse, delivered to the buyer, cross-border (DAP) and export (FOB and CFR/CIF). Totals are always shown per currency and never mixed.

**Insights (blog, videos and competitions):** the public **Insights** section (`/insights`) holds articles, video lessons, monthly writing competitions and the crop calendar. You manage everything as admin under **Insights** in the side menu:
- **Articles:** write in plain text with simple formatting (`## heading`, `**bold**`, `- list`), save drafts, publish or unpublish.
- **Videos:** upload to YouTube or Vimeo (Unlisted is fine), then paste the link. Choose who can watch: everyone, signed-in members, or Premium. Premium shows as "coming soon" until paid subscriptions are added.
- **Competitions:** set the theme, cash prize, dates and who can enter (public, university students or both). The public enter through a form with no account needed. You read entries, shortlist them, pick winners, record the prize payment, turn a winning entry into an article, then set the competition to Closed to announce the winners.
- **Mailing list:** visitors join the free Insights mailing list. Download the list as a spreadsheet from **Mailing list**.

**Premium (earning from articles):** each article and video is set to **Free**, **Members only** (needs a free account) or **Premium**. Premium articles show a short preview, then ask the reader to subscribe. Winning competition entries become Premium articles by default.
- Anyone can create a free **Reader** account; readers can't use the trading pages.
- In **Premium** on the admin menu, set the monthly and yearly prices and your payment details, such as an M-Pesa Lipa Namba or bank account.
- Readers pay, then send their transaction ID. You check it against your statement and click **Payment received**. Premium switches on for one month or one year, added on top of any time they have left.
- You can also give free Premium, for example to competition winners, and switch it off.
- No money passes through the website. Payments are confirmed by hand, like trade payments. An automatic payment provider can be added later.

**The trade process:** contract signed → payment held by KilimoSA → quality inspected → shipped → delivered (the buyer confirms) → completed, payment released. Then every party rates the others.

**Payments are recorded only.** No money moves through the website. KilimoSA staff record each step with a note, such as a bank reference.

**Trust and safety:** new members can't trade until an admin verifies them. Passwords are hashed with bcrypt. Forms are protected against forged requests (CSRF), and sign-in attempts are rate-limited. Users only see trades they are part of.

---

## Go live: step by step (about 30–45 minutes)

Your public website stays on **Tailor Brands at kilimosa.com**. The platform runs on **Render** at **app.kilimosa.com**.

### 1. Put the code on GitHub
1. Create a free account at github.com.
2. Click **New repository**, name it `kilimosa`, choose **Private** and click **Create repository**.
3. Click **uploading an existing file**. Drag in **everything inside** the `kilimosa-app` folder (not the folder itself), then click **Commit changes**.

### 2. Create the app on Render
1. Create an account at render.com and sign in with GitHub.
2. Click **New → Blueprint** and choose your `kilimosa` repository. Render reads `render.yaml` and sets up the web app and the database.
3. Render asks for two values:
   - `ADMIN_EMAIL`: the email you will use as KilimoSA admin.
   - `ADMIN_PASSWORD`: a strong password, at least 12 characters.
4. Click **Apply**. When it finishes, open the `https://kilimosa-xxxx.onrender.com` link and sign in with your admin email.

### Preview first (optional but recommended)
After step 2 the platform is already online at its `onrender.com` address, so you can preview it without touching kilimosa.com. **Demo mode** is on (`SEED_DEMO=true`): the platform starts with sample members, listings and trades, and the sign-in page has one-click demo accounts (password `KilimoDemo2026`). Share the link with partners for feedback.

**When you're ready to launch:** in Render go to **Environment**, set `SEED_DEMO` to `false` and save. Then, as admin, **Suspend** the five demo accounts on the admin page.

### 3. Connect app.kilimosa.com
1. In Render, open the **kilimosa** service, then **Settings → Custom Domains → Add**. Enter `app.kilimosa.com`.
2. Render shows a target address like `kilimosa-xxxx.onrender.com`. Copy it.
3. In **Tailor Brands → Domains → kilimosa.com → Advanced Settings (DNS)**, add a **CNAME** record:
   - **Host:** `app`
   - **Value / Points to:** the Render address you copied
4. Go back to Render and click **Verify**. The change can take from a few minutes up to 24 hours. Render adds the padlock (HTTPS) automatically.
5. In the Tailor Brands website editor, point your **Sign in** and **Join** buttons to `https://app.kilimosa.com/login` and `https://app.kilimosa.com/register`.

### 4. Before real members join
- **Upgrade the database to a paid plan.** Render deletes free databases 30 days after they are created.
- **Upgrade the web service to a paid plan.** The free plan goes to sleep after 15 minutes without visitors, and the next visitor waits about a minute.
- Check the current prices on render.com/pricing.

---

## If something goes wrong
- **Database connection error on Render:** in the service's **Environment** settings, add `DATABASE_SSL` = `false` and redeploy.
- **Forgot the admin password:** change `ADMIN_EMAIL` to a new address and redeploy. A new admin account is created for that address.

## Running it on a computer (for a developer)

```bash
npm install
cp .env.example .env      # then fill in DATABASE_URL etc.
npm run dev               # http://localhost:3000
```

The database tables are created automatically on start. The first admin is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Where things are

```
src/server.js        app setup and security settings
src/schema.sql       database tables
src/routes/          pages and actions (auth, dashboard, listings, trades, admin)
views/               page templates (EJS)
public/              logo, styles, images
render.yaml          Render deployment settings
```

## Ideas for version 2
- Email or WhatsApp alerts for new offers, funding and status changes
- Document uploads (inspection reports, bills of lading, company registration)
- Live prices and export regulations on the market information page
- Payment integration with a licensed partner, such as escrow through a bank
- Swahili language option
