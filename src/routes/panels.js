/**
 * HTML panel builders. Each function returns an HTML string injected into
 * the frontend's .content div. Kept separate from api.js to avoid clutter.
 */
const subCtrl = require("../controllers/subscriptions");
const usageCtrl = require("../controllers/usage_logs");
const billingCtrl = require("../controllers/billing");
const userCtrl = require("../controllers/user");
const { getScore, getVerdict } = require("../controllers/value_score");

// Shared helpers

function formatCurrency(amount, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    amount,
  );
}

function formatDate(d) {
  if (!d) return "N/A";
  return new Date(d).toISOString().slice(0, 10);
}

function scoreBar(score) {
  const pct = (score / 10) * 100;
  const color =
    score >= 8
      ? "#43c671"
      : score >= 5
        ? "#f59e0b"
        : score >= 2
          ? "#f87171"
          : "#dc2626";
  return `<div class="score_bar_wrap" title="Value Score: ${score}/10">
    <div class="score_bar" style="width:${pct}%;background:${color}"></div>
    <span class="score_label">${score}</span>
  </div>`;
}

function categoryOptions(categories, selected = "") {
  return categories
    .map(
      (c) =>
        `<option value="${c.category_id}" ${c.category_id == selected ? "selected" : ""}>${c.category_name}</option>`,
    )
    .join("");
}

// Billing cycle multipliers for normalising any cost to monthly.
const CYCLE_TO_MONTHLY = {
  Daily: 30,
  Weekly: 4.33,
  Monthly: 1,
  Quarterly: 1 / 3,
  "Semi-Annual": 1 / 6,
  Annual: 1 / 12,
};

// HOME
// getSubscriptions() returns v_subscription_summary rows, which already include
// total_minutes, session_count, and age_days - no extra per-subscription queries needed.
async function buildHomePanel(sessionUser) {
  const uid = sessionUser.user_id;
  const subs = await subCtrl.getSubscriptions(uid);
  const user = await userCtrl.getUser(uid);

  const activeSubs = subs.filter((s) => s.status === "Active");
  const monthlySpend = activeSubs.reduce((sum, s) => {
    const mult = CYCLE_TO_MONTHLY[s.billing_cycle] ?? 1;
    return sum + parseFloat(s.recurring_cost) * mult;
  }, 0);

  // Score each active subscription using the stats already in the view row.
  let totalScore = 0,
    underused = 0;
  const scoredSubs = activeSubs.map((s) => {
    const score = getScore(
      s.total_minutes,
      parseFloat(s.recurring_cost),
      s.billing_cycle,
      s.age_days,
    );
    totalScore += score;
    if (score < 2) underused++;
    return { ...s, score };
  });

  const avgScore = activeSubs.length
    ? (totalScore / activeSubs.length).toFixed(1)
    : "—";
  const topThree = [...scoredSubs]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const upcoming = subs.filter((s) => {
    if (!s.renewal_date) return false;
    const days = Math.ceil((new Date(s.renewal_date) - Date.now()) / 86400000);
    return days >= 0 && days <= 7;
  });

  const upcomingRows = upcoming.length
    ? upcoming
        .map(
          (s) => `
        <div class="renewal_row">
          <span class="renewal_name">${s.subscription_name}</span>
          <span class="renewal_date_tag">${formatDate(s.renewal_date)}</span>
          <span class="renewal_cost">${formatCurrency(s.recurring_cost, s.currency)}</span>
        </div>`,
        )
        .join("")
    : '<p class="empty_state">No renewals in the next 7 days 🎉</p>';

  const rankingRows =
    topThree
      .map((s, i) => {
        const { label, cls } = getVerdict(s.score);
        return `<div class="rank_row">
      <span class="rank_pos">#${i + 1}</span>
      <span class="rank_name">${s.subscription_name}</span>
      <span class="status-tag ${cls}">${label}</span>
      ${scoreBar(s.score)}
    </div>`;
      })
      .join("") ||
    '<p class="empty_state">Add subscriptions to see rankings.</p>';

  const budgetUsed =
    user.monthly_budget > 0
      ? `<div class="budget_bar_wrap" title="${formatCurrency(monthlySpend)} of ${formatCurrency(user.monthly_budget)} budget used">
        <div class="budget_bar" style="width:${Math.min(100, (monthlySpend / user.monthly_budget) * 100).toFixed(1)}%;background:${monthlySpend > user.monthly_budget ? "#ef4444" : "#43c671"}"></div>
      </div>
      <p class="budget_label">${formatCurrency(monthlySpend)} / ${formatCurrency(user.monthly_budget)}</p>`
      : `<p class="budget_label muted">Set a budget in Settings to track usage.</p>`;

  return `
    <div class="header">
      <div class="header_text">
        <h2>Welcome back, ${sessionUser.username}!</h2>
        <p>Here's a summary of your subscriptions.</p>
      </div>
      <button class="header_button" id="btn_add_sub" title="Add a new subscription">
        <i class="bx bx-plus"></i> Subscription
      </button>
    </div>

    <div class="quick_sum">
      <div class="card monthly_spend" title="Total estimated monthly spend">
        <i class="bx bx-dollar-circle"></i>
        <span>${formatCurrency(monthlySpend)}</span>
        <p>Monthly Spend</p>
      </div>
      <div class="card active_subscriptions" title="Active subscriptions">
        <i class="bx bx-credit-card"></i>
        <span>${activeSubs.length}</span>
        <p>Active Subscriptions</p>
      </div>
      <div class="card underused_services" title="Subscriptions with low value scores">
        <i class="bx bx-info-octagon" style="color: var(--red-500)"></i>
        <span>${underused}</span>
        <p>Underused Services</p>
      </div>
      <div class="card avg_value_score" title="Average value score (0-10)">
        <i class="bx bx-star"></i>
        <span>${avgScore}</span>
        <p>Avg Value Score</p>
      </div>
    </div>

    <div class="spending_stats">
      <div class="card by_category" title="Monthly budget progress">
        <div class="head">
          <div class="text"><i class="bx bx-wallet"></i><h3>Monthly Budget</h3></div>
        </div>
        <div class="budget_section">
          ${budgetUsed}
          <div class="category_breakdown">
            ${buildCategoryBreakdown(activeSubs)}
          </div>
        </div>
      </div>
      <div class="card renewals" title="Upcoming renewals within 7 days">
        <div class="head">
          <div class="text"><i class="bx bx-clock-7"></i><h3>Upcoming Renewals</h3></div>
          <div class="tag"><i class="bx bx-alarm-exclamation"></i>7 days</div>
        </div>
        <div class="renewals_list">${upcomingRows}</div>
      </div>
    </div>

    <div class="spending_stats">
      <div class="card ranking_card" title="Top subscriptions by value score">
        <div class="head">
          <div class="text"><i class="bx bx-medal"></i><h3>Top Subscription Value</h3></div>
        </div>
        <div class="ranking_list">${rankingRows}</div>
      </div>

      <div class="card category_breakdown_chart" title="Spending distribution by category">
        <div class="head">
          <div class="text"><i class="bx bx-pie-chart-alt"></i><h3>Category Breakdown</h3></div>
        </div>
        <div class="category_breakdown_content">
          <div class="chart_wrapper">
            <canvas id="categoryPieChart" style="max-height: 280px;"></canvas>
          </div>
          <div class="category_breakdown_list">
            ${buildCategoryBreakdown(activeSubs)}
          </div>
        </div>
      </div>
    </div>`;
}

// Accepts the already-fetched activeSubs array (no extra DB query).
function buildCategoryBreakdown(activeSubs) {
  const map = {};
  activeSubs.forEach((s) => {
    const name = s.category_name || "Other";
    const monthly =
      parseFloat(s.recurring_cost) * (CYCLE_TO_MONTHLY[s.billing_cycle] ?? 1);
    map[name] = (map[name] || 0) + monthly;
  });
  if (!Object.keys(map).length)
    return '<p class="empty_state muted">No active subscriptions.</p>';
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([name, amt]) =>
        `<div class="cat_row"><span class="cat_name">${name}</span><span class="cat_amt">${formatCurrency(amt)}/mo</span></div>`,
    )
    .join("");
}

// SUBSCRIPTIONS
// View rows already carry total_minutes and age_days, so no getTotalUsage loop.
async function buildSubscriptionsPanel(sessionUser) {
  const subs = await subCtrl.getSubscriptions(sessionUser.user_id);

  const cards = subs.map((s) => {
    const score = getScore(
      s.total_minutes,
      parseFloat(s.recurring_cost),
      s.billing_cycle,
      s.age_days,
    );
    const { label: verdict, cls } = getVerdict(score);
    const statusCls = s.status.toLowerCase();
    const daysLeft = subCtrl.getDaysLeft(s.renewal_date);
    const renewalFmt = formatDate(s.renewal_date);

    return `
      <div class="subscription" data-status="${statusCls}" title="${s.subscription_note || s.subscription_name}">
        <div class="subscription_header">
          <div class="header_text">
            <div class="header_title">
              <i class="bx bx-credit-card"></i>
              <h3 class="subscription_name">${s.subscription_name}</h3>
            </div>
            <div class="header_subtitle"><p>${s.category_name || "General"}</p></div>
          </div>
          <div class="sub_cost">${formatCurrency(s.recurring_cost, s.currency)}</div>
        </div>
        <div class="subscription_details">
          <div class="sub_tags">
            <div class="tag ${statusCls}">${s.status}</div>
            <div class="tag">${s.billing_cycle}</div>
          </div>
          <div class="sub_stats">
            <div class="stat"><h4>Usage</h4><p>${s.total_minutes} min</p></div>
            <div class="stat"><h4>Score</h4>${scoreBar(score)}</div>
            <div class="stat"><h4>Verdict</h4><p class="verdict ${cls}">${verdict}</p></div>
          </div>
          <p class="p"><i class="bx bx-history"></i>Renews: ${renewalFmt} &middot; ${daysLeft}</p>
        </div>
        <div class="sub_actions">
          <button class="usage btn_usage"      data-id="${s.subscription_id}" title="View usage logs"><i class="bx bx-bar-chart"></i>Usage</button>
          <button class="edit btn_edit_sub"    data-id="${s.subscription_id}" title="Edit subscription"><i class="bx bx-edit"></i></button>
          <button class="delete btn_delete_sub" data-id="${s.subscription_id}" title="Delete subscription"><i class="bx bx-trash"></i></button>
        </div>
      </div>`;
  });

  return `
    <div class="header">
      <div class="header_text"><h2>Subscriptions</h2><p>Manage all of your subscriptions.</p></div>
      <div class="header_actions">
        <div class="header_search">
          <i class="bx bx-search"></i>
          <input id="subscription_search" type="text" placeholder="Search subscriptions..." />
        </div>
        <button class="header_button" id="btn_add_sub" title="Add a new subscription">
          <i class="bx bx-plus"></i> Add
        </button>
      </div>
    </div>
    <div class="subs_content">
      <div class="filter_box">
        <div class="filter active" data-filter="all">All</div>
        <div class="filter" data-filter="active">Active</div>
        <div class="filter" data-filter="paused">Paused</div>
        <div class="filter" data-filter="cancelled">Cancelled</div>
      </div>
      <div class="subscriptions">
        <div class="subs_grid">${cards.join("")}</div>
      </div>
    </div>`;
}

// ANALYTICS
// One getSubscriptions() call returns all usage stats. No inner loops hitting the DB.
async function buildAnalyticsPanel(sessionUser) {
  const subs = await subCtrl.getSubscriptions(sessionUser.user_id);

  const rows = subs.map((s) => {
    const avgMin = s.session_count
      ? Math.round(s.total_minutes / s.session_count)
      : 0;
    const score = getScore(
      s.total_minutes,
      parseFloat(s.recurring_cost),
      s.billing_cycle,
      s.age_days,
    );
    const { label, cls } = getVerdict(score);
    const statusCls = s.status.toLowerCase();

    return `<tr>
      <td>${s.subscription_name}</td>
      <td><span class="category-tag">${s.category_name || "General"}</span></td>
      <td><span class="amount">${formatCurrency(s.recurring_cost, s.currency)}/${s.billing_cycle.toLowerCase()}</span></td>
      <td><span class="sessions">${s.session_count}</span></td>
      <td><span class="duration">${avgMin} min</span></td>
      <td>${scoreBar(score)}</td>
      <td><span class="status-tag ${cls}">${label}</span></td>
      <td><span class="status-tag ${statusCls}">${s.status}</span></td>
    </tr>`;
  });

  return `
    <div class="header">
      <div class="header_text"><h2>Analytics</h2><p>Usage insights and value scoring across all subscriptions.</p></div>
    </div>
    <div class="analytics_content">
      <table>
        <thead><tr>
          <th>Subscription</th><th>Category</th><th>Cost/Cycle</th>
          <th>Sessions</th><th>Avg Duration</th><th>Value Score</th>
          <th>Verdict</th><th>Status</th>
        </tr></thead>
        <tbody>${rows.join("") || '<tr><td colspan="8" class="empty_state">No subscriptions yet.</td></tr>'}</tbody>
      </table>
    </div>`;
}

// BILLING CYCLES
async function buildBillingCyclesPanel(sessionUser) {
  const cycles = await billingCtrl.getBillingCycles(sessionUser.user_id);

  const rows = cycles.map((c) => {
    const statusCls = c.status.toLowerCase();
    const dueDate = formatDate(c.due_date);
    const days = Math.ceil((new Date(c.due_date) - Date.now()) / 86400000);
    const daysLabel =
      days < 0 ? `${Math.abs(days)}d ago` : days === 0 ? "Today" : `${days}d`;

    const canPay = !["Paid", "Cancelled"].includes(c.status);
    const canCancel = !["Paid", "Cancelled"].includes(c.status);
    const canPause = !["Paid", "Cancelled", "Paused"].includes(c.status);

    return `<tr data-cycle-id="${c.cycle_id}" data-status="${statusCls}">
      <td><strong>${c.subscription_name}</strong></td>
      <td><span class="cycle-tag">${c.sub_cycle}</span></td>
      <td><span class="renewal-date">${dueDate}</span></td>
      <td><span class="days-left">${daysLabel}</span></td>
      <td><span class="status-tag ${statusCls}">${c.status}</span></td>
      <td><span class="amount">${formatCurrency(c.amount, c.currency)}</span></td>
      <td class="cycle_actions">
        ${canPay ? `<button class="btn_cycle_pay    action_btn pay"    data-id="${c.cycle_id}" title="Mark as paid"><i class="bx bx-check-circle"></i> Pay</button>` : ""}
        ${canPause ? `<button class="btn_cycle_pause  action_btn pause"  data-id="${c.cycle_id}" title="Pause this cycle"><i class="bx bx-pause-circle"></i> Pause</button>` : ""}
        ${canCancel ? `<button class="btn_cycle_cancel action_btn cancel" data-id="${c.cycle_id}" title="Cancel this cycle"><i class="bx bx-x-circle"></i> Cancel</button>` : ""}
      </td>
    </tr>`;
  });

  return `
    <div class="header">
      <div class="header_text"><h2>Billing Cycles</h2><p>Track and manage your subscription renewal schedule.</p></div>
    </div>
    <div class="billing_cycles_content">
      <div class="filter_box">
        <div class="filter active" data-filter="all">All</div>
        <div class="filter" data-filter="due">Due</div>
        <div class="filter" data-filter="upcoming">Upcoming</div>
        <div class="filter" data-filter="paid">Paid</div>
        <div class="filter" data-filter="overdue">Overdue</div>
        <div class="filter" data-filter="paused">Paused</div>
        <div class="filter" data-filter="cancelled">Cancelled</div>
      </div>
      <table>
        <thead><tr>
          <th>Subscription</th><th>Cycle</th><th>Due Date</th>
          <th>Days</th><th>Status</th><th>Amount</th><th>Actions</th>
        </tr></thead>
        <tbody>${rows.join("") || '<tr><td colspan="7" class="empty_state">No billing cycles yet. Add a subscription to get started.</td></tr>'}</tbody>
      </table>
    </div>`;
}

// USAGE LOGS
// getAllUsageSummary now pulls from v_subscription_summary — one query, no joins needed.
async function buildUsageLogsPanel(sessionUser) {
  const summary = await usageCtrl.getAllUsageSummary(sessionUser.user_id);

  const rows = summary.map(
    (s) => `
    <tr data-sub-id="${s.subscription_id}">
      <td>${s.subscription_name}</td>
      <td><span class="date">${s.last_session ? formatDate(s.last_session) : "Never"}</span></td>
      <td><span class="sessions">${s.session_count}</span></td>
      <td><span class="duration">${s.total_minutes} min</span></td>
      <td><span class="actions">
        <button class="add btn_add_usage"  data-id="${s.subscription_id}" title="Log a session"><i class="bx bx-plus"></i> Add</button>
        <button class="view btn_view_usage" data-id="${s.subscription_id}" title="View all sessions"><i class="bx bx-eye"></i> View</button>
      </span></td>
    </tr>`,
  );

  return `
    <div class="header">
      <div class="header_text"><h2>Usage Logs</h2><p>Track how often you use each subscription.</p></div>
    </div>
    <div class="usage_logs_content">
      <table>
        <thead><tr>
          <th>Subscription</th><th>Last Session</th><th>Sessions</th><th>Total Duration</th><th>Actions</th>
        </tr></thead>
        <tbody>${rows.join("") || '<tr><td colspan="5" class="empty_state">No subscriptions found.</td></tr>'}</tbody>
      </table>
    </div>`;
}

// TRANSACTIONS
async function buildTransactionsPanel(sessionUser) {
  const txns = await billingCtrl.getTransactions(sessionUser.user_id);

  const rows = txns.map(
    (t) => `
    <tr>
      <td><strong>${t.subscription_name}</strong></td>
      <td><span class="date">${formatDate(t.payment_date)}</span></td>
      <td><span class="renewal-date">${formatDate(t.due_date)}</span></td>
      <td><span class="amount">${formatCurrency(t.amount_paid, t.currency)}</span></td>
      <td><span class="cycle-tag">${t.currency}</span></td>
      <td><span class="status-tag ${t.payment_status.toLowerCase()}">${t.payment_status}</span></td>
    </tr>`,
  );

  const totalSpent = txns
    .filter((t) => t.payment_status === "Paid")
    .reduce((sum, t) => sum + parseFloat(t.amount_paid), 0);

  return `
    <div class="header">
      <div class="header_text"><h2>Transactions</h2><p>History of all payments made via billing cycles.</p></div>
      <div class="header_stat">
        <span class="stat_label">Total Paid</span>
        <span class="stat_value">${formatCurrency(totalSpent)}</span>
      </div>
    </div>
    <div class="billing_cycles_content">
      <div class="filter_box">
        <div class="filter active" data-filter="all">All</div>
        <div class="filter" data-filter="paid">Paid</div>
        <div class="filter" data-filter="failed">Failed</div>
        <div class="filter" data-filter="pending">Pending</div>
      </div>
      <table>
        <thead><tr>
          <th>Subscription</th><th>Paid On</th><th>Due Date</th>
          <th>Amount</th><th>Currency</th><th>Status</th>
        </tr></thead>
        <tbody>${rows.join("") || '<tr><td colspan="6" class="empty_state">No transactions yet. Pay a billing cycle to record one.</td></tr>'}</tbody>
      </table>
    </div>`;
}

// BUDGET
// Reuses the subs already fetched (which include category_name from the view).
async function buildBudgetPanel(sessionUser) {
  const uid = sessionUser.user_id;
  const user = await userCtrl.getUser(uid);
  const subs = await subCtrl.getSubscriptions(uid);

  const activeSubs = subs.filter((s) => s.status === "Active");
  const byCategory = {};
  activeSubs.forEach((s) => {
    const name = s.category_name || "Other";
    const monthly =
      parseFloat(s.recurring_cost) * (CYCLE_TO_MONTHLY[s.billing_cycle] ?? 1);
    byCategory[name] = (byCategory[name] || 0) + monthly;
  });

  const totalMonthly = Object.values(byCategory).reduce((a, b) => a + b, 0);
  const budgetPct =
    user.monthly_budget > 0
      ? Math.min(100, (totalMonthly / user.monthly_budget) * 100)
      : 0;
  const overBudget =
    user.monthly_budget > 0 && totalMonthly > user.monthly_budget;

  const categoryRows = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .map(([name, amt]) => {
      const pct =
        totalMonthly > 0 ? ((amt / totalMonthly) * 100).toFixed(1) : 0;
      return `<div class="budget_cat_row">
      <div class="budget_cat_info">
        <span class="budget_cat_name">${name}</span>
        <span class="budget_cat_pct">${pct}%</span>
        <span class="budget_cat_amt">${formatCurrency(amt)}/mo</span>
      </div>
      <div class="budget_progress_bar">
        <div class="budget_progress_fill" style="width:${pct}%"></div>
      </div>
    </div>`;
    })
    .join("");

  return `
    <div class="header">
      <div class="header_text"><h2>Budget</h2><p>Monitor your subscription spending against your budget.</p></div>
    </div>
    <div class="budget_content">
      <div class="budget_overview_card">
        <div class="budget_totals">
          <div class="budget_total_item">
            <span class="budget_total_label">Monthly Spend</span>
            <span class="budget_total_value ${overBudget ? "over" : ""}">${formatCurrency(totalMonthly)}</span>
          </div>
          <div class="budget_total_item">
            <span class="budget_total_label">Budget Limit</span>
            <span class="budget_total_value">${user.monthly_budget > 0 ? formatCurrency(user.monthly_budget) : "Not set"}</span>
          </div>
          <div class="budget_total_item">
            <span class="budget_total_label">Remaining</span>
            <span class="budget_total_value ${overBudget ? "over" : "under"}">${user.monthly_budget > 0 ? formatCurrency(Math.abs(user.monthly_budget - totalMonthly)) + (overBudget ? " over" : " left") : "—"}</span>
          </div>
        </div>
        ${
          user.monthly_budget > 0
            ? `
        <div class="budget_main_bar_wrap">
          <div class="budget_main_bar" style="width:${budgetPct.toFixed(1)}%;background:${overBudget ? "#ef4444" : "#43c671"}"></div>
        </div>
        <p class="budget_pct_label">${budgetPct.toFixed(1)}% of budget used</p>`
            : ""
        }
      </div>
      <div class="budget_categories_card">
        <h3><i class="bx bx-pie-chart"></i> Spending by Category</h3>
        <div class="budget_categories_list">
          ${categoryRows || '<p class="empty_state">No active subscriptions.</p>'}
        </div>
      </div>
    </div>`;
}

// SETTINGS
async function buildSettingsPanel(sessionUser) {
  const user = await userCtrl.getUser(sessionUser.user_id);
  const providers = await userCtrl.getUserProviders(sessionUser.user_id);
  const hasDiscord = providers.includes("discord");
  const hasLocal = providers.includes("local");

  const initials = (user.username || "U").slice(0, 2).toUpperCase();
  const avatarHtml = user.avatar_url
    ? `<img class="settings_avatar_img" src="${user.avatar_url}" alt="${user.username}" />`
    : `<div class="settings_avatar_initials">${initials}</div>`;

  return `
    <div class="header">
      <div class="header_text"><h2>Settings</h2><p>Customize your WorthIt experience.</p></div>
    </div>
    <div class="settings_content">

      <div class="settings_card">
        <h3><i class="bx bx-user"></i> Profile</h3>
        <div class="settings_profile_row">
          <div class="settings_avatar">${avatarHtml}</div>
          <div class="settings_profile_info">
            <p class="settings_username">${user.username}</p>
            <p class="settings_email muted">${user.email || "No email linked"}</p>
            <p class="settings_id muted">ID: ${user.user_id}</p>
          </div>
        </div>
        <div class="settings_field">
          <label for="set_username">Display Name</label>
          <div class="settings_input_row">
            <input id="set_username" type="text" value="${user.username}" maxlength="100" />
            <button class="settings_save_btn" id="btn_save_username">Save</button>
          </div>
        </div>
        <div class="settings_field">
          <label for="set_budget">Monthly Budget (USD)</label>
          <div class="settings_input_row">
            <input id="set_budget" type="number" value="${user.monthly_budget}" min="0" step="0.01" />
            <button class="settings_save_btn" id="btn_save_budget">Save</button>
          </div>
        </div>
      </div>

      <div class="settings_card">
        <h3><i class="bx bx-palette"></i> Appearance</h3>
        <div class="settings_field">
          <label>Theme</label>
          <div class="theme_toggle_row">
            <button class="theme_btn ${user.theme === "light" ? "active" : ""}" data-theme="light"><i class="bx bx-sun"></i> Light</button>
            <button class="theme_btn ${user.theme === "dark" ? "active" : ""}" data-theme="dark"><i class="bx bx-moon"></i> Dark</button>
          </div>
        </div>
      </div>

      <div class="settings_card">
        <h3><i class="bx bx-link"></i> Connected Accounts</h3>
        <div class="connected_accounts">
          <div class="account_row ${hasDiscord ? "connected" : ""}">
            <div class="account_info">
              <i class="fa-brands fa-discord"></i>
              <span>Discord</span>
              ${hasDiscord ? '<span class="connected_badge">Connected</span>' : ""}
            </div>
            ${
              !hasDiscord
                ? `<button class="settings_connect_btn" id="btn_connect_discord">
              <a href="/auth/discord" style="color:inherit;text-decoration:none;">Connect Discord</a>
            </button>`
                : '<span class="muted">Account linked</span>'
            }
          </div>
          <div class="account_row ${hasLocal ? "connected" : ""}">
            <div class="account_info">
              <i class="bx bx-envelope"></i>
              <span>Email &amp; Password</span>
              ${hasLocal ? '<span class="connected_badge">Connected</span>' : ""}
            </div>
            ${
              !hasLocal
                ? `<div class="connect_local_form">
                <input id="set_connect_email" type="email" placeholder="Email address" />
                <input id="set_connect_password" type="password" placeholder="Password (min 6 chars)" />
                <button class="settings_save_btn" id="btn_connect_local">Add Email Login</button>
              </div>`
                : '<span class="muted">Email login enabled</span>'
            }
          </div>
        </div>
      </div>

    </div>`;
}

// ABOUT
function buildAboutPanel() {
  return `
    <div class="header">
      <div class="header_text"><h2>About WorthIt</h2><p>Meet the team and learn our mission.</p></div>
    </div>
    <div class="about_content">
      <div class="missions_features">
        <div class="about_grid">
          <div class="mission_card">
            <h3><i class="fa-solid fa-bullseye"></i> Our Mission</h3>
            <p>We're here to give you back the reins of your digital life. By providing the tools to track, analyze, and optimize every subscription, we ensure your money only goes toward services that truly bring you value.</p>
          </div>
          <div class="mission_card">
            <h3><i class="fa-regular fa-eye"></i> Our Vision</h3>
            <p>We envision a world where "subscription fatigue" is a thing of the past — a seamless, transparent financial ecosystem where managing recurring payments is effortless.</p>
          </div>
        </div>
        <div class="features_section">
          <h3>Key Features</h3>
          <div class="features_grid">
            ${[
              [
                "bx-pie-chart",
                "Track Spending",
                "Visualize subscription expenses by category and spot spending patterns.",
              ],
              [
                "bx-bar-chart",
                "Analyze Usage",
                "Connect usage data to understand value from each service.",
              ],
              [
                "bx-star",
                "Value Scoring",
                "Our scoring system rates subscriptions based on cost and usage.",
              ],
              [
                "bx-bell",
                "Smart Alerts",
                "Get notified about upcoming renewals and underused services.",
              ],
              [
                "bx-calendar-alt",
                "Billing Timeline",
                "Never be surprised by renewal dates. Track your billing cycles.",
              ],
              [
                "bx-trending-down",
                "Reduce Waste",
                "Identify forgotten subscriptions and eliminate unnecessary spending.",
              ],
            ]
              .map(
                ([icon, title, desc]) => `
              <div class="feature_card">
                <div class="feature_icon"><i class="bx ${icon}"></i></div>
                <h4>${title}</h4><p>${desc}</p>
              </div>`,
              )
              .join("")}
          </div>
        </div>
      </div>
      <div class="creators_section">
        <h3>Meet the Creators</h3>
        <div class="creators_grid">
          ${[
            [
              "M. Ayan Ahmed",
              "Founder & Lead Developer",
              "Full-stack engineer passionate about simplifying financial management through smart technology.",
            ],
            [
              "Khizr Ahmed Nizami",
              "Co-Founder & Product Manager",
              "Design-focused product strategist dedicated to creating intuitive, user-centric solutions.",
            ],
          ]
            .map(
              ([name, role, bio]) => `
            <div class="creator_card">
              <div class="creator_avatar"><i class="bx bx-user-circle"></i></div>
              <h4>${name}</h4><p class="role">${role}</p><p class="bio">${bio}</p>
            </div>`,
            )
            .join("")}
        </div>
      </div>
    </div>`;
}

module.exports = {
  buildHomePanel,
  buildSubscriptionsPanel,
  buildAnalyticsPanel,
  buildBillingCyclesPanel,
  buildUsageLogsPanel,
  buildTransactionsPanel,
  buildBudgetPanel,
  buildSettingsPanel,
  buildAboutPanel,
};
