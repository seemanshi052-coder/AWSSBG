/**
 * PDF Generator — uses pdf-lib and Calibri font to customize the official
 * AWS Student Builder Groups Meetup Attendee certificate template.
 * Fully compatible with Vercel Serverless and local environments.
 */

const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

// Helper to resolve files across local, nested, or Vercel serverless directories
function findFile(relativePath) {
  const candidates = [
    path.join(__dirname, '..', relativePath),
    path.join(process.cwd(), relativePath),
    path.join(__dirname, relativePath),
    path.resolve(relativePath),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

let purpleTemplateBytes = null;
let greenTemplateBytes = null;
let calibriFontBytes = null;

function ensureAssets() {
  const fontPath = findFile('fonts/calibri.ttf');
  if (fs.existsSync(fontPath)) {
    calibriFontBytes = fs.readFileSync(fontPath);
  } else {
    // Fallback: check Windows font folder if local
    const winFont = 'C:\\Windows\\Fonts\\calibri.ttf';
    if (fs.existsSync(winFont)) {
      calibriFontBytes = fs.readFileSync(winFont);
    }
  }

  const cleanPurplePath = findFile('templates/clean-purple.pdf');
  const cleanGreenPath = findFile('templates/clean-green.pdf');

  if (fs.existsSync(cleanPurplePath)) {
    purpleTemplateBytes = fs.readFileSync(cleanPurplePath);
  }
  if (fs.existsSync(cleanGreenPath)) {
    greenTemplateBytes = fs.readFileSync(cleanGreenPath);
  }
}

// Initial asset loading
ensureAssets();

/**
 * Generate a personalized certificate PDF.
 * @param {string|Object} options — attendee name (string) or options object
 * @param {string} options.name — attendee's display name
 * @param {string} [options.university='JIS University'] — university / club name
 * @param {string} [options.variant='purple'] — 'purple' or 'green'
 * @returns {Promise<Buffer>} — PDF as a Node.js Buffer
 */
async function generateCertificatePDF(options) {
  let name = '';
  let university = 'JIS University';
  let variant = 'purple';

  if (typeof options === 'string') {
    name = options;
  } else if (options && typeof options === 'object') {
    name = options.name || '';
    if (options.university) university = options.university;
    if (options.variant) variant = options.variant.toLowerCase();
  }

  if (!purpleTemplateBytes || !greenTemplateBytes || !calibriFontBytes) {
    ensureAssets();
  }

  const isGreen = variant === 'green';
  const templateBytes = isGreen ? greenTemplateBytes : purpleTemplateBytes;

  if (!templateBytes) {
    throw new Error(`Template not found for variant "${variant}". Please check templates/ directory.`);
  }

  const pdfDoc = await PDFDocument.load(templateBytes);

  let fontToUse;
  if (calibriFontBytes) {
    pdfDoc.registerFontkit(fontkit);
    fontToUse = await pdfDoc.embedFont(calibriFontBytes);
  } else {
    // Fallback to standard Helvetica if font file is missing
    const { StandardFonts } = require('pdf-lib');
    fontToUse = await pdfDoc.embedFont(StandardFonts.Helvetica);
  }

  const page = pdfDoc.getPage(0);

  // 1. Draw University Name
  const uniText = String(university || 'JIS University').trim();
  const uniFontSize = 12;
  const uniWidth = fontToUse.widthOfTextAtSize(uniText, uniFontSize);
  const uniX = 235.65 - (uniWidth / 2);
  const uniY = isGreen ? 382.4 : 381.4;

  page.drawText(uniText, {
    x: Math.max(42, uniX),
    y: uniY,
    size: uniFontSize,
    font: fontToUse,
    color: rgb(0, 0, 0),
  });

  // 2. Draw Student Name
  const studentText = String(name || '').trim();
  let studentFontSize = 22;
  let studentWidth = fontToUse.widthOfTextAtSize(studentText, studentFontSize);

  const maxAvailableWidth = 350;
  if (studentWidth > maxAvailableWidth) {
    studentFontSize = Math.max(13, Math.floor(studentFontSize * (maxAvailableWidth / studentWidth)));
    studentWidth = fontToUse.widthOfTextAtSize(studentText, studentFontSize);
  }

  const studentX = 621.5 - (studentWidth / 2);
  const studentY = 219.1;

  page.drawText(studentText, {
    x: studentX,
    y: studentY,
    size: studentFontSize,
    font: fontToUse,
    color: isGreen ? rgb(1, 1, 1) : rgb(0, 0, 0),
  });

  const finalPdfBytes = await pdfDoc.save();
  return Buffer.from(finalPdfBytes);
}

module.exports = { generateCertificatePDF };
