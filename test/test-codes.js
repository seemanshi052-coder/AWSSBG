const assert = require('assert');
const storage = require('../lib/storage');
const dispatcher = require('../lib/campaign-dispatcher');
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

async function runCodeDistributionTests() {
  console.log('🧪 Starting Phase 3 One-Time Code Distribution Verification...\n');

  // 1. Acceptance Check: 26 people with 25 codes is BLOCKED with clear message
  console.log('1. Testing Acceptance Check: 26 people with 25 codes shortage blocking...');
  const pool25 = await storage.createCodePool({
    name: 'Acceptance 25 Codes Pool',
    codes: Array.from({ length: 25 }, (_, i) => `KIRO-VOUCHER-${1000 + i}`)
  });
  assert.strictEqual(pool25.totalCount, 25);

  const campaign26 = await storage.saveCampaign({
    name: '26 Person Campaign',
    subject: 'Your Kiro Code: {{code}}',
    body: 'Hello {{name}}, code is {{code}}',
    attachmentMode: 'none',
    codePoolId: pool25.id,
    status: 'draft'
  });

  const roster26 = Array.from({ length: 26 }, (_, i) => ({
    email: `builder${i + 1}@jis.edu`,
    name: `Builder ${i + 1}`,
    university: 'Dronacharya College of Engineering',
    customData: {}
  }));
  await storage.saveRecipients(campaign26.id, roster26);

  // Attempt dispatch: MUST be blocked because 26 recipients > 25 codes!
  const blockResult = await dispatcher.dispatchCampaignBatch({
    campaignId: campaign26.id,
    batchSize: 10,
    dryRun: true
  });

  assert.strictEqual(blockResult.blocked, true, 'Dispatch must be blocked when recipients > available codes');
  assert.strictEqual(blockResult.shortage, true);
  assert.strictEqual(blockResult.shortfall, 1, 'Must accurately report shortage count of 1');
  assert(blockResult.error.includes('short by 1'), 'Error message must state shortfall of 1');
  console.log(`   ✅ Acceptance Check Passed: 26 people with 25 codes blocked ("${blockResult.error}")`);

  // 2. Acceptance Check: 25 people with 25 codes sends 25 emails with 25 different codes
  console.log('2. Testing Acceptance Check: 25 people with 25 codes assigns 25 distinct codes...');
  const campaign25 = await storage.saveCampaign({
    name: '25 Person Campaign',
    subject: 'Your Kiro Code: {{code}}',
    body: 'Hello {{name}}, code is {{code}}',
    attachmentMode: 'none',
    codePoolId: pool25.id,
    status: 'draft'
  });

  const roster25 = Array.from({ length: 25 }, (_, i) => ({
    email: `student${i + 1}@jis.edu`,
    name: `Student ${i + 1}`,
    university: 'Dronacharya College of Engineering',
    customData: {}
  }));
  await storage.saveRecipients(campaign25.id, roster25);

  // Dispatch all 25 in batches of 10
  const b1 = await dispatcher.dispatchCampaignBatch({ campaignId: campaign25.id, batchSize: 10, dryRun: true });
  assert.strictEqual(b1.processed, 10);
  const b2 = await dispatcher.dispatchCampaignBatch({ campaignId: campaign25.id, batchSize: 10, dryRun: true });
  assert.strictEqual(b2.processed, 10);
  const b3 = await dispatcher.dispatchCampaignBatch({ campaignId: campaign25.id, batchSize: 10, dryRun: true });
  assert.strictEqual(b3.processed, 5);
  assert.strictEqual(b3.done, true);

  // Check all 25 codes are unique
  const recipientsAfter = await storage.getRecipients(campaign25.id);
  assert.strictEqual(recipientsAfter.length, 25);
  const assignedCodes = recipientsAfter.map(r => r.code);
  const uniqueAssignedCodes = new Set(assignedCodes);
  assert.strictEqual(uniqueAssignedCodes.size, 25, 'All 25 recipients must receive different codes');
  console.log('   ✅ Acceptance Check Passed: 25 recipients received 25 unique codes.');

  // 3. Acceptance Check: Re-running campaign sends nothing new (idempotent)
  console.log('3. Testing Acceptance Check: Re-running campaign sends nothing new...');
  const rerunResult = await dispatcher.dispatchCampaignBatch({
    campaignId: campaign25.id,
    batchSize: 10,
    dryRun: true
  });
  assert.strictEqual(rerunResult.done, true);
  assert.strictEqual(rerunResult.processed, 0, 'Re-run must process 0 new recipients');
  console.log('   ✅ Acceptance Check Passed: Re-running completed campaign is completely idempotent.');

  // 4. Code Masking & CSV export
  console.log('4. Testing code masking and CSV audit export...');
  const loginRes = await invokeRoute('POST', '/api/login', { body: { password: process.env.ADMIN_PASSWORD } });
  const cookie = loginRes.headers['set-cookie'].split(';')[0];

  const mappingsRes = await invokeRoute('GET', `/api/code-pools/${pool25.id}/mappings`, { headers: { Cookie: cookie } });
  assert.strictEqual(mappingsRes.status, 200);
  assert.strictEqual(mappingsRes.body.length, 25);
  assert(mappingsRes.body[0].maskedCode.includes('••••'), 'Codes must be masked by default in API');

  const exportCsvRes = await invokeRoute('GET', `/api/code-pools/${pool25.id}/export-csv`, { headers: { Cookie: cookie } });
  assert.strictEqual(exportCsvRes.status, 200);
  assert(exportCsvRes.headers['content-type'].includes('text/csv'));
  assert(exportCsvRes.body.includes('RecipientEmail,Code,CampaignId'));
  console.log('   ✅ Code masking and CSV assignment export verified.');

  // Clean up
  await storage.deleteCampaign(campaign26.id);
  await storage.deleteCampaign(campaign25.id);
  await storage.deleteCodePool(pool25.id);

  console.log('\n🎉 ALL PHASE 3 CHECKS & ACCEPTANCE CRITERIA PASSED SUCCESSFULLY!\n');
}

runCodeDistributionTests().catch(err => {
  console.error('❌ Phase 3 test failed:', err);
  process.exit(1);
});

