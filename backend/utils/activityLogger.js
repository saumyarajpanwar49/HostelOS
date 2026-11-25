const { query } = require('../config/db');

async function logActivity(clientOrPool, { userId = null, type, title, description, icon = 'info' }) {
  const executor = clientOrPool && typeof clientOrPool.query === 'function' ? clientOrPool : { query };
  await executor.query(
    `INSERT INTO activity_logs (user_id, type, title, description, icon)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, type, title, description, icon]
  );
}

module.exports = { logActivity };

