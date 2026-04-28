/* ═══════════════════════════════════════════════════════════
   WorthIt — Main Frontend Script
   Handles: auth check, navigation, panels, popups, actions
═══════════════════════════════════════════════════════════ */

// ─── State ─────────────────────────────────────────────────
let currentUser = null;
let categories = [];
let editingSubId = null;
let confirmCallback = null;

// ─── DOM refs ──────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const contentArea = $("content");
const loginOverlay = $("login_overlay");
const profileName = $("profile_name");
const profileImgWrap = $("profile_avatar_wrap");

// ─── Boot ──────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  await checkAuth();
  setupNavigation();
  setupLoginForms();
  setupPopups();
  setupSidebarToggle();
});

// ─── Auth ──────────────────────────────────────────────────
async function checkAuth() {
  try {
    const res = await fetch("/auth/me");
    const data = await res.json();
    if (data.user) {
      currentUser = data.user;
      applyTheme(currentUser.theme || "light");
      showApp();
      loadPanel("home");
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
}

function showApp() {
  loginOverlay.classList.add("hidden");
  renderProfileArea();
}

function showLogin() {
  loginOverlay.classList.remove("hidden");
  contentArea.innerHTML = "";
}

function renderProfileArea() {
  if (!currentUser) return;
  profileName.textContent = currentUser.username;

  profileImgWrap.innerHTML = "";
  if (currentUser.avatar_url) {
    const img = document.createElement("img");
    img.className = "profile_img";
    img.src = currentUser.avatar_url;
    img.alt = currentUser.username;
    img.onerror = () => {
      profileImgWrap.innerHTML = initialsEl(currentUser.username);
    };
    profileImgWrap.appendChild(img);
  } else {
    profileImgWrap.innerHTML = initialsEl(currentUser.username);
  }
}

function initialsEl(name) {
  const initials = (name || "U").slice(0, 2).toUpperCase();
  return `<div class="profile_initials">${initials}</div>`;
}

$("btn_logout").addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  currentUser = null;
  showLogin();
  showToast("Logged out.");
});

// ─── Login forms ───────────────────────────────────────────
function setupLoginForms() {
  const tabLogin = $("tab_login");
  const tabRegister = $("tab_register");
  const loginForm = $("login_form");
  const regForm = $("register_form");

  tabLogin.addEventListener("click", () => {
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
    loginForm.classList.remove("hidden_form");
    regForm.classList.add("hidden_form");
    $("login_error").textContent = "";
  });

  tabRegister.addEventListener("click", () => {
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    regForm.classList.remove("hidden_form");
    loginForm.classList.add("hidden_form");
    $("register_error").textContent = "";
  });

  $("btn_login").addEventListener("click", handleLogin);
  $("btn_register").addEventListener("click", handleRegister);
  $("btn_discord_login").addEventListener("click", () => {
    window.location.href = "/auth/discord";
  });

  // Allow Enter key
  [$("login_email"), $("login_password")].forEach((el) =>
    el?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleLogin();
    }),
  );
  [
    $("reg_username"),
    $("reg_email"),
    $("reg_password"),
    $("reg_confirm"),
  ].forEach((el) =>
    el?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleRegister();
    }),
  );
}

async function handleLogin() {
  const email = $("login_email").value.trim();
  const password = $("login_password").value;
  $("login_error").textContent = "";
  if (!email || !password) {
    $("login_error").textContent = "Please fill in all fields.";
    return;
  }

  const res = await fetch("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    $("login_error").textContent = data.error || "Login failed.";
    return;
  }

  currentUser = data.user;
  applyTheme(currentUser.theme || "light");
  showApp();
  loadPanel("home");
}

async function handleRegister() {
  const username = $("reg_username").value.trim();
  const email = $("reg_email").value.trim();
  const password = $("reg_password").value;
  const confirm = $("reg_confirm").value;
  $("register_error").textContent = "";

  if (!username || !email || !password || !confirm) {
    $("register_error").textContent = "Please fill in all fields.";
    return;
  }
  if (password !== confirm) {
    $("register_error").textContent = "Passwords do not match.";
    return;
  }
  if (password.length < 6) {
    $("register_error").textContent = "Password must be at least 6 characters.";
    return;
  }

  const res = await fetch("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    $("register_error").textContent = data.error || "Registration failed.";
    return;
  }

  currentUser = data.user;
  applyTheme("light");
  showApp();
  loadPanel("home");
  showToast("Welcome to WorthIt! 🎉");
}

// ─── Navigation ────────────────────────────────────────────
function setupNavigation() {
  document.querySelectorAll(".navigation_box ul li").forEach((li) => {
    li.addEventListener("click", () => {
      if (li.classList.contains("disabled")) return;
      document
        .querySelectorAll(".navigation_box ul li")
        .forEach((x) => x.classList.remove("active"));
      li.classList.add("active");
      loadPanel(li.id);
    });
  });
}

async function loadPanel(panelId) {
  // Disable all links briefly
  document.querySelectorAll(".navigation_box ul li").forEach((l) => {
    if (!l.classList.contains("active")) l.classList.add("disabled");
  });
  setTimeout(
    () =>
      document
        .querySelectorAll(".navigation_box ul li")
        .forEach((l) => l.classList.remove("disabled")),
    400,
  );

  contentArea.innerHTML = `<div class="loading_state"><i class="bx bx-loader-alt bx-spin"></i><p>Loading…</p></div>`;

  try {
    const res = await fetch(`/api/${panelId}`);
    if (res.status === 401) {
      showLogin();
      return;
    }
    const data = await res.json();
    contentArea.innerHTML = data.html;
    setupPanelListeners(panelId);
    wrapTablesForMobile();
  } catch (err) {
    console.error("Panel load error:", err);
    contentArea.innerHTML = `<div class="loading_state"><p>Failed to load panel.</p></div>`;
  }
}

// ─── Panel event listeners ─────────────────────────────────
function setupPanelListeners(panelId) {
  // Add subscription button (home + subscriptions)
  document
    .querySelectorAll("#btn_add_sub")
    .forEach((btn) => btn.addEventListener("click", openAddSubPopup));

  // Subscription filter tabs
  document.querySelectorAll(".filter_box .filter").forEach((f) => {
    f.addEventListener("click", () => {
      document
        .querySelectorAll(".filter_box .filter")
        .forEach((x) => x.classList.remove("active"));
      f.classList.add("active");
      const val = f.dataset.filter || f.id;
      filterTable(val);
      filterCards(val);
    });
  });

  // Subscription search
  const search = $("subscription_search");
  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.toLowerCase();
      document.querySelectorAll(".subs_grid .subscription").forEach((card) => {
        const name =
          card.querySelector(".subscription_name")?.textContent.toLowerCase() ||
          "";
        card.style.display = name.includes(q) ? "" : "none";
      });
    });
  }

  // Subscription card buttons (edit, delete, usage)
  contentArea.addEventListener("click", handleContentClick);

  // Billing cycle action buttons
  document
    .querySelectorAll(".btn_cycle_pay")
    .forEach((btn) =>
      btn.addEventListener("click", () =>
        handleCycleAction(btn.dataset.id, "pay"),
      ),
    );
  document
    .querySelectorAll(".btn_cycle_pause")
    .forEach((btn) =>
      btn.addEventListener("click", () =>
        handleCycleAction(btn.dataset.id, "pause"),
      ),
    );
  document
    .querySelectorAll(".btn_cycle_cancel")
    .forEach((btn) =>
      btn.addEventListener("click", () =>
        handleCycleAction(btn.dataset.id, "cancel"),
      ),
    );

  // Usage log buttons
  document
    .querySelectorAll(".btn_add_usage")
    .forEach((btn) =>
      btn.addEventListener("click", () => openUsagePopup(btn.dataset.id)),
    );
  document
    .querySelectorAll(".btn_view_usage")
    .forEach((btn) =>
      btn.addEventListener("click", () => openUsageDetail(btn.dataset.id)),
    );

  // Settings
  if (panelId === "settings") setupSettingsListeners();

  // Home panel - render pie chart
  if (panelId === "home") renderCategoryPieChart();

  // Transaction filter (same table filter logic)
  if (panelId === "transactions") {
    document.querySelectorAll(".filter_box .filter").forEach((f) => {
      f.addEventListener("click", () => filterTable(f.dataset.filter || f.id));
    });
  }
}

function handleContentClick(e) {
  const editBtn = e.target.closest(".btn_edit_sub");
  const deleteBtn = e.target.closest(".btn_delete_sub");
  const usageBtn = e.target.closest(".btn_usage");
  if (editBtn) openEditSubPopup(editBtn.dataset.id);
  if (deleteBtn) confirmDeleteSub(deleteBtn.dataset.id);
  if (usageBtn) openUsagePopup(usageBtn.dataset.id);
}

// ─── Filter helpers ────────────────────────────────────────
function filterCards(val) {
  document.querySelectorAll(".subs_grid .subscription").forEach((card) => {
    card.style.display =
      val === "all" || card.dataset.status === val ? "" : "none";
  });
}

function filterTable(val) {
  document.querySelectorAll("tbody tr[data-status]").forEach((row) => {
    row.style.display =
      val === "all" || row.dataset.status === val ? "" : "none";
  });
  // also transactions by payment status column text
  if (!document.querySelectorAll("tbody tr[data-status]").length) {
    document.querySelectorAll("tbody tr").forEach((row) => {
      if (val === "all") {
        row.style.display = "";
        return;
      }
      const statusCell = row.querySelector(".status-tag");
      const txt = statusCell?.textContent.trim().toLowerCase() || "";
      row.style.display = txt === val ? "" : "none";
    });
  }
}

// ─── Subscription popup ────────────────────────────────────
async function openAddSubPopup() {
  editingSubId = null;
  await loadCategories();
  $("popup_sub_title").textContent = "Add Subscription";
  $("sub_edit_id").value = "";
  ["sub_name", "sub_cost", "sub_note"].forEach((id) => {
    $(id).value = "";
  });
  $("sub_currency").value = "USD";
  $("sub_cycle").value = "Monthly";
  $("sub_status").value = "Active";
  $("sub_renewal").value = new Date(Date.now() + 30 * 86400000)
    .toISOString()
    .slice(0, 10);
  $("sub_error").textContent = "";
  $("popup_sub").classList.remove("hidden");
}

async function openEditSubPopup(subId) {
  editingSubId = subId;
  await loadCategories();
  // Fetch sub from current rendered card
  const card = document
    .querySelector(`.btn_edit_sub[data-id="${subId}"]`)
    ?.closest(".subscription");
  if (!card) return;
  $("popup_sub_title").textContent = "Edit Subscription";
  $("sub_edit_id").value = subId;
  $("sub_name").value =
    card.querySelector(".subscription_name")?.textContent.trim() || "";
  $("sub_error").textContent = "";
  $("popup_sub").classList.remove("hidden");
}

function confirmDeleteSub(subId) {
  openConfirm(
    "Delete Subscription",
    "Are you sure you want to delete this subscription? This will remove all usage logs and billing data.",
    async () => {
      const res = await fetch(`/api/subscriptions/${subId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast("Subscription deleted.");
        loadPanel("subscriptions");
      } else showToast("Failed to delete subscription.");
    },
  );
}

async function loadCategories() {
  if (categories.length) {
    populateCategorySelect();
    return;
  }
  const res = await fetch("/api/categories");
  categories = await res.json();
  populateCategorySelect();
}

function populateCategorySelect() {
  const sel = $("sub_category");
  sel.innerHTML = categories
    .map((c) => `<option value="${c.category_id}">${c.category_name}</option>`)
    .join("");
}

$("btn_sub_submit").addEventListener("click", async () => {
  const name = $("sub_name").value.trim();
  const catId = $("sub_category").value;
  const cost = parseFloat($("sub_cost").value);
  const currency = $("sub_currency").value;
  const cycle = $("sub_cycle").value;
  const renewal = $("sub_renewal").value;
  const status = $("sub_status").value;
  const note = $("sub_note").value.trim();
  $("sub_error").textContent = "";

  if (!name || !catId || !cost || !renewal) {
    $("sub_error").textContent =
      "Name, category, cost, and renewal date are required.";
    return;
  }
  if (cost <= 0) {
    $("sub_error").textContent = "Cost must be greater than 0.";
    return;
  }

  const body = {
    subscription_name: name,
    category_id: catId,
    recurring_cost: cost,
    currency,
    billing_cycle: cycle,
    renewal_date: renewal,
    status,
    subscription_note: note || null,
  };
  const isEdit = !!editingSubId;
  const url = isEdit
    ? `/api/subscriptions/${editingSubId}`
    : "/api/subscriptions";
  const method = isEdit ? "PUT" : "POST";

  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    $("sub_error").textContent = data.error || "Failed to save.";
    return;
  }

  $("popup_sub").classList.add("hidden");
  showToast(isEdit ? "Subscription updated." : "Subscription added.");
  // loadPanel("subscriptions");
});

// ─── Usage popup ───────────────────────────────────────────
function openUsagePopup(subId) {
  $("usage_sub_id").value = subId;
  $("usage_duration").value = "";
  $("usage_date").value = new Date().toISOString().slice(0, 10);
  $("usage_error").textContent = "";
  $("popup_usage").classList.remove("hidden");
}

$("btn_usage_submit").addEventListener("click", async () => {
  const subId = $("usage_sub_id").value;
  const duration = parseInt($("usage_duration").value);
  const date = $("usage_date").value;
  $("usage_error").textContent = "";
  if (!duration || duration < 1) {
    $("usage_error").textContent = "Duration must be at least 1 minute.";
    return;
  }
  if (!date) {
    $("usage_error").textContent = "Date is required.";
    return;
  }

  const res = await fetch("/api/usage_logs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription_id: subId,
      session_date: date,
      duration_minutes: duration,
    }),
  });
  if (res.ok) {
    $("popup_usage").classList.add("hidden");
    showToast("Usage logged.");
    loadPanel("usage_logs");
  } else {
    const data = await res.json();
    $("usage_error").textContent = data.error || "Failed to log usage.";
  }
});

// ─── Usage detail popup ────────────────────────────────────
async function openUsageDetail(subId) {
  $("popup_usage_detail").classList.remove("hidden");
  const content = $("popup_usage_detail_content");
  content.innerHTML = '<p class="muted">Loading…</p>';

  const res = await fetch(`/api/usage_logs`);
  // Since we don't have a per-sub detail endpoint, fetch all and filter
  // (In a bigger build we'd add /api/usage_logs/:id)
  const panel = await res.json();
  // Re-use the summary from table — find sub name from DOM
  const row = document.querySelector(`tr[data-sub-id="${subId}"]`);
  const name =
    row?.querySelector("td:first-child")?.textContent || "Subscription";
  $("popup_usage_detail_title").textContent = `Usage: ${name}`;

  content.innerHTML = `<p class="muted">Detailed session logs will appear here. Use the usage logs panel for an overview.</p>`;
}

// ─── Billing cycle actions ─────────────────────────────────
async function handleCycleAction(cycleId, action) {
  const labels = {
    pay: "Pay this billing cycle?",
    pause: "Pause this billing cycle?",
    cancel: "Cancel this billing cycle?",
  };
  openConfirm("Billing Cycle", labels[action] || "Confirm action", async () => {
    const res = await fetch(`/api/billing_cycles/${cycleId}/${action}`, {
      method: "POST",
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        action === "pay"
          ? "✅ Payment recorded. Transaction created."
          : `Cycle ${action}d.`,
      );
      loadPanel("billing_cycles");
    } else {
      showToast(`Error: ${data.error}`);
    }
  });
}

// ─── Home panel - Category Pie Chart ────────────────────────
async function renderCategoryPieChart() {
  const canvas = document.getElementById("categoryPieChart");
  if (!canvas) return;

  try {
    // Fetch subscriptions data
    const res = await fetch("/api/subscriptions/data");
    const data = await res.json();

    if (!res.ok || !data || !Array.isArray(data)) return;

    // Calculate category breakdown
    const cycleToMonthly = {
      Daily: 30,
      Weekly: 4.33,
      Monthly: 1,
      Quarterly: 1 / 3,
      "Semi-Annual": 1 / 6,
      Annual: 1 / 12,
    };

    const categoryData = {};
    const colors = [
      "#43c671",
      "#f59e0b",
      "#3b82f6",
      "#ef4444",
      "#8b5cf6",
      "#ec4899",
      "#14b8a6",
      "#f97316",
      "#06b6d4",
      "#84cc16",
    ];

    data
      .filter((s) => s.status === "Active")
      .forEach((s) => {
        const name = s.category_name || "Other";
        const monthly =
          parseFloat(s.recurring_cost) * (cycleToMonthly[s.billing_cycle] ?? 1);
        categoryData[name] = (categoryData[name] || 0) + monthly;
      });

    if (!Object.keys(categoryData).length) return;

    const labels = Object.keys(categoryData);
    const values = Object.values(categoryData);

    // Destroy existing chart if it exists
    if (window.categoryChart) {
      window.categoryChart.destroy();
    }

    // Create pie chart
    window.categoryChart = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: labels,
        datasets: [
          {
            data: values,
            backgroundColor: colors.slice(0, labels.length),
            borderColor: getComputedStyle(
              document.documentElement,
            ).getPropertyValue("--bg-surface"),
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
          legend: {
            position: "bottom",
            labels: {
              color: () => {
                // Dynamically set legend color for dark/light mode
                return (
                  getComputedStyle(document.body)
                    .getPropertyValue("--text-primary")
                    .trim() || "#e2e8f0"
                );
              },
              font: { family: '"Poppins", sans-serif', size: 12 },
              padding: 16,
              usePointStyle: true,
              pointStyle: "circle",
            },
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                const label = context.label || "";
                const value = context.parsed;
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const percentage = ((value / total) * 100).toFixed(1);
                return `${label}: $${value.toFixed(2)} (${percentage}%)`;
              },
            },
            backgroundColor: "rgba(0, 0, 0, 0.7)",
            titleColor: "#fff",
            bodyColor: "#fff",
            borderColor: "rgba(255, 255, 255, 0.2)",
            borderWidth: 1,
          },
        },
      },
    });
  } catch (err) {
    console.error("Error rendering category pie chart:", err);
  }
}

// ─── Settings listeners ────────────────────────────────────
function setupSettingsListeners() {
  // Username
  $("btn_save_username")?.addEventListener("click", async () => {
    const username = $("set_username").value.trim();
    if (!username) return showToast("Username cannot be empty.");
    const res = await fetch("/api/settings/username", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (res.ok) {
      currentUser.username = username;
      renderProfileArea();
      showToast("Username updated.");
    } else {
      const d = await res.json();
      showToast(d.error || "Failed.");
    }
  });

  // Budget
  $("btn_save_budget")?.addEventListener("click", async () => {
    const budget = $("set_budget").value;
    const res = await fetch("/api/settings/budget", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ monthly_budget: budget }),
    });
    if (res.ok) showToast("Budget updated.");
    else {
      const d = await res.json();
      showToast(d.error || "Failed.");
    }
  });

  // Theme
  document.querySelectorAll(".theme_btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const theme = btn.dataset.theme;
      const res = await fetch("/api/settings/theme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme }),
      });
      if (res.ok) {
        currentUser.theme = theme;
        applyTheme(theme);
        document
          .querySelectorAll(".theme_btn")
          .forEach((b) =>
            b.classList.toggle("active", b.dataset.theme === theme),
          );
        showToast(
          `${theme.charAt(0).toUpperCase() + theme.slice(1)} mode enabled.`,
        );
      }
    });
  });

  // Connect email/password
  $("btn_connect_local")?.addEventListener("click", async () => {
    const email = $("set_connect_email").value.trim();
    const password = $("set_connect_password").value;
    if (!email || !password) return showToast("Email and password required.");
    const res = await fetch("/api/settings/connect-local", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast("Email login connected!");
      loadPanel("settings");
    } else showToast(data.error || "Failed to connect.");
  });
}

// ─── Popup setup ───────────────────────────────────────────
function setupPopups() {
  // Close on bg click or close button
  const popups = [
    "popup_sub",
    "popup_usage",
    "popup_usage_detail",
    "popup_confirm",
  ];
  popups.forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("click", (e) => {
      if (e.target === el) el.classList.add("hidden");
    });
  });
  $("popup_sub_close")?.addEventListener("click", () =>
    $("popup_sub").classList.add("hidden"),
  );
  $("popup_usage_close")?.addEventListener("click", () =>
    $("popup_usage").classList.add("hidden"),
  );
  $("popup_usage_detail_close")?.addEventListener("click", () =>
    $("popup_usage_detail").classList.add("hidden"),
  );
  $("popup_confirm_close")?.addEventListener("click", () =>
    $("popup_confirm").classList.add("hidden"),
  );
  $("btn_confirm_no")?.addEventListener("click", () =>
    $("popup_confirm").classList.add("hidden"),
  );
  $("btn_confirm_yes")?.addEventListener("click", () => {
    $("popup_confirm").classList.add("hidden");
    if (typeof confirmCallback === "function") confirmCallback();
    confirmCallback = null;
  });
}

function openConfirm(title, msg, cb) {
  $("confirm_title").textContent = title;
  $("confirm_msg").textContent = msg;
  confirmCallback = cb;
  $("popup_confirm").classList.remove("hidden");
}

// ─── Theme ────────────────────────────────────────────────
function applyTheme(theme) {
  document.body.classList.toggle("dark", theme === "dark");
}

// ─── Toast ────────────────────────────────────────────────
function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `${message}<div class="progress-bar"><div class="progress"></div></div>`;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(() => {
    toast.classList.remove("show");
    toast.classList.add("hide");
  }, 4000);
  setTimeout(() => toast.remove(), 4500);
}

// ─── Mobile sidebar toggle ──────────────────────────────
function setupSidebarToggle() {
  const toggle = $("sidebar_toggle");
  const backdrop = $("sidebar_backdrop");
  const sidebar = document.querySelector(".side");
  if (!toggle || !sidebar) return;

  function openSidebar() {
    sidebar.classList.add("open");
    backdrop.classList.add("visible");
    toggle.innerHTML = '<i class="bx bx-x"></i>';
    document.body.style.overflow = "hidden";
  }
  function closeSidebar() {
    sidebar.classList.remove("open");
    backdrop.classList.remove("visible");
    toggle.innerHTML = '<i class="bx bx-menu"></i>';
    document.body.style.overflow = "";
  }

  toggle.addEventListener("click", () => {
    sidebar.classList.contains("open") ? closeSidebar() : openSidebar();
  });
  backdrop.addEventListener("click", closeSidebar);

  // Close sidebar when a nav item is clicked on mobile
  document.querySelectorAll(".navigation_box ul li").forEach((li) => {
    li.addEventListener("click", () => {
      if (window.innerWidth <= 768) closeSidebar();
    });
  });
}

// ─── Wrap tables in scroll container on mobile ─────────
function wrapTablesForMobile() {
  if (window.innerWidth > 768) return;
  document.querySelectorAll("table").forEach((tbl) => {
    if (tbl.closest(".table_scroll_wrap")) return; // already wrapped
    const wrap = document.createElement("div");
    wrap.className = "table_scroll_wrap";
    tbl.parentNode.insertBefore(wrap, tbl);
    wrap.appendChild(tbl);
  });
}
