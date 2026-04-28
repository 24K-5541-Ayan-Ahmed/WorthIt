const pool = require('./pool');
const fs   = require('fs');
const path = require('path');

// Reads schema.sql and runs it against the configured database.
// Safe to run on a fresh database - the schema uses DROP IF EXISTS before creating tables.
async function runMigration() {
  console.log('Starting database migration...');

  const sqlPath = path.join(__dirname, 'schema.sql');

  try {
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await pool.query(sql);
    console.log('Schema applied successfully.');
  } catch (err) {
    console.error('Migration failed:');
    console.error(err.message);
  } finally {
    process.exit();
  }
}

runMigration();
