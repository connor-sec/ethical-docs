/* The form on screen: line items, service addresses, logo, signature. */

let addresses = [];
let items = [];
let nextAddressId = 1;
let nextItemId = 1;
const MAX_ADDRESSES = 10;

// Data-URL logo only. Reading img.src after a cleared attribute can be the page URL.
let logoDataUrl = '';
const MAX_LOGO_CHARS = 900000;

function field(id) {
  return document.getElementById(id);
}

function resetControl(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.tagName === 'SELECT') {
    let index = 0;
    for (let i = 0; i < el.options.length; i++) {
      if (el.options[i].defaultSelected) {
        index = i;
        break;
      }
    }
    el.selectedIndex = index;
    return;
  }
  if ('defaultValue' in el) el.value = el.defaultValue;
}

function prepareLogoDataUrl(dataUrl) {
  return new Promise(function(resolve, reject) {
    if (!dataUrl || String(dataUrl).indexOf('data:image/') !== 0) {
      resolve('');
      return;
    }
    const img = new Image();
    img.onload = function() {
      // Small enough already. Decoding it first is what catches files that are not pictures.
      if (dataUrl.length <= MAX_LOGO_CHARS) {
        resolve(dataUrl);
        return;
      }
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(dataUrl);
          return;
        }
        const maxDim = 1000;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        const draw = function(width, height, quality) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        let quality = 0.85;
        let out = draw(w, h, quality);
        while (out.length > MAX_LOGO_CHARS && quality > 0.45) {
          quality = Math.round((quality - 0.1) * 100) / 100;
          out = draw(w, h, quality);
        }
        let guard = 0;
        while (out.length > MAX_LOGO_CHARS && w > 180 && guard < 6) {
          guard += 1;
          const prevW = w;
          w = Math.max(180, Math.round(w * 0.7));
          h = Math.max(1, Math.round(h * (w / prevW)));
          out = draw(w, h, Math.max(quality, 0.5));
        }
        resolve(out);
      } catch (err) {
        resolve(dataUrl);
      }
    };
    img.onerror = function() {
      reject(new Error('unreadable image'));
    };
    img.src = dataUrl;
  });
}

function applyLogoSrc(dataUrl) {
  logoDataUrl = (dataUrl && String(dataUrl).indexOf('data:image/') === 0) ? String(dataUrl) : '';
  const img = document.getElementById('logoImg');
  if (!img) return;
  if (logoDataUrl) {
    img.src = logoDataUrl;
    img.classList.remove('hidden');
    document.getElementById('logoPlaceholder').classList.add('hidden');
    document.getElementById('logoUpload').classList.add('has-logo');
  } else {
    img.removeAttribute('src');
    img.classList.add('hidden');
    document.getElementById('logoPlaceholder').classList.remove('hidden');
    document.getElementById('logoUpload').classList.remove('has-logo');
  }
}

function currentLogoForSave() {
  return logoDataUrl || '';
}

function handleLogo(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (file.type && file.type.indexOf('image/') !== 0) {
    alert('Please choose an image file.');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(ev) {
    prepareLogoDataUrl(ev.target.result).then(function(dataUrl) {
      applyLogoSrc(dataUrl);
    }).catch(function() {
      e.target.value = '';
      alert('This browser could not open that image. Please use a PNG or JPG file.');
    });
  };
  reader.onerror = function() {
    e.target.value = '';
    alert('This browser could not open that image. Please use a PNG or JPG file.');
  };
  reader.readAsDataURL(file);
}

function removeLogo() {
  applyLogoSrc('');
  const input = document.getElementById('logoInput');
  if (input) input.value = '';
}

// Keep the client name at the top and the one in the signature block the same.
function syncClientName(el) {
  const top = field(DOC.clientField);
  const signed = field(DOC.signedClientField);
  if (el === top) signed.value = top.value;
  else top.value = signed.value;
}

// Live cursive signature preview + style
function updateSignaturePreview() {
  const name = document.getElementById('pocName').value.trim();
  document.getElementById('sigPreview').textContent = name;
  applySignatureStyle();
}

function applySignatureStyle() {
  const font = document.getElementById('sigFont').value;
  const size = document.getElementById('sigSize').value + 'px';
  const el = document.getElementById('sigPreview');
  el.style.fontFamily = font;
  el.style.fontSize = size;
  document.getElementById('sigSizeLabel').textContent = size;
}

function addAddress() {
  if (addresses.length >= MAX_ADDRESSES) {
    alert('Maximum of 10 addresses reached.');
    return;
  }
  const id = nextAddressId++;
  addresses.push({
    id: id,
    label: '',
    address: ''
  });
  renderAddresses();
  updateAddressCount();
}

function removeAddress(id) {
  addresses = addresses.filter(function(a) { return a.id !== id; });
  renderAddresses();
  updateAddressCount();
}

function updateAddress(id, field, value) {
  for (var i = 0; i < addresses.length; i++) {
    if (addresses[i].id === id) {
      addresses[i][field] = value;
      break;
    }
  }
}

function renderAddresses() {
  var list = document.getElementById('addressesList');
  if (!list) return;

  if (addresses.length === 0) {
    list.innerHTML = '<div class="addresses-empty">No service addresses yet. Click “+ Add Address” to add up to 10 locations.</div>';
    return;
  }

  var html = '';
  for (var i = 0; i < addresses.length; i++) {
    var addr = addresses[i];
    html += '<div class="address-item">' +
      '<input type="text" value="' + escapeHtml(addr.label) + '" aria-label="Address label" placeholder="Label (e.g. DC, HQ)" ' +
      'oninput="updateAddress(' + addr.id + ', \'label\', this.value)" />' +
      '<textarea aria-label="Address" placeholder="Street, City, State ZIP" ' +
      'oninput="updateAddress(' + addr.id + ', \'address\', this.value)">' + escapeHtml(addr.address) + '</textarea>' +
      '<button type="button" class="remove-btn" title="Remove" aria-label="Remove" onclick="removeAddress(' + addr.id + ')">×</button>' +
      '</div>';
  }
  list.innerHTML = html;
}

function updateAddressCount() {
  var countEl = document.getElementById('addressCount');
  var btn = document.getElementById('addAddressBtn');
  if (countEl) countEl.textContent = addresses.length + ' / ' + MAX_ADDRESSES;
  if (btn) btn.disabled = addresses.length >= MAX_ADDRESSES;
}

function addItem() {
  items.push(Object.assign({}, DOC.newItem, { id: nextItemId++ }));
  renderItems();
  DOC.changed();
}

function removeItem(id) {
  if (items.length <= 1) return;
  items = items.filter(i => i.id !== id);
  renderItems();
  DOC.changed();
}

function updateItem(id, field, value) {
  const item = items.find(i => i.id === id);
  if (!item) return;

  const row = document.querySelector('tr[data-item-id="' + id + '"]');
  const rateInput = row ? row.querySelector('.rate-input') : null;
  const amountInput = row ? row.querySelector('.amount-input') : null;
  const qtyInput = row ? row.querySelector('.qty-input') : null;

  if (field === 'amount') {
    // Keep the typed amount. Store an exact rate so qty × rate rounds back to it.
    if (item.qty > 0) {
      const amount = roundMoney(clampNonNegative(value));
      item.amount = amount;
      item.rate = amount / item.qty;
      if (rateInput) rateInput.value = formatRateForInput(item.rate);
      if (amountInput && (Number(value) < 0 || (value !== '' && roundMoney(value) !== amount))) {
        amountInput.value = amount.toFixed(2);
      }
    } else {
      item.amount = 0;
      if (amountInput) amountInput.value = '0.00';
    }
  } else if (field === 'qty' || field === 'rate') {
    const clamped = clampNonNegative(value);
    item[field] = clamped;
    const edited = field === 'qty' ? qtyInput : rateInput;
    if (edited && Number(value) < 0) edited.value = String(clamped);
    item.amount = roundMoney(item.qty * item.rate);
    if (amountInput) amountInput.value = item.amount.toFixed(2);
  } else {
    item[field] = value;
  }
  DOC.changed();
}

function renderItems() {
  const tbody = field('itemsBody');
  tbody.innerHTML = '';

  items.forEach(item => {
    if (item.amount == null) item.amount = roundMoney((Number(item.qty) || 0) * (Number(item.rate) || 0));
    const amount = lineAmount(item).toFixed(2);
    const types = (DOC.itemTypes || []).map(type =>
      `<option value="${type}"${item.type === type ? ' selected' : ''}>${type}</option>`).join('');
    const tr = document.createElement('tr');
    tr.setAttribute('data-item-id', item.id);
    tr.innerHTML = `
      <td><input type="text" aria-label="Description" value="${escapeHtml(item.description)}" placeholder="${DOC.itemPlaceholder}"
                 oninput="updateItem(${item.id}, 'description', this.value)" /></td>
      <td data-label="Qty"><input aria-label="Quantity" class="qty-input" type="number" min="0" step="0.01" value="${item.qty}"
                 oninput="updateItem(${item.id}, 'qty', this.value)" /></td>
      <td data-label="Rate"><input aria-label="Rate" class="rate-input" type="number" min="0" step="0.01" value="${formatRateForInput(item.rate)}"
                 oninput="updateItem(${item.id}, 'rate', this.value)" /></td>
      <td class="amount-cell" data-label="Amount"><input aria-label="Amount" class="amount-input" type="number" min="0" step="0.01" value="${amount}"
                 oninput="updateItem(${item.id}, 'amount', this.value)" style="text-align:right;width:100%;" /></td>
      ${types ? `<td data-label="Type"><select aria-label="Type" onchange="updateItem(${item.id}, 'type', this.value)">${types}</select></td>` : ''}
      <td><button type="button" class="remove-btn" onclick="removeItem(${item.id})" title="Remove" aria-label="Remove">×</button></td>
    `;
    tbody.appendChild(tr);
  });
}

function randomDocumentNumber() {
  return Math.floor(Math.random() * (20000 - 10000 + 1)) + 10000;
}

// Number and dates of a new document.
function setStartValues() {
  const today = localISODate(new Date());
  field(DOC.numberField).value = randomDocumentNumber();
  DOC.dateFields.forEach(id => { field(id).value = today; });
  DOC.start();
}

function resetDocument() {
  if (!confirm('Clear the entire ' + DOC.noun + ' and start over?')) return;
  addresses = [];
  items = [];
  nextAddressId = 1;
  nextItemId = 1;
  DOC.fields.forEach(resetControl);
  setStartValues();
  updateSignaturePreview();
  removeLogo();
  addItem();
  renderAddresses();
  updateAddressCount();
  markClean();
}

document.addEventListener('DOMContentLoaded', () => {
  setStartValues();
  field('addAddressBtn').addEventListener('click', addAddress);
  addItem();
  updateAddressCount();
  updateSignaturePreview();
  markClean();
});
