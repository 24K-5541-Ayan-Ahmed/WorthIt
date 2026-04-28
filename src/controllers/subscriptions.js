const db = require('../db/pool');

// Get all subscriptions for a user via v_subscription_summary, which includes
// category name and pre-aggregated usage stats (total_minutes, session_count,
// last_session, age_days) so callers don't need separate usage queries.
async function getSubscriptions(user_id) {
  const r = await db.query(
    `SELECT * FROM v_subscription_summary
     WHERE user_id = $1
     ORDER BY renewal_date ASC`,
    [user_id]
  );
  return r.rows;
}

// Get a single subscription with usage stats by ID.
async function getSubscription(subscription_id, user_id) {
  const r = await db.query(
    `SELECT * FROM v_subscription_summary
     WHERE subscription_id = $1 AND user_id = $2`,
    [subscription_id, user_id]
  );
  return r.rows[0] || null;
}

// Add a new subscription for a user.
async function addSubscription(user_id, data) {
  const {
    subscription_name, subscription_note, category_id,
    recurring_cost, currency, billing_cycle, renewal_date, status
  } = data;

  return db.withTransaction(async (client) => {
    const r = await client.query(
      `INSERT INTO subscriptions
         (subscription_name, subscription_note, user_id, category_id,
          recurring_cost, currency, billing_cycle, renewal_date, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [subscription_name, subscription_note || null, user_id, category_id,
       recurring_cost, currency || 'USD', billing_cycle, renewal_date, status || 'Active']
    );
    return r.rows[0];
  });
}

// Update a subscription. Locks the row first to prevent concurrent writes
// from stepping on each other between the ownership check and the update.
async function updateSubscription(subscription_id, user_id, data) {
  const {
    subscription_name, subscription_note, category_id,
    recurring_cost, currency, billing_cycle, renewal_date, status
  } = data;

  return db.withTransaction(async (client) => {
    const check = await client.query(
      `SELECT subscription_id FROM subscriptions
       WHERE subscription_id = $1 AND user_id = $2
       FOR UPDATE`,
      [subscription_id, user_id]
    );
    if (!check.rows[0]) return null;

    const r = await client.query(
      `UPDATE subscriptions SET
         subscription_name=$1, subscription_note=$2, category_id=$3,
         recurring_cost=$4, currency=$5, billing_cycle=$6,
         renewal_date=$7, status=$8
       WHERE subscription_id=$9 AND user_id=$10
       RETURNING *`,
      [subscription_name, subscription_note || null, category_id,
       recurring_cost, currency || 'USD', billing_cycle, renewal_date, status,
       subscription_id, user_id]
    );
    return r.rows[0] || null;
  });
}

// Delete a subscription. Cascades to billing cycles, usage logs, etc.
async function deleteSubscription(subscription_id, user_id) {
  return db.withTransaction(async (client) => {
    await client.query(
      'DELETE FROM subscriptions WHERE subscription_id=$1 AND user_id=$2',
      [subscription_id, user_id]
    );
  });
}

// Update subscription status (Active, Paused, or Cancelled).
async function updateStatus(subscription_id, user_id, status) {
  return db.withTransaction(async (client) => {
    await client.query(
      `SELECT subscription_id FROM subscriptions
       WHERE subscription_id = $1 AND user_id = $2
       FOR UPDATE`,
      [subscription_id, user_id]
    );
    await client.query(
      'UPDATE subscriptions SET status=$1 WHERE subscription_id=$2 AND user_id=$3',
      [status, subscription_id, user_id]
    );
  });
}

// Returns a human-readable string showing how many days until renewal,
// or how many days overdue the subscription is.
function getDaysLeft(renewalDate) {
  if (!renewalDate) return 'N/A';
  const diff = new Date(renewalDate) - new Date();
  const days = Math.ceil(diff / 86400000);
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Today!';
  return `${days}d left`;
}

module.exports = {
  getSubscriptions, getSubscription,
  addSubscription, updateSubscription,
  deleteSubscription, updateStatus,
  getDaysLeft,
};
