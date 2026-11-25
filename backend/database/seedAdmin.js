const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcrypt');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { pool } = require('../config/db');

const BCRYPT_ROUNDS = 12;

function isConfiguredSecret(val) {
  const s = String(val || '').trim();
  return Boolean(s && s !== 'replace_with_a_strong_admin_password');
}

function generateDevPassword() {
  return `Adm-${crypto.randomBytes(9).toString('base64url')}`;
}

async function seedInitialAdmin(clientOrPool = pool, options = {}) {
  const { syncInDev = false, forceResetInDev = false } = options;
  const isDev = process.env.NODE_ENV === 'development';

  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'Chief Warden').trim();

  if (isConfiguredSecret(envPassword) && envPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }

  const existingAdmin = await clientOrPool.query(
    `SELECT id, email, full_name, role, password_hash, is_active, is_verified
     FROM users
     WHERE role = 'Admin' OR ($1 <> '' AND LOWER(email) = LOWER($1))
     ORDER BY CASE WHEN role = 'Admin' THEN 0 ELSE 1 END, id ASC
     LIMIT 1`,
    [envEmail]
  );

  if (existingAdmin.rows.length > 0) {
    const row = existingAdmin.rows[0];

    if (!isDev || !syncInDev) {
      return {
        created: false,
        reset: false,
        status: 'existing',
        email: row.email,
        password: null
      };
    }

    const targetEmail = envEmail || String(row.email || '').trim().toLowerCase();
    const hasEnvPassword = isConfiguredSecret(envPassword);

    if (hasEnvPassword) {
      const emailMatches = String(row.email || '').trim().toLowerCase() === targetEmail;
      const passwordMatches = row.password_hash
        ? await bcrypt.compare(envPassword, row.password_hash)
        : false;
      const needsSync =
        forceResetInDev || !emailMatches || !passwordMatches || !row.is_active || !row.is_verified || row.role !== 'Admin';

      if (needsSync) {
        const nextHash = await bcrypt.hash(envPassword, BCRYPT_ROUNDS);
        await clientOrPool.query(
          `UPDATE users
           SET email = $1,
               password_hash = $2,
               full_name = COALESCE(NULLIF(full_name, ''), $3),
               role = 'Admin',
               is_active = TRUE,
               is_verified = TRUE,
               verified_at = COALESCE(verified_at, NOW()),
               updated_at = NOW()
           WHERE id = $4`,
          [targetEmail, nextHash, adminName, row.id]
        );
      }

      return {
        created: false,
        reset: needsSync,
        status: needsSync ? 'reset' : 'existing',
        email: targetEmail,
        password: envPassword
      };
    }

    // Development-only safe password reset when ADMIN_PASSWORD is not configured in .env
    const devPassword = generateDevPassword();
    const devHash = await bcrypt.hash(devPassword, BCRYPT_ROUNDS);
    await clientOrPool.query(
      `UPDATE users
       SET email = $1,
           password_hash = $2,
           role = 'Admin',
           is_active = TRUE,
           is_verified = TRUE,
           verified_at = COALESCE(verified_at, NOW()),
           updated_at = NOW()
       WHERE id = $3`,
      [targetEmail, devHash, row.id]
    );

    return {
      created: false,
      reset: true,
      status: 'reset',
      email: targetEmail,
      password: devPassword
    };
  }

  // No Admin exists yet: create initial Admin account
  const targetEmail = envEmail || (isDev ? 'admin@hostelos.edu' : '');
  const targetPassword = isConfiguredSecret(envPassword) ? envPassword : (isDev ? generateDevPassword() : '');

  if (!targetEmail || !targetPassword) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in environment variables.');
  }

  const passwordHash = await bcrypt.hash(targetPassword, BCRYPT_ROUNDS);
  const inserted = await clientOrPool.query(
    `INSERT INTO users (email, password_hash, full_name, role, is_active, is_verified, verified_at)
     VALUES ($1, $2, $3, 'Admin', TRUE, TRUE, NOW())
     RETURNING id, email, full_name, role, created_at`,
    [targetEmail, passwordHash, adminName]
  );

  return {
    created: true,
    reset: false,
    status: 'created',
    admin: inserted.rows[0],
    email: inserted.rows[0].email,
    password: isDev ? targetPassword : null
  };
}

if (require.main === module) {
  const isDev = process.env.NODE_ENV === 'development';
  const forceResetInDev = process.argv.includes('--reset-dev');
  seedInitialAdmin(pool, { syncInDev: isDev, forceResetInDev })
    .then((result) => {
      if (result.created) {
        console.log(`[Seed] Initial Admin account created for ${result.email} (Role: Admin).`);
      } else if (result.reset) {
        console.log(`[Seed] Development Admin credentials reset for ${result.email}.`);
      } else {
        console.log(`[Seed] Admin account already exists (${result.email}).`);
      }
      if (isDev && result.password) {
        console.log(`[Admin] Development Email:    ${result.email}`);
        console.log(`[Admin] Development Password: ${result.password}`);
      }
      return pool.end();
    })
    .catch(async (err) => {
      console.error('[Seed] Admin seed failed:', err.message);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { seedInitialAdmin };
