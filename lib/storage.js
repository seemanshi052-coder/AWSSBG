/**
 * lib/storage.js — Persistent Storage Engine for AWSSBG
 *
 * Implements a swappable storage module supporting:
 * 1. Upstash Redis REST (production & Vercel serverless)
 * 2. Local File / Memory store (fallback for offline & local development)
 *
 * Entities managed:
 * - Campaigns
 * - Recipients (per-recipient send status: pending, reserved, sent, failed, skipped)
 * - Code Pools (atomic code reservations, sent confirmation, failure release)
 * - Templates (pre-seeded + custom templates)
 * - Daily Quota counter (rolling 24h Gmail sent tracker)
 * - Sent Audit Log (backward compatible, auto-migrates data/sent-log.json)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { Redis } = require('@upstash/redis');

// Local storage paths
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const LOCAL_STORE_FILE = isServerless
  ? path.join(os.tmpdir(), 'awssbg-store.json')
  : path.join(__dirname, '..', 'data', 'awssbg-store.json');
const LEGACY_LOG_FILE = isServerless
  ? path.join(os.tmpdir(), 'sent-log.json')
  : path.join(__dirname, '..', 'data', 'sent-log.json');

// Default seeded templates
const SEED_TEMPLATES = [
  {
    id: 'tpl_cert_purple',
    name: 'Official Attendee Certificate (Purple)',
    category: 'certificate',
    subject: '🎓 Your AWS Student Builder Group Meetup Attendee Certificate — Congratulations!',
    attachmentMode: 'certificate',
    variant: 'purple',
    body: `Thank you for attending our meetup and being an active part of the AWS Student Builder Group at {{university}} community!

We're thrilled to present you with your official Meetup Attendee Certificate. You will find it attached to this email as a high-resolution PDF — feel free to showcase it on LinkedIn or add it to your builder portfolio!

Keep building, keep innovating, and we can't wait to see you at our upcoming sessions! 🚀`
  },
  {
    id: 'tpl_cert_green',
    name: 'Official Attendee Certificate (Green)',
    category: 'certificate',
    subject: '🎓 Your AWS Student Builder Group Meetup Attendee Certificate — Congratulations!',
    attachmentMode: 'certificate',
    variant: 'green',
    body: `Thank you for attending our meetup and being an active part of the AWS Student Builder Group at {{university}} community!

We're thrilled to present you with your official Meetup Attendee Certificate. You will find it attached to this email as a high-resolution PDF.

Keep building, keep innovating, and see you at our next workshop! 🚀`
  },
  {
    id: 'tpl_event_invite',
    name: 'Event Invite: AWS Workshop / Meetup',
    category: 'event',
    subject: '🚀 Invitation: Upcoming AWS Student Builder Group Meetup at {{university}}',
    attachmentMode: 'none',
    variant: 'purple',
    body: `Hi {{name}},

You're invited to our next hands-on session with the AWS Student Builder Group at {{university}}!

📅 Date: {{date}}
⏰ Time: {{time}}
📍 Venue / Link: {{venue}}

Join us for interactive cloud demos, architectural deep-dives, and networking with fellow student builders.

Please confirm your attendance. We look forward to seeing you there!`
  },
  {
    id: 'tpl_event_reminder',
    name: 'Event Reminder: Tomorrow\'s Session',
    category: 'event',
    subject: '⏰ Reminder: AWS Student Builder Group Meetup is Tomorrow!',
    attachmentMode: 'none',
    variant: 'purple',
    body: `Hi {{name}},

This is a quick reminder that our AWS Student Builder Group session is happening tomorrow!

📍 Venue: {{venue}}
⏰ Time: {{time}}

Make sure your laptops are charged and your AWS Builder ID is ready. See you soon!`
  },
  {
    id: 'tpl_thank_you',
    name: 'Thank-you + Feedback Form',
    category: 'event',
    subject: '🙏 Thank you for attending our AWS Student Builder Group Meetup!',
    attachmentMode: 'none',
    variant: 'purple',
    body: `Hi {{name}},

Thank you so much for joining us at our recent meetup at {{university}}! We hope you enjoyed the talks and live demos.

We would love to get your feedback so we can make our next events even better:
👉 Feedback Form: {{feedback_link}}

Stay connected with the community and keep building! 🚀`
  },
  {
    id: 'tpl_hackathon',
    name: 'Hackathon Update & Guidelines',
    category: 'hackathon',
    subject: '⚡ Hackathon Update: Important Guidelines for Team {{team}}',
    attachmentMode: 'none',
    variant: 'green',
    body: `Hello {{name}},

Here is an important update for team {{team}} participating in our AWS Builder Hackathon.

🚀 Track: {{track}}
📋 Submission Deadline: {{deadline}}
🔗 Project Dashboard: {{dashboard_url}}

Mentors will be available in the discord/slack channel for cloud architecture consultations. Build something amazing!`
  },
  {
    id: 'tpl_code_delivery',
    name: 'One-Time Code Delivery (Kiro / AWS Credits)',
    category: 'codes',
    subject: '🔑 Your Exclusive AWS Voucher / Kiro Access Code',
    attachmentMode: 'none',
    variant: 'green',
    body: `Hi {{name}},

Here is your exclusive, one-time redemption code from the AWS Student Builder Group at {{university}}:

✨ Your Unique Code: {{code}}

Redemption Instructions:
1. Visit {{redemption_url}}
2. Sign in with your builder account.
3. Enter your unique code shown above.
4. Note: This code is strictly single-use and expires on {{expiry_date}}.

If you encounter any issues redeeming, simply reply to this email.`
  }
];

// ─────────────────────────────────────────────────────────────────────────────
// LOCAL FILE / IN-MEMORY STORE IMPLEMENTATION
// ─────────────────────────────────────────────────────────────────────────────
let localStore = null;

function loadLocalStore() {
  if (localStore) return localStore;
  try {
    const dir = path.dirname(LOCAL_STORE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(LOCAL_STORE_FILE)) {
      const data = fs.readFileSync(LOCAL_STORE_FILE, 'utf-8');
      localStore = JSON.parse(data);
    }
  } catch {}

  if (!localStore || typeof localStore !== 'object') {
    localStore = {
      campaigns: {},
      recipients: {},     // campaignId -> { email -> recipient }
      codePools: {},      // poolId -> { id, name, createdAt, totalCount }
      codeAvailable: {},  // poolId -> [codes]
      codeAssigned: {},   // poolId -> { code -> { email, campaignId, status, assignedAt } }
      codeByEmail: {},    // poolId -> { email -> code }
      templates: {},      // templateId -> template
      sentLog: [],
      sentEmails: {},     // email -> true
      dailyQuota: {},     // YYYY-MM-DD -> count
    };
  }

  // Seed default templates if not present
  for (const tpl of SEED_TEMPLATES) {
    if (!localStore.templates[tpl.id]) {
      localStore.templates[tpl.id] = tpl;
    }
  }

  return localStore;
}

function saveLocalStore() {
  if (!localStore) return;
  try {
    const dir = path.dirname(LOCAL_STORE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(LOCAL_STORE_FILE, JSON.stringify(localStore, null, 2), 'utf-8');
  } catch {}
}

// ─────────────────────────────────────────────────────────────────────────────
// STORAGE ENGINE INITIALIZATION
// ─────────────────────────────────────────────────────────────────────────────
let redisClient = null;
let storageEngineType = 'local';
let isInitialized = false;

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

async function initStorage() {
  if (isInitialized) return storageEngineType;

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (redisUrl && redisToken && !redisUrl.includes('placeholder')) {
    try {
      redisClient = new Redis({ url: redisUrl, token: redisToken });
      // Test ping
      await redisClient.ping();
      storageEngineType = 'redis';
      console.log('✅ Persistent Storage: Connected to Upstash Redis via REST.');
    } catch (err) {
      console.warn('⚠️ Upstash Redis connection failed, falling back to local storage:', err.message);
      redisClient = null;
      storageEngineType = 'local';
    }
  } else {
    storageEngineType = 'local';
    console.log('ℹ️ Persistent Storage: Using local file/in-memory store (Upstash credentials not configured).');
  }

  loadLocalStore();

  // Run legacy migration if needed
  await migrateLegacySentLog();

  isInitialized = true;
  return storageEngineType;
}

function getStorageType() {
  return storageEngineType;
}

// ─────────────────────────────────────────────────────────────────────────────
// MIGRATION FROM LEGACY sent-log.json
// ─────────────────────────────────────────────────────────────────────────────
async function migrateLegacySentLog() {
  try {
    let legacyEntries = [];
    if (fs.existsSync(LEGACY_LOG_FILE)) {
      const content = fs.readFileSync(LEGACY_LOG_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) legacyEntries = parsed;
    }

    if (legacyEntries.length === 0) return;

    if (storageEngineType === 'redis' && redisClient) {
      const existingLen = await redisClient.llen('awssbg:sent_log');
      if (existingLen === 0) {
        console.log(`🔄 Migrating ${legacyEntries.length} legacy sent-log records into Upstash Redis...`);
        for (const entry of legacyEntries) {
          await redisClient.rpush('awssbg:sent_log', JSON.stringify(entry));
          if (entry.email && entry.status === 'sent') {
            await redisClient.sadd('awssbg:sent_emails', entry.email.toLowerCase());
          }
        }
        console.log('✅ Migration to Upstash Redis complete.');
      }
    } else {
      const store = loadLocalStore();
      if (store.sentLog.length === 0) {
        console.log(`🔄 Migrating ${legacyEntries.length} legacy sent-log records into local store...`);
        store.sentLog = [...legacyEntries];
        for (const entry of legacyEntries) {
          if (entry.email && entry.status === 'sent') {
            store.sentEmails[entry.email.toLowerCase()] = true;
          }
        }
        saveLocalStore();
        console.log('✅ Migration to local store complete.');
      }
    }
  } catch (err) {
    console.error('Migration warning (non-fatal):', err.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SENT LOG & AUDIT LOG API
// ─────────────────────────────────────────────────────────────────────────────
async function getLog() {
  await initStorage();
  if (storageEngineType === 'redis' && redisClient) {
    try {
      const items = await redisClient.lrange('awssbg:sent_log', 0, -1);
      return items.map(item => (typeof item === 'string' ? JSON.parse(item) : item));
    } catch (err) {
      console.error('Redis getLog error:', err.message);
      return loadLocalStore().sentLog;
    }
  }
  return loadLocalStore().sentLog;
}

async function addLogEntry(entry) {
  await initStorage();
  const safeEntry = {
    name: entry.name || '',
    email: entry.email || '',
    university: entry.university || 'Dronacharya College of Engineering',
    variant: entry.variant || 'purple',
    status: entry.status || 'sent',
    campaignId: entry.campaignId || null,
    error: entry.error || null,
    sentAt: entry.sentAt || new Date().toISOString()
  };

  if (storageEngineType === 'redis' && redisClient) {
    try {
      await redisClient.rpush('awssbg:sent_log', JSON.stringify(safeEntry));
      if (safeEntry.email && safeEntry.status === 'sent') {
        await redisClient.sadd('awssbg:sent_emails', safeEntry.email.toLowerCase());
      }
    } catch (err) {
      console.error('Redis addLogEntry error:', err.message);
    }
  }

  // Also maintain local store copy
  const store = loadLocalStore();
  store.sentLog.push(safeEntry);
  if (safeEntry.email && safeEntry.status === 'sent') {
    store.sentEmails[safeEntry.email.toLowerCase()] = true;
  }
  saveLocalStore();

  return safeEntry;
}

async function hasBeenSent(email) {
  if (!email) return false;
  await initStorage();
  const normalized = email.toLowerCase().trim();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const isMember = await redisClient.sismember('awssbg:sent_emails', normalized);
      return Boolean(isMember);
    } catch (err) {
      console.error('Redis hasBeenSent error:', err.message);
    }
  }

  const store = loadLocalStore();
  return Boolean(store.sentEmails[normalized]);
}

async function clearLog() {
  await initStorage();
  if (storageEngineType === 'redis' && redisClient) {
    try {
      await redisClient.del('awssbg:sent_log');
      await redisClient.del('awssbg:sent_emails');
    } catch (err) {
      console.error('Redis clearLog error:', err.message);
    }
  }
  const store = loadLocalStore();
  store.sentLog = [];
  store.sentEmails = {};
  saveLocalStore();
  return { success: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// DAILY QUOTA MONITOR (Personal Gmail ~500/day limit)
// ─────────────────────────────────────────────────────────────────────────────
async function getDailySentCount() {
  await initStorage();
  const today = getTodayKey();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const count = await redisClient.get(`awssbg:quota:${today}`);
      return parseInt(count || '0', 10);
    } catch (err) {
      console.error('Redis quota get error:', err.message);
    }
  }

  const store = loadLocalStore();
  return store.dailyQuota[today] || 0;
}

async function incrementDailySent() {
  await initStorage();
  const today = getTodayKey();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const count = await redisClient.incr(`awssbg:quota:${today}`);
      // Expire key after 48 hours
      await redisClient.expire(`awssbg:quota:${today}`, 172800);
      return count;
    } catch (err) {
      console.error('Redis quota incr error:', err.message);
    }
  }

  const store = loadLocalStore();
  store.dailyQuota[today] = (store.dailyQuota[today] || 0) + 1;
  saveLocalStore();
  return store.dailyQuota[today];
}

async function checkDailyQuota(max = 500) {
  const count = await getDailySentCount();
  const remaining = Math.max(0, max - count);
  return {
    count,
    max,
    remaining,
    warning: count >= 450,
    exceeded: count >= max
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGNS API
// ─────────────────────────────────────────────────────────────────────────────
async function saveCampaign(campaign) {
  await initStorage();
  const now = new Date().toISOString();
  const id = campaign.id || `camp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record = {
    id,
    name: campaign.name || 'Untitled Campaign',
    subject: campaign.subject || '',
    body: campaign.body || '',
    plainText: campaign.plainText || '',
    attachmentMode: campaign.attachmentMode || 'none', // 'none' | 'certificate'
    variant: campaign.variant || 'purple',
    replyTo: campaign.replyTo || '',
    codePoolId: campaign.codePoolId || null,
    totalRecipients: campaign.totalRecipients || 0,
    sentCount: campaign.sentCount || 0,
    failedCount: campaign.failedCount || 0,
    status: campaign.status || 'draft', // 'draft' | 'sending' | 'completed' | 'paused'
    createdAt: campaign.createdAt || now,
    updatedAt: now,
  };

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hset('awssbg:campaigns', { [id]: JSON.stringify(record) });
  }

  const store = loadLocalStore();
  store.campaigns[id] = record;
  saveLocalStore();
  return record;
}

async function getCampaign(id) {
  if (!id) return null;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const data = await redisClient.hget('awssbg:campaigns', id);
      if (data) return typeof data === 'string' ? JSON.parse(data) : data;
    } catch (err) {
      console.error('Redis getCampaign error:', err.message);
    }
  }

  const store = loadLocalStore();
  return store.campaigns[id] || null;
}

async function listCampaigns() {
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const all = await redisClient.hgetall('awssbg:campaigns');
      if (all) {
        return Object.values(all)
          .map(item => (typeof item === 'string' ? JSON.parse(item) : item))
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      }
    } catch (err) {
      console.error('Redis listCampaigns error:', err.message);
    }
  }

  const store = loadLocalStore();
  return Object.values(store.campaigns).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function deleteCampaign(id) {
  if (!id) return false;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hdel('awssbg:campaigns', id);
    await redisClient.del(`awssbg:recipients:${id}`);
  }

  const store = loadLocalStore();
  delete store.campaigns[id];
  delete store.recipients[id];
  saveLocalStore();
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN RECIPIENTS API (Per-recipient state tracking for mass sends)
// ─────────────────────────────────────────────────────────────────────────────
async function saveRecipients(campaignId, recipientsList) {
  await initStorage();
  const map = {};
  for (const r of recipientsList) {
    const email = (r.email || '').toLowerCase().trim();
    if (!email) continue;
    map[email] = {
      email,
      name: r.name || '',
      university: r.university || 'Dronacharya College of Engineering',
      customData: r.customData || {},
      status: r.status || 'pending', // 'pending' | 'reserved' | 'sent' | 'failed' | 'skipped'
      code: r.code || null,
      error: r.error || null,
      sentAt: r.sentAt || null,
    };
  }

  if (storageEngineType === 'redis' && redisClient) {
    const entries = {};
    for (const [email, obj] of Object.entries(map)) {
      entries[email] = JSON.stringify(obj);
    }
    if (Object.keys(entries).length > 0) {
      await redisClient.hset(`awssbg:recipients:${campaignId}`, entries);
    }
  }

  const store = loadLocalStore();
  store.recipients[campaignId] = map;
  saveLocalStore();

  return Object.values(map);
}

async function getRecipients(campaignId) {
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const all = await redisClient.hgetall(`awssbg:recipients:${campaignId}`);
      if (all) {
        return Object.values(all).map(item => (typeof item === 'string' ? JSON.parse(item) : item));
      }
    } catch (err) {
      console.error('Redis getRecipients error:', err.message);
    }
  }

  const store = loadLocalStore();
  return Object.values(store.recipients[campaignId] || {});
}

async function updateRecipientStatus(campaignId, email, update) {
  await initStorage();
  const normEmail = email.toLowerCase().trim();

  let existing = null;
  if (storageEngineType === 'redis' && redisClient) {
    const raw = await redisClient.hget(`awssbg:recipients:${campaignId}`, normEmail);
    if (raw) existing = typeof raw === 'string' ? JSON.parse(raw) : raw;
  }
  if (!existing) {
    const store = loadLocalStore();
    existing = store.recipients[campaignId]?.[normEmail] || { email: normEmail };
  }

  const updated = { ...existing, ...update };

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hset(`awssbg:recipients:${campaignId}`, {
      [normEmail]: JSON.stringify(updated)
    });
  }

  const store = loadLocalStore();
  if (!store.recipients[campaignId]) store.recipients[campaignId] = {};
  store.recipients[campaignId][normEmail] = updated;
  saveLocalStore();

  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// CODE POOLS API (Atomic allocation, idempotency, failure release)
// ─────────────────────────────────────────────────────────────────────────────
async function createCodePool({ name, codes }) {
  await initStorage();
  const id = `pool_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  // Trim, reject duplicates and blanks
  const cleanedCodes = Array.from(
    new Set(
      codes
        .map(c => String(c).trim())
        .filter(c => c.length > 0)
    )
  );

  const poolMeta = {
    id,
    name: name || 'Code Pool',
    totalCount: cleanedCodes.length,
    createdAt: new Date().toISOString()
  };

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hset('awssbg:codepools', { [id]: JSON.stringify(poolMeta) });
    if (cleanedCodes.length > 0) {
      await redisClient.sadd(`awssbg:codepool:${id}:available`, ...cleanedCodes);
    }
  }

  const store = loadLocalStore();
  store.codePools[id] = poolMeta;
  store.codeAvailable[id] = [...cleanedCodes];
  store.codeAssigned[id] = {};
  store.codeByEmail[id] = {};
  saveLocalStore();

  return { ...poolMeta, availableCount: cleanedCodes.length, usedCount: 0 };
}

async function listCodePools() {
  await initStorage();
  const pools = [];

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const all = await redisClient.hgetall('awssbg:codepools');
      if (all) {
        for (const raw of Object.values(all)) {
          const meta = typeof raw === 'string' ? JSON.parse(raw) : raw;
          const availableCount = await redisClient.scard(`awssbg:codepool:${meta.id}:available`);
          const assignedCount = await redisClient.hlen(`awssbg:codepool:${meta.id}:assigned`);
          pools.push({
            ...meta,
            availableCount: availableCount || 0,
            usedCount: assignedCount || 0,
          });
        }
        return pools.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      }
    } catch (err) {
      console.error('Redis listCodePools error:', err.message);
    }
  }

  const store = loadLocalStore();
  for (const meta of Object.values(store.codePools)) {
    const available = store.codeAvailable[meta.id] || [];
    const assigned = Object.keys(store.codeAssigned[meta.id] || {}).length;
    pools.push({
      ...meta,
      availableCount: available.length,
      usedCount: assigned
    });
  }
  return pools.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function getCodePool(id) {
  if (!id) return null;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const raw = await redisClient.hget('awssbg:codepools', id);
      if (!raw) return null;
      const meta = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const availableCount = await redisClient.scard(`awssbg:codepool:${id}:available`);
      const assignedCount = await redisClient.hlen(`awssbg:codepool:${id}:assigned`);
      return {
        ...meta,
        availableCount: availableCount || 0,
        usedCount: assignedCount || 0,
      };
    } catch (err) {
      console.error('Redis getCodePool error:', err.message);
    }
  }

  const store = loadLocalStore();
  const meta = store.codePools[id];
  if (!meta) return null;
  const available = store.codeAvailable[id] || [];
  const assigned = Object.keys(store.codeAssigned[id] || {}).length;
  return {
    ...meta,
    availableCount: available.length,
    usedCount: assigned
  };
}

async function deleteCodePool(id) {
  if (!id) return false;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hdel('awssbg:codepools', id);
    await redisClient.del(`awssbg:codepool:${id}:available`);
    await redisClient.del(`awssbg:codepool:${id}:assigned`);
    await redisClient.del(`awssbg:codepool:${id}:by_email`);
  }

  const store = loadLocalStore();
  delete store.codePools[id];
  delete store.codeAvailable[id];
  delete store.codeAssigned[id];
  delete store.codeByEmail[id];
  saveLocalStore();
  return true;
}

/**
 * Atomically assign a code to a recipient.
 * 1. Checks if recipient already has an assigned code in this pool -> returns existing (idempotent)
 * 2. Pops an unused code atomically (SPOP in Redis, O(1) synchronous pop in local store)
 * 3. Records assignment status as 'reserved'
 */
async function assignCode(poolId, campaignId, email) {
  await initStorage();
  const normEmail = email.toLowerCase().trim();

  // 1. Check if recipient already has an assigned code
  if (storageEngineType === 'redis' && redisClient) {
    try {
      const existingCode = await redisClient.hget(`awssbg:codepool:${poolId}:by_email`, normEmail);
      if (existingCode) {
        return { success: true, code: existingCode, reused: true };
      }

      // Pop code atomically
      const code = await redisClient.spop(`awssbg:codepool:${poolId}:available`);
      if (!code) {
        return { success: false, error: 'Shortage: No available codes left in pool', shortfall: 1 };
      }

      // Record reservation
      const assignment = {
        email: normEmail,
        campaignId,
        status: 'reserved',
        assignedAt: new Date().toISOString()
      };
      await redisClient.hset(`awssbg:codepool:${poolId}:assigned`, { [code]: JSON.stringify(assignment) });
      await redisClient.hset(`awssbg:codepool:${poolId}:by_email`, { [normEmail]: code });

      return { success: true, code, reserved: true };
    } catch (err) {
      console.error('Redis assignCode error:', err.message);
      return { success: false, error: err.message };
    }
  }

  // Local fallback
  const store = loadLocalStore();
  if (!store.codeByEmail[poolId]) store.codeByEmail[poolId] = {};
  if (!store.codeAssigned[poolId]) store.codeAssigned[poolId] = {};
  if (!store.codeAvailable[poolId]) store.codeAvailable[poolId] = [];

  const existingCode = store.codeByEmail[poolId][normEmail];
  if (existingCode) {
    return { success: true, code: existingCode, reused: true };
  }

  if (store.codeAvailable[poolId].length === 0) {
    return { success: false, error: 'Shortage: No available codes left in pool', shortfall: 1 };
  }

  const code = store.codeAvailable[poolId].pop();
  store.codeByEmail[poolId][normEmail] = code;
  store.codeAssigned[poolId][code] = {
    email: normEmail,
    campaignId,
    status: 'reserved',
    assignedAt: new Date().toISOString()
  };
  saveLocalStore();

  return { success: true, code, reserved: true };
}

/**
 * Confirm code was sent with email.
 */
async function markCodeSent(poolId, code, email) {
  await initStorage();
  const normEmail = email.toLowerCase().trim();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const raw = await redisClient.hget(`awssbg:codepool:${poolId}:assigned`, code);
      const assignment = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
      assignment.status = 'sent';
      assignment.sentAt = new Date().toISOString();
      await redisClient.hset(`awssbg:codepool:${poolId}:assigned`, { [code]: JSON.stringify(assignment) });
      return true;
    } catch (err) {
      console.error('Redis markCodeSent error:', err.message);
    }
  }

  const store = loadLocalStore();
  if (store.codeAssigned[poolId]?.[code]) {
    store.codeAssigned[poolId][code].status = 'sent';
    store.codeAssigned[poolId][code].sentAt = new Date().toISOString();
    saveLocalStore();
  }
  return true;
}

/**
 * Release reserved code back to available pool on permanent failure.
 */
async function releaseCode(poolId, code, email) {
  if (!code || !poolId) return false;
  await initStorage();
  const normEmail = (email || '').toLowerCase().trim();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      await redisClient.hdel(`awssbg:codepool:${poolId}:assigned`, code);
      if (normEmail) {
        await redisClient.hdel(`awssbg:codepool:${poolId}:by_email`, normEmail);
      }
      await redisClient.sadd(`awssbg:codepool:${poolId}:available`, code);
      return true;
    } catch (err) {
      console.error('Redis releaseCode error:', err.message);
    }
  }

  const store = loadLocalStore();
  if (store.codeAssigned[poolId]) delete store.codeAssigned[poolId][code];
  if (normEmail && store.codeByEmail[poolId]) delete store.codeByEmail[poolId][normEmail];
  if (!store.codeAvailable[poolId]) store.codeAvailable[poolId] = [];
  if (!store.codeAvailable[poolId].includes(code)) {
    store.codeAvailable[poolId].push(code);
  }
  saveLocalStore();
  return true;
}

/**
 * Get recipient <-> code mappings for a pool (for export or admin audit table).
 */
async function getCodePoolMappings(poolId) {
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const all = await redisClient.hgetall(`awssbg:codepool:${poolId}:assigned`);
      if (all) {
        return Object.entries(all).map(([code, raw]) => {
          const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
          return { code, ...data };
        });
      }
    } catch (err) {
      console.error('Redis getCodePoolMappings error:', err.message);
    }
  }

  const store = loadLocalStore();
  const assigned = store.codeAssigned[poolId] || {};
  return Object.entries(assigned).map(([code, data]) => ({ code, ...data }));
}

// ─────────────────────────────────────────────────────────────────────────────
// TEMPLATES API
// ─────────────────────────────────────────────────────────────────────────────
async function listTemplates() {
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const all = await redisClient.hgetall('awssbg:templates');
      if (all && Object.keys(all).length > 0) {
        return Object.values(all).map(t => (typeof t === 'string' ? JSON.parse(t) : t));
      }
      // If empty in Redis, seed them
      for (const tpl of SEED_TEMPLATES) {
        await redisClient.hset('awssbg:templates', { [tpl.id]: JSON.stringify(tpl) });
      }
      return SEED_TEMPLATES;
    } catch (err) {
      console.error('Redis listTemplates error:', err.message);
    }
  }

  const store = loadLocalStore();
  return Object.values(store.templates);
}

async function getTemplate(id) {
  if (!id) return null;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    try {
      const raw = await redisClient.hget('awssbg:templates', id);
      if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (err) {
      console.error('Redis getTemplate error:', err.message);
    }
  }

  const store = loadLocalStore();
  return store.templates[id] || null;
}

async function saveTemplate(tpl) {
  await initStorage();
  const id = tpl.id || `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record = {
    id,
    name: tpl.name || 'Untitled Template',
    category: tpl.category || 'custom',
    subject: tpl.subject || '',
    body: tpl.body || '',
    plainText: tpl.plainText || '',
    attachmentMode: tpl.attachmentMode || 'none',
    variant: tpl.variant || 'purple',
    updatedAt: new Date().toISOString()
  };

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hset('awssbg:templates', { [id]: JSON.stringify(record) });
  }

  const store = loadLocalStore();
  store.templates[id] = record;
  saveLocalStore();
  return record;
}

async function deleteTemplate(id) {
  if (!id) return false;
  await initStorage();

  if (storageEngineType === 'redis' && redisClient) {
    await redisClient.hdel('awssbg:templates', id);
  }

  const store = loadLocalStore();
  delete store.templates[id];
  saveLocalStore();
  return true;
}

module.exports = {
  initStorage,
  getStorageType,
  getLog,
  addLogEntry,
  hasBeenSent,
  clearLog,
  getDailySentCount,
  incrementDailySent,
  checkDailyQuota,
  saveCampaign,
  getCampaign,
  listCampaigns,
  deleteCampaign,
  saveRecipients,
  getRecipients,
  updateRecipientStatus,
  createCodePool,
  listCodePools,
  getCodePool,
  deleteCodePool,
  assignCode,
  markCodeSent,
  releaseCode,
  getCodePoolMappings,
  listTemplates,
  getTemplate,
  saveTemplate,
  deleteTemplate,
};

