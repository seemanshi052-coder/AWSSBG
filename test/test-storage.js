const assert = require('assert');
const storage = require('../lib/storage');
const app = require('../server');
const { EventEmitter } = require('events');

function invokeRoute(method, url, { headers = {}, body = null } = {}) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );
    req.socket = { remoteAddress: '127.0.0.1' };
    if (body) {
      req.headers['content-type'] = 'application/json';
      req.body = body;
    }

    const resHeaders = {};
    let statusCode = 200;

    const res = new EventEmitter();
    res.setHeader = (key, val) => { resHeaders[key.toLowerCase()] = val; };
    res.getHeader = (key) => resHeaders[key.toLowerCase()];
    res.set = (obj) => { for (const k in obj) resHeaders[k.toLowerCase()] = obj[k]; };
    res.status = (code) => { statusCode = code; return res; };
    res.cookie = (name, val, opts = {}) => {
      resHeaders['set-cookie'] = `${name}=${encodeURIComponent(val)}; HttpOnly; SameSite=strict; Path=/`;
      return res;
    };
    res.clearCookie = (name) => {
      resHeaders['set-cookie'] = `${name}=; Max-Age=0; Path=/`;
      return res;
    };
    res.json = (data) => {
      resHeaders['content-type'] = 'application/json';
      resolve({ status: statusCode, headers: resHeaders, body: data });
    };
    res.send = (data) => {
      resolve({ status: statusCode, headers: resHeaders, body: data });
    };
    res.end = () => {
      resolve({ status: statusCode, headers: resHeaders, body: null });
    };

    app(req, res);
  });
}

async function runStorageTests() {
  console.log('🧪 Starting Phase 1 Storage Verification...\n');

  // 1. Storage initialization & migration
  console.log('1. Initializing storage & testing legacy migration...');
  const engine = await storage.initStorage();
  console.log(`   Engine: ${engine}`);
  const logs = await storage.getLog();
  assert(Array.isArray(logs), 'Logs must be an array');
  assert(logs.length >= 1, 'Legacy sent-log entries must be migrated');
  console.log(`   ✅ Migration verified: ${logs.length} historical entries found.`);

  // Test hasBeenSent on migrated record
  const migratedEmail = logs[0].email;
  const alreadySent = await storage.hasBeenSent(migratedEmail);
  assert.strictEqual(alreadySent, true, `Migrated email ${migratedEmail} must be marked as sent`);
  const notSent = await storage.hasBeenSent('definitely-not-in-log-999@test.com');
  assert.strictEqual(notSent, false, 'Unsent email must return false');
  console.log('   ✅ hasBeenSent audit check passed.');

  // 2. Daily Quota
  console.log('2. Testing daily quota counter...');
  const initialQuota = await storage.getDailySentCount();
  await storage.incrementDailySent();
  const nextQuota = await storage.getDailySentCount();
  assert.strictEqual(nextQuota, initialQuota + 1, 'Quota counter must increment');
  const quotaCheck = await storage.checkDailyQuota(500);
  assert(typeof quotaCheck.remaining === 'number');
  console.log(`   ✅ Daily quota tracking passed (sent today: ${nextQuota}).`);

  // 3. Templates API
  console.log('3. Testing template seeding & management...');
  const templates = await storage.listTemplates();
  assert(templates.length >= 6, 'Must have at least 6 seeded templates');
  const certTpl = await storage.getTemplate('tpl_cert_purple');
  assert.strictEqual(certTpl.attachmentMode, 'certificate');
  console.log(`   ✅ Seeded templates verified (${templates.length} templates available).`);

  // 4. Code Pools & Atomic Assignment
  console.log('4. Testing Code Pools & Atomic Assignment Engine...');
  const testPool = await storage.createCodePool({
    name: 'AWS Workshop Kiro Codes',
    codes: ['  KIRO-001  ', 'KIRO-002', 'KIRO-003', 'KIRO-001', '   ', 'KIRO-004'] // Has dupes & whitespace
  });
  // Dupes & blanks should be rejected: ['KIRO-001', 'KIRO-002', 'KIRO-003', 'KIRO-004'] -> 4 codes
  assert.strictEqual(testPool.totalCount, 4, 'Pool must trim, reject blanks & deduplicate codes');
  console.log('   ✅ Code pool created & deduplicated successfully.');

  // A. Assign code to User 1
  const user1 = 'alice@example.com';
  const alloc1 = await storage.assignCode(testPool.id, 'camp_1', user1);
  assert.strictEqual(alloc1.success, true);
  assert(alloc1.code.startsWith('KIRO-'));
  const user1Code = alloc1.code;

  // B. Idempotency: Assigning to User 1 again must return the exact same code
  const alloc1Repeat = await storage.assignCode(testPool.id, 'camp_1', user1);
  assert.strictEqual(alloc1Repeat.success, true);
  assert.strictEqual(alloc1Repeat.code, user1Code, 'Same recipient must get the exact same code');
  assert.strictEqual(alloc1Repeat.reused, true);

  // C. Assign to User 2: Must get a DIFFERENT code
  const user2 = 'bob@example.com';
  const alloc2 = await storage.assignCode(testPool.id, 'camp_1', user2);
  assert.strictEqual(alloc2.success, true);
  assert.notStrictEqual(alloc2.code, user1Code, 'No two recipients can receive the same code');

  // D. Assign remaining codes
  const user3 = 'carol@example.com';
  const user4 = 'dave@example.com';
  const alloc3 = await storage.assignCode(testPool.id, 'camp_1', user3);
  const alloc4 = await storage.assignCode(testPool.id, 'camp_1', user4);
  assert.strictEqual(alloc3.success, true);
  assert.strictEqual(alloc4.success, true);

  // E. Pool is now exhausted (4 out of 4 assigned). 5th user must be blocked with shortage
  const user5 = 'eve@example.com';
  const alloc5 = await storage.assignCode(testPool.id, 'camp_1', user5);
  assert.strictEqual(alloc5.success, false, 'Must fail when code pool is exhausted');
  assert(alloc5.error.includes('Shortage'), 'Error must specify shortage');

  // F. Release code: if Dave's send permanently fails, release code
  await storage.releaseCode(testPool.id, alloc4.code, user4);
  // Now pool has 1 available code! Eve can now get it
  const alloc5Retry = await storage.assignCode(testPool.id, 'camp_1', user5);
  assert.strictEqual(alloc5Retry.success, true, 'Released code must become available');
  assert.strictEqual(alloc5Retry.code, alloc4.code, 'Released code was assigned');

  // G. Mark code as sent
  await storage.markCodeSent(testPool.id, alloc1.code, user1);
  const mappings = await storage.getCodePoolMappings(testPool.id);
  assert(mappings.length >= 3, 'Must record assigned mappings');
  const user1Mapping = mappings.find(m => m.code === user1Code);
  assert.strictEqual(user1Mapping.status, 'sent', 'Status must be updated to sent');

  // Clean up test pool
  await storage.deleteCodePool(testPool.id);
  console.log('   ✅ Code pool atomic reservation, idempotency, shortage guard & release passed.');

  // 5. Campaigns & Recipients API
  console.log('5. Testing Campaign and Recipient persistence...');
  const campaign = await storage.saveCampaign({
    name: 'Hackathon Announcement',
    subject: 'Hackathon Details',
    body: 'Hello {{name}}',
    attachmentMode: 'none',
    status: 'draft'
  });
  assert(campaign.id.startsWith('camp_'));

  const recipients = await storage.saveRecipients(campaign.id, [
    { email: 'builder1@jis.edu', name: 'Student 1' },
    { email: 'builder2@jis.edu', name: 'Student 2' }
  ]);
  assert.strictEqual(recipients.length, 2);

  await storage.updateRecipientStatus(campaign.id, 'builder1@jis.edu', { status: 'sent', sentAt: new Date().toISOString() });
  const updatedRecipients = await storage.getRecipients(campaign.id);
  const r1 = updatedRecipients.find(r => r.email === 'builder1@jis.edu');
  assert.strictEqual(r1.status, 'sent');

  await storage.deleteCampaign(campaign.id);
  console.log('   ✅ Campaign & recipient lifecycle verified.');

  // 6. HTTP API Endpoints via session cookie
  console.log('6. Testing Phase 1 API Endpoints through Express...');
  // Login first to get cookie
  const loginRes = await invokeRoute('POST', '/api/login', {
    body: { password: process.env.ADMIN_PASSWORD }
  });
  const cookie = loginRes.headers['set-cookie'].split(';')[0];

  // Storage status endpoint
  const statusRes = await invokeRoute('GET', '/api/storage/status', { headers: { Cookie: cookie } });
  assert.strictEqual(statusRes.status, 200);
  assert(statusRes.body.engine);
  assert(statusRes.body.quota);

  // Templates list endpoint
  const tplRes = await invokeRoute('GET', '/api/templates', { headers: { Cookie: cookie } });
  assert.strictEqual(tplRes.status, 200);
  assert(Array.isArray(tplRes.body));

  // Code pools list endpoint
  const poolsRes = await invokeRoute('GET', '/api/code-pools', { headers: { Cookie: cookie } });
  assert.strictEqual(poolsRes.status, 200);
  assert(Array.isArray(poolsRes.body));

  // Campaigns list endpoint
  const campsRes = await invokeRoute('GET', '/api/campaigns', { headers: { Cookie: cookie } });
  assert.strictEqual(campsRes.status, 200);
  assert(Array.isArray(campsRes.body));

  console.log('   ✅ All Express Phase 1 REST endpoints verified.');
  console.log('\n🎉 ALL PHASE 1 CHECKS PASSED SUCCESSFULLY!\n');
}

runStorageTests().catch(err => {
  console.error('❌ Phase 1 test failed:', err);
  process.exit(1);
});

