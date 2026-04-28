const { Pool } = require('pg');
require('dotenv').config();

// Use DATABASE_URL if it's set (e.g. on Neon or Heroku), otherwise fall back to individual env vars.
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    })
  : new Pool({
      user:     process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      host:     process.env.DB_HOST,
      port:     process.env.DB_PORT,
      database: process.env.DB_NAME,
    });

// Simple query helper for one-off queries that don't need a transaction.
const query = (text, params) => pool.query(text, params);

// Run a function inside a BEGIN / COMMIT transaction block.
// Automatically rolls back and rethrows if anything goes wrong.
//
// Usage:
//   const result = await withTransaction(async (client) => {
//     await client.query('UPDATE ...');
//     return client.query('INSERT ...');
//   });
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { query, withTransaction };
