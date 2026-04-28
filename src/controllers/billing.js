const db = require('../db/pool');

// Get all billing cycles for a user via v_billing_cycles, which already has
// subscription name and sub_cycle joined in.
async function getBillingCycles(user_id) {
  const r = await db.query(
    `SELECT * FROM v_billing_cycles
     WHERE user_id = $1
     ORDER BY due_date ASC`,
    [user_id]
  );
  return r.rows;
}

// Get a single billing cycle and verify the user owns it.
// Pass a client and forUpdate=true when calling from inside a transaction
// to lock the row and prevent concurrent changes.
async function getBillingCycle(cycle_id, user_id, { client = null, forUpdate = false } = {}) {
  const runner = client || db;
  const lock   = forUpdate ? 'FOR UPDATE' : '';
  const r = await runner.query(
    `SELECT v.*, bc.cycle_id
     FROM v_billing_cycles v
     JOIN billing_cycles bc ON v.cycle_id = bc.cycle_id
     WHERE v.cycle_id = $1 AND v.user_id = $2
     ${lock}`,
    [cycle_id, user_id]
  );
  return r.rows[0] || null;
}

// Mark a billing cycle as paid and record the transaction.
// Runs in a transaction with a row-level lock so two simultaneous requests
// can't both succeed for the same cycle.
async function payBillingCycle(cycle_id, user_id) {
  return db.withTransaction(async (client) => {
    // Lock the billing_cycles row directly (views can't be locked).
    const cycleRow = await client.query(
      `SELECT bc.*, s.subscription_name, s.user_id, s.subscription_id
       FROM billing_cycles bc
       JOIN subscriptions s ON bc.subscription_id = s.subscription_id
       WHERE bc.cycle_id = $1 AND s.user_id = $2
       FOR UPDATE OF bc`,
      [cycle_id, user_id]
    );
    const cycle = cycleRow.rows[0];
    if (!cycle)              throw new Error('Cycle not found or access denied');
    if (cycle.status === 'Paid')      throw new Error('Already paid');
    if (cycle.status === 'Cancelled') throw new Error('Cycle is cancelled');

    await client.query(
      `UPDATE billing_cycles SET status = 'Paid' WHERE cycle_id = $1`,
      [cycle_id]
    );

    // subscription_id is not stored on transactions — it lives in billing_cycles.
    // The unique index on cycle_id is the last line of defense against duplicates.
    const txn = await client.query(
      `INSERT INTO transactions (cycle_id, payment_date, amount_paid, currency)
       VALUES ($1, CURRENT_DATE, $2, $3) RETURNING *`,
      [cycle_id, cycle.amount, cycle.currency]
    );

    // Push the subscription's renewal date forward by one billing period.
    await client.query(
      `UPDATE subscriptions SET renewal_date = renewal_date + (
         CASE billing_cycle
           WHEN 'Daily'       THEN INTERVAL '1 day'
           WHEN 'Weekly'      THEN INTERVAL '7 days'
           WHEN 'Monthly'     THEN INTERVAL '1 month'
           WHEN 'Quarterly'   THEN INTERVAL '3 months'
           WHEN 'Semi-Annual' THEN INTERVAL '6 months'
           WHEN 'Annual'      THEN INTERVAL '1 year'
           ELSE INTERVAL '1 month'
         END
       ) WHERE subscription_id = $1`,
      [cycle.subscription_id]
    );

    return txn.rows[0];
  });
}

// Cancel a billing cycle.
async function cancelBillingCycle(cycle_id, user_id) {
  return db.withTransaction(async (client) => {
    const row = await client.query(
      `SELECT bc.status FROM billing_cycles bc
       JOIN subscriptions s ON bc.subscription_id = s.subscription_id
       WHERE bc.cycle_id = $1 AND s.user_id = $2
       FOR UPDATE OF bc`,
      [cycle_id, user_id]
    );
    if (!row.rows[0]) throw new Error('Cycle not found or access denied');
    if (row.rows[0].status === 'Paid') throw new Error('Cannot cancel a paid cycle');

    await client.query(
      `UPDATE billing_cycles SET status = 'Cancelled' WHERE cycle_id = $1`,
      [cycle_id]
    );
  });
}

// Pause a billing cycle.
async function pauseBillingCycle(cycle_id, user_id) {
  return db.withTransaction(async (client) => {
    const row = await client.query(
      `SELECT bc.status FROM billing_cycles bc
       JOIN subscriptions s ON bc.subscription_id = s.subscription_id
       WHERE bc.cycle_id = $1 AND s.user_id = $2
       FOR UPDATE OF bc`,
      [cycle_id, user_id]
    );
    if (!row.rows[0]) throw new Error('Cycle not found or access denied');
    if (row.rows[0].status === 'Paid') throw new Error('Cannot pause a paid cycle');

    await client.query(
      `UPDATE billing_cycles SET status = 'Paused' WHERE cycle_id = $1`,
      [cycle_id]
    );
  });
}

// Generate upcoming billing cycles for all of a user's active subscriptions
// that don't already have a pending cycle. Safe to call multiple times.
async function generateUpcomingCycles(user_id) {
  return db.withTransaction(async (client) => {
    const subs = await client.query(
      `SELECT s.*
       FROM subscriptions s
       WHERE s.user_id = $1 AND s.status = 'Active'
         AND NOT EXISTS (
           SELECT 1 FROM billing_cycles bc
           WHERE bc.subscription_id = s.subscription_id
             AND bc.status IN ('Upcoming','Due','Overdue')
         )
       FOR UPDATE OF s`,
      [user_id]
    );

    for (const sub of subs.rows) {
      await client.query(
        `INSERT INTO billing_cycles (subscription_id, due_date, amount, currency, status)
         VALUES ($1, $2, $3, $4,
           CASE WHEN $2 < CURRENT_DATE THEN 'Overdue'
                WHEN $2 = CURRENT_DATE THEN 'Due'
                ELSE 'Upcoming' END
         ) ON CONFLICT DO NOTHING`,
        [sub.subscription_id, sub.renewal_date, sub.recurring_cost, sub.currency]
      );
    }
  });
}

// Get all past transactions for a user via v_transactions, which resolves
// subscription name and due_date without needing subscription_id on the
// transactions table.
async function getTransactions(user_id) {
  const r = await db.query(
    `SELECT * FROM v_transactions
     WHERE user_id = $1
     ORDER BY payment_date DESC`,
    [user_id]
  );
  return r.rows;
}

module.exports = {
  getBillingCycles, getBillingCycle,
  payBillingCycle, cancelBillingCycle, pauseBillingCycle,
  generateUpcomingCycles, getTransactions,
};
