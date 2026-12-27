/* Saving and loading. Every field is stored under its own id. */

function collectDraft() {
  const data = {};
  DOC.fields.forEach(id => { data[id] = field(id).value; });
  data.addresses = addresses;
  data.items = items.map(normalizeItem);
  data.logo = currentLogoForSave();
  return Object.assign(data, DOC.collect());
}

// One saved draft per tool. Browsers can block storage altogether, so reading can throw too.
// Returns the draft object, null when there is none, or undefined after telling the user why not.
function readDraft() {
  let raw;
  try {
    raw = localStorage.getItem(DOC.draftKey);
  } catch (err) {
    alert('This browser is blocking storage for this page, so drafts cannot be saved or loaded here.');
    return undefined;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (err) { /* reported below */ }
  alert('Could not load draft. The saved copy is damaged. Nothing on this page was changed.');
  return undefined;
}

// Rows from a saved draft, with fresh ids so two rows can never share one.
function draftRows(list, make) {
  return (Array.isArray(list) ? list : [])
    .filter(function(row) { return row && typeof row === 'object'; })
    .map(function(row, i) {
      const out = make(row);
      out.id = i + 1;
      return out;
    });
}

// Fill one field from a draft. Anything the field cannot hold falls back to its starting value.
function fillField(id, value) {
  const el = field(id);
  if (el.type === 'number') el.value = clampNonNegative(value);
  else if (el.tagName === 'SELECT' || el.type === 'range') {
    el.value = text(value);
    if (text(value) === '' || el.value !== text(value)) resetControl(id);
  } else el.value = text(value);
}

function fillForm(data) {
  DOC.fields.forEach(id => fillField(id, data[id]));
  if (!field(DOC.numberField).value) field(DOC.numberField).value = DOC.blankNumber();
  updateSignaturePreview();

  addresses = draftRows(data.addresses, a => ({ label: text(a.label), address: text(a.address) })).slice(0, MAX_ADDRESSES);
  nextAddressId = addresses.length + 1;
  items = draftRows(data.items, normalizeItem);
  if (!items.length) items = [normalizeItem({ id: 1 })];
  nextItemId = items.length + 1;

  if (text(data.logo).indexOf('data:image/') === 0) applyLogoSrc(data.logo);
  else removeLogo();

  DOC.fill(data);
  renderAddresses();
  renderItems();
  DOC.changed();
  updateAddressCount();
  markClean();
}

// What the form looked like when it was last opened, saved, loaded or reset.
let cleanState = '';
function markClean() { cleanState = JSON.stringify(collectDraft()); }
function hasUnsavedWork() { return JSON.stringify(collectDraft()) !== cleanState; }

function saveDraft() {
  const data = collectDraft();
  let previous = null;
  try { previous = JSON.parse(localStorage.getItem(DOC.draftKey)); } catch (err) { /* nothing usable to protect */ }
  const before = previous && text(previous[DOC.numberField]);
  const now = data[DOC.numberField];
  if (before && before !== now &&
      !confirm('The saved draft is ' + DOC.noun + ' ' + before + '. Only one draft is kept. Replace it with ' + (now || 'this one') + '?')) return;

  const write = function() {
    const payload = JSON.stringify(data);
    try {
      localStorage.setItem(DOC.draftKey, payload);
    } catch (err) {
      if (err && err.name === 'SecurityError') {
        alert('This browser is blocking storage for this page, so drafts cannot be saved or loaded here.');
      } else {
        alert('Could not save this draft. Browser storage is full, usually because the logo is too large. Remove the logo or choose a smaller image, then try again.');
      }
      return;
    }
    cleanState = payload;
    alert('Draft saved locally in your browser.');
  };
  if (data.logo && data.logo.length > MAX_LOGO_CHARS) {
    prepareLogoDataUrl(data.logo).then(function(smaller) {
      applyLogoSrc(smaller);
      data.logo = currentLogoForSave();
      write();
    }).catch(write);
    return;
  }
  write();
}

function loadDraft() {
  const data = readDraft();
  if (data === undefined) return;
  if (data === null) {
    alert('No saved draft found.');
    return;
  }
  if (hasUnsavedWork() && !confirm('Load the saved draft? What is on the page now has not been saved and will be replaced.')) return;
  fillForm(data);
  alert('Draft loaded.');
}

// Draft files. Each says which tool made it, so an invoice is never read into a work order.
const FILE_FORMAT = 'ethical-docs-draft';
const FILE_VERSION = 1;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function exportDraft() {
  const data = collectDraft();
  const file = { format: FILE_FORMAT, version: FILE_VERSION, document: DOC.noun, draft: data };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const number = data[DOC.numberField].replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  link.download = DOC.noun.replace(' ', '-') + '-' + (number || 'draft') + '.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Returns the draft inside a file, or throws an error with a message for the user.
function readDraftFile(raw) {
  let file = null;
  try { file = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (err) { /* reported below */ }
  if (!file || file.format !== FILE_FORMAT || !file.draft || typeof file.draft !== 'object' || Array.isArray(file.draft)) {
    throw new Error('This is not a draft exported from Ethical Docs, or it is damaged.');
  }
  if (file.version !== FILE_VERSION) throw new Error('This draft was made by a different version of Ethical Docs. Download the latest version and try again.');
  if (file.document !== DOC.noun) throw new Error('This draft is for a different document (' + text(file.document) + '). This page only opens ' + DOC.noun + ' drafts.');
  return file.draft;
}

function importDraft(e) {
  const input = e.target;
  const picked = input.files && input.files[0];
  if (!picked) return;
  const refuse = why => alert(why + ' Nothing on this page was changed.');
  const reader = new FileReader();
  reader.onerror = () => refuse('The file could not be read.');
  reader.onload = () => {
    let data;
    try {
      data = readDraftFile(String(reader.result));
    } catch (err) {
      refuse(err.message);
      return;
    }
    if (hasUnsavedWork() && !confirm('Import this draft? What is on the page now has not been saved and will be replaced.')) return;
    fillForm(data);
    alert('Draft imported. Use Save Draft to keep it in this browser too.');
  };
  if (picked.size > MAX_FILE_BYTES) refuse('The file is too large to be a draft.');
  else reader.readAsText(picked);
  input.value = ''; // so the same file can be picked again
}
