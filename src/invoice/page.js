/* What only the invoice does. */

const DOC = {
  noun: 'invoice',
  draftKey: 'localInvoiceDraft',
  numberField: 'invoiceNumber',
  clientField: 'billTo',
  signedClientField: 'clientName',
  dateFields: ['invoiceDate', 'sigDate'],
  fields: ['invoiceNumber', 'invoiceDate', 'dueDate', 'paymentTerms', 'companyName', 'billTo', 'notes', 'taxRate',
    'discount', 'currency', 'pocName', 'pocTitle', 'clientName', 'sigDate', 'sigFont', 'sigSize',
    'engagementRef'],
  newItem: { description: '', qty: 1, rate: 0, amount: 0 },
  itemPlaceholder: 'Description of item/service...',

  blankNumber() { return '1'; },
  start() {
    dueDateChosen = false;
    followDueDate();
  },
  changed() { recalculate(); },
  collect() { return {}; },
  fill() { dueDateChosen = field('dueDate').value !== expectedDueDate(); },

  print(data, number, address) {
    const totals = computeTotals(data.items, data.taxRate, data.discount);
    const money = value => (currencySymbols[data.currency] || '$') + groupDigits(value, data.currency);
    return `
      <div class="print-header">
        <div>
          <h1 class="print-title">INVOICE</h1>
          ${data.companyName ? `<div style="font-size:15px;font-weight:600;margin-top:4px;">${escapeHtml(data.companyName)}</div>` : ''}
        </div>
        <div class="print-meta">
          <div><strong>Invoice #</strong> <span class="print-doc-number">${escapeHtml(number)}</span></div>
          <div><strong>Date</strong> ${escapeHtml(data.invoiceDate)}</div>
          <div><strong>Due Date</strong> ${escapeHtml(data.dueDate)}</div>
          ${data.paymentTerms ? `<div><strong>Terms</strong> ${escapeHtml(data.paymentTerms)}</div>` : ''}
        </div>
      </div>

      <div class="print-parties">
        <div>
          <div class="print-label">Client / Company Name</div>
          <div class="print-value">${escapeHtml(data.billTo) || '—'}</div>
        </div>
      </div>

      ${address}
      ${printItems(data, 'Item / Description')}

      <div class="print-totals">
        <div class="print-total-row"><span>Subtotal</span><span class="print-subtotal">${money(totals.subtotal)}</span></div>
        <div class="print-total-row"><span>Tax (${totals.taxRate}%)</span><span>${money(totals.taxAmount)}</span></div>
        ${totals.discount > 0 ? `<div class="print-total-row"><span>Discount</span><span>-${money(totals.discount)}</span></div>` : ''}
        <div class="print-total-row grand"><span>Total Due</span><span class="print-grand">${money(totals.grand)}</span></div>
      </div>

      ${data.notes ? `<div class="print-notes"><div class="print-label">Notes</div>${escapeHtml(data.notes)}</div>` : ''}
      ${printSignature(data, 'Client Authorization',
        'I hereby certify that the information contained herein is true, accurate, and complete to the best of my knowledge and belief.')}`;
  }
};

// The due date follows the invoice date and "Net N" terms until someone picks a due date by hand.
let dueDateChosen = false;

// Days allowed by the payment terms, 30 when blank (the field's hint), null when it is some other wording.
function termDays(terms) {
  const value = String(terms || '').trim();
  if (value === '') return 30;
  if (/\b(receipt|immediate(ly)?)\b/i.test(value)) return 0;
  const net = value.match(/\bnet[\s-]*(\d{1,3})\b/i);
  return net ? parseInt(net[1], 10) : null;
}

function expectedDueDate() {
  const parts = document.getElementById('invoiceDate').value.split('-').map(Number);
  const days = termDays(document.getElementById('paymentTerms').value);
  if (parts.length !== 3 || !parts[0] || days === null) return '';
  return localISODate(addLocalDays(new Date(parts[0], parts[1] - 1, parts[2]), days));
}

function followDueDate() {
  const due = expectedDueDate();
  if (!dueDateChosen && due) document.getElementById('dueDate').value = due;
}

function recalculate() {
  ['taxRate', 'discount'].forEach(function(id) {
    const el = document.getElementById(id);
    if (Number(el.value) < 0) el.value = '0';
  });
  const totals = computeTotals(
    items,
    document.getElementById('taxRate').value,
    document.getElementById('discount').value
  );
  document.getElementById('subtotal').textContent = formatMoney(totals.subtotal);
  document.getElementById('taxAmount').textContent = formatMoney(totals.taxAmount);
  document.getElementById('grandTotal').textContent = formatMoney(totals.grand);
}

function formatMoney(num, currency) {
  const cur = currency || document.getElementById('currency').value;
  const sym = currencySymbols[cur] || '$';
  return sym + groupDigits(roundMoney(num), cur);
}
