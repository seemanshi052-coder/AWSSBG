/**
 * AWS Student Builder Groups — Certificate Sender Client Logic
 * Includes secure token-based authentication access gate.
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

function getAuthToken() {
  return sessionStorage.getItem('awssbg_portal_token') || '';
}

function setAuthToken(token) {
  if (token) {
    sessionStorage.setItem('awssbg_portal_token', token);
  } else {
    sessionStorage.removeItem('awssbg_portal_token');
  }
}

// Wrapper around fetch to automatically include Authorization header
async function authFetch(url, options = {}) {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  options.headers = headers;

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
}

function lockPortal(errorMsg = '') {
  setAuthToken('');
  appContainer?.classList.add('hidden');
  loginScreen?.classList.remove('hidden');
  if (errorMsg && loginError) {
    loginError.textContent = errorMsg;
    loginError.classList.remove('hidden');
  }
  loginPasswordInput?.focus();
}

// Toggle password show/hide
btnTogglePassword?.addEventListener('click', () => {
  if (loginPasswordInput.type === 'password') {
    loginPasswordInput.type = 'text';
  } else {
    loginPasswordInput.type = 'password';
  }
});

// Handle Login submit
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
      body: JSON.stringify({ password }),
    });

    const data = await res.json();
    if (res.ok && data.token) {
      setAuthToken(data.token);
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

// Logout / Lock Portal
btnLogout?.addEventListener('click', () => {
  lockPortal();
});

// Verify token on initial load
async function initAuth() {
  const token = getAuthToken();
  if (!token) {
    lockPortal();
    return;
  }

  try {
    const res = await fetch('/api/auth-check', {
      headers: { Authorization: `Bearer ${token}` },
    });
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
// STATE & CONFIG
// ═══════════════════════════════════════════════════════════════

let currentVariant = 'purple';

const DEFAULT_MESSAGE = 
`Thank you for attending our meetup and being an active part of the {group} community!

We are thrilled to present you with your official Meetup Attendee Certificate. You will find it attached to this email as a high-resolution PDF — feel free to showcase it on LinkedIn or add it to your builder portfolio!

Keep building, keep innovating, and we can't wait to see you at our upcoming sessions! 🚀`;

function getUniversity() {
  const val = document.getElementById('globalUniversity')?.value.trim();
  return val || 'JIS University';
}

function getEmailSubject() {
  const val = document.getElementById('emailSubject')?.value.trim();
  return val || '🎓 Your AWS Student Builder Group Meetup Attendee Certificate — Congratulations!';
}

function getEmailMessage() {
  const val = document.getElementById('emailMessage')?.value.trim();
  return val || DEFAULT_MESSAGE;
}

// ═══════════════════════════════════════════════════════════════
// THEME & VARIANT MANAGEMENT
// ═══════════════════════════════════════════════════════════════

function setVariant(variant) {
  currentVariant = variant;
  document.body.dataset.theme = variant;

  // Sync header pills
  document.getElementById('btnThemePurple')?.classList.toggle('active', variant === 'purple');
  document.getElementById('btnThemeGreen')?.classList.toggle('active', variant === 'green');

  // Sync settings options
  document.getElementById('optPurple')?.classList.toggle('selected', variant === 'purple');
  document.getElementById('optGreen')?.classList.toggle('selected', variant === 'green');
}

document.getElementById('btnThemePurple')?.addEventListener('click', () => setVariant('purple'));
document.getElementById('btnThemeGreen')?.addEventListener('click', () => setVariant('green'));
document.getElementById('optPurple')?.addEventListener('click', () => setVariant('purple'));
document.getElementById('optGreen')?.addEventListener('click', () => setVariant('green'));

// ═══════════════════════════════════════════════════════════════
// TAB NAVIGATION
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

    if (target === 'log') loadLog();
  });
});

// ═══════════════════════════════════════════════════════════════
// EMAIL MESSAGE SECTION
// ═══════════════════════════════════════════════════════════════

const emailMessageArea = document.getElementById('emailMessage');
if (emailMessageArea) {
  emailMessageArea.value = DEFAULT_MESSAGE;
}

// Tag chip insertion
document.querySelectorAll('.tag-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const tag = chip.dataset.tag;
    if (!emailMessageArea) return;
    const start = emailMessageArea.selectionStart;
    const end = emailMessageArea.selectionEnd;
    const text = emailMessageArea.value;
    emailMessageArea.value = text.substring(0, start) + tag + text.substring(end);
    emailMessageArea.focus();
    emailMessageArea.selectionStart = emailMessageArea.selectionEnd = start + tag.length;
  });
});

// Reset message
document.getElementById('btnResetMessage')?.addEventListener('click', () => {
  if (emailMessageArea) {
    emailMessageArea.value = DEFAULT_MESSAGE;
  }
});

// Preview email modal
document.getElementById('btnPreviewEmail')?.addEventListener('click', async () => {
  const university = getUniversity();
  const message = getEmailMessage();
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
    if (err.message !== 'Unauthorized') {
      alert('Error generating email preview: ' + err.message);
    }
  }
});

// ═══════════════════════════════════════════════════════════════
// MODAL HANDLER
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
  const token = encodeURIComponent(getAuthToken());
  const url = `/api/preview-pdf?name=${encodeURIComponent('Sample Attendee')}&university=${university}&variant=${currentVariant}&token=${token}&t=${Date.now()}`;
  openModal(`Official Certificate Preview (${currentVariant.toUpperCase()} Variant)`, url);
});

// ═══════════════════════════════════════════════════════════════
// SINGLE SEND
// ═══════════════════════════════════════════════════════════════

const singleForm = document.getElementById('singleForm');
const singleResult = document.getElementById('singleResult');
const btnSend = document.getElementById('btnSend');
const btnPreviewSingle = document.getElementById('btnPreviewSingle');
const btnDownloadSingle = document.getElementById('btnDownloadSingle');

// View PDF in Modal
btnPreviewSingle?.addEventListener('click', () => {
  const name = document.getElementById('singleName')?.value.trim() || 'Attendee Name';
  const university = encodeURIComponent(getUniversity());
  const token = encodeURIComponent(getAuthToken());
  const url = `/api/preview-pdf?name=${encodeURIComponent(name)}&university=${university}&variant=${currentVariant}&token=${token}&t=${Date.now()}`;
  openModal(`Certificate Preview — ${name}`, url);
});

// Download PDF directly
btnDownloadSingle?.addEventListener('click', async () => {
  const name = document.getElementById('singleName')?.value.trim();
  if (!name) {
    showSingleResult('error', 'Please enter a Student Name first.');
    return;
  }

  btnDownloadSingle.disabled = true;
  const originalText = btnDownloadSingle.innerHTML;
  btnDownloadSingle.innerHTML = '<span class="spinner"></span> Generating...';

  try {
    const res = await authFetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        university: getUniversity(),
        variant: currentVariant,
      }),
    });

    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.error || 'Failed to download');
    }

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
    if (err.message !== 'Unauthorized') {
      showSingleResult('error', err.message);
    }
  } finally {
    btnDownloadSingle.disabled = false;
    btnDownloadSingle.innerHTML = originalText;
  }
});

// Submit form (Email certificate)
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
        subject: getEmailSubject(),
        message: getEmailMessage(),
      }),
    });

    const data = await res.json();
    if (res.ok) {
      showSingleResult('success', `✅ ${data.message}`);
      singleForm.reset();
    } else {
      showSingleResult('error', `❌ ${data.error}`);
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      showSingleResult('error', `❌ Network error: ${err.message}`);
    }
  } finally {
    btnSend.disabled = false;
    btnSend.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
      Email Certificate
    `;
  }
});

function showSingleResult(type, message) {
  singleResult.className = `result-box ${type}`;
  singleResult.textContent = message;
  singleResult.classList.remove('hidden');
}

// ═══════════════════════════════════════════════════════════════
// BULK CSV UPLOAD & STREAMING
// ═══════════════════════════════════════════════════════════════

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

// File selection feedback
csvFileInput?.addEventListener('change', () => {
  if (csvFileInput.files.length > 0) {
    const file = csvFileInput.files[0];
    fileNameDisplay.textContent = `Selected: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    fileNameDisplay.classList.remove('hidden');
  }
});

// Drag & drop
fileUploadArea?.addEventListener('dragover', (e) => {
  e.preventDefault();
  fileUploadArea.classList.add('drag-over');
});
fileUploadArea?.addEventListener('dragleave', () => fileUploadArea.classList.remove('drag-over'));
fileUploadArea?.addEventListener('drop', (e) => {
  e.preventDefault();
  fileUploadArea.classList.remove('drag-over');
  if (e.dataTransfer.files.length > 0) {
    csvFileInput.files = e.dataTransfer.files;
    csvFileInput.dispatchEvent(new Event('change'));
  }
});

// Bulk send submission via fetch SSE
bulkForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!csvFileInput.files || csvFileInput.files.length === 0) return;

  const formData = new FormData();
  formData.append('csv', csvFileInput.files[0]);
  formData.append('university', getUniversity());
  formData.append('variant', currentVariant);
  formData.append('subject', getEmailSubject());
  formData.append('message', getEmailMessage());

  btnBulkSend.disabled = true;
  btnBulkSend.innerHTML = '<span class="spinner"></span> Processing...';
  bulkProgress.classList.remove('hidden');
  progressLog.innerHTML = '';
  progressBar.style.width = '0%';
  progressTitle.textContent = 'Starting batch delivery...';

  try {
    const response = await authFetch('/api/send-bulk', {
      method: 'POST',
      body: formData,
    });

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
            btnBulkSend.innerHTML = `
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
              Send All Certificates
            `;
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
        } catch (parseErr) {
          console.warn('SSE parse error:', parseErr);
        }
      }
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      progressTitle.textContent = `Error: ${err.message}`;
    }
    btnBulkSend.disabled = false;
    btnBulkSend.innerHTML = 'Send All Certificates';
  }
});

// ═══════════════════════════════════════════════════════════════
// SENT LOG
// ═══════════════════════════════════════════════════════════════

const logContainer = document.getElementById('logContainer');
const btnRefreshLog = document.getElementById('btnRefreshLog');
const btnClearLog = document.getElementById('btnClearLog');

async function loadLog() {
  try {
    const res = await authFetch('/api/log');
    const log = await res.json();

    if (!log || log.length === 0) {
      logContainer.innerHTML = `
        <div class="empty-state">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
          </svg>
          <p>No certificates recorded yet</p>
        </div>
      `;
      return;
    }

    let rowsHtml = '';
    const reversed = [...log].reverse();
    for (const item of reversed) {
      const dateStr = item.sentAt ? new Date(item.sentAt).toLocaleString() : '—';
      const variantBadge = item.variant ? `<span class="log-badge" style="background: rgba(255,255,255,0.06); text-transform: capitalize;">${item.variant}</span>` : '—';
      rowsHtml += `
        <tr>
          <td><strong>${escapeHtml(item.name)}</strong></td>
          <td style="color: var(--text-secondary);">${escapeHtml(item.email)}</td>
          <td>${escapeHtml(item.university || 'JIS University')}</td>
          <td>${variantBadge}</td>
          <td><span class="log-badge ${item.status === 'sent' ? 'sent' : 'failed'}">${item.status}</span></td>
          <td style="color: var(--text-muted); font-size: 12px; font-family: var(--font-mono);">${dateStr}</td>
        </tr>
      `;
    }

    logContainer.innerHTML = `
      <div class="log-table-wrap">
        <table class="log-table">
          <thead>
            <tr>
              <th>Attendee Name</th>
              <th>Email</th>
              <th>University</th>
              <th>Variant</th>
              <th>Status</th>
              <th>Sent Time</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      logContainer.innerHTML = `<p style="color: #ff5a5f; padding: 20px;">Failed to load log: ${err.message}</p>`;
    }
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

btnRefreshLog?.addEventListener('click', loadLog);

btnClearLog?.addEventListener('click', async () => {
  if (!confirm('Are you sure you want to clear the sent certificate history?')) return;
  try {
    await authFetch('/api/log/clear', { method: 'POST' });
    loadLog();
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      alert('Failed to clear log: ' + err.message);
    }
  }
});
