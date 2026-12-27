/* Money, dates, numbers and text. Nothing here touches the page. */

const currencySymbols = {
  USD: '$', EUR: '€', GBP: '£', CAD: 'C$', AUD: 'A$', INR: '₹'
};

function localISODate(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function addLocalDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

// Round half a cent up. Multiplying by 100 in binary can land just under the half
// (910.985 becomes 91098.49999999999), so drop that noise before rounding.
function roundMoney(n) {
  const x = Number(n);
  if (!isFinite(x)) return 0;
  return Math.round(Number((x * 100).toPrecision(15))) / 100;
}

function clampNonNegative(value) {
  const x = parseFloat(value);
  if (!isFinite(x) || x < 0) return 0;
  return x;
}

// Line total the user sees. Prefer the stored amount so a typed 100
// does not become 99.99 after the rate is shown rounded to cents.
function lineAmount(item) {
  if (!item) return 0;
  const qty = Number(item.qty) || 0;
  if (qty === 0) return 0;
  if (item.amount != null && item.amount !== '' && isFinite(Number(item.amount))) {
    return roundMoney(item.amount);
  }
  return roundMoney(qty * (Number(item.rate) || 0));
}

// Keep a fraction-of-a-cent rate the user typed (0.125), but show a rate worked out
// from a typed amount (100 / 3) in cents.
function formatRateForInput(rate) {
  const x = Number(rate) || 0;
  const four = Math.round(x * 10000) / 10000;
  if (four !== roundMoney(x) && Math.abs(x - four) < 1e-9) return String(four);
  return roundMoney(x).toFixed(2);
}

// 55552.5 → 55,552.50. Up to four decimals for rates.
function groupDigits(num, currency, maxDecimals) {
  return Number(num).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals || 2
  });
}

function sumLineAmounts(itemList) {
  const cents = itemList.reduce((sum, item) => sum + Math.round(lineAmount(item) * 100), 0);
  return cents / 100;
}

// Tax is worked out on the subtotal, before the discount. Negative entries count as 0, and the
// discount stops at the amount owed, so the printed lines always add up to the total.
function computeTotals(itemList, taxRate, discount) {
  const subtotal = sumLineAmounts(itemList);
  const rate = clampNonNegative(taxRate);
  const taxAmount = roundMoney(subtotal * rate / 100);
  const owed = roundMoney(subtotal + taxAmount);
  const disc = Math.min(roundMoney(clampNonNegative(discount)), owed);
  return { subtotal: subtotal, taxRate: rate, taxAmount: taxAmount, discount: disc, grand: roundMoney(owed - disc) };
}

// INV-1042 → INV-1043, 001042 → 001043. No trailing digits → DRAFT-1, DRAFT-2.
function formatDocumentNumber(raw, index, pageCount) {
  const value = String(raw == null ? '' : raw).trim();
  const base = value === '' ? '1' : value;
  if (pageCount <= 1) return base;
  const match = base.match(/^(.*?)(\d+)$/);
  if (match) {
    const prefix = match[1];
    const digits = match[2];
    let next = String(BigInt(digits) + BigInt(index));
    if (next.length < digits.length) next = next.padStart(digits.length, '0');
    return prefix + next;
  }
  return base + '-' + (index + 1);
}

function text(value) {
  return value == null ? '' : String(value);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeItem(raw) {
  const item = Object.assign({}, DOC.newItem, raw);
  item.qty = clampNonNegative(item.qty == null ? 1 : item.qty);
  item.rate = clampNonNegative(item.rate);
  if (item.qty === 0) item.amount = 0;
  else if (item.amount == null || item.amount === '') item.amount = roundMoney(item.qty * item.rate);
  else item.amount = roundMoney(clampNonNegative(item.amount));
  if (DOC.itemTypes && !DOC.itemTypes.includes(item.type)) item.type = DOC.newItem.type;
  return item;
}
