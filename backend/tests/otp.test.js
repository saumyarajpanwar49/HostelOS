const assert = require('assert');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const http = require('http');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { createApp } = require('../app');
const { pool } = require('../config/db');
const { startSmtpSimulator, extractOtpFromEmail } = require('./smtpSimulator');

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    this.csrfToken = null;
  }

  _cookieHeader() {
    if (!this.cookies.size) return '';
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  _storeCookies(setCookieHeaders = []) {
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of list) {
      if (!raw) continue;
      const firstPart = raw.split(';')[0];
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx === -1) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const value = firstPart.slice(eqIdx + 1).trim();
      if (!value || raw.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  request(method, urlPath, body = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const target = new URL(urlPath, this.baseUrl);
      const payload = body !== null ? JSON.stringify(body) : null;
      const headers = { ...extraHeaders };
      if (payload !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      if (this.csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
        headers['X-CSRF-Token'] = this.csrfToken;
      }
      const cookieStr = this._cookieHeader();
      if (cookieStr) headers['Cookie'] = cookieStr;

      const req = http.request(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname + target.search,
          method,
          headers
        },
        (res) => {
          let rawData = '';
          res.on('data', (chunk) => {
            rawData += chunk;
          });
          res.on('end', () => {
            if (res.headers['set-cookie']) {
              this._storeCookies(res.headers['set-cookie']);
            }
            let json = null;
            const ct = res.headers['content-type'] || '';
            if (ct.includes('application/json') && rawData) {
              try {
                json = JSON.parse(rawData);
              } catch (_e) {}
            }
            if (json && json.csrfToken) {
              this.csrfToken = json.csrfToken;
            }
            resolve({ status: res.statusCode, headers: res.headers, body: json, text: rawData });
          });
        }
      );

      req.on('error', reject);
      if (payload !== null) req.write(payload);
      req.end();
    });
  }
}

function startAppServer() {
  const app = createApp();
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runOtpTests() {
  let adminEmail = process.env.ADMIN_EMAIL;
  let adminPassword = process.env.ADMIN_PASSWORD;
  let restoredAdminId = null;
  let restoredAdminHash = null;

  if (!adminEmail || !adminPassword) {
    const adminRes = await pool.query(`SELECT id, email, password_hash FROM users WHERE role = 'Admin' ORDER BY id ASC LIMIT 1`);
    assert(adminRes.rows.length > 0, 'An Admin account must exist in PostgreSQL for tests');
    restoredAdminId = adminRes.rows[0].id;
    restoredAdminHash = adminRes.rows[0].password_hash;
    adminEmail = adminRes.rows[0].email;
    adminPassword = `TestAdm-${crypto.randomBytes(9).toString('base64url')}`;
    const tempHash = await bcrypt.hash(adminPassword, 10);
    await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [tempHash, restoredAdminId]);
  }

  const origSmtpEnv = {
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    SMTP_FROM: process.env.SMTP_FROM
  };

  let passed = 0;
  function pass(label) {
    passed += 1;
    console.log(`  [PASS] ${passed}. ${label}`);
  }

  const smtpSim = await startSmtpSimulator();
  const { server: appServer, baseUrl } = await startAppServer();

  const tempRoll = 'EMAIL-OTP-991';
  const tempEmail = 'emailotp991@example.edu';
  let tempStudentId = null;
  let tempUserId = null;

  try {
    const admin = new HttpClient(baseUrl);
    const anon = new HttpClient(baseUrl);
    const studentClient = new HttpClient(baseUrl);

    // 1. Missing/placeholder SMTP config must fail cleanly with 503
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;

    const unconfSignup = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(unconfSignup.status, 503, 'Missing SMTP config should return 503');
    const unconfLogin = await anon.request('POST', '/api/auth/student/login/request-otp', {
      identifier: tempRoll
    });
    assert.strictEqual(unconfLogin.status, 503, 'Missing SMTP config on login should return 503');
    pass('Missing SMTP configuration returns clean 503 without pretending an email was sent');

    // Configure Nodemailer SMTP env pointing to local SMTP simulator
    process.env.SMTP_HOST = smtpSim.host;
    process.env.SMTP_PORT = String(smtpSim.port);
    process.env.SMTP_USER = 'hostelos-test@gmail.com';
    process.env.SMTP_PASS = 'test-gmail-app-password';
    process.env.SMTP_FROM = 'hostelos-test@gmail.com';

    // 2. Admin login + create unverified student with Roll Number + Email
    const adminLogin = await admin.request('POST', '/api/auth/admin/login', {
      email: adminEmail,
      password: adminPassword
    });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(adminLogin.body.user.role, 'Admin');

    const createRes = await admin.request('POST', '/api/students', {
      rollNo: tempRoll,
      name: 'Email OTP Test Student',
      email: tempEmail,
      phone: '+91 98111 22334',
      gender: 'Female',
      course: 'B.Tech CSE',
      year: '1st Year',
      status: 'Active'
    });
    assert.strictEqual(createRes.status, 201, `Failed creating test student: ${createRes.text}`);
    tempStudentId = createRes.body.data.id;
    assert.strictEqual(createRes.body.data.hasLoginAccount, false);
    pass('Admin login works and Admin-created student exists without duplicate user');

    // 3. Password login for students is strictly rejected
    const pwdLoginRes = await anon.request('POST', '/api/auth/student/login', {
      email: tempEmail,
      password: 'AnyPassword123!'
    });
    assert.strictEqual(pwdLoginRes.status, 400);
    pass('Password login for students is strictly rejected');

    // 4. Invalid email -> 400; non-existent or mismatched -> non-enumerating 200 with 0 emails
    const invalidEmailRes = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: tempRoll,
      email: 'not-an-email'
    });
    assert.strictEqual(invalidEmailRes.status, 400);

    const unknownRes = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: 'NON-EXISTENT-ROLL',
      email: 'nobody@example.edu'
    });
    assert.strictEqual(unknownRes.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 0);

    const mismatchRes = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: tempRoll,
      email: 'wrong@example.edu'
    });
    assert.strictEqual(mismatchRes.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 0);
    pass('Non-existent/mismatched signup requests return non-enumerating responses with zero emails sent');

    // 5. Valid signup request -> 6-digit OTP generated, stored hashed in otp_tokens, emailed via Nodemailer
    const validReq = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(validReq.status, 200);
    assert(validReq.body.maskedEmail && validReq.body.maskedEmail.includes('***@example.edu'));
    assert.strictEqual(smtpSim.capturedEmails.length, 1);

    const signupOtp1 = extractOtpFromEmail(smtpSim.capturedEmails[0]);
    assert(signupOtp1 && /^\d{6}$/.test(signupOtp1), 'Email must contain a 6-digit OTP');
    assert(!JSON.stringify(validReq.body).includes(signupOtp1), 'API response must never expose OTP');

    const dbOtpRow = await pool.query(
      `SELECT otp_hash, failed_attempts FROM otp_tokens WHERE student_id = $1 AND purpose = 'signup' ORDER BY id DESC LIMIT 1`,
      [tempStudentId]
    );
    assert.strictEqual(dbOtpRow.rows.length, 1);
    assert(dbOtpRow.rows[0].otp_hash && !dbOtpRow.rows[0].otp_hash.includes(signupOtp1), 'OTP must be stored hashed, never plaintext');
    pass('Signup 6-digit OTP generated securely, hashed in otp_tokens, emailed via Nodemailer, and omitted from API response');

    // 6. 60-second resend cooldown enforced
    const earlyResend = await anon.request('POST', '/api/auth/student/otp/resend', {
      purpose: 'signup',
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(earlyResend.status, 429);
    pass('60-second Email OTP resend cooldown enforced');

    // 7. Wrong OTP -> 400 and brute-force 5-attempt lockout -> 429
    for (let attempt = 1; attempt <= 5; attempt++) {
      const wrongOtp = signupOtp1 === '000000' ? '111111' : '000000';
      const wrongRes = await anon.request('POST', '/api/auth/student/signup/verify-otp', {
        rollNo: tempRoll,
        email: tempEmail,
        otp: wrongOtp
      });
      if (attempt < 5) {
        assert.strictEqual(wrongRes.status, 400, `Attempt ${attempt} should return 400`);
      } else {
        assert.strictEqual(wrongRes.status, 429, '5th failed attempt should lock with 429');
      }
    }
    const lockedCheck = await pool.query(
      `SELECT failed_attempts, invalidated_at FROM otp_tokens WHERE student_id = $1 ORDER BY id DESC LIMIT 1`,
      [tempStudentId]
    );
    assert.strictEqual(lockedCheck.rows[0].failed_attempts, 5);
    assert(lockedCheck.rows[0].invalidated_at !== null);

    const retryLocked = await anon.request('POST', '/api/auth/student/signup/verify-otp', {
      rollNo: tempRoll,
      email: tempEmail,
      otp: signupOtp1
    });
    assert.strictEqual(retryLocked.status, 400);
    pass('Brute-force protection locks Email OTP after 5 failed attempts');

    // 8. Resend after cooldown and verify expiry enforcement
    await pool.query(
      `UPDATE otp_tokens SET last_sent_at = NOW() - INTERVAL '65 seconds' WHERE student_id = $1`,
      [tempStudentId]
    );
    const resend2 = await anon.request('POST', '/api/auth/student/otp/resend', {
      purpose: 'signup',
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(resend2.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 2);
    const signupOtp2 = extractOtpFromEmail(smtpSim.capturedEmails[1]);

    await pool.query(
      `UPDATE otp_tokens SET expires_at = NOW() - INTERVAL '1 minute', last_sent_at = NOW() - INTERVAL '65 seconds'
       WHERE student_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [tempStudentId]
    );
    const expiredVerify = await anon.request('POST', '/api/auth/student/signup/verify-otp', {
      rollNo: tempRoll,
      email: tempEmail,
      otp: signupOtp2
    });
    assert.strictEqual(expiredVerify.status, 400);
    pass('Expired Email OTP rejected cleanly');

    // 9. Resend again and verify signup OTP -> account linked, verified, session issued, single-use enforced
    const resend3 = await anon.request('POST', '/api/auth/student/otp/resend', {
      purpose: 'signup',
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(resend3.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 3);
    const validSignupOtp = extractOtpFromEmail(smtpSim.capturedEmails[2]);

    const verifySignup = await studentClient.request('POST', '/api/auth/student/signup/verify-otp', {
      rollNo: tempRoll,
      email: tempEmail,
      otp: validSignupOtp
    });
    assert.strictEqual(verifySignup.status, 200, `Signup verification failed: ${verifySignup.text}`);
    assert.strictEqual(verifySignup.body.user.role, 'Student');
    assert.strictEqual(verifySignup.body.user.studentId, tempStudentId);
    assert.strictEqual(verifySignup.body.user.email, tempEmail);
    tempUserId = verifySignup.body.user.id;

    const userDbCheck = await pool.query(
      `SELECT email, password_hash, is_verified FROM users WHERE id = $1`,
      [tempUserId]
    );
    assert.strictEqual(userDbCheck.rows[0].email, tempEmail);
    assert.strictEqual(userDbCheck.rows[0].password_hash, null);
    assert.strictEqual(userDbCheck.rows[0].is_verified, true);

    const meRes = await studentClient.request('GET', '/api/auth/me');
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meRes.body.user.rollNo, tempRoll);

    const reuseRes = await anon.request('POST', '/api/auth/student/signup/verify-otp', {
      rollNo: tempRoll,
      email: tempEmail,
      otp: validSignupOtp
    });
    assert.strictEqual(reuseRes.status, 400);
    pass('Student signup Email OTP verified, user linked without duplicate student row, and OTP single-use enforced');

    // 10. Duplicate signup blocked without sending email
    const dupSignup = await anon.request('POST', '/api/auth/student/signup/request-otp', {
      rollNo: tempRoll,
      email: tempEmail
    });
    assert.strictEqual(dupSignup.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 3, 'No email should be sent for already-verified student signup');
    pass('Duplicate signup blocked cleanly');

    // 11. Passwordless Student Login via Email & Roll Number + RBAC
    await studentClient.request('POST', '/api/auth/logout');
    const loginClient = new HttpClient(baseUrl);
    const loginReq = await loginClient.request('POST', '/api/auth/student/login/request-otp', {
      identifier: tempEmail
    });
    assert.strictEqual(loginReq.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 4);
    const loginOtp = extractOtpFromEmail(smtpSim.capturedEmails[3]);

    const loginVerify = await loginClient.request('POST', '/api/auth/student/login/verify-otp', {
      identifier: tempRoll,
      otp: loginOtp
    });
    assert.strictEqual(loginVerify.status, 200);
    assert.strictEqual(loginVerify.body.user.role, 'Student');
    assert.strictEqual(loginVerify.body.user.studentId, tempStudentId);
    assert.strictEqual((await loginClient.request('GET', '/api/students/me')).status, 200);
    assert.strictEqual((await loginClient.request('GET', '/api/students')).status, 403);
    pass('Passwordless Student Login via Email / Roll Number + Email OTP and RBAC verified');

    // 12. Admin disabling student portal access blocks active session and further Email OTPs
    const disableRes = await admin.request('POST', `/api/students/${tempStudentId}/account`, {
      email: tempEmail,
      isActive: false
    });
    assert.strictEqual(disableRes.status, 200);
    assert.strictEqual((await loginClient.request('GET', '/api/auth/me')).status, 401);

    await pool.query(
      `UPDATE otp_tokens SET last_sent_at = NOW() - INTERVAL '65 seconds' WHERE student_id = $1`,
      [tempStudentId]
    );
    const disabledReq = await anon.request('POST', '/api/auth/student/login/request-otp', {
      identifier: tempRoll
    });
    assert.strictEqual(disabledReq.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, 4, 'Disabled student must not receive Email OTP');
    pass('Disabling student portal access blocks active session and further Email OTP requests');

    console.log(`\n========================================`);
    console.log(`ALL ${passed} EMAIL OTP TESTS PASSED 100%!`);
    console.log(`========================================`);
  } finally {
    if (tempStudentId) {
      await pool.query(`DELETE FROM otp_tokens WHERE student_id = $1`, [tempStudentId]).catch(() => {});
      await pool.query(`DELETE FROM students WHERE id = $1`, [tempStudentId]).catch(() => {});
    }
    if (tempUserId) {
      await pool.query(`DELETE FROM activity_logs WHERE user_id = $1`, [tempUserId]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = $1`, [tempUserId]).catch(() => {});
    }
    if (restoredAdminId && restoredAdminHash) {
      await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [restoredAdminHash, restoredAdminId]).catch(() => {});
    }

    for (const [key, val] of Object.entries(origSmtpEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }

    await new Promise((r) => appServer.close(r));
    await smtpSim.close();
    await pool.end();
  }
}

runOtpTests().catch((err) => {
  console.error('\n[EMAIL OTP TEST FAILURE]', err);
  process.exit(1);
});
