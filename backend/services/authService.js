const bcrypt = require('bcrypt');
const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');

async function authenticateUser({ email, password, expectedRole = null }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new AppError('Email and password are required.', 400);
  }

  const res = await query(
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.is_active, u.is_verified,
            s.id AS student_id, s.roll_no, s.portal_enabled, s.status AS student_status
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id
     WHERE LOWER(u.email) = $1
     LIMIT 1`,
    [normalizedEmail]
  );

  if (!res.rows.length) {
    throw new AppError('Invalid email or password.', 401);
  }

  const user = res.rows[0];
  if (!user.is_active) {
    throw new AppError('This account has been deactivated. Contact the hostel administrator.', 403);
  }

  if (user.role === 'Student') {
    throw new AppError('Student portal accounts use passwordless Email OTP login. Please sign in with Email OTP.', 400);
  }

  if (expectedRole && user.role !== expectedRole) {
    throw new AppError(`Access denied. Please use the ${user.role} login portal.`, 403);
  }

  if (!user.password_hash) {
    throw new AppError('Password login is not enabled for this account.', 400);
  }

  const passwordValid = await bcrypt.compare(password, user.password_hash);
  if (!passwordValid) {
    throw new AppError('Invalid email or password.', 401);
  }

  await query(`UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`, [user.id]);

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    studentId: user.student_id || null,
    rollNo: user.roll_no || null
  };
}

async function getCurrentUserProfile(sessionUser) {
  if (!sessionUser || !sessionUser.id) return null;

  const res = await query(
    `SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.is_verified, u.last_login_at,
            s.id AS student_id, s.roll_no, s.name AS student_name, s.avatar, s.status AS student_status, s.portal_enabled
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id
     WHERE u.id = $1`,
    [sessionUser.id]
  );

  if (!res.rows.length) return null;
  const row = res.rows[0];

  if (!row.is_active) return null;
  if (row.role === 'Student' && (row.portal_enabled === false || (row.student_status && row.student_status !== 'Active'))) {
    return null;
  }

  return {
    id: row.id,
    email: row.email || null,
    fullName: row.full_name,
    role: row.role,
    isVerified: Boolean(row.is_verified),
    lastLoginAt: row.last_login_at,
    studentId: row.student_id || null,
    rollNo: row.roll_no || null,
    avatar: row.avatar || (row.role === 'Admin' ? 'AD' : 'ST')
  };
}

/**
 * Admin control over student portal access:
 * - Can enable or disable portal access before or after student Email OTP signup.
 * - Updates registered email if provided.
 * - Strictly passwordless (students sign up and sign in via Email OTP).
 */
async function createOrUpdateStudentAccount(studentId, { email, isActive = true }, actorUserId = null) {
  return withTransaction(async (client) => {
    const stuRes = await client.query(
      `SELECT id, user_id, name, email, portal_enabled FROM students WHERE id = $1 FOR UPDATE`,
      [studentId]
    );
    if (!stuRes.rows.length) {
      throw new AppError('Student not found.', 404);
    }

    const student = stuRes.rows[0];
    const portalEnabled = Boolean(isActive);
    const targetEmail = email !== undefined
      ? (email ? String(email).trim().toLowerCase() : '')
      : String(student.email || '').trim().toLowerCase();

    if (email !== undefined && !targetEmail) {
      throw new AppError('Valid registered student email is required.', 400);
    }

    if (targetEmail) {
      const stuEmailConflict = await client.query(
        `SELECT id FROM students WHERE LOWER(email) = $1 AND id <> $2`,
        [targetEmail, studentId]
      );
      if (stuEmailConflict.rows.length) {
        throw new AppError('Another student is already registered with this email address.', 409);
      }

      const userEmailConflict = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> COALESCE($2, -1)`,
        [targetEmail, student.user_id || null]
      );
      if (userEmailConflict.rows.length) {
        throw new AppError('Another user already uses this email address.', 409);
      }
    }

    if (student.user_id) {
      await client.query(
        `UPDATE users
         SET email = COALESCE(NULLIF($1, ''), email),
             full_name = $2,
             role = 'Student',
             password_hash = NULL,
             is_active = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [targetEmail, student.name, portalEnabled, student.user_id]
      );
    }

    await client.query(
      `UPDATE students
       SET email = CASE WHEN $1 <> '' THEN $1 ELSE email END,
           portal_enabled = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [targetEmail, portalEnabled, studentId]
    );

    if (!portalEnabled) {
      await client.query(
        `UPDATE otp_tokens SET invalidated_at = NOW() WHERE student_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [studentId]
      );
    }

    await client.query(
      `INSERT INTO activity_logs (user_id, type, title, description, icon)
       VALUES ($1, 'auth', 'Student Portal Access Updated', $2, 'user')`,
      [actorUserId, `Portal access ${portalEnabled ? 'enabled' : 'disabled'} for ${student.name}`]
    );

    return {
      studentId,
      userId: student.user_id || null,
      email: targetEmail || null,
      role: 'Student',
      isActive: portalEnabled,
      portalEnabled
    };
  });
}

module.exports = {
  authenticateUser,
  getCurrentUserProfile,
  createOrUpdateStudentAccount
};
