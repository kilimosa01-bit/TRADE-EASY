// Small shared helpers for routes.

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function str(v, max = 200) {
  if (v === undefined || v === null) return '';
  return String(v).trim().slice(0, max);
}

function posNum(v) {
  const n = Number(String(v || '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function intId(v) {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

module.exports = { wrap, str, posNum, intId };
