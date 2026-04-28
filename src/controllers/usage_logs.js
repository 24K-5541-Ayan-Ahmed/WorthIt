const db = require('../db/pool');

// Get all usage logs for a specific subscription, newest first.
async function getUsageLogs(subscription_id) {
  const r = await db.query(
    `SELECT ul.*, s.subscription_name
     FROM usage_logs ul
     JOIN subscriptions s ON ul.subscription_id = s.subscription_id
     WHERE ul.subscription_id = $1
     ORDER BY ul.session_date DESC`,
    [subscription_id]
  );
  return r.rows;
}

// Get a usage summary for all of a user's subscriptions.
// Uses v_subscription_summary so the aggregation is done in one query
// instead of a separate COUNT/SUM per subscription.
async function getAllUsageSummary(user_id) {
  const r = await db.query(
    `SELECT subscription_id, subscription_name,
            session_count, total_minutes, last_session
     FROM v_subscription_summary
     WHERE user_id = $1
     ORDER BY subscription_name`,
    [user_id]
  );
  return r.rows;
}

// Get the total minutes logged for a single subscription.
async function getTotalUsage(subscription_id) {
  const r = await db.query(
    `SELECT COALESCE(SUM(duration_minutes), 0) AS total
     FROM usage_logs
     WHERE subscription_id = $1`,
    [subscription_id]
  );
  return Number(r.rows[0].total);
}

// Add a usage log entry for a subscription.
// Locks the parent subscription row to prevent inserts if the subscription
// is deleted mid-request.
async function addUsageLog(subscription_id, session_date, duration_minutes) {
  return db.withTransaction(async (client) => {
    const sub = await client.query(
      `SELECT subscription_id FROM subscriptions
       WHERE subscription_id = $1
       FOR UPDATE`,
      [subscription_id]
    );
    if (!sub.rows[0]) throw new Error('Subscription not found');

    const r = await client.query(
      `INSERT INTO usage_logs (subscription_id, session_date, duration_minutes)
       VALUES ($1, $2, $3) RETURNING *`,
      [subscription_id, session_date, duration_minutes]
    );
    return r.rows[0];
  });
}

module.exports = { getUsageLogs, getAllUsageSummary, getTotalUsage, addUsageLog };
