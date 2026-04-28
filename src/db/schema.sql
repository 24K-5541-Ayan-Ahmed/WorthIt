-- WorthIt database schema (PostgreSQL)
-- Drop in reverse dependency order so this script is safe to re-run

DROP VIEW  IF EXISTS v_transactions         CASCADE;
DROP VIEW  IF EXISTS v_billing_cycles       CASCADE;
DROP VIEW  IF EXISTS v_subscription_summary CASCADE;
DROP TABLE IF EXISTS billing_cycles         CASCADE;
DROP TABLE IF EXISTS transactions           CASCADE;
DROP TABLE IF EXISTS usage_logs             CASCADE;
DROP TABLE IF EXISTS subscriptions          CASCADE;
DROP TABLE IF EXISTS categories             CASCADE;
DROP TABLE IF EXISTS auth_providers         CASCADE;
DROP TABLE IF EXISTS users                  CASCADE;
DROP TABLE IF EXISTS session                CASCADE;

-- Session store (connect-pg-simple)
CREATE TABLE IF NOT EXISTS session (
  sid    VARCHAR          NOT NULL PRIMARY KEY,
  sess   JSON             NOT NULL,
  expire TIMESTAMP(6)     NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_expire ON session (expire);

-- Users
-- user_id is a Discord snowflake for Discord users, or a timestamp-based
-- numeric string for email/password users.
CREATE TABLE users (
  user_id        VARCHAR(20)   PRIMARY KEY NOT NULL,
  username       VARCHAR(100)  NOT NULL,
  avatar_url     TEXT          NULL,
  email          VARCHAR(255)  NULL UNIQUE,
  registered_at  TIMESTAMP     NOT NULL DEFAULT NOW(),
  monthly_budget DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  theme          VARCHAR(10)   NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark'))
);

-- Auth providers
-- One row per login method per user. A user can have both 'local' and 'discord'.
-- For 'local': provider_user_id = user_id, password_hash is set.
-- For 'discord': provider_user_id = Discord snowflake, password_hash is NULL.
CREATE TABLE auth_providers (
  id               SERIAL        PRIMARY KEY,
  user_id          VARCHAR(20)   NOT NULL REFERENCES users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
  provider         VARCHAR(20)   NOT NULL CHECK (provider IN ('discord','local')),
  provider_user_id VARCHAR(100)  NOT NULL,
  password_hash    TEXT          NULL,
  discord_token    TEXT          NULL,
  UNIQUE (provider, provider_user_id)
);

-- Categories
CREATE TABLE categories (
  category_id   SERIAL      PRIMARY KEY,
  category_name VARCHAR(50) NOT NULL UNIQUE
);

INSERT INTO categories (category_name) VALUES
  ('Streaming'), ('Gaming'), ('Productivity'),
  ('Food & Drink'), ('Health & Fitness'), ('Education'),
  ('Cloud Services'), ('General'), ('Other')
ON CONFLICT DO NOTHING;

-- Subscriptions
CREATE TABLE subscriptions (
  subscription_id   SERIAL        PRIMARY KEY,
  subscription_name VARCHAR(100)  NOT NULL,
  subscription_note TEXT          NULL,
  user_id           VARCHAR(20)   NOT NULL REFERENCES users(user_id)          ON DELETE CASCADE  ON UPDATE CASCADE,
  category_id       INT           NOT NULL REFERENCES categories(category_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  recurring_cost    DECIMAL(10,2) NOT NULL CHECK (recurring_cost > 0),
  currency          CHAR(3)       NOT NULL DEFAULT 'USD',
  billing_cycle     VARCHAR(15)   NOT NULL CHECK (billing_cycle IN ('Annual','Semi-Annual','Quarterly','Monthly','Weekly','Daily')),
  start_date        DATE          NOT NULL DEFAULT CURRENT_DATE,
  renewal_date      DATE          NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '1 month'),
  status            VARCHAR(15)   NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Paused','Cancelled'))
);
CREATE INDEX idx_sub_user    ON subscriptions(user_id);
CREATE INDEX idx_sub_renewal ON subscriptions(renewal_date);
CREATE INDEX idx_sub_status  ON subscriptions(status);

-- Usage logs
-- Each row is one logged session for a subscription.
CREATE TABLE usage_logs (
  log_id           SERIAL PRIMARY KEY,
  subscription_id  INT    NOT NULL REFERENCES subscriptions(subscription_id) ON DELETE CASCADE ON UPDATE CASCADE,
  session_date     DATE   NOT NULL DEFAULT CURRENT_DATE,
  session_count    INT    NOT NULL DEFAULT 1 CHECK (session_count > 0),
  duration_minutes INT    NOT NULL CHECK (duration_minutes > 0)
);
CREATE INDEX idx_usage_sub  ON usage_logs(subscription_id);
CREATE INDEX idx_usage_date ON usage_logs(session_date);

-- Billing cycles
-- One row per scheduled payment for a subscription.
-- Status: Upcoming -> Due / Overdue -> Paid | Cancelled | Paused
CREATE TABLE billing_cycles (
  cycle_id        SERIAL        PRIMARY KEY,
  subscription_id INT           NOT NULL REFERENCES subscriptions(subscription_id) ON DELETE CASCADE ON UPDATE CASCADE,
  due_date        DATE          NOT NULL,
  amount          DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  currency        CHAR(3)       NOT NULL DEFAULT 'USD',
  status          VARCHAR(15)   NOT NULL DEFAULT 'Upcoming'
    CHECK (status IN ('Upcoming','Due','Paid','Overdue','Cancelled','Paused')),
  created_at      TIMESTAMP     NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_cycle_sub    ON billing_cycles(subscription_id);
CREATE INDEX idx_cycle_status ON billing_cycles(status);
CREATE INDEX idx_cycle_due    ON billing_cycles(due_date);

-- Transactions
-- Created only when a billing cycle is marked as paid.
-- cycle_id is unique: one transaction per cycle, enforced at the DB level.
-- subscription_id is intentionally not stored here. It is always reachable via
-- cycle_id -> billing_cycles.subscription_id. The v_transactions view provides
-- it without denormalizing the table.
CREATE TABLE transactions (
  transaction_id SERIAL        PRIMARY KEY,
  cycle_id       INT           NOT NULL REFERENCES billing_cycles(cycle_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  payment_date   DATE          NOT NULL DEFAULT CURRENT_DATE,
  amount_paid    DECIMAL(10,2) NOT NULL CHECK (amount_paid >= 0),
  currency       CHAR(3)       NOT NULL DEFAULT 'USD',
  payment_status VARCHAR(15)   NOT NULL DEFAULT 'Paid'
    CHECK (payment_status IN ('Paid','Failed','Pending'))
);
CREATE UNIQUE INDEX idx_txn_cycle ON transactions(cycle_id);
CREATE INDEX       idx_txn_date  ON transactions(payment_date);

-- Views
-- These replace the repeated JOIN patterns scattered across controllers.

-- v_subscription_summary
-- Subscriptions with category name, accumulated usage stats, and subscription
-- age in days. Used by the home, subscriptions, analytics, and budget panels.
CREATE VIEW v_subscription_summary AS
SELECT
  s.subscription_id,
  s.subscription_name,
  s.subscription_note,
  s.user_id,
  s.category_id,
  c.category_name,
  s.recurring_cost,
  s.currency,
  s.billing_cycle,
  s.start_date,
  s.renewal_date,
  s.status,
  GREATEST(1, (CURRENT_DATE - s.start_date))::INT  AS age_days,
  COALESCE(SUM(ul.duration_minutes), 0)::INT                         AS total_minutes,
  COUNT(ul.log_id)::INT                                              AS session_count,
  MAX(ul.session_date)                                               AS last_session
FROM subscriptions s
JOIN categories c ON s.category_id = c.category_id
LEFT JOIN usage_logs ul ON ul.subscription_id = s.subscription_id
GROUP BY
  s.subscription_id, s.subscription_name, s.subscription_note,
  s.user_id, s.category_id, c.category_name,
  s.recurring_cost, s.currency, s.billing_cycle,
  s.start_date, s.renewal_date, s.status;

-- v_billing_cycles
-- Billing cycles with subscription name and billing cycle type joined in.
CREATE VIEW v_billing_cycles AS
SELECT
  bc.cycle_id,
  bc.subscription_id,
  bc.due_date,
  bc.amount,
  bc.currency,
  bc.status,
  bc.created_at,
  s.subscription_name,
  s.billing_cycle  AS sub_cycle,
  s.status         AS sub_status,
  s.user_id
FROM billing_cycles bc
JOIN subscriptions s ON bc.subscription_id = s.subscription_id;

-- v_transactions
-- Transactions with subscription name, due date, and subscription_id resolved
-- from billing_cycles. Avoids the need to store subscription_id on transactions.
CREATE VIEW v_transactions AS
SELECT
  t.transaction_id,
  t.cycle_id,
  t.payment_date,
  t.amount_paid,
  t.currency,
  t.payment_status,
  bc.due_date,
  bc.subscription_id,
  s.subscription_name,
  s.user_id
FROM transactions t
JOIN billing_cycles bc ON t.cycle_id = bc.cycle_id
JOIN subscriptions  s  ON bc.subscription_id = s.subscription_id;
