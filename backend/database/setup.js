const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { pool } = require('../config/db');
const { seedInitialAdmin } = require('./seedAdmin');

async function setupDatabase() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const seedPath = path.join(__dirname, 'seed.sql');

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const seedSql = fs.readFileSync(seedPath, 'utf8');

  console.log('[Setup] Applying database schema...');
  await pool.query(schemaSql);
  console.log('[Setup] Schema applied successfully.');

  console.log('[Setup] Seeding operational sample data...');
  await pool.query(seedSql);
  console.log('[Setup] Sample data seeded successfully.');

  console.log('[Setup] Ensuring initial Admin account...');
  await seedInitialAdmin(pool);
}

if (require.main === module) {
  setupDatabase()
    .then(async () => {
      console.log('[Setup] Database setup completed successfully.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('[Setup] Database setup failed:', err.message);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { setupDatabase };
