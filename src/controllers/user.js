const db     = require('../db/pool');
const bcrypt = require('bcryptjs');

async function getUser(user_id) {
  const r = await db.query('SELECT * FROM users WHERE user_id = $1', [user_id]);
  return r.rows[0] || null;
}

async function getUserByEmail(email) {
  const r = await db.query('SELECT * FROM users WHERE email = $1', [email]);
  return r.rows[0] || null;
}

async function getAuthProvider(provider, provider_user_id) {
  const r = await db.query(
    'SELECT * FROM auth_providers WHERE provider = $1 AND provider_user_id = $2',
    [provider, provider_user_id]
  );
  return r.rows[0] || null;
}

async function getUserProviders(user_id) {
  const r = await db.query('SELECT provider FROM auth_providers WHERE user_id = $1', [user_id]);
  return r.rows.map(row => row.provider);
}

// Generates a unique user ID for local accounts: a timestamp + 5 random digits.
function generateUserId() {
  const ts   = Date.now().toString();
  const rand = Math.floor(Math.random() * 99999).toString().padStart(5, '0');
  return ts + rand;
}

// Register a new local (email/password) user.
// The duplicate-email check and INSERT are wrapped in a transaction with a
// row-level lock to prevent two simultaneous registrations from both passing
// the check and creating duplicate accounts.
async function registerLocalUser(username, email, password) {
  return db.withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT user_id FROM users WHERE email = $1 FOR UPDATE',
      [email]
    );
    if (existing.rows[0]) return { user: null, error: 'Email already registered.' };

    const user_id       = generateUserId();
    const password_hash = await bcrypt.hash(password, 12);

    await client.query(
      'INSERT INTO users (user_id, username, email) VALUES ($1,$2,$3)',
      [user_id, username, email]
    );
    await client.query(
      'INSERT INTO auth_providers (user_id, provider, provider_user_id, password_hash) VALUES ($1,$2,$3,$4)',
      [user_id, 'local', user_id, password_hash]
    );

    const user = await client.query('SELECT * FROM users WHERE user_id = $1', [user_id]);
    return { user: user.rows[0], error: null };
  });
}

async function verifyLocalUser(email, password) {
  const user = await getUserByEmail(email);
  if (!user) return null;
  const provider = await getAuthProvider('local', user.user_id);
  if (!provider?.password_hash) return null;
  return (await bcrypt.compare(password, provider.password_hash)) ? user : null;
}

// Create or update a Discord user.
// Handles three cases: returning Discord user, Discord user whose email matches an existing account,
// and a completely new user. Uses locks to prevent duplicate accounts from concurrent OAuth callbacks.
async function upsertDiscordUser({ discord_id, username, email, avatar_url }) {
  return db.withTransaction(async (client) => {
    const providerRow = await client.query(
      `SELECT * FROM auth_providers
       WHERE provider = 'discord' AND provider_user_id = $1
       FOR UPDATE`,
      [discord_id]
    );
    const existingProvider = providerRow.rows[0];

    if (existingProvider) {
      // Returning Discord user - update their avatar and username.
      await client.query(
        'UPDATE users SET avatar_url=$1, username=$2 WHERE user_id=$3',
        [avatar_url, username, existingProvider.user_id]
      );
      if (email) {
        await client.query(
          'UPDATE users SET email=$1 WHERE user_id=$2 AND email IS NULL',
          [email, existingProvider.user_id]
        );
      }
      const u = await client.query('SELECT * FROM users WHERE user_id=$1', [existingProvider.user_id]);
      return u.rows[0];
    }

    if (email) {
      // Check if there's an existing account with this email and merge if so.
      const byEmail = await client.query(
        'SELECT * FROM users WHERE email = $1 FOR UPDATE',
        [email]
      );
      if (byEmail.rows[0]) {
        const existing = byEmail.rows[0];
        await client.query(
          `INSERT INTO auth_providers (user_id, provider, provider_user_id)
           VALUES ($1,'discord',$2) ON CONFLICT DO NOTHING`,
          [existing.user_id, discord_id]
        );
        await client.query(
          'UPDATE users SET avatar_url=$1 WHERE user_id=$2',
          [avatar_url, existing.user_id]
        );
        const u = await client.query('SELECT * FROM users WHERE user_id=$1', [existing.user_id]);
        return u.rows[0];
      }
    }

    // New user - create the account and auth provider row.
    await client.query(
      'INSERT INTO users (user_id, username, email, avatar_url) VALUES ($1,$2,$3,$4)',
      [discord_id, username, email || null, avatar_url]
    );
    await client.query(
      'INSERT INTO auth_providers (user_id, provider, provider_user_id) VALUES ($1,$2,$3)',
      [discord_id, 'discord', discord_id]
    );
    const u = await client.query('SELECT * FROM users WHERE user_id=$1', [discord_id]);
    return u.rows[0];
  });
}

// Link a Discord account to an already logged-in user.
async function connectDiscord(user_id, discord_id, avatar_url) {
  return db.withTransaction(async (client) => {
    await client.query(
      `INSERT INTO auth_providers (user_id, provider, provider_user_id)
       VALUES ($1,'discord',$2) ON CONFLICT DO NOTHING`,
      [user_id, discord_id]
    );
    await client.query(
      'UPDATE users SET avatar_url=$1 WHERE user_id=$2',
      [avatar_url, user_id]
    );
  });
}

// Add a local (email/password) login method to an account that was created via Discord.
// Locks on the email row to prevent two concurrent calls from both passing the uniqueness check.
async function connectLocal(user_id, email, password) {
  return db.withTransaction(async (client) => {
    if (email) {
      const existing = await client.query(
        'SELECT user_id FROM users WHERE email = $1 FOR UPDATE',
        [email]
      );
      if (existing.rows[0] && existing.rows[0].user_id !== user_id) {
        return { error: 'Email already in use.' };
      }
    }

    const password_hash = await bcrypt.hash(password, 12);
    await client.query(
      `INSERT INTO auth_providers (user_id, provider, provider_user_id, password_hash)
       VALUES ($1,'local',$2,$3)
       ON CONFLICT (provider, provider_user_id) DO UPDATE SET password_hash=$3`,
      [user_id, user_id, password_hash]
    );
    if (email) {
      await client.query(
        'UPDATE users SET email=$1 WHERE user_id=$2 AND email IS NULL',
        [email, user_id]
      );
    }
    return { error: null };
  });
}

async function updateUsername(user_id, username) {
  await db.query('UPDATE users SET username=$1 WHERE user_id=$2', [username, user_id]);
}

async function updateTheme(user_id, theme) {
  await db.query('UPDATE users SET theme=$1 WHERE user_id=$2', [theme, user_id]);
}

async function updateBudget(user_id, budget) {
  await db.query('UPDATE users SET monthly_budget=$1 WHERE user_id=$2', [budget, user_id]);
}

module.exports = {
  getUser, getUserByEmail, getAuthProvider, getUserProviders,
  registerLocalUser, verifyLocalUser,
  upsertDiscordUser, connectDiscord, connectLocal,
  updateUsername, updateTheme, updateBudget,
};
