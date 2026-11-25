const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { createApp } = require('./app');
const { pool, testConnection } = require('./config/db');
const { seedInitialAdmin } = require('./database/seedAdmin');

const PORT = parseInt(process.env.PORT, 10) || 5000;

async function startServer() {
  try {
    const dbInfo = await testConnection();
    console.log(`[Server] Connected to PostgreSQL database "${dbInfo.database}".`);

    const isDev = process.env.NODE_ENV === 'development';
    const adminResult = await seedInitialAdmin(pool, {
      syncInDev: isDev,
      forceResetInDev: isDev && process.env.ADMIN_RESET_ON_START === 'true'
    });

    const app = createApp();
    const server = app.listen(PORT, () => {
      console.log(`[Server] HostelOS running at http://localhost:${PORT}`);
      if (isDev && adminResult && adminResult.password) {
        const actionNote = adminResult.created
          ? 'Created initial Admin account'
          : adminResult.reset
            ? 'Synchronized/reset Admin credentials for development'
            : 'Development Admin account ready';
        console.log(`[Admin] ${actionNote}:`);
        console.log(`[Admin]   Email:    ${adminResult.email}`);
        console.log(`[Admin]   Password: ${adminResult.password}`);
      }
    });

    const shutdown = async () => {
      console.log('\n[Server] Shutting down gracefully...');
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('[Server] Failed to start server:', err.message);
    process.exit(1);
  }
}

startServer();
