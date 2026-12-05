/**
 * lib/campaign-renderer.js — Dynamic Merge Tag & Email Rendering Engine
 *
 * Capabilities:
 * - Arbitrary merge tag replacement: {{tag}} matched case-insensitively
 * - Strict HTML-escaping of all merged values to prevent HTML injection / XSS
 * - Official AWS Student Builder Group layout formatting
 * - Pre-flight CSV validator: detects bad emails, duplicates, missing tags
 * - Live preview generator for first N recipients
 * - Unsubscribe and Reply-To compliant footer
 */

const { parse } = require('csv-parse/sync');
const { escapeHTML } = require('./security');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Extract all unique merge tags like {{name}}, {{team}} from a text template.
 * @param {string} text
 * @returns {string[]} lowercased tag names without braces
 */
function extractMergeTags(text) {
  if (!text) return [];
  const matches = text.match(/\{\{([^{}]+)\}\}/g) || [];
  return Array.from(new Set(matches.map(m => m.replace(/[{}]/g, '').trim().toLowerCase())));
}

/**
 * Render a string by substituting merge tags with recipient data.
 * @param {string} template
 * @param {Object} data — key-value object of recipient properties
 * @param {boolean} escapeValues — whether to escape replaced values for HTML
 * @returns {string}
 */
function renderMergeTags(template, data = {}, escapeValues = false) {
  if (!template) return '';
  // Build case-insensitive lookup map
  const normalizedData = {};
  for (const [k, v] of Object.entries(data)) {
    normalizedData[k.toLowerCase().trim()] = v !== null && v !== undefined ? String(v).trim() : '';
  }

  return template.replace(/\{\{([^{}]+)\}\}/g, (match, tag) => {
    const key = tag.trim().toLowerCase();
    const val = normalizedData[key];
    if (val === undefined || val === '') {
      return match; // keep placeholder if missing
    }
    return escapeValues ? escapeHTML(val) : val;
  });
}

/**
 * Render the full branded HTML email for a campaign recipient.
 */
function renderCampaignEmailHTML({
  subject,
  body,
  recipientData,
  variant = 'purple',
  attachmentMode = 'none',
  replyTo = '',
  logoUrl = 'cid:awssbglogo'
}) {
  const accentColor = variant === 'green' ? '#00E88F' : '#A259FF';
  const accentLight = variant === 'green' ? 'rgba(0, 232, 143, 0.12)' : 'rgba(162, 89, 255, 0.12)';
  const uName = escapeHTML(recipientData.university || 'Dronacharya College of Engineering');
  const recipientName = escapeHTML(recipientData.name || 'Student Builder');

  // Render subject (plain text, no HTML escape)
  const renderedSubject = renderMergeTags(subject, recipientData, false);

  // Render body (HTML escaped values)
  const safeBodyTemplate = escapeHTML(body || '');
  const renderedBody = renderMergeTags(safeBodyTemplate, recipientData, true);

  // Convert paragraphs
  const paras = renderedBody
    .split(/\n\s*\n/)
    .map(p => `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #333F48;">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');

  // Optional attachment note
  let attachmentBanner = '';
  if (attachmentMode === 'certificate') {
    attachmentBanner = `
      <div style="background: ${accentLight}; border-left: 4px solid ${accentColor}; padding: 14px 18px; border-radius: 0 8px 8px 0; margin: 20px 0; font-size: 14px; font-weight: 500; color: #161D29;">
        🎓 Your official Meetup Attendee Certificate is attached to this email as a PDF.
      </div>
    `;
  }

  // Footer unsubscribe / reply notice
  const replyNotice = replyTo
    ? `<p style="margin: 8px 0 0; font-size: 12px; color: #879596;">Questions or updates? Reply directly to this email or contact <a href="mailto:${escapeHTML(replyTo)}" style="color: ${accentColor};">${escapeHTML(replyTo)}</a>.</p>`
    : `<p style="margin: 8px 0 0; font-size: 12px; color: #879596;">Reply to this email if you'd like to stop receiving updates from us.</p>`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #161D29; background: #0D1117; margin: 0; padding: 24px 12px; }
    .container { max-width: 580px; margin: 0 auto; }
    .card { background: #ffffff; border-radius: 16px; padding: 36px 32px; box-shadow: 0 10px 30px rgba(0,0,0,0.3); border-top: 5px solid ${accentColor}; }
    .header-bar { margin-bottom: 20px; display: flex; align-items: center; gap: 12px; }
    .badge { display: inline-block; background: ${accentColor}; color: ${variant === 'green' ? '#161D29' : '#ffffff'}; font-size: 11px; font-weight: 700; padding: 6px 14px; border-radius: 20px; letter-spacing: 0.8px; text-transform: uppercase; }
    h1 { font-size: 22px; margin: 0 0 18px; color: #161D29; font-weight: 700; }
    .signoff { margin-top: 28px; padding-top: 18px; border-top: 1px solid #E1E4EA; color: #545B64; font-size: 14px; }
    .footer { text-align: center; margin-top: 24px; font-size: 12px; color: #879596; line-height: 1.5; }
    .footer a { color: ${accentColor}; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <div class="header-bar">
        <img src="${logoUrl}" alt="AWS Student Builder Group Logo" width="38" height="38" style="display: inline-block; vertical-align: middle; border-radius: 6px;">
        <span class="badge">AWS Student Builder Group</span>
      </div>
      <h1>Hello, ${recipientName}!</h1>
      ${attachmentBanner}
      ${paras}
      <div class="signoff">
        Warm regards,<br>
        <strong>AWS Student Builder Group</strong><br>
        ${uName} Chapter
      </div>
    </div>
    <div class="footer">
      <p>AWS Student Builder Group at ${uName}<br>
      Supported by <a href="https://aws.amazon.com/developer/community/students/">AWS Student Programs</a></p>
      ${replyNotice}
    </div>
  </div>
</body>
</html>`;

  return {
    subject: renderedSubject,
    html,
    plainText: renderMergeTags(body, recipientData, false)
  };
}

/**
 * Pre-flight validation of CSV roster against template requirements.
 * Checks for:
 * - Missing Email column
 * - Invalid email formats
 * - Duplicates
 * - Missing merge tags required by template
 * Returns first 5 rendered email previews.
 */
function validateAndPreviewRoster({
  csvContent,
  subject = '',
  body = '',
  attachmentMode = 'none',
  variant = 'purple',
  replyTo = ''
}) {
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  if (!records || records.length === 0) {
    throw new Error('CSV is empty or could not be parsed.');
  }

  // Find Email column
  const firstRow = records[0];
  const emailKey = Object.keys(firstRow).find(k => k.toLowerCase() === 'email');
  if (!emailKey) {
    throw new Error(
      `CSV must contain an "Email" column. Found columns: ${Object.keys(firstRow).join(', ')}`
    );
  }

  // Find Name column (optional fallback)
  const nameKey = Object.keys(firstRow).find(k => k.toLowerCase() === 'name');

  const requiredTags = Array.from(new Set([...extractMergeTags(subject), ...extractMergeTags(body)]));

  const validRecipients = [];
  const errors = [];
  const seenEmails = new Set();

  for (let i = 0; i < records.length; i++) {
    const row = records[i];
    const rowNumber = i + 2; // +1 for 0-index, +1 for header row
    const rawEmail = (row[emailKey] || '').trim();
    const normalizedEmail = rawEmail.toLowerCase();

    // Check empty or invalid email
    if (!rawEmail) {
      errors.push({ row: rowNumber, error: 'Missing email address' });
      continue;
    }
    if (!EMAIL_REGEX.test(rawEmail)) {
      errors.push({ row: rowNumber, email: rawEmail, error: 'Invalid email format' });
      continue;
    }

    // Check duplicate
    if (seenEmails.has(normalizedEmail)) {
      errors.push({ row: rowNumber, email: rawEmail, error: 'Duplicate email in CSV' });
      continue;
    }
    seenEmails.add(normalizedEmail);

    // Build recipient data object
    const recipientData = {
      email: rawEmail,
      name: nameKey && row[nameKey] ? row[nameKey].trim() : '',
      university: row.university || row.University || 'Dronacharya College of Engineering',
      ...row
    };

    // Check missing merge tags (ignore {{code}} as that's populated at send time)
    const missingTags = requiredTags.filter(tag => {
      if (tag === 'code') return false; // Handled by code pool
      const val = recipientData[tag] || recipientData[Object.keys(recipientData).find(k => k.toLowerCase() === tag)];
      return val === undefined || val === '';
    });

    if (missingTags.length > 0) {
      errors.push({
        row: rowNumber,
        email: rawEmail,
        error: `Missing merge tag values: ${missingTags.map(t => '{{' + t + '}}').join(', ')}`
      });
      // Still include in valid list so user can choose to send or fix
    }

    validRecipients.push({
      email: rawEmail,
      name: recipientData.name,
      university: recipientData.university,
      customData: recipientData,
      status: 'pending'
    });
  }

  // Generate previews for first 5 valid recipients
  const previews = validRecipients.slice(0, 5).map(r => {
    const rendered = renderCampaignEmailHTML({
      subject,
      body,
      recipientData: { ...r.customData, code: 'KIRO-SAMPLE-XXXX' },
      variant,
      attachmentMode,
      replyTo,
      logoUrl: '/aws-sbg-logo.png'
    });
    return {
      email: r.email,
      name: r.name,
      subject: rendered.subject,
      htmlPreview: rendered.html,
      plainText: rendered.plainText
    };
  });

  return {
    totalRows: records.length,
    validCount: validRecipients.length,
    errorCount: errors.length,
    columns: Object.keys(firstRow),
    requiredTags,
    errors,
    validRecipients,
    previews
  };
}

module.exports = {
  extractMergeTags,
  renderMergeTags,
  renderCampaignEmailHTML,
  validateAndPreviewRoster
};

