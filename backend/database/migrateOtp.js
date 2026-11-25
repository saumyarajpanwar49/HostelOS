const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { pool } = require('../config/db');

/**
 * Non-destructive migration to Email OTP (Nodemailer + Gmail SMTP).
 * Preserves all existing students, users, rooms, and operational records.
 */
async function migrateEmailOtp() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ
    `);

    await client.query(`
      UPDATE users
      SET is_verified = TRUE,
          verified_at = COALESCE(verified_at, NOW())
      WHERE is_verified = FALSE
        AND (role = 'Admin' OR id IN (SELECT user_id FROM students WHERE user_id IS NOT NULL))
    `);

    await client.query(`
      ALTER TABLE students
        ADD COLUMN IF NOT EXISTS portal_enabled BOOLEAN NOT NULL DEFAULT TRUE
    `);

    await client.query(`DROP TABLE IF EXISTS sms_otp_sessions`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS otp_tokens (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        email VARCHAR(255) NOT NULL,
        purpose VARCHAR(20) NOT NULL CHECK (purpose IN ('signup', 'login')),
        otp_hash TEXT NOT NULL,
        failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0 AND failed_attempts <= 5),
        max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
        expires_at TIMESTAMPTZ NOT NULL,
        last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        consumed_at TIMESTAMPTZ,
        invalidated_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_otp_tokens_student_purpose ON otp_tokens(student_id, purpose, created_at DESC)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otp_tokens_active ON otp_tokens(student_id, purpose) WHERE consumed_at IS NULL AND invalidated_at IS NULL`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otp_tokens_expires ON otp_tokens(expires_at)`);

    await client.query('COMMIT');
    console.log('[Migration] Email OTP schema migration applied successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Migration] Email OTP migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

migrateEmailOtp();

