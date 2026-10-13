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
const { getLog, addLogEntry, hasBeenSent } = require('./lib/log');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure directories exist locally (safe in read-only serverless)
try {
  if (!process.env.VERCEL) {
    fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  }
} catch (e) {}

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Multer in-memory storage for serverless safety
const upload = multer({ storage: multer.memoryStorage() });

// ─── Authentication Helpers ──────────────────────────────────────────
function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || 'AWSSBG@JISU26-27').trim();
}

function getAuthToken(password) {
  return crypto.createHmac('sha256', 'awssbg-portal-salt-2024')
    .update(password)
    .digest('hex');
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim() || (req.query.token || '').trim();
  const expectedToken = getAuthToken(getAdminPassword());

  if (token && token === expectedToken) {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized. Please login with admin password.' });
}

// ─── Public Routes ───────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Login endpoint
app.post(['/api/login', '/login'], (req, res) => {
  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  const expectedPassword = getAdminPassword();
  if (password.trim() === expectedPassword) {
    const token = getAuthToken(expectedPassword);
    return res.json({ success: true, token });
  }

  return res.status(401).json({ error: 'Incorrect password. Access denied.' });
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
    const university = req.query.university || 'JIS University';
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
    const { name = 'Sample Attendee', university = 'JIS University', message = '', variant = 'purple' } = req.body;
    const html = getEmailHTML({ name, university, message, variant, logoUrl: '/aws-sbg-logo.png' });
    res.type('html').send(html);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send a single certificate
app.post(['/api/send', '/send'], requireAuth, async (req, res) => {
  try {
    const { name, email, university = 'JIS University', subject, message, variant = 'purple' } = req.body;
    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required.' });
    }

    // Check for duplicate
    if (hasBeenSent(email)) {
      return res.status(409).json({
        error: `Certificate has already been sent to ${email}. Check Sent Log.`
      });
    }

    // Generate PDF using official template
    const pdfBuffer = await generateCertificatePDF({ name, university, variant });

    // Send email
    await sendCertificateEmail({ name, email, university, subject, message, variant, pdfBuffer });

    // Record log
    addLogEntry({
      name,
      email,
      university,
      variant,
      status: 'sent',
      sentAt: new Date().toISOString()
    });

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

    const { university = 'JIS University', subject, message, variant = 'purple' } = req.body;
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

      if (hasBeenSent(email)) {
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
        addLogEntry({ name, email, university, variant, status: 'sent', sentAt: new Date().toISOString() });
        sent++;

        res.write(`data: ${JSON.stringify({
          index: i + 1, total, name, email,
          status: 'sent', sent, skipped, failed
        })}\n\n`);
      } catch (err) {
        failed++;
        addLogEntry({ name, email, university, variant, status: 'failed', error: err.message, sentAt: new Date().toISOString() });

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
app.get(['/api/log', '/log'], requireAuth, (req, res) => {
  res.json(getLog());
});

// Clear log
app.post(['/api/log/clear', '/log/clear'], requireAuth, (req, res) => {
  const logPath = path.join(__dirname, 'data', 'sent-log.json');
  try {
    fs.writeFileSync(logPath, '[]', 'utf-8');
  } catch {}
  res.json({ success: true });
});

// Download certificate PDF
app.post(['/api/download', '/download'], requireAuth, async (req, res) => {
  try {
    const { name, university = 'JIS University', variant = 'purple' } = req.body;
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

// Standalone execution locally
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n  🎓 AWSSBG Certificate Sender running at:`);
    console.log(`     http://localhost:${PORT}\n`);
    console.log(`  📧 Sending from: ${process.env.GMAIL_USER || '(not configured)'}`);
    console.log(`  🔑 App password: ${process.env.GMAIL_APP_PASSWORD ? '••••••••' : '(not set in .env)'}`);
    console.log(`  🔒 Portal password: ${getAdminPassword()}\n`);
  });
}
