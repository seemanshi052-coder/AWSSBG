/**
 * AWSSBG Certificate Sender — Express Server
 * Generates personalized PDF certificates and emails them to meetup attendees.
 * Compatible with both standalone Node.js and Vercel Serverless deployments.
 */

require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { parse } = require('csv-parse/sync');
const { generateCertificatePDF } = require('./lib/pdf-generator');
const { sendCertificateEmail, getEmailHTML } = require('./lib/mailer');
const { getLog, addLogEntry, hasBeenSent, clearLog } = require('./lib/log');
const storage = require('./lib/storage');
const { validateAndPreviewRoster } = require('./lib/campaign-renderer');
const { dispatchCampaignBatch, sendTestEmail, exportCampaignLogCSV, exportCodePoolMappingsCSV } = require('./lib/campaign-dispatcher');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure directories exist locally (safe in read-only serverless)
try {
  if (!process.env.VERCEL) {
    fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  }
} catch (e) {}

const {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginAttempts,
  sanitizeCSVValue,
} = require('./lib/security');

// Custom lightweight cookie parser middleware (zero external dependencies)
app.use((req, res, next) => {
  const cookieHeader = req.headers.cookie;
  req.cookies = {};
  if (cookieHeader) {
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
      const idx = pair.indexOf('=');
      if (idx !== -1) {
        const key = pair.substring(0, idx).trim();
        const val = pair.substring(idx + 1).trim();
        try {
          req.cookies[key] = decodeURIComponent(val);
        } catch {
          req.cookies[key] = val;
        }
      }
    }
  }
  next();
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Multer in-memory storage for serverless safety
const upload = multer({ storage: multer.memoryStorage() });

// ─── Authentication Helpers ──────────────────────────────────────────
function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || getAdminPassword() || 'awssbg-portal-secret-key-salt';
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function requireAuth(req, res, next) {
  const adminPass = getAdminPassword();
  if (!adminPass) {
    return res.status(500).json({ error: 'Server authentication misconfigured: ADMIN_PASSWORD is not set.' });
  }

  // Strictly check HttpOnly session cookie (no query params or URL leakage)
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (token && verifySessionToken(token, getSessionSecret())) {
    return next();
  }

  return res.status(401).json({ error: 'Unauthorized. Please login with admin password.' });
}

// ─── Public Routes ───────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Login endpoint: Rate-limited, constant-time password check, HttpOnly cookie
app.post(['/api/login', '/login'], (req, res) => {
  const ip = getClientIp(req);
  const rateCheck = checkLoginRateLimit(ip);
  if (!rateCheck.allowed) {
    return res.status(429).json({
      error: `Too many failed login attempts. Please wait ${rateCheck.waitSeconds}s before trying again.`
    });
  }

  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  const expectedPassword = getAdminPassword();
  if (!expectedPassword) {
    return res.status(500).json({ error: 'ADMIN_PASSWORD is not set in server environment.' });
  }

  if (verifyPassword(password, expectedPassword)) {
    clearLoginAttempts(ip);
    const sessionToken = createSessionToken(getSessionSecret());
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    res.cookie(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'strict',
      maxAge: SESSION_MAX_AGE_MS,
      path: '/'
    });
    return res.json({ success: true });
  }

  recordLoginFailure(ip);
  return res.status(401).json({ error: 'Incorrect password. Access denied.' });
});

// Logout endpoint: Clears session cookie
app.post(['/api/logout', '/logout'], (req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ success: true });
});

// Auth check endpoint
app.get(['/api/auth-check', '/auth-check'], requireAuth, (req, res) => {
  res.json({ authenticated: true });
});

// ─── Protected Routes (Requires Admin Password) ──────────────────────

// Live PDF View inline
app.get(['/api/preview-pdf', '/preview-pdf'], requireAuth, async (req, res) => {
  try {
    const name = req.query.name || 'Sample Attendee';
    const university = req.query.university || 'Dronacharya College of Engineeringllege of Engineering';
    const variant = req.query.variant || 'purple';

    const pdfBuffer = await generateCertificatePDF({ name, university, variant });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="certificate-preview.pdf"',
    });
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Preview PDF error:', err);
    res.status(500).send('Error generating PDF preview: ' + err.message);
  }
});

// Live Email Preview HTML
app.post(['/api/preview-email', '/preview-email'], requireAuth, (req, res) => {
  try {
    const { name = 'Sample Attendee', university = 'Dronacharya College of Engineering', message = '', variant = 'purple' } = req.body;
    const html = getEmailHTML({ name, university, message, variant, logoUrl: '/aws-sbg-logo.png' });
    res.type('html').send(html);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send a single certificate
app.post(['/api/send', '/send'], requireAuth, async (req, res) => {
  try {
    const { name, email, university = 'Dronacharya College of Engineering', subject, message, variant = 'purple' } = req.body;
    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required.' });
    }

    // Check for duplicate
    if (await hasBeenSent(email)) {
      return res.status(409).json({
        error: `Certificate has already been sent to ${email}. Check Sent Log.`
      });
    }

    // Generate PDF using official template
    const pdfBuffer = await generateCertificatePDF({ name, university, variant });

    // Send email
    await sendCertificateEmail({ name, email, university, subject, message, variant, pdfBuffer });

    // Record log & track daily quota
    await addLogEntry({
      name,
      email,
      university,
      variant,
      status: 'sent',
      sentAt: new Date().toISOString()
    });
    await storage.incrementDailySent();

    res.json({ success: true, message: `Certificate successfully sent to ${email}!` });
  } catch (err) {
    console.error('Send error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Bulk send from CSV
app.post(['/api/send-bulk', '/send-bulk'], requireAuth, upload.single('csv'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'No CSV file uploaded.' });
    }

    const { university = 'Dronacharya College of Engineering', subject, message, variant = 'purple' } = req.body;
    const csvContent = req.file.buffer.toString('utf-8');

    const records = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    if (records.length === 0) {
      return res.status(400).json({ error: 'Uploaded CSV file is empty.' });
    }

    const firstRow = records[0];
    const nameCol = Object.keys(firstRow).find(k => k.toLowerCase() === 'name');
    const emailCol = Object.keys(firstRow).find(k => k.toLowerCase() === 'email');

    if (!nameCol || !emailCol) {
      return res.status(400).json({
        error: 'CSV must have "Name" and "Email" columns. Found: ' + Object.keys(firstRow).join(', ')
      });
    }

    // SSE Stream
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    const total = records.length;
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const name = record[nameCol]?.trim();
      const email = record[emailCol]?.trim();

      if (!name || !email) {
        failed++;
        res.write(`data: ${JSON.stringify({
          index: i + 1, total, name: name || '(empty)', email: email || '(empty)',
          status: 'failed', error: 'Missing name or email', sent, skipped, failed
        })}\n\n`);
        continue;
      }

      if (await hasBeenSent(email)) {
        skipped++;
        res.write(`data: ${JSON.stringify({
          index: i + 1, total, name, email,
          status: 'skipped', error: 'Already sent previously', sent, skipped, failed
        })}\n\n`);
        continue;
      }

      try {
        const pdfBuffer = await generateCertificatePDF({ name, university, variant });
        await sendCertificateEmail({ name, email, university, subject, message, variant, pdfBuffer });
        await addLogEntry({ name, email, university, variant, status: 'sent', sentAt: new Date().toISOString() });
        await storage.incrementDailySent();
        sent++;

        res.write(`data: ${JSON.stringify({
          index: i + 1, total, name, email,
          status: 'sent', sent, skipped, failed
        })}\n\n`);
      } catch (err) {
        failed++;
        await addLogEntry({ name, email, university, variant, status: 'failed', error: err.message, sentAt: new Date().toISOString() });

        res.write(`data: ${JSON.stringify({
          index: i + 1, total, name, email,
          status: 'failed', error: err.message, sent, skipped, failed
        })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true, sent, skipped, failed, total })}\n\n`);
    res.end();
  } catch (err) {
    console.error('Bulk send error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`data: ${JSON.stringify({ done: true, error: err.message })}\n\n`);
      res.end();
    }
  }
});

// Get sent log
app.get(['/api/log', '/log'], requireAuth, async (req, res) => {
  try {
    const logs = await getLog();
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clear log
app.post(['/api/log/clear', '/log/clear'], requireAuth, async (req, res) => {
  try {
    await clearLog();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Phase 1: Storage, Campaigns & Code Pools API ────────────────────────

// Storage & Daily Quota Status
app.get('/api/storage/status', requireAuth, async (req, res) => {
  try {
    const engine = storage.getStorageType();
    const quota = await storage.checkDailyQuota(500);
    res.json({ engine, quota });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Templates CRUD
app.get('/api/templates', requireAuth, async (req, res) => {
  try {
    const templates = await storage.listTemplates();
    res.json(templates);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/templates', requireAuth, async (req, res) => {
  try {
    const saved = await storage.saveTemplate(req.body);
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/templates/:id', requireAuth, async (req, res) => {
  try {
    const ok = await storage.deleteTemplate(req.params.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Campaigns CRUD
app.get('/api/campaigns', requireAuth, async (req, res) => {
  try {
    const campaigns = await storage.listCampaigns();
    res.json(campaigns);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/campaigns', requireAuth, async (req, res) => {
  try {
    const campaign = await storage.saveCampaign(req.body);
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/campaigns/:id', requireAuth, async (req, res) => {
  try {
    const campaign = await storage.getCampaign(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/campaigns/:id', requireAuth, async (req, res) => {
  try {
    const ok = await storage.deleteCampaign(req.params.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/campaigns/:id/recipients', requireAuth, async (req, res) => {
  try {
    const recipients = await storage.getRecipients(req.params.id);
    res.json(recipients);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/campaigns/:id/recipients', requireAuth, async (req, res) => {
  try {
    const { recipients = [] } = req.body;
    const saved = await storage.saveRecipients(req.params.id, recipients);
    res.json({ count: saved.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Validate CSV roster & generate live previews for first 5 recipients
app.post('/api/campaigns/validate-csv', requireAuth, upload.single('csv'), async (req, res) => {
  try {
    let csvContent = '';
    if (req.file && req.file.buffer) {
      csvContent = req.file.buffer.toString('utf-8');
    } else if (req.body && req.body.csvContent) {
      csvContent = req.body.csvContent;
    } else {
      return res.status(400).json({ error: 'No CSV file or csvContent provided.' });
    }

    const { subject = '', body = '', attachmentMode = 'none', variant = 'purple', replyTo = '' } = req.body;
    const analysis = validateAndPreviewRoster({
      csvContent,
      subject,
      body,
      attachmentMode,
      variant,
      replyTo
    });

    res.json(analysis);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Micro-batch dispatch (serverless safe, mass send runner)
app.post('/api/campaigns/:id/send-batch', requireAuth, async (req, res) => {
  try {
    const { batchSize = 5, delayMs = 1000, resendFailedOnly = false, dryRun = false } = req.body;
    const result = await dispatchCampaignBatch({
      campaignId: req.params.id,
      batchSize: parseInt(batchSize, 10) || 5,
      delayMs: parseInt(delayMs, 10) || 1000,
      resendFailedOnly: Boolean(resendFailedOnly),
      dryRun: Boolean(dryRun)
    });
    res.json(result);
  } catch (err) {
    console.error('Batch dispatch error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Send single test preview email to organizer
app.post('/api/campaigns/:id/send-test', requireAuth, async (req, res) => {
  try {
    const { targetEmail } = req.body;
    if (!targetEmail) {
      return res.status(400).json({ error: 'Target email is required.' });
    }
    const result = await sendTestEmail({
      campaignId: req.params.id,
      targetEmail
    });
    res.json(result);
  } catch (err) {
    console.error('Send test error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Export campaign send log as formula-injection safe CSV
app.get('/api/campaigns/:id/export-csv', requireAuth, async (req, res) => {
  try {
    const { filename, content } = await exportCampaignLogCSV(req.params.id);
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${filename}"`
    });
    res.send(content);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Streaming mass dispatcher over SSE
app.post('/api/campaigns/:id/send-stream', requireAuth, async (req, res) => {
  try {
    const { delayMs = 1200, resendFailedOnly = false, dryRun = false } = req.body;
    const campaignId = req.params.id;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    let finished = false;
    let totalProcessed = 0;

    while (!finished) {
      const batchResult = await dispatchCampaignBatch({
        campaignId,
        batchSize: 5,
        delayMs: parseInt(delayMs, 10) || 1200,
        resendFailedOnly: Boolean(resendFailedOnly),
        dryRun: Boolean(dryRun)
      });

      if (batchResult.paused) {
        res.write(`data: ${JSON.stringify({ paused: true, reason: batchResult.reason, message: batchResult.message })}\n\n`);
        finished = true;
        break;
      }

      if (batchResult.done) {
        res.write(`data: ${JSON.stringify({ done: true, totalSent: batchResult.totalSent, totalFailed: batchResult.totalFailed, totalRecipients: batchResult.totalRecipients })}\n\n`);
        finished = true;
        break;
      }

      totalProcessed += batchResult.processed;
      res.write(`data: ${JSON.stringify({
        progress: true,
        sent: batchResult.sent,
        failed: batchResult.failed,
        remaining: batchResult.remaining,
        results: batchResult.results
      })}\n\n`);

      if (batchResult.remaining === 0) {
        finished = true;
      }
    }

    res.end();
  } catch (err) {
    console.error('Campaign stream error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`data: ${JSON.stringify({ done: true, error: err.message })}\n\n`);
      res.end();
    }
  }
});

// Code Pools CRUD
app.get('/api/code-pools', requireAuth, async (req, res) => {
  try {
    const pools = await storage.listCodePools();
    res.json(pools);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/code-pools', requireAuth, async (req, res) => {
  try {
    const { name, codes = [] } = req.body;
    if (!name || !Array.isArray(codes)) {
      return res.status(400).json({ error: 'Name and codes array are required.' });
    }
    const pool = await storage.createCodePool({ name, codes });
    res.json(pool);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/code-pools/:id', requireAuth, async (req, res) => {
  try {
    const pool = await storage.getCodePool(req.params.id);
    if (!pool) return res.status(404).json({ error: 'Code pool not found' });
    res.json(pool);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/code-pools/:id', requireAuth, async (req, res) => {
  try {
    const ok = await storage.deleteCodePool(req.params.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/code-pools/:id/mappings', requireAuth, async (req, res) => {
  try {
    const mappings = await storage.getCodePoolMappings(req.params.id);
    // Mask codes by default: KIRO-XXXX...
    const formatted = mappings.map(m => {
      const c = m.code || '';
      const masked = c.length > 6 ? c.slice(0, 4) + '-••••••••' : '••••••••';
      return { ...m, maskedCode: masked };
    });
    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Export code assignments mapping as CSV
app.get('/api/code-pools/:id/export-csv', requireAuth, async (req, res) => {
  try {
    const { filename, content } = await exportCodePoolMappingsCSV(req.params.id);
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${filename}"`
    });
    res.send(content);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download certificate PDF
app.post(['/api/download', '/download'], requireAuth, async (req, res) => {
  try {
    const { name, university = 'Dronacharya College of Engineering', variant = 'purple' } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    const pdfBuffer = await generateCertificatePDF({ name, university, variant });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Certificate - ${name}.pdf"`,
    });
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Export app for Vercel Serverless
module.exports = app;

// Standalone execution locally (only when run directly, not imported in tests)
if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n  🎓 AWSSBG Certificate Sender running at:`);
    console.log(`     http://localhost:${PORT}\n`);
    console.log(`  📧 Sending from: ${process.env.GMAIL_USER || '(not configured)'}`);
    console.log(`  🔑 App password: ${process.env.GMAIL_APP_PASSWORD ? '••••••••' : '(not set in .env)'}`);
    console.log(`  🔒 Portal password: ${getAdminPassword() ? '••••••••' : '(not set in .env)'}\n`);
  });
}
