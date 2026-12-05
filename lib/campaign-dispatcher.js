/**
 * lib/campaign-dispatcher.js — Mass Campaign Dispatcher Engine
 *
 * Designed for both high-volume mass sending and serverless safety:
 * - Chunked micro-batch execution (conquers Vercel 10s timeout)
 * - Automatic retry with exponential backoff on transient SMTP errors
 * - Atomic code pool reservation, confirmation, and release
 * - Configurable inter-message throttling (default 1000–1500ms)
 * - Daily quota guard (warns at 450, pauses before 500)
 * - Duplicate prevention per campaign + recipient
 * - "Send test to myself" verification
 * - Formula-injection safe CSV audit export
 */

const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const path = require('path');
const fs = require('fs');
const storage = require('./storage');
const { renderCampaignEmailHTML } = require('./campaign-renderer');
const { generateCertificatePDF } = require('./pdf-generator');
const { sanitizeCSVValue } = require('./security');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'aws-sbg-logo.png');

function getTransporter() {
  dotenv.config({ override: true });
  const user = (process.env.GMAIL_USER || '').trim();
  const rawPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const pass = rawPass.replace(/\s+/g, '');

  if (!user || !pass || pass === 'your-16-char-app-password') {
    throw new Error(
      'Gmail App Password is not configured in .env. Please generate a 16-character Google App Password (at myaccount.google.com/apppasswords) and save it in .env.'
    );
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
}

/**
 * Send a single email with exponential backoff retry (up to 2 retries).
 */
async function sendWithRetry(transporter, mailOptions, maxRetries = 2) {
  let attempt = 0;
  let lastError = null;

  while (attempt <= maxRetries) {
    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, info };
    } catch (err) {
      lastError = err;
      attempt++;
      if (attempt <= maxRetries) {
        // Exponential backoff: 1000ms, 2000ms
        const delay = attempt * 1200;
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  return { success: false, error: lastError?.message || 'Failed to dispatch email' };
}

/**
 * Execute a single micro-batch for a campaign.
 * Can be called repeatedly by the client or server runner.
 */
async function dispatchCampaignBatch({
  campaignId,
  batchSize = 5,
  delayMs = 1000,
  resendFailedOnly = false,
  dryRun = false,
}) {
  const campaign = await storage.getCampaign(campaignId);
  if (!campaign) {
    throw new Error(`Campaign "${campaignId}" not found`);
  }

  // 1. Check daily quota first
  const quota = await storage.checkDailyQuota(500);
  if (!dryRun && quota.count >= 495) {
    await storage.saveCampaign({ ...campaign, status: 'paused' });
    return {
      paused: true,
      reason: 'quota_reached',
      message: `Daily Gmail sending quota reached (${quota.count}/500). Campaign paused to protect account limits.`,
      quota
    };
  }

  // 2. Fetch campaign recipients
  const allRecipients = await storage.getRecipients(campaignId);
  const eligibleRecipients = allRecipients.filter(r => {
    if (resendFailedOnly) return r.status === 'failed';
    return r.status === 'pending' || r.status === 'reserved';
  });

  if (eligibleRecipients.length === 0) {
    const totalSent = allRecipients.filter(r => r.status === 'sent' || r.status === 'dry_run').length;
    const totalFailed = allRecipients.filter(r => r.status === 'failed').length;
    await storage.saveCampaign({
      ...campaign,
      status: 'completed',
      sentCount: totalSent,
      failedCount: totalFailed,
      totalRecipients: allRecipients.length
    });
    return {
      done: true,
      processed: 0,
      remaining: 0,
      totalSent,
      totalFailed,
      totalRecipients: allRecipients.length,
      quota
    };
  }

  // Check code shortage if campaign uses a code pool
  if (campaign.codePoolId) {
    const pool = await storage.getCodePool(campaign.codePoolId);
    if (!pool) {
      throw new Error(`Linked Code Pool "${campaign.codePoolId}" not found`);
    }
    const unassignedCount = eligibleRecipients.filter(r => !r.code).length;
    if (unassignedCount > pool.availableCount) {
      const shortfall = unassignedCount - pool.availableCount;
      return {
        blocked: true,
        shortage: true,
        error: `Code shortage: campaign has ${unassignedCount} recipients needing codes, but code pool "${pool.name}" only has ${pool.availableCount} available (short by ${shortfall}). Please add more codes before sending.`,
        needed: unassignedCount,
        available: pool.availableCount,
        shortfall
      };
    }
  }

  // Update campaign to 'sending'
  if (campaign.status !== 'sending') {
    await storage.saveCampaign({ ...campaign, status: 'sending' });
  }

  const batch = eligibleRecipients.slice(0, batchSize);
  let transporter = null;
  if (!dryRun) {
    transporter = getTransporter();
  }

  let batchSent = 0;
  let batchFailed = 0;
  let batchSkipped = 0;
  const results = [];

  for (let i = 0; i < batch.length; i++) {
    const recipient = batch[i];
    const email = recipient.email;
    const name = recipient.name || 'Student Builder';
    const university = recipient.university || 'Dronacharya College of Engineering';
    const customData = recipient.customData || {};

    // Check quota mid-batch
    if (!dryRun) {
      const currentQuota = await storage.getDailySentCount();
      if (currentQuota >= 495) {
        await storage.saveCampaign({ ...campaign, status: 'paused' });
        return {
          paused: true,
          reason: 'quota_reached',
          message: 'Daily Gmail sending quota reached mid-batch. Campaign paused safely.',
          processed: results.length,
          quota: { count: currentQuota, max: 500, remaining: 0 }
        };
      }
    }

    // A. Code Pool Assignment (if campaign is linked to a code pool)
    let assignedCode = recipient.code || null;
    if (campaign.codePoolId) {
      const codeResult = await storage.assignCode(campaign.codePoolId, campaign.id, email);
      if (!codeResult.success) {
        // Pool is short on codes! Pause campaign and mark failed
        batchFailed++;
        const errMsg = codeResult.error || 'Code pool exhausted';
        await storage.updateRecipientStatus(campaignId, email, {
          status: 'failed',
          error: errMsg
        });
        results.push({ email, name, status: 'failed', error: errMsg });
        continue;
      }
      assignedCode = codeResult.code;
    }

    // Merge code into recipient custom data for {{code}} merge tag
    const fullRecipientData = {
      ...customData,
      name,
      university,
      code: assignedCode || ''
    };

    // B. Certificate Attachment Generation
    let pdfBuffer = null;
    if (campaign.attachmentMode === 'certificate') {
      try {
        pdfBuffer = await generateCertificatePDF({
          name,
          university,
          variant: campaign.variant || 'purple'
        });
      } catch (err) {
        batchFailed++;
        await storage.updateRecipientStatus(campaignId, email, {
          status: 'failed',
          error: `PDF generation failed: ${err.message}`
        });
        if (campaign.codePoolId && assignedCode) {
          await storage.releaseCode(campaign.codePoolId, assignedCode, email);
        }
        results.push({ email, name, status: 'failed', error: err.message });
        continue;
      }
    }

    // C. Render Email
    const rendered = renderCampaignEmailHTML({
      subject: campaign.subject,
      body: campaign.body,
      recipientData: fullRecipientData,
      variant: campaign.variant || 'purple',
      attachmentMode: campaign.attachmentMode,
      replyTo: campaign.replyTo || '',
      logoUrl: 'cid:awssbglogo'
    });

    // D. Dry Run Mode
    if (dryRun) {
      batchSent++;
      await storage.updateRecipientStatus(campaignId, email, {
        status: 'dry_run',
        code: assignedCode,
        sentAt: new Date().toISOString()
      });
      results.push({
        email,
        name,
        code: assignedCode,
        status: 'dry_run',
        previewSubject: rendered.subject
      });
      continue;
    }

    // E. Real Dispatch via Gmail SMTP
    const user = (process.env.GMAIL_USER || '').trim();
    const attachments = [];
    if (fs.existsSync(LOGO_PATH)) {
      attachments.push({
        filename: 'aws-sbg-logo.png',
        path: LOGO_PATH,
        cid: 'awssbglogo',
      });
    }
    if (pdfBuffer) {
      attachments.push({
        filename: `Certificate - ${name}.pdf`,
        content: pdfBuffer,
      });
    }

    const mailOptions = {
      from: `"AWS Student Builder Group at ${university}" <${user}>`,
      to: email,
      subject: rendered.subject,
      text: rendered.plainText,
      html: rendered.html,
      attachments,
    };
    if (campaign.replyTo) {
      mailOptions.replyTo = campaign.replyTo;
    }

    const sendRes = await sendWithRetry(transporter, mailOptions);

    if (sendRes.success) {
      batchSent++;
      const sentAt = new Date().toISOString();
      await storage.updateRecipientStatus(campaignId, email, {
        status: 'sent',
        sentAt,
        code: assignedCode
      });
      await storage.addLogEntry({
        name,
        email,
        university,
        variant: campaign.variant || 'purple',
        campaignId,
        status: 'sent',
        sentAt
      });
      await storage.incrementDailySent();

      if (campaign.codePoolId && assignedCode) {
        await storage.markCodeSent(campaign.codePoolId, assignedCode, email);
      }

      results.push({ email, name, code: assignedCode, status: 'sent', sentAt });
    } else {
      batchFailed++;
      await storage.updateRecipientStatus(campaignId, email, {
        status: 'failed',
        error: sendRes.error
      });
      await storage.addLogEntry({
        name,
        email,
        university,
        variant: campaign.variant || 'purple',
        campaignId,
        status: 'failed',
        error: sendRes.error,
        sentAt: new Date().toISOString()
      });

      // Release reserved code back to pool so it isn't lost
      if (campaign.codePoolId && assignedCode) {
        await storage.releaseCode(campaign.codePoolId, assignedCode, email);
      }

      results.push({ email, name, status: 'failed', error: sendRes.error });
    }

    // Inter-message throttling delay
    if (i < batch.length - 1 && delayMs > 0) {
      await new Promise(r => setTimeout(r, delayMs));
    }
  }

  // Update total counts
  const remainingAfterBatch = eligibleRecipients.length - batch.length;
  const currentTotalSent = (campaign.sentCount || 0) + batchSent;
  const currentTotalFailed = (campaign.failedCount || 0) + batchFailed;

  await storage.saveCampaign({
    ...campaign,
    sentCount: currentTotalSent,
    failedCount: currentTotalFailed,
    status: remainingAfterBatch === 0 ? 'completed' : 'sending',
    totalRecipients: allRecipients.length
  });

  return {
    done: remainingAfterBatch === 0,
    processed: batch.length,
    sent: batchSent,
    failed: batchFailed,
    skipped: batchSkipped,
    remaining: remainingAfterBatch,
    results
  };
}

/**
 * Send a single test email to the organizer with sample merge data.
 */
async function sendTestEmail({ campaignId, targetEmail }) {
  if (!targetEmail) throw new Error('Target email is required for test send');
  const campaign = await storage.getCampaign(campaignId);
  if (!campaign) throw new Error(`Campaign "${campaignId}" not found`);

  const transporter = getTransporter();
  const sampleData = {
    name: 'Test Organizer',
    email: targetEmail,
    university: 'Dronacharya College of Engineering',
    code: 'KIRO-TEST-PREVIEW-1234',
    team: 'Cloud Innovators',
    track: 'Generative AI'
  };

  let pdfBuffer = null;
  if (campaign.attachmentMode === 'certificate') {
    pdfBuffer = await generateCertificatePDF({
      name: sampleData.name,
      university: sampleData.university,
      variant: campaign.variant || 'purple'
    });
  }

  const rendered = renderCampaignEmailHTML({
    subject: `[TEST PREVIEW] ${campaign.subject}`,
    body: campaign.body,
    recipientData: sampleData,
    variant: campaign.variant || 'purple',
    attachmentMode: campaign.attachmentMode,
    replyTo: campaign.replyTo || '',
    logoUrl: 'cid:awssbglogo'
  });

  const user = (process.env.GMAIL_USER || '').trim();
  const attachments = [];
  if (fs.existsSync(LOGO_PATH)) {
    attachments.push({
      filename: 'aws-sbg-logo.png',
      path: LOGO_PATH,
      cid: 'awssbglogo',
    });
  }
  if (pdfBuffer) {
    attachments.push({
      filename: `Certificate - ${sampleData.name}.pdf`,
      content: pdfBuffer,
    });
  }

  const mailOptions = {
    from: `"AWS Student Builder Group at ${sampleData.university}" <${user}>`,
    to: targetEmail,
    subject: rendered.subject,
    text: rendered.plainText,
    html: rendered.html,
    attachments
  };

  const res = await sendWithRetry(transporter, mailOptions);
  if (!res.success) {
    throw new Error(res.error);
  }
  return { success: true, message: `Test email successfully sent to ${targetEmail}!` };
}

/**
 * Export campaign recipients log as formula-injection safe CSV.
 */
async function exportCampaignLogCSV(campaignId) {
  const campaign = await storage.getCampaign(campaignId);
  if (!campaign) throw new Error(`Campaign "${campaignId}" not found`);

  const recipients = await storage.getRecipients(campaignId);

  const headers = ['Email', 'Name', 'University', 'Status', 'Code', 'SentAt', 'Error'];
  const rows = [headers.join(',')];

  for (const r of recipients) {
    const row = [
      `"${sanitizeCSVValue(r.email)}"`,
      `"${sanitizeCSVValue(r.name)}"`,
      `"${sanitizeCSVValue(r.university)}"`,
      `"${sanitizeCSVValue(r.status)}"`,
      `"${sanitizeCSVValue(r.code || '')}"`,
      `"${sanitizeCSVValue(r.sentAt || '')}"`,
      `"${sanitizeCSVValue(r.error || '')}"`
    ];
    rows.push(row.join(','));
  }

  return {
    filename: `campaign-${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-log.csv`,
    content: rows.join('\r\n')
  };
}

/**
 * Export code pool assignment mappings as formula-injection safe CSV.
 */
async function exportCodePoolMappingsCSV(poolId) {
  const pool = await storage.getCodePool(poolId);
  if (!pool) throw new Error(`Code pool "${poolId}" not found`);

  const mappings = await storage.getCodePoolMappings(poolId);

  const headers = ['RecipientEmail', 'Code', 'CampaignId', 'Status', 'AssignedAt'];
  const rows = [headers.join(',')];

  for (const m of mappings) {
    const row = [
      `"${sanitizeCSVValue(m.email)}"`,
      `"${sanitizeCSVValue(m.code)}"`,
      `"${sanitizeCSVValue(m.campaignId || '')}"`,
      `"${sanitizeCSVValue(m.status)}"`,
      `"${sanitizeCSVValue(m.assignedAt || '')}"`
    ];
    rows.push(row.join(','));
  }

  return {
    filename: `codepool-${pool.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-assignments.csv`,
    content: rows.join('\r\n')
  };
}

module.exports = {
  dispatchCampaignBatch,
  sendTestEmail,
  exportCampaignLogCSV,
  exportCodePoolMappingsCSV
};
