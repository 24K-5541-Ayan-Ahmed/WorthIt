# WorthIt

WorthIt is a self-hosted web application for tracking your recurring subscriptions and evaluating whether you're actually getting value out of them. You log how much time you spend using each service, and WorthIt scores it against what you're paying. The goal is to give you a clear, honest picture of where your money is going and whether it's worth keeping.

---

## Table of Contents

- [What It Does](#what-it-does)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Setup](#setup)
- [Database](#database)
- [Views](#views)
- [How Scoring Works](#how-scoring-works)
- [Authentication](#authentication)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)

---

## What It Does

- Track all your subscriptions in one place (name, cost, billing cycle, category, renewal date)
- Log usage sessions with a duration in minutes
- See a value score (0-10) for each subscription based on how much you use it vs. what it costs
- Manage billing cycles: mark payments as paid, paused, or cancelled
- View your transaction history
- Set a monthly budget and track spending by category
- Light and dark theme support
- Login via email/password or Discord OAuth

---

## Tech Stack

| Layer      | Technology                                                      |
|------------|-----------------------------------------------------------------|
| Runtime    | Node.js                                                         |
| Framework  | Express.js 4                                                    |
| Database   | PostgreSQL (via `pg`)                                           |
| Sessions   | `express-session` (in-memory for dev; `connect-pg-simple` for prod) |
| Auth       | Custom local auth + Discord OAuth 2.0                           |
| Passwords  | `bcryptjs` (12 rounds)                                          |
| Frontend   | Vanilla HTML/CSS/JS (SPA-style with panel loading)              |
| Dev server | `nodemon`                                                       |

No frontend build step is required. The client is plain HTML, CSS, and JavaScript served from the `public/` directory.

---

## Architecture

WorthIt is a traditional server-rendered web app with a single-page feel. The frontend is a static HTML shell that dynamically loads panel HTML from the API as the user navigates between sections.

```
Browser
  └── GET /                    → public/index.html (shell)
  └── GET /api/home            → server renders home panel HTML
  └── GET /api/subscriptions   → server renders subscriptions panel HTML
  └── POST /api/subscriptions  → add/edit/delete data
  └── POST /auth/login         → session-based login
```

The server exposes two route groups:

- `/auth` — login, register, logout, Discord OAuth callback
- `/api`  — all authenticated panel and data endpoints

All `/api` routes require an active session. Unauthenticated requests return `401`.

The server runs a catch-all route at the end that serves `public/index.html` for any unmatched path. This lets the frontend handle routing client-side.

### Directory layout

```
WorthIt/
├── server.js                   # Express app entry point
├── package.json
├── .env.example                # Environment variable template
├── public/                     # Static files served directly
│   ├── index.html              # App shell
│   ├── css/style.css
│   └── js/script.js
└── src/
    ├── controllers/            # Business logic and DB queries
    │   ├── billing.js          # Billing cycle management
    │   ├── categories.js       # Category lookup
    │   ├── subscriptions.js    # Subscription CRUD
    │   ├── usage_logs.js       # Usage session logging
    │   ├── user.js             # User accounts and auth
    │   └── value_score.js      # Value score calculation engine
    ├── db/
    │   ├── pool.js             # PostgreSQL connection pool + transaction helper
    │   ├── schema.sql          # Full database schema (tables + views)
    │   └── migration.js        # Script to apply schema.sql to the database
    ├── middleware/
    │   └── auth.js             # requireAuth and attachUser middleware
    └── routes/
        ├── api.js              # All authenticated API routes
        ├── auth.js             # Login, register, Discord OAuth
        └── panels.js           # Server-side HTML panel builders
```

---

## Setup

### Prerequisites

- Node.js 18 or higher
- A PostgreSQL database (local or hosted, e.g. Neon, Supabase, Railway)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill it in:

```bash
cp .env.example .env
```

You can either provide a full connection string:

```
DATABASE_URL=postgresql://user:password@host:5432/dbname?sslmode=require
```

Or individual connection vars:

```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=worthit
DB_USER=postgres
DB_PASSWORD=your_password
```

If `DATABASE_URL` is present, the individual vars are ignored.

Also set a session secret:

```
SESSION_SECRET=something_long_and_random
```

### 3. Apply the database schema

```bash
node src/db/migration.js
```

This reads `schema.sql` and creates all tables and views. It drops existing objects first, so don't run it against a database with data you want to keep unless you've made a backup.

### 4. Start the server

```bash
# Production
npm start

# Development (auto-restarts on file changes)
npm run dev
```

The app is available at `http://localhost:3000`.

### Discord OAuth (optional)

To enable Discord login:

1. Go to https://discord.com/developers/applications and create an application.
2. Under OAuth2, add `http://localhost:3000/auth/discord/callback` as a redirect URI.
3. Copy the Client ID and Client Secret into your `.env`:

```
DISCORD_CLIENT_ID=your_client_id
DISCORD_CLIENT_SECRET=your_client_secret
DISCORD_REDIRECT_URI=http://localhost:3000/auth/discord/callback
```

If these vars are missing, the Discord login button will redirect to an error page instead.

---

## Database

The schema is in `src/db/schema.sql`. It is written for PostgreSQL and uses `SERIAL`, `CHECK` constraints, `ON CONFLICT DO NOTHING`, and named indexes.

### Tables

**users** — One row per account. `user_id` is either a Discord snowflake or a timestamp-based string for local accounts.

**auth_providers** — Separates authentication methods from the user account. A single user can have both a local (email/password) and a Discord login linked to their account. Passwords are hashed with bcrypt and stored here, not on the users table.

**categories** — A fixed set of subscription categories (Streaming, Gaming, Productivity, etc.). Seeded on first migration.

**subscriptions** — The core table. Each row is one subscription belonging to a user, with a name, cost, billing cycle, and renewal date.

**usage_logs** — Each row is a usage session for a subscription: a date and a duration in minutes. This is the raw data the value score is calculated from.

**billing_cycles** — One row per billing period for a subscription. Generated automatically when the billing cycles page is loaded. Status progresses from `Upcoming` to `Due`, `Overdue`, `Paid`, or `Cancelled`.

**transactions** — Created when a billing cycle is marked as paid. One transaction per billing cycle (enforced by a unique index on `cycle_id`). Does not store `subscription_id` directly — that would be redundant since it is always reachable via `cycle_id → billing_cycles.subscription_id`. The `v_transactions` view provides it when needed.

**session** — Used by `connect-pg-simple` for persistent session storage in production.


### Concurrency

All write operations that involve a read-then-write pattern use PostgreSQL row-level locks (`SELECT ... FOR UPDATE`) inside explicit transactions. This prevents race conditions where two simultaneous requests could both pass a check and both proceed to write conflicting data. Examples: paying the same billing cycle twice, registering two accounts with the same email, adding a usage log to a subscription that's being deleted.

---

## Views

The schema defines three views that replace repeated JOIN patterns and eliminate N+1 query problems that previously existed in the panel builders.

### v_subscription_summary

The most important view. Used by the home, subscriptions, analytics, budget, and usage panels.

```sql
SELECT
  -- all subscriptions columns
  -- category_name (joined from categories)
  -- age_days (computed: days since start_date)
  -- total_minutes (aggregated from usage_logs)
  -- session_count (aggregated from usage_logs)
  -- last_session (aggregated from usage_logs)
FROM subscriptions s
JOIN categories c ON s.category_id = c.category_id
LEFT JOIN usage_logs ul ON ul.subscription_id = s.subscription_id
GROUP BY ...
```

Before this view existed, the subscriptions panel called `getTotalUsage()` once per subscription inside a `Promise.all` loop. For a user with 20 subscriptions, that was 21 database queries (1 for the subscription list + 20 individual usage totals). Now it is 1 query. The analytics panel had the same problem but also called `getUsageLogs()` per subscription, making it even worse.

### v_billing_cycles

Billing cycles with `subscription_name`, `sub_cycle`, `sub_status`, and `user_id` joined in from `subscriptions`. Used by `getBillingCycles()` and the lock queries in `payBillingCycle`, `cancelBillingCycle`, and `pauseBillingCycle`.

```sql
SELECT bc.*, s.subscription_name, s.billing_cycle AS sub_cycle, s.status AS sub_status, s.user_id
FROM billing_cycles bc
JOIN subscriptions s ON bc.subscription_id = s.subscription_id
```

### v_transactions

Transactions with `subscription_name`, `due_date`, `subscription_id`, and `user_id` resolved through `billing_cycles`. This is what makes it safe to remove `subscription_id` from the `transactions` table — the view reconstructs it from the normalized path `transactions → billing_cycles → subscriptions`.

```sql
SELECT t.*, bc.due_date, bc.subscription_id, s.subscription_name, s.user_id
FROM transactions t
JOIN billing_cycles bc ON t.cycle_id = bc.cycle_id
JOIN subscriptions  s  ON bc.subscription_id = s.subscription_id
```

---

## How Scoring Works

Every subscription gets a value score from 0 to 10. The score is calculated in `src/controllers/value_score.js`.

### The idea

The score answers the question: given what this subscription costs and how long you've had it, are you using it enough to justify the price?

### Step by step

1. **Daily cost** — The subscription's recurring cost is divided by the number of days in its billing cycle (e.g. $9.99/month = $0.333/day).

2. **Break-even usage** — The minimum minutes per day you'd need to use the service to get "decent value":

   ```
   break-even minutes/day = (cost per day in cents) × VALUE_FACTOR
   ```

   `VALUE_FACTOR` is set to `2`, meaning 2 minutes per cent per day. A $10/month subscription costs about 0.33 cents/day, so you'd need roughly 0.67 minutes/day to break even.

3. **Actual usage per day** — Total logged minutes divided by the number of days since the subscription started (`age_days` from `v_subscription_summary`).

4. **Raw ratio** — `actual minutes/day / break-even minutes/day`. A ratio of 1 means you're exactly at break-even.

5. **Log compression** — The ratio is put through a base-2 logarithm:

   ```
   score = 10 × log2(ratio + 1) / log2(11)
   ```

   This maps ratio=0 to score=0, ratio=1 to score≈3.5, and ratio=10 to score=10.

6. **Clamp and round** — Clamped to [0, 10] and rounded to one decimal place.

### Why logarithmic?

Linear scoring would give the same score to a $1/month service used 10 min/day and a $10/month service used 10 min/day in absolute terms. The log curve means proportional usage matters more than raw minutes.

### Verdict labels

| Score | Label      |
|-------|------------|
| 8-10  | Excellent  |
| 5-7.9 | Good Value |
| 2-4.9 | Underused  |
| 0-1.9 | Wasted     |

---

## Authentication

WorthIt supports two login methods, both handled without Passport.js:

**Local (email/password)** — Passwords are hashed with bcrypt at 12 rounds. The hash is stored in `auth_providers`, not `users`. Login sets a session cookie that lasts 7 days.

**Discord OAuth 2.0** — The server manually handles the OAuth code exchange with Discord's API. On callback, it fetches the user's profile and either creates a new account, logs into an existing Discord-linked account, or merges with an existing local account if the email matches.

A user can have both login methods linked to the same account. Discord users can add a password via the settings page, and vice versa.

Session data stored in `req.session.user`: `user_id`, `username`, `avatar_url`, `theme`.

---

## API Reference

All routes under `/api` require an active session.

### Panels (return rendered HTML)

| Method | Path                    | Description                      |
|--------|-------------------------|----------------------------------|
| GET    | /api/home               | Dashboard overview               |
| GET    | /api/subscriptions      | Subscription list                |
| GET    | /api/analytics          | Usage and spending charts        |
| GET    | /api/billing_cycles     | Upcoming/past billing cycles     |
| GET    | /api/usage_logs         | Usage log viewer                 |
| GET    | /api/transactions       | Payment history                  |
| GET    | /api/budget             | Budget overview                  |
| GET    | /api/settings           | Account settings                 |
| GET    | /api/about              | About page                       |

### Data endpoints

| Method | Path                              | Description                        |
|--------|-----------------------------------|------------------------------------|
| GET    | /api/user                         | Current user info                  |
| GET    | /api/categories                   | All categories                     |
| GET    | /api/subscriptions/data           | All subscriptions as JSON          |
| POST   | /api/subscriptions                | Add a subscription                 |
| PUT    | /api/subscriptions/:id            | Update a subscription              |
| DELETE | /api/subscriptions/:id            | Delete a subscription              |
| PATCH  | /api/subscriptions/:id/status     | Change status (Active/Paused/etc.) |
| POST   | /api/usage_logs                   | Log a usage session                |
| POST   | /api/billing_cycles/:id/pay       | Mark a cycle as paid               |
| POST   | /api/billing_cycles/:id/cancel    | Cancel a cycle                     |
| POST   | /api/billing_cycles/:id/pause     | Pause a cycle                      |
| POST   | /api/settings/username            | Change username                    |
| POST   | /api/settings/theme               | Switch light/dark theme            |
| POST   | /api/settings/budget              | Set monthly budget                 |
| POST   | /api/settings/connect-local       | Add email/password to account      |

### Auth routes

| Method | Path                    | Description                      |
|--------|-------------------------|----------------------------------|
| POST   | /auth/login             | Email/password login             |
| POST   | /auth/register          | Create local account             |
| GET    | /auth/discord           | Start Discord OAuth flow         |
| GET    | /auth/discord/callback  | Discord OAuth callback           |
| POST   | /auth/logout            | Destroy session                  |
| GET    | /auth/me                | Returns current session user     |

---

## Notes

- Sessions are stored in memory by default. On server restart all sessions are lost and users will need to log in again. For production, switch to `connect-pg-simple` using the `session` table already in the schema.
- The `DATABASE_URL` connection uses `rejectUnauthorized: false` in production for hosted databases that use self-signed certificates (common on Neon, Heroku, etc.). Set `NODE_ENV=production` to enable this.
