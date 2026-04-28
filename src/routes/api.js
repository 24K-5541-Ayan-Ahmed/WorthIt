/**
 * All authenticated API routes (panels + data mutations).
 * Every route here requires req.session.user.
 */
const express = require("express");
const router = express.Router();
const { requireAuth } = require("../middleware/auth");
const subCtrl = require("../controllers/subscriptions");
const usageCtrl = require("../controllers/usage_logs");
const billingCtrl = require("../controllers/billing");
const userCtrl = require("../controllers/user");
const catCtrl = require("../controllers/categories");
const { getScore, getVerdict } = require("../controllers/value_score");
const {
  buildHomePanel,
  buildSubscriptionsPanel,
  buildAnalyticsPanel,
  buildBillingCyclesPanel,
  buildUsageLogsPanel,
  buildTransactionsPanel,
  buildBudgetPanel,
  buildSettingsPanel,
  buildAboutPanel,
} = require("./panels");

router.use(requireAuth);

// Panel HTML endpoints
router.get("/home", async (req, res) => {
  try {
    res.json({ html: await buildHomePanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/subscriptions", async (req, res) => {
  try {
    res.json({ html: await buildSubscriptionsPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/analytics", async (req, res) => {
  try {
    res.json({ html: await buildAnalyticsPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/billing_cycles", async (req, res) => {
  try {
    await billingCtrl.generateUpcomingCycles(req.session.user.user_id);
    res.json({ html: await buildBillingCyclesPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/usage_logs", async (req, res) => {
  try {
    res.json({ html: await buildUsageLogsPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/transactions", async (req, res) => {
  try {
    res.json({ html: await buildTransactionsPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/budget", async (req, res) => {
  try {
    res.json({ html: await buildBudgetPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/settings", async (req, res) => {
  try {
    res.json({ html: await buildSettingsPanel(req.session.user) });
  } catch (e) {
    apiErr(res, e);
  }
});
router.get("/about", (req, res) => res.json({ html: buildAboutPanel() }));

// User info
router.get("/user", async (req, res) => {
  const user = await userCtrl.getUser(req.session.user.user_id);
  res.json({
    user_id: user.user_id,
    username: user.username,
    avatar_url: user.avatar_url,
    theme: user.theme,
    monthly_budget: user.monthly_budget,
  });
});

// Settings mutations
router.post("/settings/username", async (req, res) => {
  try {
    const { username } = req.body;
    if (!username || username.length < 2)
      return res.status(400).json({ error: "Username too short." });
    await userCtrl.updateUsername(req.session.user.user_id, username);
    req.session.user.username = username;
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

router.post("/settings/theme", async (req, res) => {
  try {
    const { theme } = req.body;
    if (!["light", "dark"].includes(theme))
      return res.status(400).json({ error: "Invalid theme." });
    await userCtrl.updateTheme(req.session.user.user_id, theme);
    req.session.user.theme = theme;
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

router.post("/settings/budget", async (req, res) => {
  try {
    const { monthly_budget } = req.body;
    if (isNaN(monthly_budget) || monthly_budget < 0)
      return res.status(400).json({ error: "Invalid budget." });
    await userCtrl.updateBudget(req.session.user.user_id, monthly_budget);
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

router.post("/settings/connect-local", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: "Email and password required." });
    const { error } = await userCtrl.connectLocal(
      req.session.user.user_id,
      email,
      password,
    );
    if (error) return res.status(409).json({ error });
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

// Categories
router.get("/categories", async (req, res) => {
  try {
    res.json(await catCtrl.getCategories());
  } catch (e) {
    apiErr(res, e);
  }
});

// Subscriptions Data (for charts/dashboard)
router.get("/subscriptions/data", async (req, res) => {
  try {
    const subs = await subCtrl.getSubscriptions(req.session.user.user_id);
    res.json(subs);
  } catch (e) {
    apiErr(res, e);
  }
});

// Subscriptions CRUD
router.post("/subscriptions", async (req, res) => {
  try {
    const sub = await subCtrl.addSubscription(
      req.session.user.user_id,
      req.body,
    );
    res.json({ ok: true, subscription: sub });
  } catch (e) {
    apiErr(res, e);
  }
});

router.put("/subscriptions/:id", async (req, res) => {
  try {
    const sub = await subCtrl.updateSubscription(
      req.params.id,
      req.session.user.user_id,
      req.body,
    );
    if (!sub) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true, subscription: sub });
  } catch (e) {
    apiErr(res, e);
  }
});

router.delete("/subscriptions/:id", async (req, res) => {
  try {
    await subCtrl.deleteSubscription(req.params.id, req.session.user.user_id);
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

router.patch("/subscriptions/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    await subCtrl.updateStatus(req.params.id, req.session.user.user_id, status);
    res.json({ ok: true });
  } catch (e) {
    apiErr(res, e);
  }
});

// Usage Logs
router.post("/usage_logs", async (req, res) => {
  try {
    const { subscription_id, session_date, duration_minutes } = req.body;
    const log = await usageCtrl.addUsageLog(
      subscription_id,
      session_date,
      duration_minutes,
    );
    res.json({ ok: true, log });
  } catch (e) {
    apiErr(res, e);
  }
});

// Billing Cycle actions
router.post("/billing_cycles/:id/pay", async (req, res) => {
  try {
    const txn = await billingCtrl.payBillingCycle(
      req.params.id,
      req.session.user.user_id,
    );
    res.json({ ok: true, transaction: txn });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/billing_cycles/:id/cancel", async (req, res) => {
  try {
    await billingCtrl.cancelBillingCycle(
      req.params.id,
      req.session.user.user_id,
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/billing_cycles/:id/pause", async (req, res) => {
  try {
    await billingCtrl.pauseBillingCycle(
      req.params.id,
      req.session.user.user_id,
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function apiErr(res, err) {
  console.error(err);
  res.status(500).json({ error: "Server error." });
}

module.exports = router;
