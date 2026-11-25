const { Pool } = require('pg');
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const isNeon = Boolean(process.env.DATABASE_URL);

const pool = new Pool({
  ...(isNeon
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false }
      }
    : {
        host: process.env.DB_HOST || '127.0.0.1',
        port: parseInt(process.env.DB_PORT, 10) || 5432,
        database: process.env.DB_NAME || 'hostelos',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || ''
      }),
  max: isNeon ? 5 : 15,
  idleTimeoutMillis: isNeon ? 10000 : 30000,
  connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected PostgreSQL pool error:', err.message);
});

async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Executes a callback inside a PostgreSQL transaction.
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withTransaction(fn) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[DB] Rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

async function testConnection() {
  const result = await pool.query(
    'SELECT NOW() AS now, current_database() AS database'
  );
  return result.rows[0];
}

module.exports = {
  pool,
  query,
  withTransaction,
  testConnection
};
