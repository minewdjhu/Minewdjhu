// Minewdjhu frontend, shared API client.
// =========================================
// Every page includes config.js then this file. Auth uses a bearer token
// (not a cookie, the site and the API are on different origins), kept in
// localStorage. See docs/ARCHITECTURE.md "Auth model" for why.

// Pages inside /admin/ need "../" in front of links to the main site.
const ROOT = window.location.pathname.includes("/admin/") ? "../" : "";

// --- Update 6: player preferences (light theme, reduce animations, tab bar) and personal cosmetics, applied before the page draws ---
const Prefs = {
  KEY: "mwd_prefs",
  get() { const d = { mode: "dark", reduce: false, tabbar: "auto", emoji: true, title: "stocks", tips: "smart" }; try { const o = JSON.parse(localStorage.getItem(this.KEY) || "{}"); if (!o.titleSet) delete o.title; return Object.assign(d, o); } catch (e) { return d; } },
  set(patch) { try { localStorage.setItem(this.KEY, JSON.stringify(Object.assign(this.get(), patch))); } catch (e) {} this.apply(); },
  isStandalone() { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true; },
  apply() {
    const p = this.get(), h = document.documentElement;
    const light = p.mode === "light" || (p.mode === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches);
    h.setAttribute("data-mode", light ? "light" : "dark");
    if (p.reduce) h.setAttribute("data-motion", "reduced"); else h.removeAttribute("data-motion");
    h.setAttribute("data-tabbar", (p.tabbar === "on" || (p.tabbar === "auto" && this.isStandalone())) ? "on" : "off");
    let cx = {}; try { cx = JSON.parse(localStorage.getItem("mwd_cx") || "{}"); } catch (e) {}
    if (cx.theme && cx.theme !== "default") h.setAttribute("data-accent", cx.theme); else h.removeAttribute("data-accent");
    if (cx.site_bg && cx.site_bg !== "default") h.setAttribute("data-sbg", cx.site_bg); else h.removeAttribute("data-sbg");
  },
};
Prefs.apply();

const Auth = {
  TOKEN_KEY: "mwd_token",
  USERNAME_KEY: "mwd_username",
  IS_ADMIN_KEY: "mwd_is_admin",

  getToken() { return localStorage.getItem(this.TOKEN_KEY); },
  getUsername() { return localStorage.getItem(this.USERNAME_KEY); },
  isAdmin() { return localStorage.getItem(this.IS_ADMIN_KEY) === "true"; },
  isLoggedIn() { return !!this.getToken(); },

  setSession(token, username, isAdmin) {
    localStorage.setItem(this.TOKEN_KEY, token);
    localStorage.setItem(this.USERNAME_KEY, username);
    localStorage.setItem(this.IS_ADMIN_KEY, isAdmin ? "true" : "false");
  },

  clearSession() {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USERNAME_KEY);
    localStorage.removeItem(this.IS_ADMIN_KEY);
  },

  requireLogin() {
    if (!this.isLoggedIn()) {
      window.location.href = ROOT + "login.html";
    }
  },

  requireAdmin() {
    if (!this.isLoggedIn() || !this.isAdmin()) {
      window.location.href = ROOT + "index.html";
    }
  },
};

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const Api = {
  async _request(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    const token = Auth.getToken();
    if (token) headers["Authorization"] = "Bearer " + token;

    let resp;
    try {
      resp = await fetch(API_BASE_URL + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (networkErr) {
      throw new ApiError(
        "Couldn't reach the Minewdjhu server. It might be restarting, or the tunnel URL in " +
        "js/config.js might be out of date, ask whoever runs the server.",
        0
      );
    }

    let data = null;
    const text = await resp.text();
    if (text) {
      try { data = JSON.parse(text); } catch (e) { data = null; }
    }

    // Only sign the player out when the server says their login itself is no good, never for some other 401 (like a wrong PIN on a form).
    if (resp.status === 401 && path !== "/api/auth/login" && /log in/i.test((data && data.error) || "")) {
      Auth.clearSession();
    }

    if (!resp.ok) {
      const message = (data && data.error) || `Request failed (${resp.status})`;
      throw new ApiError(message, resp.status);
    }
    return data;
  },

  get(path) { return this._request("GET", path); },
  post(path, body) {
    const p = this._request("POST", path, body === undefined ? {} : body);
    p.then(() => { if (typeof scheduleBalanceRefresh === "function" && Auth.isLoggedIn()) scheduleBalanceRefresh(); }).catch(() => {});
    return p;
  },
};

// --- Small shared UI helpers, used across every page ------------------------
// Anything a player can type (market names, chat, titles...) goes through esc() before it is
// put on a page, so nobody can inject HTML or script into other people's browsers.
function esc(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function money(value) {
  const n = Number(value) || 0;
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pct(value) {
  const n = Number(value) || 0;
  const sign = n >= 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

function showError(el, err) {
  if (!el) return;
  el.textContent = err instanceof Error ? err.message : String(err);
  el.classList.remove("hidden");
}

function clearError(el) {
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
}

function qs(name) {
  return new URLSearchParams(window.location.search).get(name);
}

// --- Shared nav bar, injected into every page's <div id="nav"></div> --------
function renderNav() {
  const el = document.getElementById("nav");
  if (!el) return;
  const loggedIn = Auth.isLoggedIn();
  const here = window.location.pathname.split("/").pop() || "index.html";
  const link = (href, label) =>
    `<a href="${ROOT}${href}" class="${here === href ? "current" : ""}">${label}</a>`;
  const emo = Prefs.get().emoji;
  const L = (icon, text) => (emo ? icon + " " : "") + text;          // "Show emojis in the menu" (Account page): every link, or none
  const gameName = Prefs.get().title === "stocks" ? "Minewdjhu Stocks" : "Minewdjhu";
  el.innerHTML = `
    <div class="nav-inner">
      <a class="brand" href="${ROOT}index.html"><span class="brand-mark">M</span><span>${gameName}</span></a>
      ${loggedIn ? `<a class="nav-balance" id="nav-balance" href="${ROOT}wallet.html" title="Your wallet: send money, daily bonus, loans">
        <span class="nav-balance-coin" aria-hidden="true"></span>
        <span class="nav-balance-label">Wallet</span>
        <span class="nav-balance-value" id="nav-balance-value">${cachedBalanceText()}</span><span class="nav-gift hidden" id="nav-gift" title="Your daily bonus is ready to claim">🎁</span>
      </a>` : ""}
      <button class="nav-toggle" aria-label="Menu" onclick="document.getElementById('nav').classList.toggle('open')">Menu</button>
      <nav class="mainnav">
        ${link("markets.html", L("📈", "Markets"))}
        ${link("bank.html", L("🏦", "Bank"))}
        ${link("arcade.html", L("🕹️", "Arcade"))}
        ${link("casino.html", L("🎰", "Casino"))}
        ${link("predictions.html", L("🔮", "Predict"))}
        ${link("shop.html", L("🛍️", "Shop"))}
        ${link("events.html", L("🎉", "Events"))}
        ${link("news.html", L("📰", "News"))}
        ${link("players.html", L("🧑‍🤝‍🧑", "Players"))}
        ${loggedIn && !Auth.isAdmin() ? link("friends.html", `${L("👥", "Friends")}<span class="nav-dot hidden" id="friend-dot"></span>`) : ""}
        ${loggedIn && !Auth.isAdmin() ? link("groups.html", L("🤝", "Groups")) : ""}
        ${loggedIn && !Auth.isAdmin() ? link("quests.html", `${L("🎯", "Quests")}<span class="nav-dot hidden" id="quest-dot"></span>`) : ""}
        <details class="nav-more"><summary>${L("⋯", "More")}</summary><div>
          ${loggedIn && !Auth.isAdmin() ? link("customise.html", L("🎨", "Customise")) : ""}
          ${link("wallet.html", L("👛", "Wallet &amp; loans"))}
          ${link("leaderboard.html", L("🏆", "Leaderboard"))}
          ${link("records.html", L("🏅", "Records"))}
          ${link("badges.html", L("🎖️", "Badges"))}
        </div></details>
      </nav>
      <div class="nav-user">
        ${loggedIn ? `
          <a class="bell" href="${ROOT}notifications.html" title="Notifications">&#128276;<span id="bell-count" class="bell-count hidden"></span></a>
          <a class="nav-link" href="${ROOT}profile.html">${Auth.getUsername()}</a>
          ${Auth.isAdmin() ? `<a class="nav-link admin-link" href="${ROOT}admin/dashboard.html">Control Room</a>` : ""}
          <button class="link-btn" onclick="Auth.clearSession(); window.location.href='${ROOT}index.html';">Log out</button>
        ` : `
          <a class="nav-link" href="${ROOT}login.html">Log in</a>
          <a class="nav-btn" href="${ROOT}register.html">Sign up</a>
        `}
      </div>
    </div>
    <div id="live-banner" class="live-banner hidden"></div>
    <div id="install-banner" class="install-banner"></div>`;
  if (loggedIn) { refreshBell(); refreshBalance(); startBalancePolling(); refreshQuestBadge(); refreshFriendDot(); showAnnouncementIfAny(); syncCosmetics(); }
  refreshLiveBanner();
  renderInstallBanner();
  renderTabbar();
  Tips.apply();
  applyGameName();
  const nm = document.querySelector("details.nav-more"); if (nm && window.matchMedia("(max-width: 900px)").matches) nm.open = true;
  Fold.apply();
}

// --- "Something is happening" banner (live events and open predictions) ------
// One tiny cached request per page, remembered for 45 seconds so browsing around costs nothing.
function timeLeft(iso) {
  if (!iso) return "";
  const s = Math.max(0, Math.floor((new Date(iso + (iso.endsWith("Z") ? "" : "Z")) - Date.now()) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m left` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s left`;
}
async function refreshLiveBanner() {
  const el = document.getElementById("live-banner");
  if (!el) return;
  let live = null;
  try {
    const cached = JSON.parse(sessionStorage.getItem("mwd_live") || "null");
    if (cached && Date.now() - cached.at < 45000) live = cached.data;
  } catch (e) {}
  if (!live) {
    try { live = await Api.get("/api/live"); sessionStorage.setItem("mwd_live", JSON.stringify({ at: Date.now(), data: live })); }
    catch (e) { return; }
  }
  const chips = [
    ...live.events.slice(0, 2).map(e => `<a href="${ROOT}events.html"><span class="live-dot"></span><strong>LIVE:</strong> ${esc(e.title)}${e.ends_at ? ` &middot; ${timeLeft(e.ends_at)}` : ""} <u>what's this?</u></a>`),
    ...live.predictions.slice(0, 1).map(p => `<a href="${ROOT}predictions.html">&#128302; <strong>Open prediction:</strong> ${esc(p.title)} <u>bet now</u></a>`),
  ];
  const sig = chips.join("|");
  if (!chips.length || sessionStorage.getItem("mwd_live_dismissed") === sig) { el.classList.add("hidden"); return; }
  el.innerHTML = chips.join("") + `<button class="link-btn" title="Hide" onclick="sessionStorage.setItem('mwd_live_dismissed', ${JSON.stringify(sig).replace(/"/g, "&quot;")}); this.parentElement.classList.add('hidden');">&times;</button>`;
  el.classList.remove("hidden");
}
// --- Wallet balance chip in the nav (links to the wallet page) ----------------
// The last known balance is remembered for the tab so the chip never flashes empty while it refreshes.
function cachedBalanceText() {
  try { const v = sessionStorage.getItem("mwd_balance"); return v === null ? "&hellip;" : money(v) + " MWD"; } catch (e) { return "&hellip;"; }
}
async function refreshBalance() {
  const el = document.getElementById("nav-balance-value");
  if (!el || !Auth.isLoggedIn()) return;
  try {
    const w = await Api.get("/api/wallet");
    try { sessionStorage.setItem("mwd_balance", String(w.balance)); } catch (e) {}
    el.textContent = money(w.balance) + " MWD";
    const gift = document.getElementById("nav-gift");
    if (gift) gift.classList.toggle("hidden", !(w.daily && w.daily.can_claim));
    if (w.username && w.username !== Auth.getUsername()) {   // an admin (or the player) renamed this account: keep the site in step
      try { localStorage.setItem(Auth.USERNAME_KEY, w.username); } catch (e) {}
      document.querySelectorAll("[data-my-username]").forEach(n => { n.textContent = w.username; });
    }
  } catch (e) { /* the chip is a nicety, never block a page on it */ }
}
// --- Announcement popup -------------------------------------------------------------------------------
// Written by an admin, shown once per player, closable at any time (the X, Escape, a click outside, or the button).
// Closing it is what tells the server it was read, and pays the admin's optional thank-you bonus.
function renderRich(text) {
  // Escape everything first, then allow only a tiny, safe set of formatting: ## heading, - bullets, **bold**, *italic*.
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
  const out = []; let list = false;
  for (const raw of String(text || "").split("\n")) {
    const line = raw.trim();
    if (/^[-•] /.test(line)) { if (!list) { out.push("<ul>"); list = true; } out.push("<li>" + inline(line.slice(2)) + "</li>"); continue; }
    if (list) { out.push("</ul>"); list = false; }
    if (!line) continue;
    out.push(line.startsWith("## ") ? "<h3>" + inline(line.slice(3)) + "</h3>" : "<p>" + inline(line) + "</p>");
  }
  if (list) out.push("</ul>");
  return out.join("");
}
function announcementCardHtml(a) {
  return `<div class="ann-icon">${esc(a.icon || "📣")}</div>
    <h2 class="ann-title" id="ann-title">${esc(a.title)}</h2>
    ${a.subtitle ? `<p class="ann-sub">${esc(a.subtitle)}</p>` : ""}
    <div class="ann-body">${renderRich(a.body)}</div>
    ${a.bonus > 0 ? `<div class="ann-bonus">🎁 A thank-you of <strong>${money(a.bonus)} MWD</strong> is added to your wallet when you close this</div>` : ""}`;
}
function openAnnouncementModal(a, opts) {
  opts = opts || {};
  if (document.getElementById("ann-backdrop")) return;
  const wrap = document.createElement("div");
  wrap.id = "ann-backdrop"; wrap.className = "ann-backdrop";
  wrap.innerHTML = `<div class="ann-card ann-${esc(a.accent || "emerald")}" role="dialog" aria-modal="true" aria-labelledby="ann-title">
      <button type="button" class="ann-x" id="ann-x" aria-label="Close">&#10005;</button>
      ${announcementCardHtml(a)}
      <div class="ann-actions">
        ${a.link ? `<button type="button" class="btn secondary" id="ann-link">${esc(a.link_text || "Take a look")}</button>` : ""}
        <button type="button" class="btn" id="ann-ok">${esc(a.button_text || "Got it")}</button>
      </div></div>`;
  document.body.appendChild(wrap);
  document.body.classList.add("ann-open");
  let closing = false;
  const finish = async (goTo) => {
    if (closing) return; closing = true;
    document.removeEventListener("keydown", onKey);
    wrap.remove(); document.body.classList.remove("ann-open");
    let paid = 0, recorded = false;
    if (!opts.preview && a.id) {
      try {
        const r = a.kind === "message" ? await Api.post(`/api/messages/${a.id}/read`) : await Api.post(`/api/announcements/${a.id}/ack`);
        paid = r.bonus_paid || 0; recorded = true;
      } catch (e) { /* it will simply show again next time */ }
    }
    if (paid > 0) { showToast(`🎁 +${money(paid)} MWD added to your wallet`); if (typeof scheduleBalanceRefresh === "function") scheduleBalanceRefresh(); }
    if (opts.onClose) opts.onClose();
    if (goTo && !opts.preview) { window.location = goTo; return; }
    if (recorded && !opts.preview) setTimeout(showAnnouncementIfAny, 450);   // another message may be waiting: show the next one
  };
  const onKey = ev => { if (ev.key === "Escape") finish(); };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", ev => { if (ev.target === wrap) finish(); });
  wrap.querySelector("#ann-x").addEventListener("click", () => finish());
  wrap.querySelector("#ann-ok").addEventListener("click", () => finish());
  const lk = wrap.querySelector("#ann-link"); if (lk) lk.addEventListener("click", () => finish(ROOT + a.link));
  wrap.querySelector("#ann-ok").focus();
}
function showToast(msg) {
  const t = document.createElement("div"); t.className = "toast-note"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add("toast-out"), 3500); setTimeout(() => t.remove(), 4200);
}
async function showAnnouncementIfAny() {
  if (!Auth.isLoggedIn() || Auth.isAdmin()) return;
  if (/\/(admin\/|login|register)/.test(location.pathname)) return;
  try {
    const r = await Api.get("/api/announcements/current");
    if (r.announcement) openAnnouncementModal(r.announcement);
  } catch (e) { /* the site works fine without it */ }
}

// A small number on the Friends link when someone has sent you a friend request.
async function refreshFriendDot() {
  const dot = document.getElementById("friend-dot");
  if (!dot || !Auth.isLoggedIn() || Auth.isAdmin()) return;
  try {
    const r = await Api.get("/api/friends/summary");
    dot.textContent = r.incoming || "";
    dot.classList.toggle("hidden", !r.incoming);
  } catch (e) { /* never block a page on this */ }
}

// A small dot on the Quests link when there is something to collect.
async function refreshQuestBadge() {
  const dot = document.getElementById("quest-dot");
  if (!dot || !Auth.isLoggedIn() || Auth.isAdmin()) return;
  try {
    const q = await Api.get("/api/quests");
    const ready = q.enabled ? q.quests.filter(x => x.done && !x.claimed).length : 0;
    dot.textContent = ready || "";
    dot.classList.toggle("hidden", !ready);
  } catch (e) { /* never block a page on this */ }
}
let _balanceTimer = null;
function scheduleBalanceRefresh() {
  clearTimeout(_balanceTimer);
  _balanceTimer = setTimeout(refreshBalance, 600);
}
function startBalancePolling() {
  if (window._balancePoll) return;
  window._balancePoll = setInterval(() => { if (!document.hidden) refreshBalance(); }, 60000);
}

async function refreshBell() {
  try {
    const list = await Api.get("/api/notifications?limit=50");
    const unread = list.filter((n) => !n.is_read).length;
    const badge = document.getElementById("bell-count");
    if (badge && unread > 0) { badge.textContent = unread > 9 ? "9+" : unread; badge.classList.remove("hidden"); }
  } catch (e) { /* the bell is a nicety, never block a page on it */ }
}

// Explorer badge: remember which pages this browser has opened, report once when it has seen them all.
const EXPLORE_PAGES = ["index.html", "markets.html", "market.html", "arcade.html", "bank.html", "events.html",
                       "news.html", "leaderboard.html", "records.html", "profile.html", "badges.html", "about.html"];
function trackExplorer() {
  if (!Auth.isLoggedIn() || window.location.pathname.includes("/admin/")) return;
  const page = window.location.pathname.split("/").pop() || "index.html";
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("mwd_seen_pages") || "[]"); } catch (e) { seen = []; }
  if (!seen.includes(page)) { seen.push(page); localStorage.setItem("mwd_seen_pages", JSON.stringify(seen)); }
  if (EXPLORE_PAGES.every((p) => seen.includes(p)) && !localStorage.getItem("mwd_explorer_sent")) {
    Api.post("/api/badges/milestone/visited_everything").then(() => localStorage.setItem("mwd_explorer_sent", "1")).catch(() => {});
  }
}

function reportMilestone(kind) {
  if (Auth.isLoggedIn()) Api.post("/api/badges/milestone/" + kind).catch(() => {});
}

document.addEventListener("DOMContentLoaded", () => { renderNav(); trackExplorer(); });


// =====================================================================================================================
// Update 6 shared helpers
// =====================================================================================================================

// --- Personal cosmetics: the shop stylesheet, and a once-an-hour sync of the two choices that change the whole site ---------
(function loadCosmeticsCss() {
  if (document.getElementById("cx-css")) return;
  for (const [id, file] of [["cx-css", "cosmetics.css"], ["cx-css-more", "cosmetics-more.css"]]) {
    const l = document.createElement("link"); l.id = id; l.rel = "stylesheet"; l.href = ROOT + "css/" + file;
    document.head.appendChild(l);
  }
})();
async function syncCosmetics(force) {
  try {
    const last = Number(localStorage.getItem("mwd_cx_at") || 0);
    if (!force && Date.now() - last < 3600 * 1000) return;
    const c = await Api.get("/api/cosmetics/mine");
    localStorage.setItem("mwd_cx", JSON.stringify({ theme: c.theme, site_bg: c.site_bg, app_icon: c.app_icon, tabs: c.tabs, hidden: c.hidden })); localStorage.setItem("mwd_cx_at", String(Date.now()));
    Prefs.apply(); setPwaLinks(); renderTabbar();
  } catch (e) { /* purely cosmetic */ }
}
/* CX-DATA-START (generated by tools/gen_assets.py) */
const AVATAR_EMOJI = {"preset-1": "🐱", "preset-2": "🐶", "preset-3": "🦊", "preset-4": "🐼", "preset-5": "🐸", "preset-6": "🐵", "preset-7": "🦁", "preset-8": "🐯", "preset-9": "🐨", "preset-10": "🐰", "preset-11": "🐙", "preset-12": "🦄", "fox": "🦊", "frog": "🐸", "penguin": "🐧", "owl": "🦉", "cactus": "🌵", "ghost": "👻", "robot": "🤖", "alien": "👽", "bull": "🐂", "bear": "🐻", "shark": "🦈", "wizard": "🧙", "ninja": "🥷", "rocket": "🚀", "dragon": "🐉", "crown": "👑", "phoenix": "🔥", "wolf": "🐺", "eagle": "🦅", "octopus": "🐙", "butterfly": "🦋", "turtle": "🐢", "hedgehog": "🦔", "otter": "🦦", "flamingo": "🦩", "parrot": "🦜", "bee": "🐝", "ladybug": "🐞", "trex": "🦖", "tophat": "🎩", "shades": "🕶️", "gem": "💎", "coin": "🪙", "trophy": "🏆", "dice": "🎲", "joker": "🃏", "guitar": "🎸", "headphones": "🎧", "ufo": "🛸", "comet": "☄️", "volcano": "🌋", "wave": "🌊", "snowflake": "❄️", "pizza": "🍕", "donut": "🍩", "clover": "🍀", "charm": "🧿", "planet": "🪐", "genie": "🧞", "vampire": "🧛", "mermaid": "🧜", "unicorn": "🦄", "skull": "💀", "castle": "🏰", "gamepad": "🎮", "moon": "🌙", "sun": "☀️", "lightning": "⚡", "rainbow": "🌈", "diamond-ring": "💍", "galaxy": "🌌", "kraken": "🦑"};
const AVATAR_RARITY = {"fox": "common", "frog": "common", "penguin": "common", "owl": "common", "cactus": "common", "ghost": "common", "robot": "rare", "alien": "rare", "bull": "rare", "bear": "rare", "shark": "rare", "wizard": "epic", "ninja": "epic", "rocket": "epic", "dragon": "epic", "crown": "legendary", "phoenix": "legendary", "wolf": "common", "eagle": "common", "octopus": "common", "butterfly": "common", "turtle": "common", "hedgehog": "common", "otter": "common", "flamingo": "common", "parrot": "common", "bee": "common", "ladybug": "common", "trex": "rare", "tophat": "rare", "shades": "rare", "gem": "rare", "coin": "rare", "trophy": "epic", "dice": "common", "joker": "rare", "guitar": "rare", "headphones": "common", "ufo": "epic", "comet": "rare", "volcano": "epic", "wave": "common", "snowflake": "common", "pizza": "common", "donut": "common", "clover": "rare", "charm": "rare", "planet": "epic", "genie": "epic", "vampire": "epic", "mermaid": "epic", "unicorn": "epic", "skull": "rare", "castle": "epic", "gamepad": "common", "moon": "common", "sun": "common", "lightning": "rare", "rainbow": "rare", "diamond-ring": "legendary", "galaxy": "legendary", "kraken": "legendary"};
const THEME_COLORS = {"rose-quartz": ["#fb7185", "#f9a8d4"], "ocean-depth": ["#0ea5e9", "#2563eb"], "sunset-glow": ["#f97316", "#ec4899"], "forest-moss": ["#65a30d", "#0d9488"], "candy": ["#f472b6", "#67e8f9"], "volcano": ["#ef4444", "#f59e0b"], "electric": ["#facc15", "#38bdf8"], "bubblegum": ["#e879f9", "#7dd3fc"], "steel": ["#94a3b8", "#64748b"], "copper": ["#d97706", "#b45309"], "lagoon": ["#2dd4bf", "#38bdf8"], "orchid": ["#c084fc", "#f0abfc"], "citrus": ["#a3e635", "#facc15"], "navy": ["#60a5fa", "#818cf8"], "mocha": ["#d6a96a", "#a8764a"], "frost": ["#e0f2fe", "#7dd3fc"], "toxic": ["#84cc16", "#22d3ee"], "royal": ["#a78bfa", "#fbbf24"], "mono": ["#cbd5e1", "#94a3b8"], "ruby": ["#fb7185", "#f472b6"], "amethyst": ["#c084fc", "#818cf8"], "arctic": ["#7dd3fc", "#a5f3fc"], "mint": ["#6ee7b7", "#5eead4"], "gold-rush": ["#fbbf24", "#fde68a"], "synthwave": ["#f472b6", "#22d3ee"]};
/* CX-DATA-END */
function cxAvatar(key, name, size) {
  const e = AVATAR_EMOJI[key]; const r = AVATAR_RARITY[key];
  return `<span class="cx-av ${r ? "r-" + r : ""}" style="--s:${size || 56}px" aria-hidden="true">${e ? e : esc(String(name || "?").trim().charAt(0).toUpperCase())}</span>`;
}
function cxName(name, fx) { return `<span class="${fx && fx !== "default" ? "cx-name-" + esc(fx) : ""}">${esc(name)}</span>`; }
function cxCard(border, bg) { return `cx-frame ${border && border !== "default" ? "cx-border-" + esc(border) : ""} ${bg && bg !== "default" ? "cx-bg-" + esc(bg) : ""}`; }

// --- Home-screen install (a PWA). Android gets the real install button; iPhone has no install prompt, so it gets a three-line hint. ----
const Install = {
  deferred: null,
  isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); },
  isMobile() { return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); },
  installed() { return Prefs.isStandalone(); },
  hintHtml() { return `<div class="ios-steps"><div>1. Tap the <strong>Share</strong> button in Safari (the square with an arrow).</div><div>2. Scroll down and tap <strong>Add to Home Screen</strong>.</div><div>3. Tap <strong>Add</strong>. Minewdjhu is now on your home screen.</div></div>`; },
  async prompt() {
    if (this.deferred) { this.deferred.prompt(); try { await this.deferred.userChoice; } catch (e) {} this.deferred = null; renderInstallBanner(); return "prompted"; }
    return this.isIOS() ? "ios" : "manual";
  },
};
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); Install.deferred = e; renderInstallBanner(); const b = document.getElementById("install-btn-account"); if (b) b.classList.remove("hidden"); });
window.addEventListener("appinstalled", () => { Install.deferred = null; renderInstallBanner(); });
(function pwaSetup() {
  const add = (tag, attrs) => { const el = document.createElement(tag); for (const k in attrs) el.setAttribute(k, attrs[k]); document.head.appendChild(el); };
  add("link", { rel: "manifest", href: ROOT + "manifest.webmanifest", id: "pwa-manifest" });
  add("link", { rel: "apple-touch-icon", href: ROOT + "icons/apple-touch-icon.png", id: "pwa-touch" });
  setPwaLinks();
  add("meta", { name: "theme-color", content: "#0a0f1f" });
  add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  add("meta", { name: "apple-mobile-web-app-title", content: "Minewdjhu Stocks" });
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register(ROOT + "sw.js").catch(() => {});
})();
// The home-screen icon is picked when the app is installed, so the page points at the manifest of the icon the player chose in the Shop.
function setPwaLinks() {
  let icon = "default"; try { icon = JSON.parse(localStorage.getItem("mwd_cx") || "{}").app_icon || "default"; } catch (e) {}
  const m = document.getElementById("pwa-manifest"), t = document.getElementById("pwa-touch");
  if (m) m.href = ROOT + (icon === "default" ? "manifest.webmanifest" : `manifest-${icon}.webmanifest`);
  if (t) t.href = ROOT + (icon === "default" ? "icons/apple-touch-icon.png" : `icons/app-${icon}-180.png`);
}
function applyGameName() {
  const name = Prefs.get().title === "stocks" ? "Minewdjhu Stocks" : "Minewdjhu";
  document.title = document.title.replace(/Minewdjhu( Stocks)?/g, name);
  document.querySelectorAll("[data-gamename]").forEach(el => { el.textContent = name; });
}
function renderInstallBanner() {
  const el = document.getElementById("install-banner");
  if (!el) return;
  let dismissed = false, mini = false; try { dismissed = localStorage.getItem("mwd_install_dismissed") === "1"; mini = localStorage.getItem("mwd_install_min") === "1"; } catch (e) {}
  if (dismissed || Install.installed() || !Install.isMobile() || (!Install.deferred && !Install.isIOS())) { el.classList.remove("show"); el.innerHTML = ""; return; }
  const setMin = v => { try { localStorage.setItem("mwd_install_min", v ? "1" : "0"); } catch (e) {} renderInstallBanner(); };
  if (mini) {
    el.innerHTML = `<button class="link-btn" id="ib-open">📲 Get the app ▾</button><button class="link-btn" id="ib-x" title="Not now">&times;</button>`;
  } else {
    el.innerHTML = Install.deferred
      ? `<span>📲 Put Minewdjhu Stocks on your home screen. No app store needed.</span><button class="btn small" id="ib-install">Install</button><button class="link-btn" id="ib-min" title="Make this smaller">▴ Minimise</button><button class="link-btn" id="ib-x" title="Not now">&times;</button>`
      : `<span>📲 Add Minewdjhu Stocks to your home screen:</span>${Install.hintHtml()}<button class="link-btn" id="ib-min" title="Make this smaller">▴ Minimise</button><button class="link-btn" id="ib-x" title="Not now">&times;</button>`;
  }
  el.classList.add("show");
  const x = document.getElementById("ib-x"); if (x) x.onclick = () => { try { localStorage.setItem("mwd_install_dismissed", "1"); } catch (e) {} el.classList.remove("show"); };
  const b = document.getElementById("ib-install"); if (b) b.onclick = () => Install.prompt();
  const mn = document.getElementById("ib-min"); if (mn) mn.onclick = () => setMin(true);
  const op = document.getElementById("ib-open"); if (op) op.onclick = () => setMin(false);
}

// --- Bottom tab bar (phones). Switched on automatically from the home screen, or by the player in Account. ----------------
const TAB_DEFS = { home: ["index.html", "🏠", "Home"], markets: ["markets.html", "📈", "Markets"], casino: ["casino.html", "🎰", "Casino"], friends: ["friends.html", "👥", "Friends"],
  me: ["profile.html", "🙂", "Me"], bank: ["bank.html", "🏦", "Bank"], arcade: ["arcade.html", "🕹️", "Arcade"], predictions: ["predictions.html", "🔮", "Predict"], shop: ["shop.html", "🛍️", "Shop"],
  customise: ["customise.html", "🎨", "Customise"], events: ["events.html", "🎉", "Events"], news: ["news.html", "📰", "News"], players: ["players.html", "🧑‍🤝‍🧑", "Players"],
  groups: ["groups.html", "🤝", "Groups"], quests: ["quests.html", "🎯", "Quests"], leaderboard: ["leaderboard.html", "🏆", "Ranks"], wallet: ["wallet.html", "👛", "Wallet"],
  notifications: ["notifications.html", "🔔", "Alerts"], badges: ["badges.html", "🎖️", "Badges"], records: ["records.html", "🏅", "Records"] };
const DEFAULT_TABS = ["home", "markets", "casino", "friends", "me"];
function myTabs() {
  let t = null; try { t = JSON.parse(localStorage.getItem("mwd_cx") || "{}").tabs; } catch (e) {}
  return Array.isArray(t) && t.length === 5 && t.every(k => TAB_DEFS[k]) ? t : DEFAULT_TABS;
}
// --- Bottom tab bar (phones). Five shortcuts the player picks in Account; switched on automatically from the home screen, or by the player. ---
function renderTabbar() {
  const old = document.getElementById("tabbar"); if (old) old.remove();
  if (!Auth.isLoggedIn()) return;
  const here = window.location.pathname.split("/").pop() || "index.html";
  const tabs = myTabs().map(k => k === "friends" && Auth.isAdmin() ? ["admin/dashboard.html", "🛠️", "Control"] : TAB_DEFS[k]);
  const bar = document.createElement("nav"); bar.id = "tabbar"; bar.setAttribute("aria-label", "Main");
  bar.innerHTML = tabs.map(([href, ico, label]) => `<a href="${ROOT}${href}" class="${here === href ? "current" : ""}"><span class="ico">${ico}</span><span>${label}</span></a>`).join("");
  document.body.appendChild(bar);
}


// =====================================================================================================================
// Tips: the intro paragraphs under page titles. New players read them; once dismissed they fold into a small (i) that brings them back.
// Account > "Page descriptions": show until dismissed (default), always show, or keep them hidden behind the (i).
// =====================================================================================================================
const Tips = {
  KEY: "mwd_tips_done",
  done() { try { return JSON.parse(localStorage.getItem(this.KEY) || "[]"); } catch (e) { return []; } },
  mark(id) { const d = this.done(); if (!d.includes(id)) { d.push(id); try { localStorage.setItem(this.KEY, JSON.stringify(d.slice(-200))); } catch (e) {} } },
  reset() { try { localStorage.removeItem(this.KEY); } catch (e) {} },
  apply() {
    const mode = Prefs.get().tips, page = (window.location.pathname.split("/").pop() || "index").replace(".html", "");
    const els = [...document.querySelectorAll("main .lede, .tip")].filter(e => !e.dataset.tipReady);
    els.forEach((el, i) => {
      el.dataset.tipReady = "1";
      const id = el.dataset.tipId || `${page}:${i}`;
      if (mode === "always") return;
      const collapsed = mode === "hidden" || this.done().includes(id);
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "tip-btn"; btn.title = "About this page"; btn.setAttribute("aria-label", "Show the description"); btn.textContent = "ⓘ";
      el.parentNode.insertBefore(btn, el);
      const close = document.createElement("button"); close.type = "button"; close.className = "tip-x"; close.textContent = "Got it";
      const fold = (v) => { el.classList.toggle("tip-collapsed", v); btn.classList.toggle("tip-shown", !v && (mode === "hidden" || this.done().includes(id))); };
      close.onclick = () => { this.mark(id); fold(true); btn.classList.remove("tip-shown"); };
      btn.onclick = () => { const open = el.classList.contains("tip-collapsed"); el.classList.toggle("tip-collapsed", !open); btn.classList.toggle("tip-shown", open); };
      el.appendChild(close);
      if (collapsed) el.classList.add("tip-collapsed"); else btn.classList.add("tip-shown");
    });
  },
};
document.addEventListener("DOMContentLoaded", () => { setTimeout(() => { Tips.apply(); applyGameName(); }, 0); });


// =====================================================================================================================
// Fold: collapse and expand sections that clutter smaller screens. h2.foldable folds everything under it; Fold.card(el) folds a card
// down to its first row. The state is remembered per page on this device.
// =====================================================================================================================
const Fold = {
  KEY: "mwd_folds",
  state() { try { return JSON.parse(localStorage.getItem(this.KEY) || "{}"); } catch (e) { return {}; } },
  save(id, folded) { const s = this.state(); if (folded) s[id] = 1; else delete s[id]; try { localStorage.setItem(this.KEY, JSON.stringify(s)); } catch (e) {} },
  page() { return (window.location.pathname.split("/").pop() || "index").replace(".html", ""); },
  apply() {
    document.querySelectorAll("main h2.foldable").forEach(h => {
      if (h.dataset.foldReady) return; h.dataset.foldReady = "1";
      const id = `${this.page()}:${h.textContent.trim().slice(0, 28)}`, body = [];
      for (let n = h.nextElementSibling; n && !/^H[12]$/.test(n.tagName); n = n.nextElementSibling) body.push(n);
      const chev = document.createElement("button"); chev.type = "button"; chev.className = "fold-chev"; chev.setAttribute("aria-label", "Collapse or expand this section");
      const set = c => { body.forEach(n => n.classList.toggle("fold-hidden", c)); chev.textContent = c ? "▸" : "▾"; h.classList.toggle("is-folded", c); };
      const toggle = () => { const c = !h.classList.contains("is-folded"); set(c); this.save(id, c); };
      chev.onclick = e => { e.stopPropagation(); toggle(); };
      h.addEventListener("click", e => { if (!e.target.closest("a, button")) toggle(); });
      h.insertBefore(chev, h.firstChild); set(!!this.state()[id]);
    });
  },
  card(el, id) {
    if (!el || el.dataset.foldReady || el.classList.contains("hidden")) return; el.dataset.foldReady = "1"; el.classList.add("foldable-card");
    const key = `${this.page()}:card:${id || el.id}`, kids = [...el.children];
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "fold-chev fold-corner"; btn.setAttribute("aria-label", "Collapse or expand");
    const set = c => { kids.slice(1).forEach(k => k.classList.toggle("fold-hidden", c)); btn.textContent = c ? "▸" : "▾"; el.classList.toggle("is-folded", c); };
    btn.onclick = () => { const c = !el.classList.contains("is-folded"); set(c); this.save(key, c); };
    el.appendChild(btn); set(!!this.state()[key]);
  },
};


// Switch labels that say "On" / "Yes" (the admin pages) follow the switch: "Off" / "No" when it is off.
const SW_WORDS = { On: ["On", "Off"], Off: ["On", "Off"], Yes: ["Yes", "No"], No: ["Yes", "No"], Enabled: ["Enabled", "Disabled"], Disabled: ["Enabled", "Disabled"] };
function syncSwitchLabels() {
  document.querySelectorAll("label input[type=checkbox]").forEach(inp => {
    const label = inp.closest("label"); if (!label) return;
    for (const n of label.childNodes) {
      if (n.nodeType !== 3) continue;
      const w = n.textContent.trim(), pair = SW_WORDS[w]; if (!pair) continue;
      const want = inp.checked ? pair[0] : pair[1];
      if (w !== want) n.textContent = " " + want;
    }
  });
}
document.addEventListener("change", e => { if (e.target && e.target.type === "checkbox") syncSwitchLabels(); });
document.addEventListener("DOMContentLoaded", () => {
  syncSwitchLabels();
  let t = null; new MutationObserver(() => { clearTimeout(t); t = setTimeout(syncSwitchLabels, 80); }).observe(document.body, { childList: true, subtree: true });
});
