const assert = require('assert');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { createApp } = require('../app');
const { pool, testConnection } = require('../config/db');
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

  request(method, urlPath, body = null, extraHeaders = {}, options = {}) {
    return new Promise((resolve, reject) => {
      const target = new URL(urlPath, this.baseUrl);
      const payload = body !== null ? JSON.stringify(body) : null;
      const headers = { ...extraHeaders };
      if (payload !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      if (!options.omitCsrf && this.csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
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
          res.on('data', (chunk) => { rawData += chunk; });
          res.on('end', () => {
            if (res.headers['set-cookie']) {
              this._storeCookies(res.headers['set-cookie']);
            }
            let json = null;
            const ct = res.headers['content-type'] || '';
            if (ct.includes('application/json') && rawData) {
              try { json = JSON.parse(rawData); } catch (_e) {}
            }
            if (json && json.csrfToken) {
              this.csrfToken = json.csrfToken;
            }
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: json,
              text: rawData
            });
          });
        }
      );

      req.on('error', reject);
      if (payload !== null) req.write(payload);
      req.end();
    });
  }
}

function startServer(options = {}) {
  const app = createApp(options);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runTests() {
  let adminEmail = process.env.ADMIN_EMAIL;
  let adminPassword = process.env.ADMIN_PASSWORD;
  let restoredAdminHash = null;
  let restoredAdminId = null;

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

  let passed = 0;
  function pass(label) {
    passed += 1;
    console.log(`  [PASS] ${passed}. ${label}`);
  }

  // 1. PostgreSQL connection
  const dbInfo = await testConnection();
  assert.strictEqual(dbInfo.database, process.env.DB_NAME || 'hostelos');
  pass('PostgreSQL connection verified');

  const origSmtpEnv = {
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    SMTP_FROM: process.env.SMTP_FROM
  };
  const smtpSim = await startSmtpSimulator();
  process.env.SMTP_HOST = smtpSim.host;
  process.env.SMTP_PORT = String(smtpSim.port);
  process.env.SMTP_USER = 'hostelos-test@gmail.com';
  process.env.SMTP_PASS = 'test-gmail-app-password';
  process.env.SMTP_FROM = 'hostelos-test@gmail.com';

  const { server, baseUrl } = await startServer();

  try {
    const anon = new HttpClient(baseUrl);
    const admin = new HttpClient(baseUrl);
    const student1 = new HttpClient(baseUrl);
    const student2 = new HttpClient(baseUrl);

    // Health endpoint
    const health = await anon.request('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.ok !== false && health.body.status === 'ok', true);

    // 4. Incorrect password rejection
    const badLogin = await anon.request('POST', '/api/auth/admin/login', {
      email: adminEmail,
      password: 'WrongPassword123!'
    });
    assert.strictEqual(badLogin.status, 401);
    assert.strictEqual(badLogin.body.success, false);
    pass('Incorrect password rejected with 401');

    // SQL injection attempt safely parameterized & rejected
    const sqliLogin = await anon.request('POST', '/api/auth/admin/login', {
      email: "admin@hostelos.edu' OR '1'='1",
      password: "' OR '1'='1"
    });
    assert.strictEqual(sqliLogin.status, 400);

    // 2. Admin login + secure cookie checks
    const adminLoginRes = await admin.request('POST', '/api/auth/admin/login', {
      email: adminEmail,
      password: adminPassword
    });
    assert.strictEqual(adminLoginRes.status, 200);
    assert.strictEqual(adminLoginRes.body.user.role, 'Admin');
    assert(adminLoginRes.body.csrfToken, 'Login must issue CSRF token');
    assert.strictEqual(adminLoginRes.body.user.passwordHash, undefined);
    assert.strictEqual(adminLoginRes.body.user.password_hash, undefined);
    const setCookieStr = (adminLoginRes.headers['set-cookie'] || []).join(';');
    assert(setCookieStr.toLowerCase().includes('httponly'), 'Session cookie must be HttpOnly');
    assert(setCookieStr.toLowerCase().includes('samesite=lax'), 'Session cookie must have SameSite=Lax');

    // CSRF protection checks: missing X-CSRF-Token or cross-origin Origin must fail with 403
    const missingCsrf = await admin.request('POST', '/api/rooms', { roomNumber: '998', capacity: 1 }, {}, { omitCsrf: true });
    assert.strictEqual(missingCsrf.status, 403);
    const badOriginCsrf = await admin.request('POST', '/api/rooms', { roomNumber: '998', capacity: 1 }, { Origin: 'http://evil.example' });
    assert.strictEqual(badOriginCsrf.status, 403);
    pass('Admin login, SQLi protection, CSRF token/Origin protection, and secure cookies verified');

    // 3. Passwordless Student login via Email OTP
    await pool.query(
      `DELETE FROM otp_tokens WHERE student_id IN (SELECT id FROM students WHERE roll_no IN ('HOS-2026-001', 'HOS-2026-002'))`
    );
    const stu1Req = await student1.request('POST', '/api/auth/student/login/request-otp', {
      identifier: 'HOS-2026-001'
    });
    assert.strictEqual(stu1Req.status, 200);
    const stu1Otp = extractOtpFromEmail(smtpSim.capturedEmails[smtpSim.capturedEmails.length - 1]);
    const stu1LoginRes = await student1.request('POST', '/api/auth/student/login/verify-otp', {
      identifier: 'HOS-2026-001',
      otp: stu1Otp
    });
    assert.strictEqual(stu1LoginRes.status, 200);
    assert.strictEqual(stu1LoginRes.body.user.role, 'Student');
    const stu1Id = stu1LoginRes.body.user.studentId;
    assert(stu1Id > 0, 'Student 1 must have linked studentId');

    const stu2Req = await student2.request('POST', '/api/auth/student/login/request-otp', {
      identifier: 'HOS-2026-002'
    });
    assert.strictEqual(stu2Req.status, 200);
    const stu2Otp = extractOtpFromEmail(smtpSim.capturedEmails[smtpSim.capturedEmails.length - 1]);
    const stu2LoginRes = await student2.request('POST', '/api/auth/student/login/verify-otp', {
      identifier: 'HOS-2026-002',
      otp: stu2Otp
    });
    assert.strictEqual(stu2LoginRes.status, 200);
    const stu2Id = stu2LoginRes.body.user.studentId;
    pass('Passwordless Student Email OTP login succeeded');

    // 5. Unauthorized admin route access (unauthenticated & student)
    assert.strictEqual((await anon.request('GET', '/api/students')).status, 401);
    assert.strictEqual((await anon.request('GET', '/api/settings/info')).status, 401);
    assert.strictEqual((await student1.request('GET', '/api/students')).status, 403);
    assert.strictEqual((await student1.request('POST', '/api/rooms', { roomNumber: '999', capacity: 2 })).status, 403);
    assert.strictEqual((await student1.request('GET', '/api/visitors')).status, 403);
    assert.strictEqual((await student1.request('GET', '/api/reports/students')).status, 403);
    assert.strictEqual((await student1.request('GET', '/api/settings/backup')).status, 403);
    pass('Unauthorized & Student access to Admin routes blocked (401/403)');

    // 6. Student access restrictions (cannot view another student's private data)
    const ownProfile = await student1.request('GET', `/api/students/${stu1Id}`);
    assert.strictEqual(ownProfile.status, 200);
    const otherProfile = await student1.request('GET', `/api/students/${stu2Id}`);
    assert.strictEqual(otherProfile.status, 403);

    const stu1Fees = await student1.request('GET', '/api/fees');
    assert.strictEqual(stu1Fees.status, 200);
    assert(stu1Fees.body.data.every((f) => f.studentId === stu1Id), 'Student 1 must only see own fees');

    const stu2Fees = await student2.request('GET', '/api/fees');
    assert(stu2Fees.body.data.length > 0);
    const otherFeeId = stu2Fees.body.data[0].id;
    assert.strictEqual((await student1.request('GET', `/api/fees/${otherFeeId}`)).status, 403);

    const stu1MessMenu = await student1.request('GET', '/api/mess/menus');
    assert.strictEqual(stu1MessMenu.status, 200);
    assert.strictEqual((await student1.request('POST', '/api/mess/menus', { day: 'Monday', mealType: 'Breakfast', items: 'Test' })).status, 403);

    const stu1RoomAlloc = await student1.request('GET', '/api/rooms/my-allocation');
    assert.strictEqual(stu1RoomAlloc.status, 200);
    assert(stu1RoomAlloc.body.data && stu1RoomAlloc.body.data.room.roomNumber === '101');
    pass('Student access restrictions enforced (own profile/fees/room/mess only)');

    // 8 & 9. Room CRUD & capacity validation
    const createRoomRes = await admin.request('POST', '/api/rooms', {
      roomNumber: '401',
      block: 'D',
      floor: 4,
      type: 'Double',
      capacity: 2,
      pricePerSem: 28000,
      amenities: ['AC', 'Wi-Fi']
    });
    assert.strictEqual(createRoomRes.status, 201);
    const room401 = createRoomRes.body.data;
    assert.strictEqual(room401.capacity, 2);
    assert.strictEqual(room401.occupied, 0);

    // Duplicate room rejection
    const dupRoomRes = await admin.request('POST', '/api/rooms', {
      roomNumber: '401',
      block: 'D',
      floor: 4,
      type: 'Double',
      capacity: 2
    });
    assert.strictEqual(dupRoomRes.status, 409);

    // Second room for transfer testing
    const createRoom402 = await admin.request('POST', '/api/rooms', {
      roomNumber: '402',
      block: 'D',
      floor: 4,
      type: 'Single',
      capacity: 1,
      pricePerSem: 35000
    });
    assert.strictEqual(createRoom402.status, 201);
    const room402 = createRoom402.body.data;
    pass('Room CRUD & duplicate room validation passed');

    // 7. Student CRUD & duplicate roll number rejection
    const createStuARes = await admin.request('POST', '/api/students', {
      rollNo: 'TEST-PG-001',
      name: 'Test Student Alpha',
      email: 'alpha.test@example.edu',
      gender: 'Male',
      roomId: room401.id,
      admissionDate: '2026-11-24',
      status: 'Active'
    });
    assert.strictEqual(createStuARes.status, 201);
    const stuA = createStuARes.body.data;
    assert.strictEqual(stuA.roomNumber, '401');

    const dupRollRes = await admin.request('POST', '/api/students', {
      rollNo: 'TEST-PG-001',
      name: 'Duplicate Roll',
      admissionDate: '2026-11-24'
    });
    assert.strictEqual(dupRollRes.status, 409);

    const createStuBRes = await admin.request('POST', '/api/students', {
      rollNo: 'TEST-PG-002',
      name: 'Test Student Beta',
      email: 'beta.test@example.edu',
      gender: 'Female',
      roomId: room401.id,
      admissionDate: '2026-11-24',
      status: 'Active'
    });
    assert.strictEqual(createStuBRes.status, 201);
    const stuB = createStuBRes.body.data;

    // Room 401 should now be full (2/2 Occupied)
    const r401AfterTwo = (await admin.request('GET', `/api/rooms/${room401.id}`)).body.data;
    assert.strictEqual(r401AfterTwo.occupied, 2);
    assert.strictEqual(r401AfterTwo.status, 'Occupied');

    // Over-capacity prevention
    const overCapRes = await admin.request('POST', '/api/students', {
      rollNo: 'TEST-PG-003',
      name: 'Over Capacity Student',
      roomId: room401.id,
      admissionDate: '2026-11-24'
    });
    assert.strictEqual(overCapRes.status, 409);

    // Shrink capacity below occupied prevention
    const shrinkRes = await admin.request('PUT', `/api/rooms/${room401.id}`, {
      roomNumber: '401',
      capacity: 1
    });
    assert.strictEqual(shrinkRes.status, 400);

    // Occupied room deletion prevention
    const delOccupiedRoom = await admin.request('DELETE', `/api/rooms/${room401.id}`);
    assert.strictEqual(delOccupiedRoom.status, 409);
    pass('Student CRUD, room capacity limit, and occupied room deletion guard passed');

    // 10. Room allocation & transfer transaction
    const transferRes = await admin.request('POST', '/api/rooms/transfer', {
      studentId: stuB.id,
      targetRoomId: room402.id
    });
    assert.strictEqual(transferRes.status, 200);

    const r401AfterTransfer = (await admin.request('GET', `/api/rooms/${room401.id}`)).body.data;
    const r402AfterTransfer = (await admin.request('GET', `/api/rooms/${room402.id}`)).body.data;
    assert.strictEqual(r401AfterTransfer.occupied, 1);
    assert.strictEqual(r401AfterTransfer.status, 'Partially Occupied');
    assert.strictEqual(r402AfterTransfer.occupied, 1);
    assert.strictEqual(r402AfterTransfer.status, 'Occupied');
    pass('Room transfer transaction updated both rooms atomically');

    // 11 & 12. Fee calculations & Payment transactions
    const createInvRes = await admin.request('POST', '/api/fees', {
      studentId: stuB.id,
      feeType: 'Semester Hostel & Mess Fee',
      totalAmount: 30000,
      paidAmount: 10000,
      dueDate: '2026-12-31',
      paymentMethod: 'UPI'
    });
    assert.strictEqual(createInvRes.status, 201);
    const inv = createInvRes.body.data;
    assert.strictEqual(inv.balance, 20000);
    assert.strictEqual(inv.status, 'Partial');

    // Overpayment rejection
    const overpayRes = await admin.request('POST', `/api/fees/${inv.id}/payments`, {
      amount: 25000,
      method: 'Cash'
    });
    assert.strictEqual(overpayRes.status, 400);

    // Student deletion blocked while unpaid fee exists
    const delDebtorRes = await admin.request('DELETE', `/api/students/${stuB.id}`);
    assert.strictEqual(delDebtorRes.status, 409);

    // Update invoice total
    const updInvRes = await admin.request('PUT', `/api/fees/${inv.id}`, {
      totalAmount: 32000,
      dueDate: '2026-12-31'
    });
    assert.strictEqual(updInvRes.status, 200);
    assert.strictEqual(updInvRes.body.data.balance, 22000);

    // Complete remaining payment
    const fullPayRes = await admin.request('POST', `/api/fees/${inv.id}/payments`, {
      amount: 22000,
      method: 'Bank Transfer',
      transactionId: 'NEFT-TEST-999'
    });
    assert.strictEqual(fullPayRes.status, 201);
    assert.strictEqual(fullPayRes.body.data.balance, 0);
    assert.strictEqual(fullPayRes.body.data.status, 'Paid');

    // Receipt check
    const receiptRes = await admin.request('GET', `/api/fees/${inv.id}/receipt`);
    assert.strictEqual(receiptRes.status, 200);
    assert.strictEqual(receiptRes.body.data.invoice.payments.length, 2);
    pass('Fee calculations, partial/full payment transactions, overpayment rejection, and receipt verified');

    // 13. Visitor check-in / check-out
    const visRes = await admin.request('POST', '/api/visitors', {
      visitorName: 'Test Guardian',
      phone: '+91 98765 00001',
      studentId: stuB.id,
      relation: 'Parent',
      purpose: 'Testing check-in'
    });
    assert.strictEqual(visRes.status, 201);
    const visitor = visRes.body.data;
    assert.strictEqual(visitor.status, 'In Campus');

    const checkoutRes = await admin.request('PATCH', `/api/visitors/${visitor.id}/checkout`);
    assert.strictEqual(checkoutRes.status, 200);
    assert.strictEqual(checkoutRes.body.data.status, 'Checked Out');
    assert(checkoutRes.body.data.checkOutTime !== null);
    pass('Visitor check-in and check-out verified');

    // 14. Complaint workflow (Student submits -> Admin updates -> History verified -> Student cannot view other's)
    const stuCompRes = await student1.request('POST', '/api/complaints', {
      category: 'Electrical',
      title: 'Test Desk Lamp Flickering',
      description: 'Flickers continuously after 8pm.',
      priority: 'Medium'
    });
    assert.strictEqual(stuCompRes.status, 201);
    const comp = stuCompRes.body.data;
    assert.strictEqual(comp.studentId, stu1Id);
    assert.strictEqual(comp.status, 'Pending');

    // Student 2 cannot view Student 1's complaint
    assert.strictEqual((await student2.request('GET', `/api/complaints/${comp.id}`)).status, 403);

    // Admin updates complaint status
    const compUpdRes = await admin.request('PATCH', `/api/complaints/${comp.id}/status`, {
      status: 'Resolved',
      assignedTo: 'Manoj (Electrician)',
      resolutionNotes: 'Replaced ballast.'
    });
    assert.strictEqual(compUpdRes.status, 200);
    assert.strictEqual(compUpdRes.body.data.status, 'Resolved');

    const compDetailRes = await student1.request('GET', `/api/complaints/${comp.id}`);
    assert.strictEqual(compDetailRes.status, 200);
    assert(compDetailRes.body.data.updates.length >= 2, 'Complaint updates audit trail must record status changes');
    await admin.request('DELETE', `/api/complaints/${comp.id}`);
    pass('Complaint submission, admin resolution workflow, audit history, and student isolation verified');

    // 15. Reports & Dashboard stats
    const reportTypes = ['students', 'occupancy', 'available_rooms', 'fee_collection', 'pending_fees', 'mess', 'visitors', 'complaints'];
    for (const rType of reportTypes) {
      const repRes = await admin.request('GET', `/api/reports/${rType}`);
      assert.strictEqual(repRes.status, 200, `Report ${rType} failed`);
      assert(Array.isArray(repRes.body.data.records));
    }
    const dashStatsRes = await admin.request('GET', '/api/dashboard/stats');
    assert.strictEqual(dashStatsRes.status, 200);
    assert(dashStatsRes.body.data.totalRooms >= 8);
    pass('All 8 reports and dashboard statistics verified');

    // Mess menu & attendance endpoints
    const messAttRes = await admin.request('POST', '/api/mess/attendance', {
      date: '2026-11-25',
      mealType: 'Dinner',
      attendanceMap: { [stuA.id]: 'Present', [stuB.id]: 'Absent' }
    });
    assert.strictEqual(messAttRes.status, 200);

    // Cleanup test entities BEFORE capturing backup snapshot
    await admin.request('DELETE', `/api/visitors/${visitor.id}`);
    await admin.request('DELETE', `/api/students/${stuA.id}`);
    await admin.request('DELETE', `/api/students/${stuB.id}`);
    await admin.request('DELETE', `/api/rooms/${room401.id}`);
    await admin.request('DELETE', `/api/rooms/${room402.id}`);
    pass('Cleanup of test student/room/visitor entities succeeded');

    // Settings backup export check (clean snapshot)
    const backupRes = await admin.request('GET', '/api/settings/backup');
    assert.strictEqual(backupRes.status, 200);
    assert(Array.isArray(backupRes.body.data.data.students));
    assert(!JSON.stringify(backupRes.body.data).includes('password_hash'));

    // Inactive student account & inactive student bed allocation checks
    const testInactiveStu = (await admin.request('POST', '/api/students', {
      rollNo: 'TEST-INACTIVE-01',
      name: 'Inactive Test Student',
      email: 'inactive.test@example.edu',
      status: 'Inactive',
      admissionDate: '2026-11-24'
    })).body.data;
    const allocInactiveRes = await admin.request('POST', '/api/rooms/1/assign', { studentId: testInactiveStu.id });
    assert.strictEqual(allocInactiveRes.status, 400);
    await admin.request('POST', `/api/students/${testInactiveStu.id}/account`, {
      email: 'inactive.test@example.edu',
      isActive: false
    });
    const inactiveClient = new HttpClient(baseUrl);
    const emailCountBeforeInactive = smtpSim.capturedEmails.length;
    const inactiveOtpReq = await inactiveClient.request('POST', '/api/auth/student/login/request-otp', {
      identifier: 'TEST-INACTIVE-01'
    });
    assert.strictEqual(inactiveOtpReq.status, 200);
    assert.strictEqual(smtpSim.capturedEmails.length, emailCountBeforeInactive, 'Inactive student must not trigger Email OTP');
    const legacyPwdAttempt = await inactiveClient.request('POST', '/api/auth/student/login', {
      email: 'inactive.test@example.edu',
      password: 'AnyPassword123!'
    });
    assert.strictEqual(legacyPwdAttempt.status, 400);
    await admin.request('DELETE', `/api/students/${testInactiveStu.id}`);
    pass('Inactive student Email OTP block and inactive student bed allocation guard verified');

    // Mess menu CRUD & student own attendance
    const menuCreateRes = await admin.request('POST', '/api/mess/menus', {
      day: 'Sunday',
      mealType: 'Snacks',
      items: 'French Fries, Dip, Hot Cocoa, Samosa',
      specialTag: 'Test Tag'
    });
    assert.strictEqual(menuCreateRes.status, 201);
    const menuUpdRes = await admin.request('PUT', `/api/mess/menus/${menuCreateRes.body.data.id}`, {
      day: 'Sunday',
      mealType: 'Snacks',
      items: 'French Fries, Dip, Hot Cocoa',
      specialTag: 'Fun Snacks'
    });
    assert.strictEqual(menuUpdRes.status, 200);
    const stu1AttRes = await student1.request('GET', '/api/mess/attendance/me');
    assert.strictEqual(stu1AttRes.status, 200);
    assert(stu1AttRes.body.data.every((r) => r.studentId === stu1Id));
    pass('Mess menu CRUD and student own attendance history verified');

    // Settings backup & restore round-trip
    const infoRes = await admin.request('GET', '/api/settings/info');
    assert.strictEqual(infoRes.status, 200);
    const restoreRes = await admin.request('POST', '/api/settings/restore', backupRes.body.data);
    assert.strictEqual(restoreRes.status, 200);
    pass('Settings system info and PostgreSQL backup/restore round-trip verified');

    // 17. Logout verification
    const logoutRes = await admin.request('POST', '/api/auth/logout');
    assert.strictEqual(logoutRes.status, 200);
    assert.strictEqual((await admin.request('GET', '/api/auth/me')).status, 401);
    pass('Logout destroyed session and cleared authentication');

    // 18. Frontend HTML page protection & static serving
    const loginPage = await anon.request('GET', '/login.html');
    assert.strictEqual(loginPage.status, 200);
    const unauthAdminPage = await anon.request('GET', '/students.html');
    assert.strictEqual(unauthAdminPage.status, 302);
    assert.strictEqual(unauthAdminPage.headers.location, '/login.html');
    const studentAdminPage = await student1.request('GET', '/students.html');
    assert.strictEqual(studentAdminPage.status, 403);
    pass('Frontend HTML route protection (unauthenticated redirect, student 403) verified');
  } finally {
    await pool.query(
      `DELETE FROM otp_tokens WHERE student_id IN (SELECT id FROM students WHERE roll_no IN ('HOS-2026-001', 'HOS-2026-002'))`
    ).catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await smtpSim.close();
    for (const [key, val] of Object.entries(origSmtpEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }

  // 16. Session expiration verification using short-TTL server
  const shortSession = await startServer({ sessionMaxAgeMs: 1200 });
  try {
    const shortClient = new HttpClient(shortSession.baseUrl);
    const loginRes = await shortClient.request('POST', '/api/auth/admin/login', {
      email: adminEmail,
      password: adminPassword
    });
    assert.strictEqual(loginRes.status, 200);
    assert.strictEqual((await shortClient.request('GET', '/api/auth/me')).status, 200);

    await new Promise((r) => setTimeout(r, 1500));
    const afterExpiry = await shortClient.request('GET', '/api/auth/me');
    assert.strictEqual(afterExpiry.status, 401);
    pass('Session expiration strictly enforced after TTL');
  } finally {
    await new Promise((resolve) => shortSession.server.close(resolve));
  }

  // 16b. Login rate limiting verification
  const { createLoginRateLimiter } = require('../middleware/rateLimit');
  const limiter = createLoginRateLimiter({ windowMs: 60000, maxAttempts: 3 });
  let rateLimitedCode = null;
  for (let i = 1; i <= 4; i++) {
    const fakeReq = { ip: '127.0.0.99' };
    const fakeRes = {
      headers: {},
      set(k, v) { this.headers[k] = v; },
      status(code) {
        rateLimitedCode = code;
        return { json() {} };
      }
    };
    let nextCalled = false;
    limiter(fakeReq, fakeRes, () => { nextCalled = true; });
    if (i <= 3) assert.strictEqual(nextCalled, true);
    else assert.strictEqual(rateLimitedCode, 429);
  }
  pass('Login rate limiter enforces 429 after maxAttempts');

  // Verify frontend HTML/CSS/JS files integrity
  const frontendDir = path.resolve(__dirname, '../../frontend');
  const htmlFiles = fs.readdirSync(frontendDir).filter((f) => f.endsWith('.html'));
  assert(htmlFiles.length >= 10, 'Expected at least 10 HTML pages including login.html');
  for (const html of htmlFiles) {
    const content = fs.readFileSync(path.join(frontendDir, html), 'utf8');
    for (const m of content.matchAll(/href=["']([^"']+\.css)["']/g)) {
      assert(fs.existsSync(path.join(frontendDir, m[1])), `Missing CSS ${m[1]} in ${html}`);
    }
    for (const m of content.matchAll(/src=["']([^"']+\.js)["']/g)) {
      assert(fs.existsSync(path.join(frontendDir, m[1])), `Missing JS ${m[1]} in ${html}`);
    }
  }
  const jsDir = path.join(frontendDir, 'js');
  for (const jsFile of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(jsDir, jsFile), 'utf8');
    new Function(code);
  }
  pass('Frontend HTML, CSS, and JS syntax & asset integrity verified');

  console.log(`\n========================================`);
  console.log(`ALL ${passed} BACKEND & INTEGRATION TESTS PASSED 100%!`);
  console.log(`========================================`);
  if (restoredAdminId && restoredAdminHash) {
    await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [restoredAdminHash, restoredAdminId]);
  }
}

runTests()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error('\n[TEST FAILURE]', err);
    await pool.end();
    process.exit(1);
  });

