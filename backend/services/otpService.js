const crypto = require('crypto');
const { pool, query } = require('../config/db');
const { AppError } = require('../utils/errors');
const { isSmtpConfigured, sendOtpEmail } = require('../utils/mailer');
const { logActivity } = require('../utils/activityLogger');

const OTP_EXPIRY_MINUTES = 5;
const OTP_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;

const GENERIC_SIGNUP_MESSAGE =
  'If your roll number and email address match an eligible student record, a 6-digit verification code has been sent.';
const GENERIC_LOGIN_MESSAGE =
  'If an active verified student account matches your details, a 6-digit sign-in code has been sent to the registered email.';
const GENERIC_OTP_INVALID_MESSAGE = 'Invalid or expired verification code.';

function getOtpHmacSecret() {
  const secret = process.env.OTP_SECRET || process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error('SESSION_SECRET or OTP_SECRET must be set.');
  }
  return secret;
}

function maskEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const atIdx = normalized.indexOf('@');
  if (atIdx <= 0) return 'your registered email';
  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local.slice(0, 2)}***@${domain}`;
}

function generateSecureOtp() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
}

function hashOtp(otp, salt = crypto.randomBytes(16).toString('hex')) {
  const digest = crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${salt}:${String(otp).trim()}`)
    .digest('hex');
  return `${salt}:${digest}`;
}

function verifyOtpHash(otp, storedHash) {
  if (!otp || !storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const computedHex = crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${salt}:${String(otp).trim()}`)
    .digest('hex');

  const bufA = Buffer.from(computedHex, 'hex');
  const bufB = Buffer.from(expectedHex, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function cleanupExpiredOtps(client) {
  await client.query(
    `DELETE FROM otp_tokens
     WHERE (expires_at < NOW() - INTERVAL '1 hour')
        OR (consumed_at IS NOT NULL AND consumed_at < NOW() - INTERVAL '1 hour')
        OR (invalidated_at IS NOT NULL AND invalidated_at < NOW() - INTERVAL '1 hour')`
  );
}

async function checkCooldownAndIssueOtp({ student, userId = null, email, purpose }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await cleanupExpiredOtps(client);

    const recentRes = await client.query(
      `SELECT id, EXTRACT(EPOCH FROM (NOW() - last_sent_at))::INT AS elapsed_sec
       FROM otp_tokens
       WHERE student_id = $1
         AND purpose = $2
         AND last_sent_at > NOW() - ($3 * INTERVAL '1 second')
       ORDER BY last_sent_at DESC
       LIMIT 1
       FOR UPDATE`,
      [student.id, purpose, OTP_COOLDOWN_SECONDS]
    );

    if (recentRes.rows.length > 0) {
      const elapsed = Number(recentRes.rows[0].elapsed_sec) || 0;
      const retryAfterSeconds = Math.max(1, OTP_COOLDOWN_SECONDS - elapsed);
      await client.query('ROLLBACK');
      throw new AppError(
        `Please wait ${retryAfterSeconds} second(s) before requesting another verification code.`,
        429,
        { retryAfterSeconds }
      );
    }

    await client.query(
      `UPDATE otp_tokens
       SET invalidated_at = NOW()
       WHERE student_id = $1 AND purpose = $2 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [student.id, purpose]
    );

    const otp = generateSecureOtp();
    const otpHash = hashOtp(otp);

    await client.query(
      `INSERT INTO otp_tokens (student_id, user_id, email, purpose, otp_hash, max_attempts, expires_at, last_sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 * INTERVAL '1 minute'), NOW())`,
      [student.id, userId, email, purpose, otpHash, OTP_MAX_ATTEMPTS, OTP_EXPIRY_MINUTES]
    );

    await sendOtpEmail({
      to: email,
      recipientName: student.name,
      otp,
      purpose,
      expiresMinutes: OTP_EXPIRY_MINUTES
    });

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_e) {}
    throw err;
  } finally {
    client.release();
  }
}

async function requestSignupOtp({ rollNo, email }) {
  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP service (Gmail SMTP) is not configured. Contact the administrator to configure SMTP settings.',
      503
    );
  }

  const normRoll = String(rollNo || '').trim();
  const normEmail = String(email || '').trim().toLowerCase();

  const fallbackResponse = {
    message: GENERIC_SIGNUP_MESSAGE,
    maskedEmail: maskEmail(normEmail),
    expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    cooldownSeconds: OTP_COOLDOWN_SECONDS
  };

  const stuRes = await query(
    `SELECT s.id, s.roll_no, s.name, s.email, s.status, s.portal_enabled, s.user_id,
            u.is_verified, u.is_active AS user_is_active
     FROM students s
     LEFT JOIN users u ON u.id = s.user_id
     WHERE LOWER(s.roll_no) = LOWER($1)
     LIMIT 1`,
    [normRoll]
  );

  if (!stuRes.rows.length) {
    return fallbackResponse;
  }

  const student = stuRes.rows[0];
  const storedEmail = String(student.email || '').trim().toLowerCase();
  const alreadyVerified = Boolean(student.user_id && student.is_verified);

  const eligible = Boolean(
    storedEmail &&
    storedEmail === normEmail &&
    student.status === 'Active' &&
    student.portal_enabled === true &&
    !alreadyVerified
  );

  if (!eligible) {
    return fallbackResponse;
  }

  const conflictUser = await query(
    `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> COALESCE($2, -1)`,
    [normEmail, student.user_id || null]
  );
  if (conflictUser.rows.length) {
    return fallbackResponse;
  }

  await checkCooldownAndIssueOtp({
    student,
    userId: student.user_id || null,
    email: normEmail,
    purpose: 'signup'
  });

  return fallbackResponse;
}

async function verifySignupOtp({ rollNo, email, otp }) {
  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP service (Gmail SMTP) is not configured. Contact the administrator to configure SMTP settings.',
      503
    );
  }

  const normRoll = String(rollNo || '').trim();
  const normEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();

  if (!normRoll || !normEmail || !/^\d{6}$/.test(cleanOtp)) {
    throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const stuRes = await client.query(
      `SELECT s.id, s.roll_no, s.name, s.email, s.status, s.portal_enabled, s.user_id,
              u.is_verified, u.is_active AS user_is_active
       FROM students s
       LEFT JOIN users u ON u.id = s.user_id
       WHERE LOWER(s.roll_no) = LOWER($1)
         AND LOWER(COALESCE(s.email, '')) = $2
       FOR UPDATE OF s`,
      [normRoll, normEmail]
    );

    if (!stuRes.rows.length) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const student = stuRes.rows[0];
    if ((student.user_id && student.is_verified) || student.status !== 'Active' || !student.portal_enabled) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const tokenRes = await client.query(
      `SELECT * FROM otp_tokens
       WHERE student_id = $1 AND purpose = 'signup' AND consumed_at IS NULL AND invalidated_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [student.id]
    );

    if (!tokenRes.rows.length) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const tokenRow = tokenRes.rows[0];

    if (new Date(tokenRow.expires_at) <= new Date()) {
      await client.query(`UPDATE otp_tokens SET invalidated_at = NOW() WHERE id = $1`, [tokenRow.id]);
      await client.query('COMMIT');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    if (tokenRow.failed_attempts >= tokenRow.max_attempts) {
      await client.query(`UPDATE otp_tokens SET invalidated_at = NOW() WHERE id = $1`, [tokenRow.id]);
      await client.query('COMMIT');
      throw new AppError('Maximum verification attempts exceeded. Please request a new OTP.', 429);
    }

    if (!verifyOtpHash(cleanOtp, tokenRow.otp_hash)) {
      const nextAttempts = tokenRow.failed_attempts + 1;
      const locked = nextAttempts >= tokenRow.max_attempts;
      await client.query(
        `UPDATE otp_tokens
         SET failed_attempts = $1, invalidated_at = CASE WHEN $2 THEN NOW() ELSE NULL END
         WHERE id = $3`,
        [nextAttempts, locked, tokenRow.id]
      );
      await client.query('COMMIT');
      if (locked) {
        throw new AppError('Maximum verification attempts exceeded. Please request a new OTP.', 429);
      }
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    await client.query(`UPDATE otp_tokens SET consumed_at = NOW() WHERE id = $1`, [tokenRow.id]);

    let userId = student.user_id;
    if (userId) {
      await client.query(
        `UPDATE users
         SET email = $1, full_name = $2, role = 'Student', password_hash = NULL,
             is_active = TRUE, is_verified = TRUE, verified_at = NOW(), last_login_at = NOW(), updated_at = NOW()
         WHERE id = $3`,
        [normEmail, student.name, userId]
      );
    } else {
      const conflictUser = await client.query(`SELECT id FROM users WHERE LOWER(email) = $1`, [normEmail]);
      if (conflictUser.rows.length) {
        await client.query('ROLLBACK');
        throw new AppError('Unable to complete registration for this email address.', 409);
      }

      const insUser = await client.query(
        `INSERT INTO users (email, password_hash, full_name, role, is_active, is_verified, verified_at, last_login_at)
         VALUES ($1, NULL, $2, 'Student', TRUE, TRUE, NOW(), NOW())
         RETURNING id`,
        [normEmail, student.name]
      );
      userId = insUser.rows[0].id;

      await client.query(`UPDATE students SET user_id = $1, updated_at = NOW() WHERE id = $2`, [userId, student.id]);
    }

    await logActivity(client, {
      userId,
      type: 'auth',
      title: 'Student Registered via Email OTP',
      description: `${student.name} (${student.roll_no}) verified email and activated Student Portal access`,
      icon: 'user'
    });

    await client.query('COMMIT');

    return {
      id: userId,
      email: normEmail,
      fullName: student.name,
      role: 'Student',
      studentId: student.id,
      rollNo: student.roll_no
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_e) {}
    throw err;
  } finally {
    client.release();
  }
}

async function requestLoginOtp({ identifier }) {
  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP service (Gmail SMTP) is not configured. Contact the administrator to configure SMTP settings.',
      503
    );
  }

  const norm = String(identifier || '').trim().toLowerCase();
  const isEmailInput = norm.includes('@');

  const fallbackResponse = {
    message: GENERIC_LOGIN_MESSAGE,
    maskedEmail: isEmailInput ? maskEmail(norm) : 'your registered email',
    expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    cooldownSeconds: OTP_COOLDOWN_SECONDS
  };

  const stuRes = await query(
    `SELECT s.id, s.roll_no, s.name, s.email, s.status, s.portal_enabled, s.user_id,
            u.email AS user_email, u.is_active AS user_is_active, u.is_verified
     FROM students s
     INNER JOIN users u ON u.id = s.user_id
     WHERE (LOWER(s.roll_no) = $1 OR LOWER(COALESCE(s.email, '')) = $1 OR LOWER(COALESCE(u.email, '')) = $1)
       AND u.role = 'Student'
     LIMIT 1`,
    [norm]
  );

  if (!stuRes.rows.length) {
    return fallbackResponse;
  }

  const student = stuRes.rows[0];
  const targetEmail = String(student.email || student.user_email || '').trim().toLowerCase();
  const eligible = Boolean(
    targetEmail &&
    student.is_verified === true &&
    student.user_is_active === true &&
    student.status === 'Active' &&
    student.portal_enabled === true
  );

  if (!eligible) {
    return fallbackResponse;
  }

  await checkCooldownAndIssueOtp({
    student,
    userId: student.user_id,
    email: targetEmail,
    purpose: 'login'
  });

  return {
    message: GENERIC_LOGIN_MESSAGE,
    maskedEmail: maskEmail(targetEmail),
    expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    cooldownSeconds: OTP_COOLDOWN_SECONDS
  };
}

async function verifyLoginOtp({ identifier, otp }) {
  if (!isSmtpConfigured()) {
    throw new AppError(
      'Email OTP service (Gmail SMTP) is not configured. Contact the administrator to configure SMTP settings.',
      503
    );
  }

  const norm = String(identifier || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();

  if (!norm || !/^\d{6}$/.test(cleanOtp)) {
    throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const stuRes = await client.query(
      `SELECT s.id, s.roll_no, s.name, s.email, s.status, s.portal_enabled, s.user_id,
              u.email AS user_email, u.is_active AS user_is_active, u.is_verified
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       WHERE (LOWER(s.roll_no) = $1 OR LOWER(COALESCE(s.email, '')) = $1 OR LOWER(COALESCE(u.email, '')) = $1)
         AND u.role = 'Student'
       FOR UPDATE OF s`,
      [norm]
    );

    if (!stuRes.rows.length) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const student = stuRes.rows[0];
    const targetEmail = String(student.email || student.user_email || '').trim().toLowerCase();
    if (!targetEmail || !student.is_verified || !student.user_is_active || student.status !== 'Active' || !student.portal_enabled) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const tokenRes = await client.query(
      `SELECT * FROM otp_tokens
       WHERE student_id = $1 AND purpose = 'login' AND consumed_at IS NULL AND invalidated_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [student.id]
    );

    if (!tokenRes.rows.length) {
      await client.query('ROLLBACK');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    const tokenRow = tokenRes.rows[0];

    if (new Date(tokenRow.expires_at) <= new Date()) {
      await client.query(`UPDATE otp_tokens SET invalidated_at = NOW() WHERE id = $1`, [tokenRow.id]);
      await client.query('COMMIT');
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    if (tokenRow.failed_attempts >= tokenRow.max_attempts) {
      await client.query(`UPDATE otp_tokens SET invalidated_at = NOW() WHERE id = $1`, [tokenRow.id]);
      await client.query('COMMIT');
      throw new AppError('Maximum verification attempts exceeded. Please request a new OTP.', 429);
    }

    if (!verifyOtpHash(cleanOtp, tokenRow.otp_hash)) {
      const nextAttempts = tokenRow.failed_attempts + 1;
      const locked = nextAttempts >= tokenRow.max_attempts;
      await client.query(
        `UPDATE otp_tokens
         SET failed_attempts = $1, invalidated_at = CASE WHEN $2 THEN NOW() ELSE NULL END
         WHERE id = $3`,
        [nextAttempts, locked, tokenRow.id]
      );
      await client.query('COMMIT');
      if (locked) {
        throw new AppError('Maximum verification attempts exceeded. Please request a new OTP.', 429);
      }
      throw new AppError(GENERIC_OTP_INVALID_MESSAGE, 400);
    }

    await client.query(`UPDATE otp_tokens SET consumed_at = NOW() WHERE id = $1`, [tokenRow.id]);

    await client.query(
      `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [student.user_id]
    );

    await logActivity(client, {
      userId: student.user_id,
      type: 'auth',
      title: 'Student Logged In via Email OTP',
      description: `${student.name} (${student.roll_no}) signed in via Email OTP`,
      icon: 'user'
    });

    await client.query('COMMIT');

    return {
      id: student.user_id,
      email: targetEmail,
      fullName: student.name,
      role: 'Student',
      studentId: student.id,
      rollNo: student.roll_no
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_e) {}
    throw err;
  } finally {
    client.release();
  }
}

async function resendOtp({ purpose, rollNo, email, identifier }) {
  if (purpose === 'signup') {
    if (!rollNo || !email) {
      throw new AppError('Roll number and email are required to resend verification OTP.', 400);
    }
    return requestSignupOtp({ rollNo, email });
  }
  if (purpose === 'login') {
    if (!identifier) {
      throw new AppError('Email or Roll Number is required to resend login OTP.', 400);
    }
    return requestLoginOtp({ identifier });
  }
  throw new AppError('Invalid OTP purpose.', 400);
}

module.exports = {
  OTP_EXPIRY_MINUTES,
  OTP_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  maskEmail,
  requestSignupOtp,
  verifySignupOtp,
  requestLoginOtp,
  verifyLoginOtp,
  resendOtp
};
