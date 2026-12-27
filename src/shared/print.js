/* The printed document: one per service address. */

// Option values contain double quotes. Those break a double-quoted style attribute,
// so the print rule falls back to the stylesheet font. Single quotes are valid CSS.
function signatureStyleAttr(font, size) {
  const family = String(font || 'cursive').replace(/"/g, "'");
  return 'font-family:' + family + ';font-size:' + size + ';font-weight:700;';
}

function applyPrintSignature(root, font, size) {
  if (!root) return;
  const el = root.querySelector('.print-sig-name');
  if (!el) return;
  el.style.fontFamily = font || 'cursive';
  el.style.fontSize = size;
  el.style.fontWeight = '700';
}

// Print a copy of the pages in a hidden iframe so the print view is not
// wiped on a timer. Browsers that do not block inside print() (Safari,
// especially iOS) were able to capture a blank page after 2 seconds.
function printHtmlDocument(bodyHtml) {
  const stale = document.querySelectorAll('iframe[data-print-frame]');
  for (let i = 0; i < stale.length; i++) stale[i].remove();

  const iframe = document.createElement('iframe');
  iframe.setAttribute('data-print-frame', '');
  iframe.setAttribute('title', 'Print document');
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1100px;border:0;';
  document.body.appendChild(iframe);

  const frameWin = iframe.contentWindow;
  const frameDoc = frameWin.document;
  let css = '';
  const styleNodes = document.querySelectorAll('style');
  for (let s = 0; s < styleNodes.length; s++) css += styleNodes[s].textContent;
  frameDoc.open();
  frameDoc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title> </title><style>' + css + '</style></head><body>' + bodyHtml + '</body></html>');
  frameDoc.close();

  const srcSigs = document.querySelectorAll('#printContainer .print-sig-name');
  const dstSigs = frameDoc.querySelectorAll('.print-sig-name');
  for (let i = 0; i < dstSigs.length && i < srcSigs.length; i++) {
    dstSigs[i].style.fontFamily = srcSigs[i].style.fontFamily;
    dstSigs[i].style.fontSize = srcSigs[i].style.fontSize;
    dstSigs[i].style.fontWeight = '700';
  }

  let done = false;
  const originalTitle = document.title;
  document.title = ' ';
  let titleTimer = 0;
  function finish() {
    if (done) return;
    done = true;
    frameWin.removeEventListener('afterprint', finish);
    window.removeEventListener('afterprint', finish);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('blur', onBlur);
    if (titleTimer) clearTimeout(titleTimer);
    document.title = originalTitle;
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    const container = document.getElementById('printContainer');
    if (container) container.innerHTML = '';
  }
  function onFocus() {
    setTimeout(finish, 1000);
  }
  function onBlur() {
    window.removeEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
  }
  frameWin.addEventListener('afterprint', finish);
  window.addEventListener('afterprint', finish);
  window.addEventListener('blur', onBlur);
  // Restore the tab title eventually, but never tear down the print document on a clock.
  titleTimer = setTimeout(function() {
    if (document.title === ' ') document.title = originalTitle;
  }, 60000);

  const parentPrint = window.print;
  if (parentPrint && String(parentPrint).indexOf('[native code]') === -1) {
    parentPrint.call(frameWin);
  } else {
    frameWin.print();
  }
}

function printAddress(addr) {
  if (!addr.label && !addr.address) return '';
  return `
    <div class="print-address-box">
      <div class="print-label">Service Address / Location</div>
      <div class="print-value"><strong>${escapeHtml(addr.label)}</strong>${addr.label && addr.address ? '<br>' : ''}${escapeHtml(addr.address)}</div>
    </div>`;
}

function printItems(data, heading) {
  const sym = currencySymbols[data.currency] || '$';
  const rows = data.items.map(item => {
    const type = DOC.itemTypes ? ` <span style="color:#64748b;font-size:11px;">(${escapeHtml(item.type)})</span>` : '';
    return `
      <tr>
        <td>${(escapeHtml(item.description) + type) || '&nbsp;'}</td>
        <td class="print-qty">${item.qty}</td>
        <td class="print-rate">${sym}${groupDigits(formatRateForInput(item.rate), data.currency, 4)}</td>
        <td class="print-amount">${sym}${groupDigits(lineAmount(item), data.currency)}</td>
      </tr>`;
  }).join('');
  return `
    <table class="print-table">
      <thead><tr><th>${heading}</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function printSignature(data, heading, certification) {
  return `
    <div class="print-sig-section">
      <div class="print-label" style="margin-bottom:10px;">${heading}</div>
      <div class="print-sig-fields">
        <div><div class="print-label">POC Name</div><div>${escapeHtml(data.pocName) || ' '}</div></div>
        <div><div class="print-label">Title</div><div>${escapeHtml(data.pocTitle) || ' '}</div></div>
        <div style="grid-column:1/-1;"><div class="print-label">Client Name</div><div>${escapeHtml(data[DOC.signedClientField]) || ' '}</div></div>
      </div>
      <div class="print-signature-lines">
        <div class="print-sig-line" data-label="Signature"><span class="print-sig-name" style="${signatureStyleAttr(data.sigFont, data.sigSize + 'px')}">${escapeHtml(data.pocName)}</span></div>
        <div class="print-sig-line" data-label="Date"><span style="font-size:14px;">${escapeHtml(data.sigDate)}</span></div>
      </div>
      <p class="print-cert">${certification}</p>
    </div>`;
}

function downloadPDF() {
  const container = field('printContainer');
  container.innerHTML = '';
  const data = collectDraft();
  const logo = data.logo ? `<img class="print-logo" src="${escapeHtml(data.logo)}" alt="Logo" />` : '';

  // One document per address that has any text, or a single one without an address.
  let places = data.addresses.filter(a => a.label.trim() || a.address.trim());
  if (!places.length) places = [{ label: '', address: '' }];

  places.forEach((addr, idx) => {
    const page = document.createElement('div');
    page.className = 'doc-page';
    page.innerHTML = logo + DOC.print(data, formatDocumentNumber(data[DOC.numberField], idx, places.length), printAddress(addr));
    applyPrintSignature(page, data.sigFont, data.sigSize + 'px');
    container.appendChild(page);
  });

  printHtmlDocument(container.innerHTML);
}
