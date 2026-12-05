/**
 * Mailer — sends certificate emails via Gmail SMTP using Nodemailer.
 */

const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const path = require('path');
const { escapeHTML } = require('./security');

function findFile(relativePath) {
  const fs = require('fs');
  const candidates = [
    path.join(__dirname, '..', relativePath),
    path.join(process.cwd(), relativePath),
    path.join(__dirname, relativePath),
    path.resolve(relativePath),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

const LOGO_PATH = findFile('public/aws-sbg-logo.png');

/**
 * Dynamically get or recreate transporter with latest .env values.
 * Removes spaces from app passwords (e.g., 'abcd efgh ijkl mnop' -> 'abcdefghijklmnop').
 */
function getTransporter() {
  dotenv.config({ override: true });

  const user = (process.env.GMAIL_USER || '').trim();
  const rawPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const pass = rawPass.replace(/\s+/g, ''); // strip spaces from Google 16-char app password

  if (!user || !pass || pass === 'your-gmail-app-password-here') {
    throw new Error(
      'Gmail App Password is not configured in .env. Please create a 16-character Google App Password (at myaccount.google.com/apppasswords) and save it in .env under GMAIL_APP_PASSWORD.'
    );
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
}

/**
 * Format email message, replacing {name}, {university}, {group} placeholders.
 * Optionally escapes replacement values for HTML contexts.
 */
function formatMessage(template, { name, university }, escapeForHTML = false) {
  if (!template) return '';
  const rawName = name || '';
  const rawUni = university || 'Dronacharya College of Engineering';
  const valName = escapeForHTML ? escapeHTML(rawName) : rawName;
  const valUni = escapeForHTML ? escapeHTML(rawUni) : rawUni;
  const valGroup = `AWS Student Builder Group at ${valUni}`;

  return template
    .replace(/{name}/gi, valName)
    .replace(/{university}/gi, valUni)
    .replace(/{group}/gi, valGroup);
}

/**
 * Generate rich email HTML matching the AWS Student Builder Group branding.
 */
function getEmailHTML({ name, university, message, variant, logoUrl = 'cid:awssbglogo' }) {
  const accentColor = variant === 'green' ? '#00E88F' : '#A259FF';
  const accentLight = variant === 'green' ? 'rgba(0, 232, 143, 0.12)' : 'rgba(162, 89, 255, 0.12)';
  const uName = escapeHTML(university || 'Dronacharya College of Engineering');
  const safeName = escapeHTML(name || 'Attendee');

  let messageContent = '';
  if (message && message.trim()) {
    // Escape all raw HTML in user message, then format merge placeholders safely
    const safeRawMessage = escapeHTML(message.trim());
    const formatted = formatMessage(safeRawMessage, { name, university }, true);
    const paras = formatted
      .split(/\n\s*\n/)
      .map(p => `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #333F48;">${p.replace(/\n/g, '<br>')}</p>`)
      .join('');
    messageContent = paras;
  } else {
    messageContent = `
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #333F48;">Thank you for attending our meetup and being an active part of the <span style="color: ${accentColor}; font-weight: 600;">AWS Student Builder Group at ${uName}</span> community!</p>
      <div style="background: ${accentLight}; border-left: 4px solid ${accentColor}; padding: 14px 18px; border-radius: 0 8px 8px 0; margin: 20px 0; font-size: 14px; font-weight: 500; color: #161D29;">
        ✨ AWS Student Builder Groups Meetup Attendee
      </div>
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #333F48;">We're thrilled to present you with your official <strong>Meetup Attendee Certificate</strong>. You will find it attached to this email as a high-resolution PDF — feel free to showcase it on LinkedIn, Twitter, or add it to your builder portfolio!</p>
      <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.65; color: #333F48;">Keep building, keep innovating, and we can't wait to see you at our upcoming sessions! 🚀</p>
    `;
  }

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #161D29; background: #0D1117; margin: 0; padding: 24px 12px; }
    .container { max-width: 580px; margin: 0 auto; }
    .card { background: #ffffff; border-radius: 16px; padding: 36px 32px; box-shadow: 0 10px 30px rgba(0,0,0,0.3); border-top: 5px solid ${accentColor}; }
    .header-bar { margin-bottom: 20px; }
    .badge { display: inline-block; background: ${accentColor}; color: ${variant === 'green' ? '#161D29' : '#ffffff'}; font-size: 11px; font-weight: 700; padding: 6px 14px; border-radius: 20px; letter-spacing: 0.8px; text-transform: uppercase; }
    h1 { font-size: 24px; margin: 0 0 16px; color: #161D29; font-weight: 700; }
    p { font-size: 15px; line-height: 1.65; color: #333F48; margin: 0 0 14px; }
    .signoff { margin-top: 28px; padding-top: 18px; border-top: 1px solid #E1E4EA; color: #545B64; font-size: 14px; }
    .footer { text-align: center; margin-top: 24px; font-size: 12px; color: #879596; }
    .footer a { color: ${accentColor}; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <div class="header-bar" style="display: flex; align-items: center; gap: 12px;">
        <img src="${logoUrl}" alt="AWS Student Builder Group Logo" width="38" height="38" style="display: inline-block; vertical-align: middle; border-radius: 6px;">
        <span class="badge">AWS Student Builder Group</span>
      </div>
      <h1>Congratulations, ${safeName}!</h1>
      ${messageContent}
      <div class="signoff">
        Warm regards,<br>
        <strong>AWS Student Builder Group</strong><br>
        ${uName} Chapter
      </div>
    </div>
    <div class="footer">
      <p>Official Certificate from AWS Student Builder Group at ${uName}<br>
      Supported by <a href="https://aws.amazon.com/developer/community/students/">AWS Student Programs</a></p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Send a certificate email with PDF attachment.
 */
async function sendCertificateEmail({ name, email, university = 'Dronacharya College of Engineering', subject, message, variant = 'purple', pdfBuffer }) {
  const transporter = getTransporter();
  const senderOrgName = `AWS Student Builder Group at ${university || 'Dronacharya College of Engineering'}`;

  const formattedSubject = formatMessage(
    subject || '🎓 Your AWS Student Builder Group Meetup Attendee Certificate — Congratulations!',
    { name, university }
  );

  const attachments = [
    {
      filename: `Certificate - ${name}.pdf`,
      content: pdfBuffer,
      contentType: 'application/pdf',
    },
  ];

  // Include official logo as CID inline image
  attachments.push({
    filename: 'aws-sbg-logo.png',
    path: LOGO_PATH,
    cid: 'awssbglogo',
  });

  const mailOptions = {
    from: {
      name: senderOrgName,
      address: process.env.GMAIL_USER,
    },
    to: email,
    subject: formattedSubject,
    html: getEmailHTML({ name, university, message, variant, logoUrl: 'cid:awssbglogo' }),
    attachments,
  };

  const info = await transporter.sendMail(mailOptions);
  console.log(`  ✉️  Email sent to ${email} from "${senderOrgName}" (${info.messageId})`);
  return info;
}

module.exports = { sendCertificateEmail, getEmailHTML };
