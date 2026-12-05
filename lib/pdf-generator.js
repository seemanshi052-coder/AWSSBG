/**
 * PDF Generator — uses pdf-lib and Calibri font to customize the official
 * AWS Student Builder Groups Meetup Attendee certificate template.
 * Fully compatible with Vercel Serverless and local environments.
 */

const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

// Embedded fallback module ensuring templates and fonts are never missing on serverless
let embedded = null;
try {
  embedded = require('../templates/embedded-assets');
} catch (e1) {
  try {
    embedded = require(path.join(process.cwd(), 'templates', 'embedded-assets'));
  } catch (e2) {}
}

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
  // 1. Resolve Purple Template
  const cleanPurplePath = findFile('templates/clean-purple.pdf');
  if (fs.existsSync(cleanPurplePath)) {
    purpleTemplateBytes = fs.readFileSync(cleanPurplePath);
  } else if (embedded && embedded.getPurpleTemplate) {
    purpleTemplateBytes = embedded.getPurpleTemplate();
  }

  // 2. Resolve Green Template
  const cleanGreenPath = findFile('templates/clean-green.pdf');
  if (fs.existsSync(cleanGreenPath)) {
    greenTemplateBytes = fs.readFileSync(cleanGreenPath);
  } else if (embedded && embedded.getGreenTemplate) {
    greenTemplateBytes = embedded.getGreenTemplate();
  }

  // 3. Resolve Calibri Font
  const fontPath = findFile('fonts/calibri.ttf');
  if (fs.existsSync(fontPath)) {
    calibriFontBytes = fs.readFileSync(fontPath);
  } else if (embedded && embedded.getCalibriFont) {
    calibriFontBytes = embedded.getCalibriFont();
  } else {
    // Check Windows font folder if local
    const winFont = 'C:\\Windows\\Fonts\\calibri.ttf';
    if (fs.existsSync(winFont)) {
      calibriFontBytes = fs.readFileSync(winFont);
    }
  }
}

// Initial asset loading
ensureAssets();

/**
 * Generate a personalized certificate PDF.
 * @param {string|Object} options — attendee name (string) or options object
 * @param {string} options.name — attendee's display name
 * @param {string} [options.university='Dronacharya College of Engineering'] — university / club name
 * @param {string} [options.variant='purple'] — 'purple' or 'green'
 * @returns {Promise<Buffer>} — PDF as a Node.js Buffer
 */
async function generateCertificatePDF(options) {
  let name = '';
  let university = 'Dronacharya College of Engineering';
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
  let templateBytes = isGreen ? greenTemplateBytes : purpleTemplateBytes;

  // Ultimate fallback to embedded buffers
  if (!templateBytes && embedded) {
    templateBytes = isGreen ? embedded.getGreenTemplate() : embedded.getPurpleTemplate();
  }

  if (!templateBytes) {
    throw new Error(`Template not found for variant "${variant}". Please check templates/ directory.`);
  }

  const pdfDoc = await PDFDocument.load(templateBytes);

  let fontToUse;
  const fontBytes = calibriFontBytes || (embedded ? embedded.getCalibriFont() : null);

  if (fontBytes) {
    pdfDoc.registerFontkit(fontkit);
    fontToUse = await pdfDoc.embedFont(fontBytes);
  } else {
    // Fallback to standard Helvetica if font file is missing
    const { StandardFonts } = require('pdf-lib');
    fontToUse = await pdfDoc.embedFont(StandardFonts.Helvetica);
  }

  const page = pdfDoc.getPage(0);

  // 1. Draw University Name
  const uniText = String(university || 'Dronacharya College of Engineering').trim();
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
