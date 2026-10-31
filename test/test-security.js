const assert = require('assert');
const http = require('http');
const security = require('../lib/security');
const { formatMessage, getEmailHTML } = require('../lib/mailer');
const app = require('../server');

async function runTests() {
  console.log('🧪 Starting Phase 0 Security Verification...\n');

  // 1. Password verification (constant-time)
  console.log('1. Testing verifyPassword...');
  assert.strictEqual(security.verifyPassword('testPass123', 'testPass123'), true);
  assert.strictEqual(security.verifyPassword('wrong', 'testPass123'), false);
  assert.strictEqual(security.verifyPassword('', 'testPass123'), false);
  assert.strictEqual(security.verifyPassword('testPass123', ''), false);
  assert.strictEqual(security.verifyPassword(null, 'testPass123'), false);
  console.log('   ✅ Constant-time verifyPassword passed.');

  // 2. Session token creation & verification
  console.log('2. Testing session tokens...');
  const secret = 'test-secret-key-12345';
  const token = security.createSessionToken(secret);
  assert(token.includes('.'), 'Token must be composed of payload.signature');
  assert.strictEqual(security.verifySessionToken(token, secret), true);
  assert.strictEqual(security.verifySessionToken(token, 'wrong-secret'), false);
  assert.strictEqual(security.verifySessionToken(token + 'tamper', secret), false);
  assert.strictEqual(security.verifySessionToken('invalid', secret), false);
  console.log('   ✅ Signed session token verification passed.');

  // 3. HTML Escaping
  console.log('3. Testing HTML escaping...');
  assert.strictEqual(
    security.escapeHTML('<script>alert("xss")</script> & \'test\''),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
  );
  const emailHtml = getEmailHTML({
    name: '<script>alert(1)</script>',
    university: '<b>BadUni</b>',
    message: '<img src=x onerror=alert(2)>',
    variant: 'purple'
  });
  assert(!emailHtml.includes('<script>alert(1)</script>'), 'Email HTML must not contain unescaped script tag');
  assert(emailHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'Email HTML must contain escaped script tag');
  assert(emailHtml.includes('&lt;b&gt;BadUni&lt;/b&gt;'), 'University must be escaped');
  assert(emailHtml.includes('&lt;img src=x onerror=alert(2)&gt;'), 'Message text must be escaped');
  console.log('   ✅ HTML escaping in email generation passed.');

  // 4. CSV Injection Neutralization
  console.log('4. Testing CSV injection neutralization...');
  assert.strictEqual(security.sanitizeCSVValue('=1+2'), '\'=1+2');
  assert.strictEqual(security.sanitizeCSVValue('+cmd|/c calc'), '\'+cmd|/c calc');
  assert.strictEqual(security.sanitizeCSVValue('-100'), '\'-100');
  assert.strictEqual(security.sanitizeCSVValue('@SUM(A1)'), '\'@SUM(A1)');
  assert.strictEqual(security.sanitizeCSVValue('Safe User Name'), 'Safe User Name');
  console.log('   ✅ CSV injection neutralization passed.');

  // 5. Rate limiting
  console.log('5. Testing rate limiting...');
  const testIp = '192.168.1.99';
  security.clearLoginAttempts(testIp);
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(security.checkLoginRateLimit(testIp).allowed, true);
    security.recordLoginFailure(testIp);
  }
  const blocked = security.checkLoginRateLimit(testIp);
  assert.strictEqual(blocked.allowed, false);
  assert(blocked.waitSeconds > 0);
  security.clearLoginAttempts(testIp);
  assert.strictEqual(security.checkLoginRateLimit(testIp).allowed, true);
  console.log('   ✅ Login rate limiting passed.');

  // 6. Express middleware and route tests (in-memory, no network socket needed)
  console.log('6. Testing Express HTTP routes (auth gate, login, logout, cookie validation)...');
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
      res.setHeader = (key, val) => {
        resHeaders[key.toLowerCase()] = val;
      };
      res.getHeader = (key) => resHeaders[key.toLowerCase()];
      res.set = (obj) => {
        for (const k in obj) resHeaders[k.toLowerCase()] = obj[k];
      };
      res.status = (code) => {
        statusCode = code;
        return res;
      };
      res.cookie = (name, val, opts = {}) => {
        const parts = [`${name}=${encodeURIComponent(val)}`];
        if (opts.httpOnly) parts.push('HttpOnly');
        if (opts.sameSite) parts.push(`SameSite=${opts.sameSite}`);
        if (opts.path) parts.push(`Path=${opts.path}`);
        resHeaders['set-cookie'] = parts.join('; ');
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

  // A. Unauthenticated GET /api/auth-check -> 401
  const unauthRes = await invokeRoute('GET', '/api/auth-check');
  assert.strictEqual(unauthRes.status, 401, 'Unauthenticated /api/auth-check must return 401');

  // B. Unauthenticated GET /api/log -> 401
  const logRes = await invokeRoute('GET', '/api/log');
  assert.strictEqual(logRes.status, 401, 'Unauthenticated /api/log must return 401');

  // C. Failed login with wrong password -> 401
  const failedLoginRes = await invokeRoute('POST', '/api/login', {
    body: { password: 'wrong-password' }
  });
  assert.strictEqual(failedLoginRes.status, 401, 'Wrong password must return 401');

  // D. Successful login -> 200 + Set-Cookie
  const successLoginRes = await invokeRoute('POST', '/api/login', {
    body: { password: process.env.ADMIN_PASSWORD }
  });
  assert.strictEqual(successLoginRes.status, 200, 'Correct password must return 200');
  const cookieHeader = successLoginRes.headers['set-cookie'];
  assert(cookieHeader && cookieHeader.includes('awssbg_session='), 'Response must set awssbg_session cookie');
  assert(cookieHeader.includes('HttpOnly'), 'Cookie must be HttpOnly');
  assert(cookieHeader.includes('SameSite=strict') || cookieHeader.includes('SameSite=Strict'), 'Cookie must be SameSite=Strict');

  // Extract cookie
  const cookie = cookieHeader.split(';')[0];

  // E. Authenticated GET /api/auth-check with cookie -> 200
  const authCheckRes = await invokeRoute('GET', '/api/auth-check', {
    headers: { Cookie: cookie }
  });
  assert.strictEqual(authCheckRes.status, 200, 'Authenticated check with cookie must return 200');
  assert.strictEqual(authCheckRes.body.authenticated, true);

  // F. Authenticated GET /api/preview-pdf with cookie -> 200
  const pdfRes = await invokeRoute('GET', '/api/preview-pdf?name=TestAttendee&university=JIS%20University&variant=purple', {
    headers: { Cookie: cookie }
  });
  assert.strictEqual(pdfRes.status, 200, 'PDF preview with session cookie must return 200');
  assert.strictEqual(pdfRes.headers['content-type'], 'application/pdf');

  // G. Logout -> clears cookie
  const logoutRes = await invokeRoute('POST', '/api/logout', {
    headers: { Cookie: cookie }
  });
  assert.strictEqual(logoutRes.status, 200);
  assert(logoutRes.headers['set-cookie'].includes('awssbg_session=;'), 'Logout must expire cookie');

  console.log('   ✅ Express HTTP routes and cookie session flow fully verified.');

  console.log('\n🎉 ALL PHASE 0 CHECKS PASSED SUCCESSFULLY!\n');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
