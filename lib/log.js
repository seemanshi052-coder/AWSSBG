/**
 * lib/log.js — Audit Log Compatibility Layer
 * Thin delegate that routes calls to lib/storage.js.
 */

const storage = require('./storage');

async function getLog() {
  return await storage.getLog();
}

async function addLogEntry(entry) {
  return await storage.addLogEntry(entry);
}

async function hasBeenSent(email) {
  return await storage.hasBeenSent(email);
}

async function clearLog() {
  return await storage.clearLog();
}

module.exports = { getLog, addLogEntry, hasBeenSent, clearLog };
