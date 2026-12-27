/* What only the work order does. */

let checklist = [];
let nextCheckId = 1;

const DOC = {
  noun: 'work order',
  draftKey: 'ethicalWorkOrderDraft',
  numberField: 'woNumber',
  clientField: 'clientName',
  signedClientField: 'authClientName',
  dateFields: ['woDate', 'scheduledDate', 'sigDate'],
  fields: ['woNumber', 'woDate', 'scheduledDate', 'priority', 'status', 'companyName', 'clientName', 'requestedBy',
    'assignedTo', 'jobType', 'notes', 'workPerformed', 'pocName', 'pocTitle', 'authClientName', 'sigDate', 'sigFont',
    'sigSize', 'currency', 'engagementRef'],
  newItem: { description: '', qty: 1, rate: 0, amount: 0, type: 'Labor' },
  itemTypes: ['Labor', 'Material', 'Other'],
  itemPlaceholder: 'Description...',

  blankNumber() { return randomDocumentNumber(); },
  start() {
    checklist = [];
    nextCheckId = 1;
    renderChecklist();
  },
  changed() {},
  collect() { return { checklist: checklist }; },
  fill(data) {
    checklist = draftRows(data.checklist, c => ({ text: text(c.text), done: !!c.done }));
    nextCheckId = checklist.length + 1;
    renderChecklist();
  },

  print(data, number, address) {
    const tasks = data.checklist.filter(c => c.text.trim());
    const block = (label, value) => value
      ? `<div style="margin-bottom:12px;"><div class="print-label">${label}</div><div class="print-value">${escapeHtml(value)}</div></div>` : '';
    return `
      <div class="print-header">
        <div>
          <h1 class="print-title">WORK ORDER</h1>
          ${data.companyName ? `<div style="font-size:15px;font-weight:600;margin-top:4px;">${escapeHtml(data.companyName)}</div>` : ''}
        </div>
        <div class="print-meta">
          <div><strong>WO #</strong> <span class="print-doc-number">${escapeHtml(number)}</span></div>
          <div><strong>Date</strong> ${escapeHtml(data.woDate)}</div>
          <div><strong>Scheduled</strong> ${escapeHtml(data.scheduledDate)}</div>
          <div><strong>Priority</strong> ${escapeHtml(data.priority)}</div>
          <div><strong>Status</strong> ${escapeHtml(data.status)}</div>
          ${data.jobType ? `<div><strong>Job Type</strong> ${escapeHtml(data.jobType)}</div>` : ''}
        </div>
      </div>

      ${block('Client / Company Name', data.clientName || '—')}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">
        <div><div class="print-label">Requested By</div><div class="print-value">${escapeHtml(data.requestedBy) || '—'}</div></div>
        <div><div class="print-label">Assigned To</div><div class="print-value">${escapeHtml(data.assignedTo) || '—'}</div></div>
      </div>

      ${address}
      ${printItems(data, 'Description')}

      ${tasks.length ? `<div style="margin-bottom:16px;"><div class="print-label">Checklist</div>${tasks.map(c =>
        `<div class="print-check-item"><span class="print-check-box">${c.done ? '✓' : ''}</span> ${escapeHtml(c.text)}</div>`).join('')}</div>` : ''}
      ${block('Notes', data.notes)}
      ${block('Work Performed', data.workPerformed)}
      ${printSignature(data, 'Customer Acceptance',
        'I hereby acknowledge that the work described above has been completed to my satisfaction.')}`;
  }
};

// One-way: Requested By fills POC Name and the signature preview.
// Editing POC Name does not write back into Requested By.
function syncRequestedBy() {
  var requested = document.getElementById('requestedBy');
  var poc = document.getElementById('pocName');
  if (!requested || !poc) return;
  poc.value = requested.value;
  updateSignaturePreview();
}

function addCheckItem() {
  checklist.push({ id: nextCheckId++, text: '', done: false });
  renderChecklist();
}

function removeCheckItem(id) {
  checklist = checklist.filter(function(c) { return c.id !== id; });
  renderChecklist();
}

function updateCheck(id, field, value) {
  for (var i = 0; i < checklist.length; i++) {
    if (checklist[i].id === id) {
      if (field === 'done') checklist[i].done = !!value;
      else checklist[i][field] = value;
      break;
    }
  }
  if (field === 'done') renderChecklist();
}

function renderChecklist() {
  var list = document.getElementById('checklistList');
  if (!list) return;
  if (checklist.length === 0) {
    list.innerHTML = '<div class="addresses-empty">No tasks yet. Add checklist items for the job site.</div>';
    return;
  }
  var html = '';
  for (var i = 0; i < checklist.length; i++) {
    var c = checklist[i];
    html += '<div class="check-item' + (c.done ? ' done' : '') + '">' +
      '<input type="checkbox" aria-label="Task done" ' + (c.done ? 'checked' : '') + ' onchange="updateCheck(' + c.id + ', \'done\', this.checked)" />' +
      '<input type="text" aria-label="Task" value="' + escapeHtml(c.text) + '" placeholder="Task description..." oninput="updateCheck(' + c.id + ', \'text\', this.value)" />' +
      '<button type="button" class="remove-btn" onclick="removeCheckItem(' + c.id + ')" title="Remove" aria-label="Remove">×</button>' +
      '</div>';
  }
  list.innerHTML = html;
}
