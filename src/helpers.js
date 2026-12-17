// View helpers available in every template.

const STATUS_LABELS = {
  contracted: 'Contract signed',
  payment_held: 'Payment held by KilimoSA',
  inspected: 'Quality inspected',
  shipped: 'Shipped',
  delivered: 'Delivered',
  completed: 'Completed, payment released',
  cancelled: 'Cancelled',
};

const TRADE_STEPS = ['contracted', 'payment_held', 'inspected', 'shipped', 'delivered', 'completed'];

const FUNDING_LABELS = { none: 'Not requested', requested: 'Funding requested', funded: 'Funded', repaid: 'Repaid' };

// Currencies members can trade in: Tanzania first, then the region, then export.
const CURRENCIES = ['TZS', 'USD', 'KES', 'UGX', 'RWF', 'BIF', 'ZMW', 'MWK', 'MZN', 'CDF', 'EUR'];
const ZERO_DECIMALS = new Set(['TZS', 'UGX', 'RWF', 'BIF', 'CDF']);

const UNITS = { MT: 'tonnes (MT)', kg: 'kilograms (kg)', bag: 'bags' };
const UNIT_SHORT = { MT: 'MT', kg: 'kg', bag: 'bags' };

const SCOPES = {
  local: 'Within Tanzania',
  regional: 'Across Africa',
  international: 'Worldwide export',
};

const DELIVERY_TERMS = [
  'Farm gate / buyer collects',
  'Ex-warehouse',
  'Delivered to buyer',
  'Cross-border, delivered (DAP)',
  'FOB Dar es Salaam',
  'CFR / CIF destination port',
];

// Indicative harvest months (0 = January) for the crop calendar.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CROP_CALENDAR = [
  ['Maize', [5, 6, 7, 8]],
  ['Beans', [5, 6, 7]],
  ['Rice (paddy)', [4, 5, 6]],
  ['Cashew nuts', [0, 9, 10, 11]],
  ['Sesame', [5, 6, 7]],
  ['Pigeon peas', [7, 8, 9]],
  ['Robusta coffee', [5, 6, 7, 8]],
  ['Arabica coffee', [6, 7, 8, 9, 10, 11]],
];

const VIDEO_ACCESS = { free: 'Free for everyone', members: 'Members only (free account)', premium: 'Premium subscribers' };
const ARTICLE_ACCESS = VIDEO_ACCESS;
const PAYMENT_METHODS = ['M-Pesa', 'Tigo Pesa / Mixx by Yas', 'Airtel Money', 'HaloPesa', 'Bank transfer', 'Other'];
const AUDIENCES = { public: 'General public', university: 'University students', both: 'Public and university students' };

function money(n, currency = 'TZS') {
  if (n === null || n === undefined || n === '') return '—';
  const digits = ZERO_DECIMALS.has(currency) ? 0 : 2;
  return currency + ' ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });
}

// Totals grouped by currency, e.g. "TZS 12,000,000 · USD 50,000".
function moneyList(rows) {
  const list = (rows || []).filter((r) => Number(r.total) > 0);
  if (!list.length) return '—';
  return list.map((r) => money(r.total, r.currency)).join(' · ');
}

function qty(n, unit) {
  return num(n) + ' ' + (UNIT_SHORT[unit] || unit || '');
}

function num(n) {
  if (n === null || n === undefined || n === '') return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function date(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function stars(rating) {
  if (!rating || !rating.count) return 'No ratings yet';
  return `★ ${rating.avg.toFixed(1)} (${rating.count})`;
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

module.exports = {
  STATUS_LABELS, TRADE_STEPS, FUNDING_LABELS, CURRENCIES, UNITS, UNIT_SHORT, SCOPES, DELIVERY_TERMS,
  MONTHS, CROP_CALENDAR, VIDEO_ACCESS, ARTICLE_ACCESS, PAYMENT_METHODS, AUDIENCES,
  money, moneyList, qty, num, date, stars, cap,
};
