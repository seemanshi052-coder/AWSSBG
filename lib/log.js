/**
 * Log — persistent JSON file log of sent certificates.
 * Tracks who's been sent a certificate to prevent duplicates.
 * Serverless-compatible with fallback to memory and tmpdir.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const LOG_PATH = isServerless
  ? path.join(os.tmpdir(), 'sent-log.json')
  : path.join(__dirname, '..', 'data', 'sent-log.json');

let memoryLog = [];

function ensureLogFile() {
  try {
    const dir = path.dirname(LOG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(LOG_PATH)) {
      fs.writeFileSync(LOG_PATH, '[]', 'utf-8');
    }
  } catch (err) {
    // If filesystem is read-only, silently rely on memoryLog
  }
}

/**
 * Get the full sent log.
 * @returns {Array<Object>}
 */
function getLog() {
  ensureLogFile();
  try {
    if (fs.existsSync(LOG_PATH)) {
      const data = fs.readFileSync(LOG_PATH, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {}
  return memoryLog;
}

/**
 * Add an entry to the log.
 * @param {Object} entry — { name, email, status, sentAt, error? }
 */
function addLogEntry(entry) {
  const log = getLog();
  log.push(entry);
  memoryLog = log;
  try {
    ensureLogFile();
    fs.writeFileSync(LOG_PATH, JSON.stringify(log, null, 2), 'utf-8');
  } catch {}
}

/**
 * Check if a certificate has already been sent to the given email.
 * @param {string} email
 * @returns {boolean}
 */
function hasBeenSent(email) {
  const log = getLog();
  return log.some(
    (entry) =>
      entry.email &&
      entry.email.toLowerCase() === email.toLowerCase() &&
      entry.status === 'sent'
  );
}

module.exports = { getLog, addLogEntry, hasBeenSent };
