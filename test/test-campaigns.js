const assert = require('assert');
const storage = require('../lib/storage');
const renderer = require('../lib/campaign-renderer');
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

async function runCampaignTests() {
  console.log('🧪 Starting Phase 2 Campaign & Mass Sending Verification...\n');

  // 1. Merge tag extraction and rendering
  console.log('1. Testing merge-tag engine...');
  const sampleTemplate = 'Hello {{name}}, welcome to {{team}}! Your track is {{TRACK}}.';
  const tags = renderer.extractMergeTags(sampleTemplate);
  assert.deepStrictEqual(tags.sort(), ['name', 'team', 'track']);

  const rendered = renderer.renderMergeTags(
    sampleTemplate,
    { name: 'Karan <Ray>', Team: 'Cloud Builders', track: 'AI/ML' },
    true
  );
  assert.strictEqual(
    rendered,
    'Hello Karan &lt;Ray&gt;, welcome to Cloud Builders! Your track is AI/ML.'
  );
  console.log('   ✅ Merge-tag extraction, case-insensitivity & HTML escaping verified.');

  // 2. CSV Validation and pre-flight error detection
  console.log('2. Testing CSV pre-flight validator & previews...');
  const csvData = `Email,Name,Team,Track
karan@jis.edu,Karan Ray,Builders,AI/ML
invalid-email,Bad User,Builders,Cloud
shirsha@jis.edu,Shirsha B,,DevOps
karan@jis.edu,Duplicate Karan,Builders,AI/ML
tamzid@jis.edu,Tamzid Ali,Builders,Cloud`;

  const validation = renderer.validateAndPreviewRoster({
    csvContent: csvData,
    subject: 'Update for {{team}}',
    body: 'Hi {{name}}, your track is {{track}}.'
  });

  assert.strictEqual(validation.totalRows, 5);
  // Errors should flag: 1 invalid email, 1 duplicate, 1 missing team tag
  assert(validation.errorCount >= 2, 'Should flag invalid email and duplicate');
  const hasInvalidEmailErr = validation.errors.some(e => e.error.includes('Invalid email'));
  const hasDuplicateErr = validation.errors.some(e => e.error.includes('Duplicate email'));
  assert(hasInvalidEmailErr, 'Must identify invalid email address');
  assert(hasDuplicateErr, 'Must identify duplicate email address');

  // Valid recipients count (karan, shirsha, tamzid)
  assert.strictEqual(validation.validRecipients.length, 3);
  // Previews generated
  assert.strictEqual(validation.previews.length, 3);
  assert(validation.previews[0].htmlPreview.includes('Karan Ray'));
  assert(validation.previews[0].subject.includes('Builders'));
  console.log('   ✅ Pre-flight CSV validator & live previews verified.');

  // 3. Campaign Creation & Micro-Batch Dispatch (Dry-Run Mode)
  console.log('3. Testing Campaign batch execution (Dry Run Mode)...');
  const campaign = await storage.saveCampaign({
    name: 'Hackathon Wave 1',
    subject: 'Hackathon Track: {{track}}',
    body: 'Hello {{name}}, you are in team {{team}}.',
    attachmentMode: 'none',
    status: 'draft'
  });

  // Add 10 recipients to simulate mass sending in batches of 5
  const roster = [];
  for (let i = 1; i <= 10; i++) {
    roster.push({
      email: `student${i}@jis.edu`,
      name: `Student ${i}`,
      university: 'Dronacharya College of Engineering',
      customData: {
        name: `Student ${i}`,
        team: `Team ${Math.ceil(i / 2)}`,
        track: 'Cloud Computing'
      }
    });
  }
  await storage.saveRecipients(campaign.id, roster);

  // Run Batch 1: first 5
  const batch1 = await dispatcher.dispatchCampaignBatch({
    campaignId: campaign.id,
    batchSize: 5,
    delayMs: 0,
    dryRun: true
  });
  assert.strictEqual(batch1.processed, 5);
  assert.strictEqual(batch1.remaining, 5);
  assert.strictEqual(batch1.done, false);

  // Run Batch 2: remaining 5
  const batch2 = await dispatcher.dispatchCampaignBatch({
    campaignId: campaign.id,
    batchSize: 5,
    delayMs: 0,
    dryRun: true
  });
  assert.strictEqual(batch2.processed, 5);
  assert.strictEqual(batch2.remaining, 0);
  assert.strictEqual(batch2.done, true);

  console.log('   ✅ Micro-batch execution safely processed 10 recipients across 2 batches.');

  // 4. CSV Formula Injection Neutralization in Export
  console.log('4. Testing CSV Export & Formula Injection Neutralization...');
  // Add a recipient with dangerous formula syntax
  await storage.saveRecipients(campaign.id, [
    {
      email: '=1+2@jis.edu',
      name: '+cmd|/c calc',
      university: '@MaliciousUni',
      status: 'sent',
      customData: {}
    }
  ]);

  const { filename, content } = await dispatcher.exportCampaignLogCSV(campaign.id);
  assert(filename.endsWith('.csv'));
  // Neutralized with leading quote
  assert(content.includes("\"'=1+2@jis.edu\""), 'Formula = must be neutralized');
  assert(content.includes("\"'+cmd|/c calc\""), 'Formula + must be neutralized');
  assert(content.includes("\"'@MaliciousUni\""), 'Formula @ must be neutralized');
  console.log('   ✅ CSV Export formula-injection neutralization verified.');

  // Clean up test campaign
  await storage.deleteCampaign(campaign.id);

  // 5. Express API Endpoints for Campaigns
  console.log('5. Testing Campaign HTTP API endpoints...');
  const loginRes = await invokeRoute('POST', '/api/login', {
    body: { password: process.env.ADMIN_PASSWORD }
  });
  const cookie = loginRes.headers['set-cookie'].split(';')[0];

  // Test CSV validation endpoint
  const validateRes = await invokeRoute('POST', '/api/campaigns/validate-csv', {
    headers: { Cookie: cookie },
    body: {
      csvContent: `Email,Name,Track\nalice@jis.edu,Alice,AI\nbob@jis.edu,Bob,Cloud`,
      subject: 'Welcome {{name}}',
      body: 'Your track: {{track}}'
    }
  });
  assert.strictEqual(validateRes.status, 200);
  assert.strictEqual(validateRes.body.validCount, 2);
  assert.strictEqual(validateRes.body.previews.length, 2);

  console.log('   ✅ Campaign HTTP API endpoints verified.');
  console.log('\n🎉 ALL PHASE 2 CHECKS PASSED SUCCESSFULLY!\n');
}

runCampaignTests().catch(err => {
  console.error('❌ Phase 2 test failed:', err);
  process.exit(1);
});

