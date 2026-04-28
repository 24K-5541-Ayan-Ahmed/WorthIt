const db = require('../db/pool');

async function getCategories() {
  const r = await db.query('SELECT * FROM categories ORDER BY category_name');
  return r.rows;
}

module.exports = { getCategories };
