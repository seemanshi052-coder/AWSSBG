/**
 * AWS Student Builder Groups — Dronacharya College of Engineering
 * Bulk Mailer, Code Distribution & Certificate Dispatcher Client
 */

// ═══════════════════════════════════════════════════════════════
// AUTHENTICATION & ACCESS GATE
// ═══════════════════════════════════════════════════════════════

const loginScreen = document.getElementById('loginScreen');
const loginForm = document.getElementById('loginForm');
const loginPasswordInput = document.getElementById('loginPassword');
const btnTogglePassword = document.getElementById('btnTogglePassword');
const loginError = document.getElementById('loginError');
const appContainer = document.getElementById('appContainer');
const btnLogout = document.getElementById('btnLogout');
const btnLogin = document.getElementById('btnLogin');

async function authFetch(url, options = {}) {
  options.credentials = 'same-origin';
  const res = await fetch(url, options);
  if (res.status === 401) {
    lockPortal('Session expired. Please re-enter your password.');
    throw new Error('Unauthorized');
  }
  return res;
}

function unlockPortal() {
  loginScreen?.classList.add('hidden');
  appContainer?.classList.remove('hidden');
  if (loginError) loginError.classList.add('hidden');
  if (loginPasswordInput) loginPasswordInput.value = '';
  // Initialize dynamic data once logged in
  loadTemplates();
  loadCodePools();
  updateQuotaMeter();
}

async function lockPortal(errorMsg = '') {
  try {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {}
  appContainer?.classList.add('hidden');
  loginScreen?.classList.remove('hidden');
  if (errorMsg && loginError) {
    loginError.textContent = errorMsg;
    loginError.classList.remove('hidden');
  }
  loginPasswordInput?.focus();
}

btnTogglePassword?.addEventListener('click', () => {
  if (loginPasswordInput.type === 'password') {
    loginPasswordInput.type = 'text';
  } else {
    loginPasswordInput.type = 'password';
  }
});

loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = loginPasswordInput?.value?.trim();
  if (!password) return;

  btnLogin.disabled = true;
  btnLogin.innerHTML = '<span class="spinner"></span> Verifying...';
  loginError.classList.add('hidden');

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password }),
    });

    const data = await res.json();
    if (res.ok && data.success) {
      unlockPortal();
    } else {
      loginError.textContent = `❌ ${data.error || 'Incorrect password.'}`;
      loginError.classList.remove('hidden');
    }
  } catch (err) {
    loginError.textContent = `❌ Connection error: ${err.message}`;
    loginError.classList.remove('hidden');
  } finally {
    btnLogin.disabled = false;
    btnLogin.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      Unlock Portal
    `;
  }
});

btnLogout?.addEventListener('click', () => {
  lockPortal();
});

async function initAuth() {
  try {
    const res = await fetch('/api/auth-check', { credentials: 'same-origin' });
    if (res.ok) {
      unlockPortal();
    } else {
      lockPortal();
    }
  } catch {
    lockPortal();
  }
}

initAuth();

// ═══════════════════════════════════════════════════════════════
// THEME & VARIANT MANAGEMENT
// ═══════════════════════════════════════════════════════════════

let currentVariant = 'purple';

function setVariant(variant) {
  currentVariant = variant;
  document.body.dataset.theme = variant;

  document.getElementById('btnThemePurple')?.classList.toggle('active', variant === 'purple');
  document.getElementById('btnThemeGreen')?.classList.toggle('active', variant === 'green');
  document.getElementById('optPurple')?.classList.toggle('selected', variant === 'purple');
  document.getElementById('optGreen')?.classList.toggle('selected', variant === 'green');
}

document.getElementById('btnThemePurple')?.addEventListener('click', () => setVariant('purple'));
document.getElementById('btnThemeGreen')?.addEventListener('click', () => setVariant('green'));
document.getElementById('optPurple')?.addEventListener('click', () => setVariant('purple'));
document.getElementById('optGreen')?.addEventListener('click', () => setVariant('green'));

function getUniversity() {
  const val = document.getElementById('globalUniversity')?.value.trim();
  return val || 'Dronacharya College of Engineering';
}

// ═══════════════════════════════════════════════════════════════
// PRIMARY NAVIGATION (4 SECTIONS)
// ═══════════════════════════════════════════════════════════════

const tabButtons = document.querySelectorAll('.tab-btn');
const tabPanels = document.querySelectorAll('.tab-content');

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    tabButtons.forEach((b) => b.classList.remove('active'));
    tabPanels.forEach((p) => p.classList.remove('active'));

    btn.classList.add('active');
    const panelId = `panel${target.charAt(0).toUpperCase() + target.slice(1)}`;
    document.getElementById(panelId)?.classList.add('active');

    if (target === 'logs') {
      loadLog();
      updateQuotaMeter();
    } else if (target === 'codepools') {
      loadCodePools();
    } else if (target === 'campaigns') {
      loadTemplates();
      populateCodePoolDropdown();
    }
  });
});

// Sub-tabs under Certificates
const subTabBtns = document.querySelectorAll('.sub-tab-btn');
const subPanels = document.querySelectorAll('.sub-content');

subTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const sub = btn.dataset.sub;
    subTabBtns.forEach((b) => b.classList.remove('active'));
    subPanels.forEach((p) => p.classList.remove('active'));

    btn.classList.add('active');
    const targetId = `subPanel${sub.charAt(0).toUpperCase() + sub.slice(1)}`;
    document.getElementById(targetId)?.classList.add('active');
  });
});

// ═══════════════════════════════════════════════════════════════
// MODAL HANDLER (PREVIEWS)
// ═══════════════════════════════════════════════════════════════

const previewModal = document.getElementById('previewModal');
const modalTitle = document.getElementById('modalTitle');
const modalFrame = document.getElementById('modalFrame');
const modalClose = document.getElementById('modalClose');

function openModal(title, url, inlineHtml = null) {
  modalTitle.textContent = title;
  previewModal.classList.remove('hidden');

  if (inlineHtml) {
    modalFrame.src = 'about:blank';
    setTimeout(() => {
      const doc = modalFrame.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(inlineHtml);
        doc.close();
      }
    }, 50);
  } else if (url) {
    modalFrame.src = url;
  }
}

function closeModal() {
  previewModal.classList.add('hidden');
  modalFrame.src = 'about:blank';
}

modalClose?.addEventListener('click', closeModal);
previewModal?.addEventListener('click', (e) => {
  if (e.target === previewModal) closeModal();
});

// Global template preview button
document.getElementById('btnGlobalPreviewCert')?.addEventListener('click', () => {
  const university = encodeURIComponent(getUniversity());
  const url = `/api/preview-pdf?name=${encodeURIComponent('Sample Attendee')}&university=${university}&variant=${currentVariant}&t=${Date.now()}`;
  openModal(`Official Certificate Preview (${currentVariant.toUpperCase()} Variant)`, url);
});

// ═══════════════════════════════════════════════════════════════
// SECTION 1: CERTIFICATES (SINGLE & BULK)
// ═══════════════════════════════════════════════════════════════

const DEFAULT_CERT_MESSAGE = 
`Thank you for attending our meetup and being an active part of the {group} community!

We are thrilled to present you with your official Meetup Attendee Certificate. You will find it attached to this email as a high-resolution PDF — feel free to showcase it on LinkedIn or add it to your builder portfolio!

Keep building, keep innovating, and we can't wait to see you at our upcoming sessions! 🚀`;

const emailMessageArea = document.getElementById('emailMessage');
if (emailMessageArea) emailMessageArea.value = DEFAULT_CERT_MESSAGE;

// Dynamic chips for certificate message
document.querySelectorAll('.tag-chip:not(.camp-tag)').forEach((chip) => {
  chip.addEventListener('click', () => {
    const tag = chip.dataset.tag;
    if (!emailMessageArea) return;
    const start = emailMessageArea.selectionStart;
    const end = emailMessageArea.selectionEnd;
    const text = emailMessageArea.value;
    emailMessageArea.value = text.substring(0, start) + tag + text.substring(end);
    emailMessageArea.focus();
  });
});

document.getElementById('btnResetMessage')?.addEventListener('click', () => {
  if (emailMessageArea) emailMessageArea.value = DEFAULT_CERT_MESSAGE;
});

document.getElementById('btnPreviewEmail')?.addEventListener('click', async () => {
  const university = getUniversity();
  const message = emailMessageArea?.value || DEFAULT_CERT_MESSAGE;
  const name = document.getElementById('singleName')?.value.trim() || 'Attendee Name';

  try {
    const res = await authFetch('/api/preview-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, university, message, variant: currentVariant }),
    });
    const html = await res.text();
    openModal('Rendered Email Preview', '', html);
  } catch (err) {
    if (err.message !== 'Unauthorized') alert('Error: ' + err.message);
  }
});

// Single Send
const singleForm = document.getElementById('singleForm');
const singleResult = document.getElementById('singleResult');
const btnSend = document.getElementById('btnSend');
const btnPreviewSingle = document.getElementById('btnPreviewSingle');
const btnDownloadSingle = document.getElementById('btnDownloadSingle');

btnPreviewSingle?.addEventListener('click', () => {
  const name = document.getElementById('singleName')?.value.trim() || 'Attendee Name';
  const university = encodeURIComponent(getUniversity());
  const url = `/api/preview-pdf?name=${encodeURIComponent(name)}&university=${university}&variant=${currentVariant}&t=${Date.now()}`;
  openModal(`Certificate Preview — ${name}`, url);
});

btnDownloadSingle?.addEventListener('click', async () => {
  const name = document.getElementById('singleName')?.value.trim();
  if (!name) {
    showSingleResult('error', 'Please enter a Student Name first.');
    return;
  }

  btnDownloadSingle.disabled = true;
  const original = btnDownloadSingle.innerHTML;
  btnDownloadSingle.innerHTML = '<span class="spinner"></span> Generating...';

  try {
    const res = await authFetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, university: getUniversity(), variant: currentVariant }),
    });

    if (!res.ok) throw new Error('Download failed');
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Certificate - ${name}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showSingleResult('success', `Downloaded Certificate for ${name}`);
  } catch (err) {
    if (err.message !== 'Unauthorized') showSingleResult('error', err.message);
  } finally {
    btnDownloadSingle.disabled = false;
    btnDownloadSingle.innerHTML = original;
  }
});

singleForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('singleName')?.value.trim();
  const email = document.getElementById('singleEmail')?.value.trim();
  if (!name || !email) return;

  btnSend.disabled = true;
  btnSend.innerHTML = '<span class="spinner"></span> Sending...';
  singleResult.classList.add('hidden');

  try {
    const res = await authFetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        university: getUniversity(),
        variant: currentVariant,
        subject: document.getElementById('emailSubject')?.value || 'Certificate',
        message: emailMessageArea?.value || DEFAULT_CERT_MESSAGE,
      }),
    });

    const data = await res.json();
    if (res.ok) {
      showSingleResult('success', `✅ ${data.message}`);
      singleForm.reset();
      updateQuotaMeter();
    } else {
      showSingleResult('error', `❌ ${data.error}`);
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') showSingleResult('error', `❌ ${err.message}`);
  } finally {
    btnSend.disabled = false;
    btnSend.innerHTML = '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/> Email Certificate';
  }
});

function showSingleResult(type, message) {
  singleResult.className = `result-box ${type}`;
  singleResult.textContent = message;
  singleResult.classList.remove('hidden');
}

// Bulk CSV Send for Certificates
const bulkForm = document.getElementById('bulkForm');
const csvFileInput = document.getElementById('csvFile');
const fileUploadArea = document.getElementById('fileUploadArea');
const fileNameDisplay = document.getElementById('fileName');
const bulkProgress = document.getElementById('bulkProgress');
const progressBar = document.getElementById('progressBar');
const progressTitle = document.getElementById('progressTitle');
const statSent = document.getElementById('statSent');
const statSkipped = document.getElementById('statSkipped');
const statFailed = document.getElementById('statFailed');
const progressLog = document.getElementById('progressLog');
const btnBulkSend = document.getElementById('btnBulkSend');

csvFileInput?.addEventListener('change', () => {
  if (csvFileInput.files.length > 0) {
    const file = csvFileInput.files[0];
    fileNameDisplay.textContent = `Selected: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    fileNameDisplay.classList.remove('hidden');
  }
});

fileUploadArea?.addEventListener('dragover', (e) => { e.preventDefault(); fileUploadArea.classList.add('drag-over'); });
fileUploadArea?.addEventListener('dragleave', () => fileUploadArea.classList.remove('drag-over'));
fileUploadArea?.addEventListener('drop', (e) => {
  e.preventDefault();
  fileUploadArea.classList.remove('drag-over');
  if (e.dataTransfer.files.length > 0) {
    csvFileInput.files = e.dataTransfer.files;
    csvFileInput.dispatchEvent(new Event('change'));
  }
});

bulkForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!csvFileInput.files || csvFileInput.files.length === 0) return;

  const formData = new FormData();
  formData.append('csv', csvFileInput.files[0]);
  formData.append('university', getUniversity());
  formData.append('variant', currentVariant);
  formData.append('subject', document.getElementById('emailSubject')?.value || 'Certificate');
  formData.append('message', emailMessageArea?.value || DEFAULT_CERT_MESSAGE);

  btnBulkSend.disabled = true;
  btnBulkSend.innerHTML = '<span class="spinner"></span> Processing...';
  bulkProgress.classList.remove('hidden');
  progressLog.innerHTML = '';
  progressBar.style.width = '0%';
  progressTitle.textContent = 'Starting certificate dispatch...';

  try {
    const response = await authFetch('/api/send-bulk', { method: 'POST', body: formData });
    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'Bulk request failed');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop();

      for (const block of lines) {
        if (!block.startsWith('data: ')) continue;
        const jsonStr = block.replace(/^data:\s*/, '');
        try {
          const item = JSON.parse(jsonStr);
          if (item.done) {
            progressTitle.textContent = `Completed! ${item.sent} sent, ${item.skipped} skipped, ${item.failed} failed.`;
            progressBar.style.width = '100%';
            btnBulkSend.disabled = false;
            btnBulkSend.innerHTML = 'Generate & Email All Certificates';
            updateQuotaMeter();
            return;
          }

          statSent.textContent = `${item.sent} sent`;
          statSkipped.textContent = `${item.skipped} skipped`;
          statFailed.textContent = `${item.failed} failed`;

          const pct = Math.round((item.index / item.total) * 100);
          progressBar.style.width = `${pct}%`;
          progressTitle.textContent = `Processing ${item.index} of ${item.total} (${pct}%)...`;

          const logItem = document.createElement('div');
          if (item.status === 'sent') {
            logItem.textContent = `[${item.index}/${item.total}] ✅ Sent: ${item.name} <${item.email}>`;
            logItem.style.color = '#00E88F';
          } else if (item.status === 'skipped') {
            logItem.textContent = `[${item.index}/${item.total}] ⚠️ Skipped: ${item.name} (${item.error})`;
            logItem.style.color = '#ffb703';
          } else {
            logItem.textContent = `[${item.index}/${item.total}] ❌ Failed: ${item.name} (${item.error})`;
            logItem.style.color = '#ff5a5f';
          }
          progressLog.appendChild(logItem);
          progressLog.scrollTop = progressLog.scrollHeight;
        } catch {}
      }
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') progressTitle.textContent = `Error: ${err.message}`;
    btnBulkSend.disabled = false;
    btnBulkSend.innerHTML = 'Generate & Email All Certificates';
  }
});

// ═══════════════════════════════════════════════════════════════
// SECTION 2: CAMPAIGNS (MASS BULK MAILER ENGINE)
// ═══════════════════════════════════════════════════════════════

let allTemplates = [];
let currentValidRoster = [];
let activeCampaignId = null;

async function loadTemplates() {
  try {
    const res = await authFetch('/api/templates');
    allTemplates = await res.json();
    const select = document.getElementById('campaignTemplateSelect');
    if (!select) return;

    select.innerHTML = '<option value="">-- Choose a Starter Template --</option>';
    for (const t of allTemplates) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (${t.category})`;
      select.appendChild(opt);
    }
  } catch (err) {
    console.error('Error loading templates:', err);
  }
}

document.getElementById('campaignTemplateSelect')?.addEventListener('change', (e) => {
  const tplId = e.target.value;
  const tpl = allTemplates.find((t) => t.id === tplId);
  if (!tpl) return;

  document.getElementById('campaignName').value = tpl.name;
  document.getElementById('campaignSubject').value = tpl.subject;
  document.getElementById('campaignBody').value = tpl.body;
  document.getElementById('campaignAttachment').value = tpl.attachmentMode || 'none';
  if (tpl.variant) setVariant(tpl.variant);
});

// Merge tag pills click
document.querySelectorAll('.camp-tag').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tag = btn.dataset.tag;
    const bodyArea = document.getElementById('campaignBody');
    if (!bodyArea) return;
    const start = bodyArea.selectionStart;
    const end = bodyArea.selectionEnd;
    const text = bodyArea.value;
    bodyArea.value = text.substring(0, start) + tag + text.substring(end);
    bodyArea.focus();
  });
});

// Populate Code Pool dropdown in Campaign builder
async function populateCodePoolDropdown() {
  try {
    const res = await authFetch('/api/code-pools');
    const pools = await res.json();
    const select = document.getElementById('campaignCodePool');
    if (!select) return;

    select.innerHTML = '<option value="">None (Standard Email)</option>';
    for (const p of pools) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.availableCount} available)`;
      select.appendChild(opt);
    }
  } catch (err) {
    console.error('Error populating code pools:', err);
  }
}

// Campaign CSV Roster Validation & Preview
const campaignCsvArea = document.getElementById('campaignCsvArea');
const campaignCsvFile = document.getElementById('campaignCsvFile');
const campaignFileName = document.getElementById('campaignFileName');
const campaignValidationCard = document.getElementById('campaignValidationCard');
const valValidCount = document.getElementById('valValidCount');
const valErrorCount = document.getElementById('valErrorCount');
const valErrorList = document.getElementById('valErrorList');
const previewCardsContainer = document.getElementById('previewCardsContainer');
const btnTogglePreviews = document.getElementById('btnTogglePreviews');

campaignCsvArea?.addEventListener('dragover', (e) => { e.preventDefault(); campaignCsvArea.classList.add('drag-over'); });
campaignCsvArea?.addEventListener('dragleave', () => campaignCsvArea.classList.remove('drag-over'));
campaignCsvArea?.addEventListener('drop', (e) => {
  e.preventDefault();
  campaignCsvArea.classList.remove('drag-over');
  if (e.dataTransfer.files.length > 0) {
    campaignCsvFile.files = e.dataTransfer.files;
    handleCampaignCsvSelect();
  }
});

campaignCsvFile?.addEventListener('change', handleCampaignCsvSelect);

async function handleCampaignCsvSelect() {
  if (!campaignCsvFile.files || campaignCsvFile.files.length === 0) return;
  const file = campaignCsvFile.files[0];
  campaignFileName.textContent = `Selected Roster: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
  campaignFileName.classList.remove('hidden');

  const formData = new FormData();
  formData.append('csv', file);
  formData.append('subject', document.getElementById('campaignSubject')?.value || '');
  formData.append('body', document.getElementById('campaignBody')?.value || '');
  formData.append('attachmentMode', document.getElementById('campaignAttachment')?.value || 'none');
  formData.append('variant', currentVariant);
  formData.append('replyTo', document.getElementById('campaignReplyTo')?.value || '');

  try {
    const res = await authFetch('/api/campaigns/validate-csv', {
      method: 'POST',
      body: formData,
    });
    const analysis = await res.json();
    if (!res.ok) throw new Error(analysis.error || 'Failed to inspect CSV');

    currentValidRoster = analysis.validRecipients || [];
    renderValidationCard(analysis);
  } catch (err) {
    if (err.message !== 'Unauthorized') alert('CSV Inspection error: ' + err.message);
  }
}

function renderValidationCard(analysis) {
  campaignValidationCard.classList.remove('hidden');
  valValidCount.textContent = `${analysis.validCount} Valid Recipients`;
  valErrorCount.textContent = `${analysis.errorCount} Errors / Warnings`;

  if (analysis.errors && analysis.errors.length > 0) {
    valErrorList.innerHTML = analysis.errors
      .map(e => `<div>Row ${e.row}: ${escapeHtml(e.error)} ${e.email ? `(${escapeHtml(e.email)})` : ''}</div>`)
      .join('');
    valErrorList.classList.remove('hidden');
  } else {
    valErrorList.classList.add('hidden');
  }

  // Previews container
  if (analysis.previews && analysis.previews.length > 0) {
    previewCardsContainer.innerHTML = analysis.previews.map((p, idx) => `
      <div class="preview-card">
        <div class="preview-card-header">
          <span>#${idx + 1}: ${escapeHtml(p.name || 'Recipient')} &lt;${escapeHtml(p.email)}&gt;</span>
        </div>
        <div class="preview-card-subject">Subject: <strong>${escapeHtml(p.subject)}</strong></div>
        <div class="preview-card-body">${escapeHtml(p.plainText)}</div>
      </div>
    `).join('');
  }
}

btnTogglePreviews?.addEventListener('click', () => {
  previewCardsContainer.classList.toggle('hidden');
});

// "Send Test to Myself"
document.getElementById('btnSendTestMyself')?.addEventListener('click', async () => {
  const targetEmail = prompt('Enter the email address to receive this test preview:');
  if (!targetEmail) return;

  // Save current campaign state as temporary draft
  const draft = {
    name: document.getElementById('campaignName')?.value || 'Test Draft',
    subject: document.getElementById('campaignSubject')?.value || 'Test Subject',
    body: document.getElementById('campaignBody')?.value || 'Test Body',
    attachmentMode: document.getElementById('campaignAttachment')?.value || 'none',
    variant: currentVariant,
    replyTo: document.getElementById('campaignReplyTo')?.value || '',
  };

  try {
    const campRes = await authFetch('/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
    const savedCamp = await campRes.json();

    const testRes = await authFetch(`/api/campaigns/${savedCamp.id}/send-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetEmail }),
    });
    const testData = await testRes.json();
    if (testRes.ok) {
      alert(`✅ ${testData.message}`);
    } else {
      alert(`❌ Test failed: ${testData.error}`);
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') alert('Error: ' + err.message);
  }
});

// Launch Mass Campaign (Chunked Batch Runner)
const campaignForm = document.getElementById('campaignForm');
const campaignProgressBox = document.getElementById('campaignProgressBox');
const campProgressBar = document.getElementById('campProgressBar');
const campProgressTitle = document.getElementById('campProgressTitle');
const campStatSent = document.getElementById('campStatSent');
const campStatFailed = document.getElementById('campStatFailed');
const campStatRemaining = document.getElementById('campStatRemaining');
const campProgressLog = document.getElementById('campProgressLog');
const btnLaunchCampaign = document.getElementById('btnLaunchCampaign');
const btnExportCampLog = document.getElementById('btnExportCampLog');
const btnResendFailed = document.getElementById('btnResendFailed');

campaignForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (currentValidRoster.length === 0) {
    alert('Please upload a CSV roster with valid recipients before launching.');
    return;
  }

  const dryRun = document.getElementById('chkDryRun')?.checked || false;
  const isConfirmed = confirm(
    dryRun
      ? `Start DRY-RUN simulation for ${currentValidRoster.length} recipients? (No real emails will be sent)`
      : `Ready to send real emails to ${currentValidRoster.length} recipients?`
  );
  if (!isConfirmed) return;

  btnLaunchCampaign.disabled = true;
  btnLaunchCampaign.innerHTML = '<span class="spinner"></span> Initializing...';
  campaignProgressBox.classList.remove('hidden');
  campProgressLog.innerHTML = '';
  campProgressBar.style.width = '0%';
  btnResendFailed.style.display = 'none';

  try {
    // 1. Create campaign in storage
    const campaignData = {
      name: document.getElementById('campaignName').value.trim(),
      subject: document.getElementById('campaignSubject').value.trim(),
      body: document.getElementById('campaignBody').value.trim(),
      attachmentMode: document.getElementById('campaignAttachment').value,
      codePoolId: document.getElementById('campaignCodePool').value || null,
      replyTo: document.getElementById('campaignReplyTo').value.trim(),
      variant: currentVariant,
      totalRecipients: currentValidRoster.length,
      status: 'sending'
    };

    const cRes = await authFetch('/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(campaignData),
    });
    const campaign = await cRes.json();
    activeCampaignId = campaign.id;

    // 2. Upload roster
    await authFetch(`/api/campaigns/${campaign.id}/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipients: currentValidRoster }),
    });

    // 3. Execute Mass Batch Runner Loop
    await runBatchLoop({ campaignId: campaign.id, dryRun });

  } catch (err) {
    if (err.message !== 'Unauthorized') {
      campProgressTitle.textContent = `❌ Error: ${err.message}`;
    }
  } finally {
    btnLaunchCampaign.disabled = false;
    btnLaunchCampaign.innerHTML = '<polygon points="22 2 15 22 11 13 2 9 22 2"/> Start Mass Dispatch';
  }
});

// Chained Micro-Batch Loop (Serverless Safe)
async function runBatchLoop({ campaignId, dryRun = false, resendFailedOnly = false }) {
  let isDone = false;
  let totalSent = 0;
  let totalFailed = 0;
  const totalRoster = currentValidRoster.length;

  while (!isDone) {
    campProgressTitle.textContent = `Processing batch (5 recipients/batch)...`;

    const res = await authFetch(`/api/campaigns/${campaignId}/send-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batchSize: 5,
        delayMs: 1200,
        dryRun,
        resendFailedOnly
      }),
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      campProgressTitle.textContent = `❌ ${data.error || 'Batch failed'}`;
      if (data.shortage) {
        alert(`🚨 ${data.error}`);
      }
      return;
    }

    if (data.paused) {
      campProgressTitle.textContent = `⏸️ Campaign Paused: ${data.message}`;
      alert(`⚠️ ${data.message}`);
      return;
    }

    totalSent += data.sent || 0;
    totalFailed += data.failed || 0;

    campStatSent.textContent = `${totalSent} sent`;
    campStatFailed.textContent = `${totalFailed} failed`;
    campStatRemaining.textContent = `${data.remaining || 0} remaining`;

    const processedSoFar = totalRoster - (data.remaining || 0);
    const pct = Math.min(100, Math.round((processedSoFar / totalRoster) * 100));
    campProgressBar.style.width = `${pct}%`;

    // Append batch items to log
    if (data.results) {
      for (const item of data.results) {
        const line = document.createElement('div');
        if (item.status === 'sent') {
          line.textContent = `✅ Sent: ${item.name} <${item.email}> ${item.code ? `[Code: ${item.code}]` : ''}`;
          line.style.color = '#00E88F';
        } else if (item.status === 'dry_run') {
          line.textContent = `🔍 Dry-Run: ${item.name} <${item.email}>`;
          line.style.color = '#A259FF';
        } else {
          line.textContent = `❌ Failed: ${item.name} <${item.email}> (${item.error})`;
          line.style.color = '#FF4D4F';
        }
        campProgressLog.appendChild(line);
      }
      campProgressLog.scrollTop = campProgressLog.scrollHeight;
    }

    if (data.done || data.remaining === 0) {
      isDone = true;
      campProgressTitle.textContent = `🎉 Campaign Finished! ${totalSent} sent, ${totalFailed} failed.`;
      campProgressBar.style.width = '100%';
      if (totalFailed > 0) {
        btnResendFailed.style.display = 'inline-block';
      }
      updateQuotaMeter();
    }
  }
}

btnResendFailed?.addEventListener('click', () => {
  if (!activeCampaignId) return;
  runBatchLoop({ campaignId: activeCampaignId, resendFailedOnly: true });
});

btnExportCampLog?.addEventListener('click', () => {
  if (!activeCampaignId) return;
  window.open(`/api/campaigns/${activeCampaignId}/export-csv`, '_blank');
});

// ═══════════════════════════════════════════════════════════════
// SECTION 3: CODE POOLS (VOUCHERS & ACCESS TOKENS)
// ═══════════════════════════════════════════════════════════════

const createPoolForm = document.getElementById('createPoolForm');
const codePoolsListContainer = document.getElementById('codePoolsListContainer');
const poolDetailsSection = document.getElementById('poolDetailsSection');
const poolDetailsTitle = document.getElementById('poolDetailsTitle');
const poolMappingsTableContainer = document.getElementById('poolMappingsTableContainer');
const btnToggleRevealCodes = document.getElementById('btnToggleRevealCodes');
const revealBtnText = document.getElementById('revealBtnText');
const btnExportPoolCsv = document.getElementById('btnExportPoolCsv');

let activeSelectedPoolId = null;
let activePoolMappings = [];
let codesRevealed = false;

async function loadCodePools() {
  try {
    const res = await authFetch('/api/code-pools');
    const pools = await res.json();

    if (!pools || pools.length === 0) {
      codePoolsListContainer.innerHTML = '<p style="color: var(--text-muted); font-size: 14px;">No code pools created yet. Create one above to distribute unique access codes.</p>';
      return;
    }

    codePoolsListContainer.innerHTML = pools.map((p) => `
      <div class="pool-card ${p.id === activeSelectedPoolId ? 'active-pool' : ''}" data-id="${p.id}">
        <div class="pool-card-header">
          <div class="pool-card-title">${escapeHtml(p.name)}</div>
        </div>
        <div class="pool-stats">
          <span class="pool-stat-pill pool-stat-available">⚡ ${p.availableCount} Available</span>
          <span class="pool-stat-pill pool-stat-used">📬 ${p.usedCount} Assigned</span>
        </div>
        <div class="pool-card-actions">
          <button type="button" class="btn btn-secondary btn-sm btn-view-pool" data-id="${p.id}" data-name="${escapeHtml(p.name)}">
            View Allocations
          </button>
          <button type="button" class="btn btn-ghost btn-sm btn-del-pool" data-id="${p.id}">
            Delete
          </button>
        </div>
      </div>
    `).join('');

    // Attach click handlers
    document.querySelectorAll('.btn-view-pool').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const name = btn.dataset.name;
        viewPoolAllocations(id, name);
      });
    });

    document.querySelectorAll('.btn-del-pool').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Are you sure you want to delete this code pool?')) return;
        try {
          await authFetch(`/api/code-pools/${btn.dataset.id}`, { method: 'DELETE' });
          loadCodePools();
          poolDetailsSection.classList.add('hidden');
        } catch (err) {
          if (err.message !== 'Unauthorized') alert(err.message);
        }
      });
    });
  } catch (err) {
    console.error('Error loading code pools:', err);
  }
}

createPoolForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('newPoolName')?.value.trim();
  const rawCodes = document.getElementById('newPoolCodes')?.value || '';
  const codes = rawCodes.split('\n');

  if (!name || codes.length === 0) return;

  try {
    const res = await authFetch('/api/code-pools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, codes }),
    });

    const data = await res.json();
    if (res.ok) {
      alert(`✅ Code pool created with ${data.totalCount} unique codes!`);
      createPoolForm.reset();
      loadCodePools();
    } else {
      alert(`❌ ${data.error}`);
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') alert(err.message);
  }
});

async function viewPoolAllocations(poolId, poolName) {
  activeSelectedPoolId = poolId;
  poolDetailsTitle.textContent = `Code Allocations: ${poolName}`;
  poolDetailsSection.classList.remove('hidden');

  try {
    const res = await authFetch(`/api/code-pools/${poolId}/mappings`);
    activePoolMappings = await res.json();
    renderMappingsTable();
  } catch (err) {
    console.error('Error loading pool mappings:', err);
  }
}

function renderMappingsTable() {
  if (!activePoolMappings || activePoolMappings.length === 0) {
    poolMappingsTableContainer.innerHTML = '<p style="padding: 16px; color: var(--text-muted);">No codes have been assigned from this pool yet.</p>';
    return;
  }

  poolMappingsTableContainer.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Recipient Email</th>
          <th>Unique Code</th>
          <th>Status</th>
          <th>Assigned At</th>
        </tr>
      </thead>
      <tbody>
        ${activePoolMappings.map(m => `
          <tr>
            <td>${escapeHtml(m.email)}</td>
            <td><span class="code-badge">${escapeHtml(codesRevealed ? m.code : m.maskedCode)}</span></td>
            <td><span class="badge-${m.status === 'sent' ? 'success' : 'error'}">${escapeHtml(m.status)}</span></td>
            <td style="color: var(--text-muted); font-size: 12px;">${m.assignedAt ? new Date(m.assignedAt).toLocaleString() : '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

btnToggleRevealCodes?.addEventListener('click', () => {
  codesRevealed = !codesRevealed;
  revealBtnText.textContent = codesRevealed ? 'Hide Codes' : 'Reveal Codes';
  renderMappingsTable();
});

btnExportPoolCsv?.addEventListener('click', () => {
  if (!activeSelectedPoolId) return;
  window.open(`/api/code-pools/${activeSelectedPoolId}/export-csv`, '_blank');
});

// ═══════════════════════════════════════════════════════════════
// SECTION 4: LOGS & DAILY GMAIL QUOTA METER
// ═══════════════════════════════════════════════════════════════

const quotaMeterCount = document.getElementById('quotaMeterCount');
const quotaGaugeFill = document.getElementById('quotaGaugeFill');
const quotaWarning = document.getElementById('quotaWarning');
const logContainer = document.getElementById('logContainer');
const logSearchInput = document.getElementById('logSearchInput');
let fullLogData = [];

async function updateQuotaMeter() {
  try {
    const res = await authFetch('/api/storage/status');
    const data = await res.json();
    const quota = data.quota || { count: 0, max: 500, remaining: 500 };

    if (quotaMeterCount) {
      quotaMeterCount.textContent = `${quota.count} / ${quota.max} sent today`;
    }

    const pct = Math.min(100, Math.round((quota.count / quota.max) * 100));
    if (quotaGaugeFill) {
      quotaGaugeFill.style.width = `${pct}%`;
      quotaGaugeFill.classList.toggle('warning', quota.warning);
      quotaGaugeFill.classList.toggle('exceeded', quota.exceeded);
    }

    if (quotaWarning) {
      if (quota.warning || quota.exceeded) {
        quotaWarning.textContent = `⚠️ Warning: You have reached ${quota.count} of your 500 daily Gmail limit. Campaigns will safely pause before exceeding 500.`;
        quotaWarning.classList.remove('hidden');
      } else {
        quotaWarning.classList.add('hidden');
      }
    }
  } catch (err) {
    console.warn('Quota check error:', err);
  }
}

async function loadLog() {
  try {
    const res = await authFetch('/api/log');
    fullLogData = await res.json();
    renderFilteredLog();
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      logContainer.innerHTML = `<p style="color: #FF4D4F; padding: 20px;">Failed to load log: ${err.message}</p>`;
    }
  }
}

function renderFilteredLog() {
  const query = (logSearchInput?.value || '').toLowerCase().trim();
  const filtered = fullLogData.filter((item) => {
    if (!query) return true;
    return (
      (item.name && item.name.toLowerCase().includes(query)) ||
      (item.email && item.email.toLowerCase().includes(query))
    );
  });

  if (filtered.length === 0) {
    logContainer.innerHTML = `
      <div class="empty-state">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
        </svg>
        <p>${query ? 'No matching logs found' : 'No records recorded yet'}</p>
      </div>
    `;
    return;
  }

  const rows = [...filtered].reverse().map(item => `
    <tr>
      <td><strong>${escapeHtml(item.name || '(Attendee)')}</strong></td>
      <td style="color: var(--text-secondary);">${escapeHtml(item.email)}</td>
      <td>${escapeHtml(item.university || 'Dronacharya College of Engineering')}</td>
      <td><span class="badge-${item.status === 'sent' ? 'success' : 'error'}">${escapeHtml(item.status)}</span></td>
      <td style="color: var(--text-muted); font-size: 12px; font-family: var(--font-mono);">${item.sentAt ? new Date(item.sentAt).toLocaleString() : '—'}</td>
    </tr>
  `).join('');

  logContainer.innerHTML = `
    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr>
            <th>Recipient Name</th>
            <th>Email</th>
            <th>University</th>
            <th>Status</th>
            <th>Sent Timestamp</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>
  `;
}

logSearchInput?.addEventListener('input', renderFilteredLog);
document.getElementById('btnRefreshLog')?.addEventListener('click', () => { loadLog(); updateQuotaMeter(); });

document.getElementById('btnClearLog')?.addEventListener('click', async () => {
  if (!confirm('Are you sure you want to clear the audit delivery log?')) return;
  try {
    await authFetch('/api/log/clear', { method: 'POST' });
    loadLog();
  } catch (err) {
    if (err.message !== 'Unauthorized') alert(err.message);
  }
});

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
