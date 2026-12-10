/* Dashboard Moratano - vanilla JS, tanpa build step. */
"use strict";

// ------------------------------------------------------------------ util
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupiah = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const rupiahShort = (n) => {
  n = Number(n) || 0;
  if (n >= 1e9) return "Rp " + (n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " M";
  if (n >= 1e6) return "Rp " + (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
  return rupiah(n);
};
const fmtNum = (n) => (Number(n) || 0).toLocaleString("id-ID");
const pct = (x) => ((Number(x) || 0) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "%";
const TZ = "Asia/Jakarta";
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleTimeString("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "");
const fmtDate = (ms) =>
  ms ? new Date(ms).toLocaleDateString("id-ID", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }) : "-";
const fmtDateTime = (ms) => (ms ? `${fmtDate(ms)} ${fmtTime(ms)}` : "-");
const dayKey = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
function ago(ms) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "baru saja";
  if (s < 3600) return Math.floor(s / 60) + " mnt";
  if (s < 86400) return Math.floor(s / 3600) + " jam";
  if (s < 86400 * 7) return Math.floor(s / 86400) + " hr";
  return fmtDate(ms);
}
const initials = (name) =>
  String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const displayName = (c) => c.nama || c.push_name || "+" + (c.phone_display || c.phone || String(c.wa_id).replace(/@.*/, ""));

function toast(msg, isError) {
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " err" : "");
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), isError ? 6000 : 3000);
}

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "X-Dashboard": "1" }, credentials: "same-origin" };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (res.status === 401 && path !== "/api/login") {
    state.user = null;
    renderLogin();
    throw new Error("Sesi berakhir, silakan login lagi");
  }
  if (!res.ok) throw new Error((data && data.error) || `Gagal (${res.status})`);
  return data;
}

async function run(btn, fn) {
  const label = btn ? btn.innerHTML : "";
  if (btn) { btn.disabled = true; btn.innerHTML = "Memproses..."; }
  try { return await fn(); }
  catch (e) { toast(e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
}

const STAGES = {
  baru: "Baru", invoice: "Invoice", menunggu_verifikasi: "Menunggu verifikasi", dibayar: "DP dibayar", lunas: "Lunas", batal: "Batal",
};
const ORDER_STATUS = {
  draft: "Draft", invoiced: "Invoice terkirim", menunggu_verifikasi: "Menunggu verifikasi", dp_lunas: "DP lunas",
  lunas: "Lunas", selesai: "Selesai", batal: "Batal",
};
const LABEL = { hot: "Hot", warm: "Warm", cold: "Cold", closed: "Closed" };
const statusTag = (s) => {
  const cls = { dp_lunas: "good", lunas: "good", selesai: "good", menunggu_verifikasi: "warm", batal: "off", invoiced: "cold" }[s] || "";
  return `<span class="tag ${cls}">${esc(ORDER_STATUS[s] || s)}</span>`;
};

// ------------------------------------------------------------------ icons
const ICON = {
  overview: '<path d="M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z"/>',
  inbox: '<path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-2 12H6v-2h12zm0-3H6V9h12zm0-3H6V6h12z"/>',
  leads: '<path d="M16 11c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 3-1.34 3-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13zm8 0c-.29 0-.62.02-.97.05C16.19 13.89 17 15.02 17 16.5V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>',
  orders: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm2 16H8v-2h8zm0-4H8v-2h8zm-3-5V3.5L18.5 9z"/>',
  products: '<path d="M21 16.5c0 .38-.21.71-.53.88l-7.9 4.44c-.16.12-.36.18-.57.18s-.41-.06-.57-.18l-7.9-4.44A1 1 0 0 1 3 16.5v-9c0-.38.21-.71.53-.88l7.9-4.44c.16-.12.36-.18.57-.18s.41.06.57.18l7.9 4.44c.32.17.53.5.53.88zM12 4.15 6.04 7.5 12 10.85l5.96-3.35z"/>',
  ai: '<path d="M21 10.5h-1V8c0-1.1-.9-2-2-2h-3V4.5a2.5 2.5 0 0 0-5 0V6H7c-1.1 0-2 .9-2 2v2.5H4a2 2 0 0 0 0 4h1V18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2v-3.5h1a2 2 0 0 0 0-4zM9 13.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM16 17H8v-1.5h8z"/>',
  stats: '<path d="M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z"/>',
  settings: '<path d="M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54A.48.48 0 0 0 14 2.4h-3.84a.48.48 0 0 0-.48.41l-.36 2.54a7.4 7.4 0 0 0-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.8 8.87a.48.48 0 0 0 .12.61l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54c.05.24.26.41.48.41H14c.24 0 .44-.17.48-.41l.36-2.54a7.4 7.4 0 0 0 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61zM12.08 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z"/>',
  menu: '<path d="M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICON[name]}</svg>`;

const VIEWS = [
  { id: "overview", label: "Ringkasan" },
  { id: "inbox", label: "Inbox" },
  { id: "leads", label: "Analisa Lead" },
  { id: "orders", label: "Order & Pembayaran" },
  { id: "products", label: "Produk & Stok" },
  { id: "ai", label: "Pengetahuan AI" },
  { id: "stats", label: "Statistik" },
  { id: "settings", label: "Pengaturan" },
];

// ------------------------------------------------------------------ state
const state = {
  user: null,
  view: "overview",
  status: null,
  leads: [],
  activeChat: null,
  chat: null,
  typing: {},
  stream: null,
  filter: { inbox: "all", inboxQ: "", leadLabel: "all", leadQ: "", orderStatus: "all" },
};
let refreshTimer = null;

// ------------------------------------------------------------------ login
function renderLogin(message) {
  if (state.stream) { state.stream.close(); state.stream = null; }
  $("#app").innerHTML = `
  <div class="login-wrap">
    <form class="login-card" id="loginForm" autocomplete="on">
      <div class="login-logo"><img src="logo.png" alt="Logo Moratano" /></div>
      <h1>Moratano Dashboard</h1>
      <p class="sub">Kelola bot WhatsApp & penjualan</p>
      <label class="field"><span>Username</span><input type="text" name="username" autocomplete="username" required autofocus /></label>
      <label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required /></label>
      <div class="hint" id="loginErr" style="color:var(--bad);min-height:18px">${esc(message || "")}</div>
      <button class="btn primary block" type="submit" style="margin-top:6px">Masuk</button>
      <div class="foot">&copy; ${new Date().getFullYear()} PT Moratano Agro Nusantara &amp; PT Ekosistem Pelosok Hub (VIBOXS)</div>
    </form>
  </div>`;
  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const res = await api("/api/login", { method: "POST", body: { username: form.get("username"), password: form.get("password") } });
      state.user = res.user;
      boot();
    } catch (err) {
      $("#loginErr").textContent = err.message;
    } finally { btn.disabled = false; }
  });
}

// ------------------------------------------------------------------ shell
function renderShell() {
  $("#app").innerHTML = `
  <div class="shell" id="shell">
    <aside class="side">
      <div class="brand"><img src="logo.png" alt="Logo Moratano" /><div><b>MORATANO</b><small>Dashboard Bot WhatsApp</small></div></div>
      <nav class="nav">${VIEWS.map((v) => `<a href="#${v.id}" data-view="${v.id}">${icon(v.id)}<span>${v.label}</span><span class="badge hidden" id="badge-${v.id}"></span></a>`).join("")}</nav>
      <div class="side-foot"><div class="muted small" style="margin-bottom:8px;color:#8fb39b">Masuk sebagai <b style="color:#fff">${esc(state.user)}</b></div><button class="btn sm" id="logoutBtn">Keluar</button></div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn sm ghost menu-btn" id="menuBtn" aria-label="Menu">${icon("menu").replace("<svg", '<svg width="20" height="20"')}</button>
        <h2 id="viewTitle"></h2>
        <span class="pill hide-sm" id="waPill"><span class="dot"></span><span>WhatsApp</span></span>
        <label class="switch" title="Saklar utama: matikan untuk menghentikan semua balasan otomatis">
          <input type="checkbox" id="botSwitch" /><span class="track"></span><span class="small hide-sm" style="font-weight:600">Bot aktif</span>
        </label>
      </header>
      <main class="content" id="content"></main>
      <footer class="footer">&copy; ${new Date().getFullYear()} Hak cipta PT Moratano Agro Nusantara &amp; PT Ekosistem Pelosok Hub (VIBOXS). Seluruh hak dilindungi.</footer>
    </div>
  </div>`;
  $("#logoutBtn").onclick = async () => { await api("/api/logout", { method: "POST" }).catch(() => {}); state.user = null; renderLogin(); };
  $("#menuBtn").onclick = () => $("#shell").classList.toggle("nav-open");
  $$(".nav a").forEach((a) => a.addEventListener("click", () => $("#shell").classList.remove("nav-open")));
  $("#botSwitch").addEventListener("change", async (e) => {
    const on = e.target.checked;
    if (!on && !confirm("Matikan SEMUA balasan otomatis bot? Chat masuk tetap tercatat di inbox.")) { e.target.checked = true; return; }
    try {
      await api("/api/settings/bot", { method: "PUT", body: { globalEnabled: on } });
      toast(on ? "Bot diaktifkan" : "Bot dimatikan - semua chat ditangani manual");
      loadStatus();
    } catch (err) { e.target.checked = !on; toast(err.message, true); }
  });
}

function renderStatusPill() {
  const s = state.status;
  if (!s) return;
  const pill = $("#waPill");
  if (pill) {
    const map = {
      siap: ["ok", "WhatsApp tersambung"], menunggu_scan: ["warn", "Perlu scan QR"], memuat: ["warn", "Memuat WhatsApp"],
      terautentikasi: ["warn", "Menyambungkan"], memulai: ["warn", "Memulai"], terputus: ["bad", "WhatsApp terputus"], gagal_autentikasi: ["bad", "Login WA gagal"],
    };
    const [cls, text] = map[s.wa.state] || ["warn", s.wa.state];
    pill.className = "pill hide-sm " + cls;
    pill.innerHTML = `<span class="dot"></span><span>${esc(text)}</span>`;
    pill.style.cursor = s.wa.state === "siap" ? "default" : "pointer";
    pill.onclick = s.wa.state === "siap" ? null : () => (location.hash = "#settings");
  }
  const sw = $("#botSwitch");
  if (sw) sw.checked = !!s.botEnabled;
}

async function loadStatus() {
  try { state.status = await api("/api/status"); renderStatusPill(); } catch { /* diam */ }
}

function updateBadges() {
  const unread = state.leads.reduce((sum, l) => sum + (l.unread || 0), 0);
  const waiting = state.leads.filter((l) => l.order && l.order.status === "menunggu_verifikasi").length;
  const set = (id, n) => { const el = $("#badge-" + id); if (!el) return; el.textContent = n; el.classList.toggle("hidden", !n); };
  set("inbox", unread);
  set("orders", waiting);
  document.title = (unread ? `(${unread}) ` : "") + "Moratano Dashboard";
}

async function loadLeads() {
  state.leads = await api("/api/leads");
  updateBadges();
  return state.leads;
}

// ------------------------------------------------------------------ router
function route() {
  const id = (location.hash || "#overview").slice(1).split("/")[0];
  const view = VIEWS.find((v) => v.id === id) ? id : "overview";
  state.view = view;
  $$(".nav a").forEach((a) => a.classList.toggle("active", a.dataset.view === view));
  $("#viewTitle").textContent = VIEWS.find((v) => v.id === view).label;
  const content = $("#content");
  content.innerHTML = `<div class="muted">Memuat...</div>`;
  const fn = { overview: viewOverview, inbox: viewInbox, leads: viewLeads, orders: viewOrders, products: viewProducts, ai: viewAI, stats: viewStats, settings: viewSettings }[view];
  Promise.resolve(fn(content)).catch((e) => { content.innerHTML = `<div class="card">Gagal memuat: ${esc(e.message)}</div>`; });
}

// ------------------------------------------------------------------ realtime
function connectStream() {
  if (state.stream) state.stream.close();
  const es = new EventSource("/api/stream");
  state.stream = es;
  es.onmessage = (e) => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    handleEvent(ev);
  };
  es.onerror = () => {
    // EventSource menyambung ulang sendiri; cek sesi kalau putus terus.
    setTimeout(() => { if (es.readyState === 2) api("/api/me").then(connectStream).catch(() => {}); }, 5000);
  };
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    await loadLeads().catch(() => {});
    if (state.view === "inbox") renderConvList();
    if (state.view === "overview" && !document.hidden) viewOverview($("#content"), true);
  }, 600);
}

function handleEvent(ev) {
  if (ev.type === "wa") { loadStatus(); if (state.view === "settings") renderWaCard(); return; }
  if (ev.type === "catalog") { loadStatus(); return; }
  if (ev.type === "typing") {
    state.typing[ev.wa_id] = ev.on;
    if (state.activeChat === ev.wa_id) renderTyping();
    return;
  }
  if (ev.type === "message") {
    if (state.view === "inbox" && state.activeChat === ev.wa_id && state.chat) {
      if (!state.chat.messages.some((m) => m.id === ev.id)) {
        state.chat.messages.push({ id: ev.id, role: ev.role, source: ev.source, body: ev.body, created_at: ev.created_at });
        appendMessage(ev);
      }
      if (ev.source === "client" && !document.hidden) api(`/api/conversations/${encodeURIComponent(ev.wa_id)}/seen`, { method: "POST" }).catch(() => {});
    } else if (ev.source === "client") {
      const lead = state.leads.find((l) => l.wa_id === ev.wa_id);
      toast(`Pesan baru dari ${lead ? displayName(lead) : ev.wa_id.replace(/@.*/, "")}: ${ev.body.slice(0, 60)}`);
    }
  }
  if (ev.type === "contact_removed") { if (state.view === "inbox") removeConvLocally(ev.wa_id); scheduleRefresh(); return; }
  if (ev.type === "contact" || ev.type === "order") {
    if (state.view === "inbox" && state.activeChat === ev.wa_id) reloadChat(true);
  }
  scheduleRefresh();
}

// ------------------------------------------------------------------ charts
let tipEl = null;
function tip(e, html) {
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "tooltip"; document.body.appendChild(tipEl); }
  if (!html) { tipEl.style.display = "none"; return; }
  tipEl.innerHTML = html;
  tipEl.style.display = "block";
  const w = tipEl.offsetWidth;
  let x = e.clientX + 12;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - 12;
  tipEl.style.left = x + "px";
  tipEl.style.top = e.clientY - 40 + "px";
}
document.addEventListener("scroll", () => tip(null, null), true);

const shortDate = (d) => { const [, m, day] = d.split("-"); return `${Number(day)}/${Number(m)}`; };
function niceMax(v) { if (v <= 4) return 4; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

/** Grafik batang/garis sederhana. series: [{key,label,color,type:'bar'|'line'}] */
function timeChart(el, data, series, opts = {}) {
  const W = Math.max(300, Math.round(el.clientWidth || 640)), H = opts.height || 200, L = 34, R = 8, T = 10, B = 24;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key]))));
  const n = data.length, step = iw / n;
  const y = (v) => T + ih - (v / max) * ih;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "grafik")}">`;
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, yy = y(v);
    svg += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="axis-text" x="${L - 6}" y="${yy + 3}" text-anchor="end">${fmtNum(v)}</text>`;
  }
  const every = Math.ceil(n / Math.max(3, Math.floor(iw / 70)));
  data.forEach((d, i) => {
    if (i === n - 1 || (i % every === 0 && n - 1 - i >= every / 2)) svg += `<text class="axis-text" x="${L + step * i + step / 2}" y="${H - 6}" text-anchor="middle">${shortDate(d.date)}</text>`;
  });
  const bars = series.filter((s) => s.type !== "line");
  bars.forEach((s, si) => {
    const bw = Math.max(2, Math.min(18, (step - 2) / bars.length - 2));
    data.forEach((d, i) => {
      const v = d[s.key]; if (!v) return;
      const x = L + step * i + (step - bw * bars.length - 2 * (bars.length - 1)) / 2 + si * (bw + 2);
      const h = (v / max) * ih, r = Math.min(4, bw / 2, h);
      svg += `<path fill="${s.color}" d="M${x} ${T + ih}V${T + ih - h + r}q0 -${r} ${r} -${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${T + ih}z"/>`;
    });
  });
  series.filter((s) => s.type === "line").forEach((s) => {
    const pts = data.map((d, i) => `${(L + step * i + step / 2).toFixed(1)},${y(d[s.key]).toFixed(1)}`);
    svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(" ")}"/>`;
  });
  svg += `<line class="cross" x1="0" x2="0" y1="${T}" y2="${T + ih}" stroke="var(--muted)" stroke-dasharray="3 3" style="display:none"/>`;
  svg += `<rect x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent" class="hit"/></svg>`;
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join("")}</div>` : "";
  el.innerHTML = `${legend}<div class="chart">${svg}</div>`;
  const svgEl = el.querySelector("svg"), cross = el.querySelector(".cross"), hit = el.querySelector(".hit");
  hit.addEventListener("mousemove", (e) => {
    const box = svgEl.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.floor((px - L) / step)));
    const cx = L + step * i + step / 2;
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.style.display = "";
    const d = data[i];
    tip(e, `<b>${new Date(d.date + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" })}</b>${series.map((s) => `${esc(s.label)}: ${fmtNum(d[s.key])}`).join("<br>")}`);
  });
  hit.addEventListener("mouseleave", () => { cross.style.display = "none"; tip(null, null); });
}

function funnelHtml(rows) {
  const top = Math.max(1, rows[0]?.n || 0);
  return rows.map((r, i) => {
    const conv = i === 0 ? "" : rows[i - 1].n ? ` · ${Math.round((r.n / rows[i - 1].n) * 100)}%` : "";
    return `<div class="funnel-row"><span>${esc(r.step)}</span><div class="track"><i style="width:${(r.n / top) * 100}%"></i></div><span class="num r"><b>${fmtNum(r.n)}</b><span class="muted small">${conv}</span></span></div>`;
  }).join("");
}

function hbarHtml(rows, valueFmt = fmtNum) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return `<div class="muted small">Belum ada data.</div>`;
  return rows.map((r) => `<div class="hbar-row" title="${esc(r.label)}: ${esc(valueFmt(r.value))}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.label)}</span><div class="track"><i style="width:${(r.value / max) * 100}%"></i></div><span class="num" style="text-align:right">${esc(valueFmt(r.value))}</span></div>`).join("");
}

function heatHtml(cells) {
  const days = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const map = {}; let max = 0;
  cells.forEach((c) => { map[c.dow + "-" + c.hour] = c.n; max = Math.max(max, c.n); });
  const level = (n) => (!n ? 0 : Math.min(5, Math.ceil((n / max) * 5)));
  let html = `<div class="heat"><span></span>${Array.from({ length: 24 }, (_, h) => `<span style="text-align:center">${h % 3 === 0 ? h : ""}</span>`).join("")}`;
  order.forEach((d) => {
    html += `<span class="lbl">${days[d]}</span>`;
    for (let h = 0; h < 24; h++) {
      const n = map[d + "-" + h] || 0;
      html += `<span class="cell" data-tip="${days[d]} ${String(h).padStart(2, "0")}:00 - ${n} pesan" style="background:var(--seq-${level(n)})"></span>`;
    }
  });
  html += `</div><div class="heat-legend">Sedikit ${[0, 1, 2, 3, 4, 5].map((i) => `<i style="background:var(--seq-${i})"></i>`).join("")} Banyak</div>`;
  return html;
}
function bindCellTips(root) {
  $$("[data-tip]", root).forEach((el) => {
    el.addEventListener("mousemove", (e) => tip(e, esc(el.dataset.tip)));
    el.addEventListener("mouseleave", () => tip(null, null));
  });
}

// ------------------------------------------------------------------ view: overview
async function viewOverview(el, silent) {
  const data = await api("/api/overview");
  if (!silent || state.view === "overview") await loadLeads();
  if (state.view !== "overview") return;
  const k = data.kpi;
  const hot = state.leads.filter((l) => l.lead.label === "hot").slice(0, 6);
  const waiting = state.leads.filter((l) => l.order && l.order.status === "menunggu_verifikasi");
  const unanswered = state.leads.filter((l) => l.last_message_source === "client" && (!l.bot_enabled || !state.status?.botEnabled)).slice(0, 6);
  const kpi = (label, value, meta) => `<div class="card kpi"><div class="label">${label}</div><div class="value num">${value}</div><div class="meta">${meta || "&nbsp;"}</div></div>`;
  const actionItem = (l, text) => `<div class="item" data-open="${esc(l.wa_id)}"><div class="avatar">${esc(initials(displayName(l)))}</div><div class="grow"><b>${esc(displayName(l))}</b><div class="muted small">${text}</div></div><span class="tag ${l.lead.label}">${LABEL[l.lead.label]}</span></div>`;
  el.innerHTML = `
    <div class="grid kpis">
      ${kpi("Lead baru hari ini", fmtNum(k.leads_today), `${fmtNum(k.leads_7d)} dalam 7 hari · total ${fmtNum(k.leads_total)}`)}
      ${kpi("Chat aktif 24 jam", fmtNum(k.active_24h), `${fmtNum(k.msgs_in_today)} masuk · ${fmtNum(k.msgs_out_today)} dibalas hari ini`)}
      ${kpi("Pipeline (invoice terbuka)", rupiahShort(k.pipeline_value), `${fmtNum(k.invoices_open)} invoice · ${fmtNum(k.waiting_verification)} menunggu verifikasi`)}
      ${kpi("Penjualan terkonfirmasi", rupiahShort(k.won_value), `DP diterima ${rupiahShort(k.dp_received)}`)}
      ${kpi("Konversi ke invoice", pct(k.conversion_invoice), `ke DP dibayar ${pct(k.conversion_paid)}`)}
      ${kpi("Rata-rata waktu balas", k.avg_response_sec ? Math.round(k.avg_response_sec) + " dtk" : "-", k.response_samples ? `${fmtNum(k.response_samples)} balasan, 7 hari` : "belum ada data")}
    </div>
    <div class="grid cols-3 section-gap">
      <div class="card"><div class="card-head"><div><h3>Aktivitas 30 hari</h3><p class="sub">Pesan masuk dari client vs balasan (bot + admin), per hari WIB</p></div></div><div id="chartMsgs"></div></div>
      <div class="card"><div class="card-head"><div><h3>Corong penjualan</h3><p class="sub">Semua waktu · % dari tahap sebelumnya</p></div></div>${funnelHtml(data.funnel)}</div>
    </div>
    <div class="grid cols-2 section-gap">
      <div class="card"><div class="card-head"><div><h3>Lead baru per hari</h3><p class="sub">30 hari terakhir</p></div></div><div id="chartLeads"></div></div>
      <div class="card actions-list"><div class="card-head"><div><h3>Perlu tindakan</h3><p class="sub">Bukti transfer, lead panas, chat tanpa balasan otomatis</p></div></div>
        ${waiting.map((l) => actionItem(l, `Kirim bukti transfer · ${esc(l.order.invoice_no || "")} · ${rupiah(l.order.total)}`)).join("")}
        ${unanswered.map((l) => actionItem(l, `Belum dibalas (bot mati) · ${ago(l.last_message_at)}`)).join("")}
        ${hot.filter((l) => !waiting.includes(l)).map((l) => actionItem(l, `Skor ${l.lead.score} · ${esc(l.lokasi || "lokasi ?")} · ${l.order?.luas_ha ? l.order.luas_ha + " ha" : ""}`)).join("")}
        ${!waiting.length && !hot.length && !unanswered.length ? `<div class="muted small">Tidak ada yang mendesak. Mantap.</div>` : ""}
      </div>
    </div>`;
  timeChart($("#chartMsgs"), data.series, [
    { key: "inbound", label: "Pesan masuk", color: "var(--s1)", type: "line" },
    { key: "outbound", label: "Balasan", color: "var(--s2)", type: "line" },
  ], { label: "Pesan per hari" });
  timeChart($("#chartLeads"), data.series, [{ key: "leads", label: "Lead baru", color: "var(--s1)" }], { label: "Lead baru per hari", height: 180 });
  $$("[data-open]", el).forEach((it) => (it.onclick = () => openChat(it.dataset.open)));
}

function openChat(waId) {
  state.activeChat = waId;
  location.hash = "#inbox";
  if (state.view === "inbox") selectChat(waId);
}

// ------------------------------------------------------------------ view: inbox
async function viewInbox(el) {
  el.innerHTML = `
  <div class="inbox" id="inbox">
    <div class="inbox-list">
      <div class="head">
        <input type="search" id="convSearch" placeholder="Cari nama, nomor, lokasi..." value="${esc(state.filter.inboxQ)}" />
        <div class="seg" id="convFilter">
          ${[["all", "Semua"], ["unread", "Belum dibaca"], ["hot", "Hot"], ["off", "Bot mati"]].map(([k, l]) => `<button data-k="${k}" class="${state.filter.inbox === k ? "on" : ""}">${l}</button>`).join("")}
        </div>
      </div>
      <div class="conv-items" id="convItems"></div>
    </div>
    <section class="thread" id="thread"><div class="empty">Pilih percakapan di kiri.<br/>Pesan baru muncul otomatis secara realtime.</div></section>
    <aside class="inbox-side" id="chatSide"><div class="empty small">Detail client tampil di sini.</div></aside>
  </div>`;
  $("#convSearch").addEventListener("input", (e) => { state.filter.inboxQ = e.target.value; renderConvList(); });
  $$("#convFilter button").forEach((b) => (b.onclick = () => { state.filter.inbox = b.dataset.k; $$("#convFilter button").forEach((x) => x.classList.toggle("on", x === b)); renderConvList(); }));
  await loadLeads();
  renderConvList();
  if (state.activeChat) selectChat(state.activeChat);
}

function filteredConvs() {
  const q = state.filter.inboxQ.trim().toLowerCase();
  return state.leads.filter((l) => {
    if (state.filter.inbox === "unread" && !l.unread) return false;
    if (state.filter.inbox === "hot" && l.lead.label !== "hot") return false;
    if (state.filter.inbox === "off" && l.bot_enabled) return false;
    if (!q) return true;
    return [l.nama, l.push_name, l.phone_display, l.lokasi, l.perusahaan, l.wa_id].some((v) => String(v || "").toLowerCase().includes(q));
  });
}

function renderConvList() {
  const box = $("#convItems");
  if (!box) return;
  const items = filteredConvs();
  if (!items.length) { box.innerHTML = `<div class="empty small">Tidak ada percakapan.</div>`; return; }
  box.innerHTML = items.map((l) => {
    const prefix = l.last_message_source === "client" ? "" : l.last_message_source === "admin" ? "Admin: " : l.last_message_source === "bot" ? "Bot: " : "";
    return `<div class="conv ${state.activeChat === l.wa_id ? "active" : ""}" data-id="${esc(l.wa_id)}">
      <div class="avatar">${esc(initials(displayName(l)))}</div>
      <div class="body">
        <div class="top"><span class="name">${esc(displayName(l))}</span><span class="time">${ago(l.last_message_at || l.created_at)}</span></div>
        <div class="preview">${esc(prefix + (l.last_message || ""))}</div>
        <div class="tags"><span class="tag ${l.lead.label}">${LABEL[l.lead.label]} ${l.lead.score}</span>${!l.bot_enabled ? `<span class="tag off">Bot mati</span>` : ""}${l.order?.status === "menunggu_verifikasi" ? `<span class="tag warm">Bukti TF</span>` : ""}${l.unread ? `<span class="unread">${l.unread}</span>` : ""}</div>
      </div></div>`;
  }).join("");
  $$(".conv", box).forEach((c) => {
    c.onclick = () => { if (c.dataset.lp) { delete c.dataset.lp; return; } selectChat(c.dataset.id); };
    // Akses tersembunyi: klik kanan (desktop) atau tekan lama (HP) untuk menghapus chat.
    c.oncontextmenu = (e) => { e.preventDefault(); deleteChatModal(c.dataset.id); };
    let t = null;
    c.addEventListener("touchstart", () => { t = setTimeout(() => { c.dataset.lp = "1"; deleteChatModal(c.dataset.id); }, 700); }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach((ev) => c.addEventListener(ev, () => clearTimeout(t), { passive: true }));
  });
}

function deleteChatModal(waId) {
  const l = state.leads.find((x) => x.wa_id === waId) || (state.chat?.contact.wa_id === waId ? state.chat.contact : null);
  const name = l ? displayName(l) : waId.replace(/@.*/, "");
  const m = modal("Hapus percakapan", `
    <p style="margin-top:0">Semua pesan dengan <b>${esc(name)}</b> akan dihapus permanen dari dashboard dan database bot. Chat di aplikasi WhatsApp tidak ikut terhapus. Data order (jika ada) tetap disimpan.</p>
    <label class="switch small" style="margin:10px 0"><input type="checkbox" id="delIgnore"/><span class="track"></span><span>Abaikan nomor ini ke depan (bot tidak membalas &amp; chat tidak tampil)</span></label>
    <label class="field"><span>Ketik <b>HAPUS</b> untuk konfirmasi</span><input type="text" id="delConfirm" autocomplete="off"/></label>`,
    `<button class="btn sm" data-close>Batal</button><button class="btn sm danger" id="delGo" disabled>Hapus permanen</button>`);
  const input = $("#delConfirm", m.el), go = $("#delGo", m.el);
  input.focus();
  input.oninput = () => (go.disabled = input.value.trim() !== "HAPUS");
  go.onclick = () => run(go, async () => {
    await api(`/api/conversations/${encodeURIComponent(waId)}`, { method: "DELETE", body: { confirm: "HAPUS", ignore: $("#delIgnore", m.el).checked } });
    m.close();
    removeConvLocally(waId);
    toast("Percakapan dihapus");
  });
}

function removeConvLocally(waId) {
  state.leads = state.leads.filter((x) => x.wa_id !== waId);
  if (state.activeChat === waId) {
    state.activeChat = null; state.chat = null;
    const th = $("#thread"); if (th) th.innerHTML = `<div class="empty">Pilih percakapan di kiri.<br/>Pesan baru muncul otomatis secara realtime.</div>`;
    const side = $("#chatSide"); if (side) side.innerHTML = `<div class="empty small">Detail client tampil di sini.</div>`;
    $("#inbox")?.classList.remove("open-thread", "show-side");
  }
  renderConvList(); updateBadges();
}

async function selectChat(waId) {
  state.activeChat = waId;
  $$(".conv").forEach((c) => c.classList.toggle("active", c.dataset.id === waId));
  $("#inbox")?.classList.add("open-thread");
  await reloadChat();
  api(`/api/conversations/${encodeURIComponent(waId)}/seen`, { method: "POST" }).then(() => {
    const l = state.leads.find((x) => x.wa_id === waId); if (l) { l.unread = 0; updateBadges(); renderConvList(); }
  }).catch(() => {});
}

async function reloadChat(keepScroll) {
  const waId = state.activeChat;
  if (!waId || !$("#thread")) return;
  const data = await api(`/api/conversations/${encodeURIComponent(waId)}`);
  if (state.activeChat !== waId) return;
  const draft = $("#composerText")?.value || "";
  state.chat = data;
  renderThread(keepScroll, draft);
  renderChatSide();
}

function msgHtml(m) {
  const cls = m.source || (m.role === "user" ? "client" : "bot");
  const who = cls === "admin" ? "Admin · " : cls === "bot" ? "Bot · " : "";
  if (cls === "system") return `<div class="msg system">${esc(m.body)}</div>`;
  return `<div class="msg ${cls}">${esc(m.body)}<div class="meta">${who}${fmtTime(m.created_at)}</div></div>`;
}

function renderThread(keepScroll, draft = "") {
  const { contact, messages } = state.chat;
  const box = $("#thread");
  let lastDay = "";
  const items = messages.map((m) => {
    const d = dayKey(m.created_at);
    const sep = d !== lastDay ? `<div class="day-sep">${fmtDate(m.created_at)}</div>` : "";
    lastDay = d;
    return sep + msgHtml(m);
  }).join("");
  const units = (state.products || []).filter((u) => u.active);
  const prevScroll = $("#messages")?.scrollTop;
  box.innerHTML = `
    <div class="thread-head">
      <button class="btn sm mobile-back" id="backBtn">&larr;</button>
      <div class="avatar">${esc(initials(displayName(contact)))}</div>
      <div class="who"><b>${esc(displayName(contact))}</b><span class="muted small">+${esc(contact.phone_display)} ${contact.lokasi ? "· " + esc(contact.lokasi) : ""}</span></div>
      <label class="switch" title="Bot membalas otomatis untuk chat ini"><input type="checkbox" id="chatBot" ${contact.bot_enabled ? "checked" : ""}/><span class="track"></span><span class="small hide-sm">Bot</span></label>
      <button class="btn sm" id="sideBtn">Detail</button>
    </div>
    <div class="messages" id="messages">${items || `<div class="empty small">Belum ada pesan.</div>`}</div>
    <div class="typing" id="typing"></div>
    <div class="composer">
      <textarea id="composerText" placeholder="Tulis balasan sebagai admin... (Enter kirim, Shift+Enter baris baru)" rows="2">${esc(draft)}</textarea>
      <div class="bar">
        <label class="switch small" title="Matikan bot untuk chat ini setelah admin membalas"><input type="checkbox" id="takeover" ${contact.bot_enabled ? "" : "checked"}/><span class="track"></span><span>Ambil alih (matikan bot chat ini)</span></label>
        <span class="grow"></span>
        <button class="btn sm" id="sendPricelist" title="Kirim gambar pricelist">Pricelist</button>
        <select id="photoUnit" class="btn sm" style="width:auto"><option value="">Foto unit...</option>${units.map((u) => `<option value="${esc(u.key)}">${esc(u.name)}</option>`).join("")}</select>
        <button class="btn primary sm" id="sendBtn">Kirim</button>
      </div>
    </div>`;
  const list = $("#messages");
  list.scrollTop = keepScroll && prevScroll != null ? prevScroll : list.scrollHeight;
  if (keepScroll && list.scrollHeight - list.clientHeight - (prevScroll || 0) < 200) list.scrollTop = list.scrollHeight;
  renderTyping();
  $(".thread-head .avatar").ondblclick = () => deleteChatModal(contact.wa_id);
  $("#backBtn").onclick = () => $("#inbox").classList.remove("open-thread");
  $("#sideBtn").onclick = () => $("#inbox").classList.toggle("show-side");
  $("#chatBot").onchange = async (e) => {
    try { await api(`/api/contacts/${encodeURIComponent(contact.wa_id)}`, { method: "PATCH", body: { bot_enabled: e.target.checked } }); toast(e.target.checked ? "Bot aktif untuk chat ini" : "Bot dimatikan - chat ini ditangani admin"); }
    catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
  };
  const send = () => run($("#sendBtn"), async () => {
    const text = $("#composerText").value.trim();
    if (!text) return;
    await api(`/api/conversations/${encodeURIComponent(contact.wa_id)}/send`, { method: "POST", body: { text, takeover: $("#takeover").checked } });
    $("#composerText").value = "";
  });
  $("#sendBtn").onclick = send;
  $("#composerText").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  $("#sendPricelist").onclick = (e) => run(e.currentTarget, async () => {
    await api(`/api/conversations/${encodeURIComponent(contact.wa_id)}/action`, { method: "POST", body: { action: "pricelist" } });
    toast("Pricelist terkirim");
  });
  $("#photoUnit").onchange = async (e) => {
    const unit = e.target.value; if (!unit) return;
    try { await api(`/api/conversations/${encodeURIComponent(contact.wa_id)}/action`, { method: "POST", body: { action: "photo", unit } }); toast("Foto unit terkirim"); }
    catch (err) { toast(err.message, true); }
    e.target.value = "";
  };
}

function appendMessage(m) {
  const list = $("#messages");
  if (!list) return;
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  const empty = list.querySelector(".empty"); if (empty) empty.remove();
  list.insertAdjacentHTML("beforeend", msgHtml(m));
  if (atBottom || m.source !== "client") list.scrollTop = list.scrollHeight;
}

function renderTyping() {
  const el = $("#typing"); if (!el) return;
  el.textContent = state.typing[state.activeChat] ? "Bot sedang mengetik..." : "";
}

function renderChatSide() {
  const side = $("#chatSide"); if (!side || !state.chat) return;
  const { contact, lead, orders } = state.chat;
  const ai = contact.ai_summary;
  side.innerHTML = `
    <div style="display:flex;justify-content:flex-end" class="mobile-only"><button class="btn sm ghost" onclick="document.getElementById('inbox').classList.remove('show-side')">Tutup</button></div>
    <h4>Skor lead</h4>
    <div class="score"><span class="tag ${lead.label}">${LABEL[lead.label]}</span><div class="bar"><i style="width:${lead.score}%"></i></div><b class="num">${lead.score}</b></div>
    <ul class="reasons">${lead.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
    <h4>Data client</h4>
    <form id="contactForm">
      <label class="field"><span>Nama</span><input type="text" name="nama" value="${esc(contact.nama || "")}" placeholder="${esc(contact.push_name || "")}"/></label>
      <label class="field"><span>Perusahaan / kebun</span><input type="text" name="perusahaan" value="${esc(contact.perusahaan || "")}"/></label>
      <label class="field"><span>Lokasi lahan</span><input type="text" name="lokasi" value="${esc(contact.lokasi || "")}"/></label>
      <label class="field"><span>Tahap</span><select name="stage">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${contact.stage === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="field"><span>Catatan internal</span><textarea name="notes" rows="3" placeholder="Hanya terlihat oleh tim">${esc(contact.notes || "")}</textarea></label>
      <button class="btn sm primary" type="submit">Simpan data</button>
    </form>
    <dl class="kv" style="margin-top:12px">
      <dt>Nomor</dt><dd>+${esc(contact.phone_display)}</dd>
      <dt>Nama WA</dt><dd>${esc(contact.push_name || "-")}</dd>
      <dt>Pertama chat</dt><dd>${fmtDateTime(contact.created_at)}</dd>
      <dt>Follow-up</dt><dd>${contact.followup_sent ? "sudah dikirim" : "belum"}</dd>
    </dl>
    <h4>Analisa AI</h4>
    ${ai ? `<dl class="ai-box">${[["ringkasan", "Ringkasan"], ["kebutuhan", "Kebutuhan"], ["minat", "Minat"], ["hambatan", "Hambatan"], ["langkah_berikut", "Langkah berikut"], ["potensi_nilai", "Potensi nilai"], ["saran_pesan", "Saran pesan"]].filter(([k]) => ai[k]).map(([k, l]) => `<dt>${l}</dt><dd>${esc(ai[k])}</dd>`).join("")}</dl>
      <div class="muted small" style="margin:6px 0">Dianalisa ${ago(contact.ai_summary_at)} lalu</div>` : `<div class="muted small" style="margin-bottom:8px">Ringkasan kebutuhan, hambatan, dan langkah closing dari percakapan.</div>`}
    <div class="row" style="gap:6px"><button class="btn sm" id="analyzeBtn">${ai ? "Analisa ulang" : "Analisa dengan AI"}</button>${ai?.saran_pesan ? `<button class="btn sm" id="useSuggestion">Pakai saran pesan</button>` : ""}</div>
    <h4>Order</h4>
    ${orders.length ? orders.map(orderMini).join("") : `<div class="muted small">Belum ada order.</div>`}`;
  $("#contactForm").onsubmit = (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    run(btn, async () => {
      const body = Object.fromEntries(new FormData(e.target).entries());
      await api(`/api/contacts/${encodeURIComponent(contact.wa_id)}`, { method: "PATCH", body });
      toast("Data client disimpan");
    });
  };
  $("#analyzeBtn").onclick = (e) => run(e.currentTarget, async () => {
    await api(`/api/contacts/${encodeURIComponent(contact.wa_id)}/analyze`, { method: "POST" });
    await reloadChat(true);
    toast("Analisa selesai");
  });
  const use = $("#useSuggestion");
  if (use) use.onclick = () => { $("#composerText").value = ai.saran_pesan; $("#composerText").focus(); };
  bindOrderButtons(side, () => reloadChat(true));
}

function orderMini(o) {
  return `<div class="order-mini">
    <div style="display:flex;gap:6px;align-items:center"><b style="flex:1">${esc(o.invoice_no || "Draft #" + o.id)}</b>${statusTag(o.status)}</div>
    <div class="muted small">${esc(o.unit_name || "-")} · ${o.luas_ha ? o.luas_ha + " ha" : "-"} · ${esc(o.jadwal || "jadwal ?")}</div>
    <div class="num" style="margin-top:4px">Total <b>${rupiah(o.total)}</b> · DP ${rupiah(o.dp)}</div>
    <div class="links">
      ${o.invoice_url ? `<a class="btn sm" href="${o.invoice_url}" target="_blank" rel="noopener">Invoice</a>` : ""}
      ${o.proof_url ? `<a class="btn sm" href="${o.proof_url}" target="_blank" rel="noopener">Bukti TF</a>` : ""}
      ${o.receipt_url ? `<a class="btn sm" href="${o.receipt_url}" target="_blank" rel="noopener">Kwitansi</a>` : ""}
      ${o.invoice_no && ["invoiced", "menunggu_verifikasi"].includes(o.status) ? `<button class="btn sm primary" data-confirm="${o.id}" data-inv="${esc(o.invoice_no)}" data-dp="${o.dp || 0}">Konfirmasi DP</button>` : ""}
    </div></div>`;
}

function bindOrderButtons(root, after) {
  $$("[data-confirm]", root).forEach((b) => (b.onclick = () => {
    if (!confirm(`Konfirmasi DP ${rupiah(b.dataset.dp)} untuk ${b.dataset.inv}?\n\nKwitansi PDF akan dibuat dan dikirim otomatis ke client lewat WhatsApp.`)) return;
    run(b, async () => { await api(`/api/orders/${b.dataset.confirm}/confirm`, { method: "POST" }); toast("DP dikonfirmasi, kwitansi terkirim ke client"); after && after(); });
  }));
}

// ------------------------------------------------------------------ view: leads
async function viewLeads(el) {
  await loadLeads();
  const counts = { hot: 0, warm: 0, cold: 0, closed: 0 };
  state.leads.forEach((l) => counts[l.lead.label]++);
  const potential = state.leads.filter((l) => ["hot", "warm"].includes(l.lead.label)).reduce((s, l) => s + (l.order?.total || 0), 0);
  el.innerHTML = `
    <div class="grid kpis">
      <div class="card kpi"><div class="label">Hot</div><div class="value num">${counts.hot}</div><div class="meta">Skor &ge; 55, siap closing</div></div>
      <div class="card kpi"><div class="label">Warm</div><div class="value num">${counts.warm}</div><div class="meta">Skor 25-54, perlu dorongan</div></div>
      <div class="card kpi"><div class="label">Cold</div><div class="value num">${counts.cold}</div><div class="meta">Data minim / lama tidak aktif</div></div>
      <div class="card kpi"><div class="label">Closed</div><div class="value num">${counts.closed}</div><div class="meta">Sudah bayar atau batal</div></div>
      <div class="card kpi"><div class="label">Potensi nilai hot + warm</div><div class="value num">${rupiahShort(potential)}</div><div class="meta">Dari estimasi order tersimpan</div></div>
    </div>
    <div class="card section-gap">
      <div class="toolbar">
        <input type="search" id="leadQ" placeholder="Cari nama, nomor, lokasi..." value="${esc(state.filter.leadQ)}"/>
        <div class="seg" id="leadSeg">${[["all", "Semua"], ["hot", "Hot"], ["warm", "Warm"], ["cold", "Cold"], ["closed", "Closed"]].map(([k, l]) => `<button data-k="${k}" class="${state.filter.leadLabel === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <span style="flex:1"></span>
        <a class="btn sm" href="/api/leads.csv">Ekspor CSV</a>
      </div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Client</th><th>Skor</th><th>Lokasi</th><th>Unit</th><th class="r">Luas</th><th class="r">Nilai</th><th>Tahap</th><th>Chat terakhir</th><th>Bot</th></tr></thead><tbody id="leadRows"></tbody></table></div>
      <p class="hint">Skor dihitung dari kelengkapan data (nama, lokasi, luas, unit, jadwal), progres order, keaktifan, dan lamanya tidak membalas. Klik baris untuk membuka percakapan dan analisa AI.</p>
    </div>`;
  const draw = () => {
    const q = state.filter.leadQ.toLowerCase();
    const rows = state.leads
      .filter((l) => state.filter.leadLabel === "all" || l.lead.label === state.filter.leadLabel)
      .filter((l) => !q || [l.nama, l.push_name, l.phone_display, l.lokasi, l.perusahaan].some((v) => String(v || "").toLowerCase().includes(q)))
      .sort((a, b) => b.lead.score - a.lead.score);
    $("#leadRows").innerHTML = rows.map((l) => `<tr class="click" data-id="${esc(l.wa_id)}">
      <td><b>${esc(displayName(l))}</b><div class="muted small">+${esc(l.phone_display)}${l.perusahaan ? " · " + esc(l.perusahaan) : ""}</div></td>
      <td><span class="tag ${l.lead.label}">${LABEL[l.lead.label]} ${l.lead.score}</span></td>
      <td>${esc(l.lokasi || "-")}</td>
      <td>${esc(l.order?.unit_name || "-")}</td>
      <td class="r num">${l.order?.luas_ha ? fmtNum(l.order.luas_ha) + " ha" : "-"}</td>
      <td class="r num">${l.order?.total ? rupiah(l.order.total) : "-"}</td>
      <td>${esc(STAGES[l.stage] || l.stage)}</td>
      <td class="small">${ago(l.last_message_at)}</td>
      <td>${l.bot_enabled ? `<span class="tag good">Aktif</span>` : `<span class="tag off">Mati</span>`}</td></tr>`).join("") || `<tr><td colspan="9" class="muted">Tidak ada lead.</td></tr>`;
    $$("#leadRows tr[data-id]").forEach((tr) => (tr.onclick = () => openChat(tr.dataset.id)));
  };
  $("#leadQ").oninput = (e) => { state.filter.leadQ = e.target.value; draw(); };
  $$("#leadSeg button").forEach((b) => (b.onclick = () => { state.filter.leadLabel = b.dataset.k; $$("#leadSeg button").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));
  draw();
}

// ------------------------------------------------------------------ view: orders
async function viewOrders(el) {
  const orders = await api("/api/orders");
  const sum = (f) => orders.filter(f).reduce((s, o) => s + (o.total || 0), 0);
  el.innerHTML = `
    <div class="grid kpis">
      <div class="card kpi"><div class="label">Menunggu verifikasi</div><div class="value num">${orders.filter((o) => o.status === "menunggu_verifikasi").length}</div><div class="meta">Client sudah kirim bukti transfer</div></div>
      <div class="card kpi"><div class="label">Invoice terbuka</div><div class="value num">${rupiahShort(sum((o) => o.status === "invoiced"))}</div><div class="meta">${orders.filter((o) => o.status === "invoiced").length} invoice belum dibayar</div></div>
      <div class="card kpi"><div class="label">DP lunas / selesai</div><div class="value num">${rupiahShort(sum((o) => ["dp_lunas", "lunas", "selesai"].includes(o.status)))}</div><div class="meta">Nilai order terkonfirmasi</div></div>
    </div>
    <div class="card section-gap">
      <div class="toolbar"><select id="orderStatus"><option value="all">Semua status</option>${Object.entries(ORDER_STATUS).map(([k, v]) => `<option value="${k}" ${state.filter.orderStatus === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Invoice</th><th>Client</th><th>Unit</th><th class="r">Luas</th><th class="r">Total</th><th class="r">DP</th><th>Jadwal</th><th>Status</th><th>Dokumen</th><th></th></tr></thead><tbody id="orderRows"></tbody></table></div>
    </div>`;
  const draw = () => {
    const rows = orders.filter((o) => state.filter.orderStatus === "all" || o.status === state.filter.orderStatus);
    $("#orderRows").innerHTML = rows.map((o) => `<tr>
      <td><b>${esc(o.invoice_no || "Draft #" + o.id)}</b><div class="muted small">${fmtDate(o.created_at)}</div></td>
      <td><a href="#inbox" data-open="${esc(o.wa_id)}">${esc(o.client)}</a></td>
      <td>${esc(o.unit_name || "-")}</td>
      <td class="r num">${o.luas_ha ? fmtNum(o.luas_ha) + " ha" : "-"}</td>
      <td class="r num">${o.total ? rupiah(o.total) : "-"}</td>
      <td class="r num">${o.dp ? rupiah(o.dp) : "-"}</td>
      <td class="small">${esc(o.jadwal || "-")}</td>
      <td><select data-status="${o.id}" class="small" style="width:auto;padding:4px 6px">${Object.entries(ORDER_STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${v}</option>`).join("")}</select></td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap">${o.invoice_url ? `<a class="btn sm" target="_blank" rel="noopener" href="${o.invoice_url}">Invoice</a>` : ""}${o.proof_url ? `<a class="btn sm" target="_blank" rel="noopener" href="${o.proof_url}">Bukti</a>` : ""}${o.receipt_url ? `<a class="btn sm" target="_blank" rel="noopener" href="${o.receipt_url}">Kwitansi</a>` : ""}</div></td>
      <td>${o.invoice_no && ["invoiced", "menunggu_verifikasi"].includes(o.status) ? `<button class="btn sm primary" data-confirm="${o.id}" data-inv="${esc(o.invoice_no)}" data-dp="${o.dp || 0}">Konfirmasi DP</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="10" class="muted">Belum ada order.</td></tr>`;
    $$("[data-open]", el).forEach((a) => (a.onclick = (e) => { e.preventDefault(); openChat(a.dataset.open); }));
    $$("[data-status]", el).forEach((s) => (s.onchange = async () => {
      try { await api(`/api/orders/${s.dataset.status}`, { method: "PATCH", body: { status: s.value } }); toast("Status order diperbarui"); const o = orders.find((x) => x.id == s.dataset.status); if (o) o.status = s.value; }
      catch (err) { toast(err.message, true); }
    }));
    bindOrderButtons(el, () => viewOrders(el));
  };
  $("#orderStatus").onchange = (e) => { state.filter.orderStatus = e.target.value; draw(); };
  draw();
}

// ------------------------------------------------------------------ view: products
async function viewProducts(el) {
  const units = await api("/api/products");
  state.products = units;
  const totalStock = units.filter((u) => u.active).reduce((s, u) => s + u.stock, 0);
  el.innerHTML = `
    <div class="toolbar">
      <div class="muted">${units.filter((u) => u.active).length} unit aktif · total stok siap <b>${totalStock}</b> drone. Perubahan langsung dipakai bot di chat berikutnya.</div>
      <span style="flex:1"></span>
      <button class="btn sm" id="previewPricelist">Lihat pricelist</button>
      <button class="btn sm primary" id="addUnit">+ Tambah unit</button>
    </div>
    <div class="grid products">${units.map((u) => `
      <div class="card product">
        <div class="ph" style="${u.photo_url ? `background-image:url('${u.photo_url}')` : ""}">${u.active ? "" : `<span class="tag off">Nonaktif</span>`}${u.stock === 0 && u.active ? `<span class="tag warm">Stok habis</span>` : ""}</div>
        <div class="pb">
          <div><h3>${esc(u.name)}</h3><div class="muted small">kode: ${esc(u.key)}</div></div>
          <div class="price num">${rupiah(u.pricePerHectare)} <span>/ hektar</span></div>
          <div class="muted small" style="flex:1">${esc(u.headline)}</div>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="small" style="font-weight:600">Stok</span>
            <div class="stepper"><button data-step="-1" data-key="${esc(u.key)}" aria-label="Kurangi stok">&minus;</button><span class="num" id="stock-${esc(u.key)}">${u.stock}</span><button data-step="1" data-key="${esc(u.key)}" aria-label="Tambah stok">+</button></div>
            <span style="flex:1"></span>
            <button class="btn sm" data-edit="${esc(u.key)}">Edit</button>
          </div>
        </div>
      </div>`).join("") || `<div class="card">Belum ada produk.</div>`}</div>`;
  $$("[data-step]", el).forEach((b) => (b.onclick = async () => {
    const u = units.find((x) => x.key === b.dataset.key);
    const next = Math.max(0, u.stock + Number(b.dataset.step));
    try { await api(`/api/products/${encodeURIComponent(u.key)}/stock`, { method: "PATCH", body: { stock: next } }); u.stock = next; $("#stock-" + CSS.escape(u.key)).textContent = next; }
    catch (err) { toast(err.message, true); }
  }));
  $$("[data-edit]", el).forEach((b) => (b.onclick = () => productModal(units.find((u) => u.key === b.dataset.edit), () => viewProducts(el))));
  $("#addUnit").onclick = () => productModal(null, () => viewProducts(el));
  $("#previewPricelist").onclick = () => {
    modal("Pricelist (gambar yang dikirim bot)", `<div class="muted small" style="margin-bottom:8px">Dibuat otomatis dari data produk. Butuh beberapa detik saat pertama kali.</div><img src="/api/pricelist.png?t=${Date.now()}" alt="Pricelist" style="width:100%;border-radius:10px;border:1px solid var(--border)"/>`);
  };
}

function modal(title, body, footer) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><header><h3>${esc(title)}</h3><button class="btn sm ghost" data-close aria-label="Tutup">&times;</button></header><div class="mb">${body}</div>${footer ? `<footer>${footer}</footer>` : ""}</div>`;
  document.body.appendChild(back);
  const close = () => back.remove();
  back.addEventListener("click", (e) => { if (e.target === back || e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", function onKey(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", onKey); } });
  return { el: back, close };
}

function productModal(unit, after) {
  const isNew = !unit;
  const u = unit || { key: "", name: "", aliases: [], stock: 1, pricePerHectare: 0, photoCaption: "", headline: "", specs: {}, bestFor: "", active: true, sort: 99 };
  const specRow = (k = "", v = "") => `<div class="spec-row"><input type="text" placeholder="Nama spesifikasi" value="${esc(k)}" data-sk/><input type="text" placeholder="Nilai" value="${esc(v)}" data-sv/><button type="button" class="btn sm danger" data-rm aria-label="Hapus">&times;</button></div>`;
  const m = modal(isNew ? "Tambah unit" : `Edit ${u.name}`, `
    <form id="unitForm">
      <div class="row">
        <label class="field"><span>Kode unit</span><input type="text" name="key" value="${esc(u.key)}" ${isNew ? "" : "disabled"} placeholder="mis. t40" required pattern="[a-z0-9][a-z0-9_-]*"/><div class="hint">Huruf kecil/angka, tidak bisa diubah setelah dibuat.</div></label>
        <label class="field"><span>Nama unit</span><input type="text" name="name" value="${esc(u.name)}" required placeholder="DJI Agras T40"/></label>
      </div>
      <div class="row">
        <label class="field"><span>Harga per hektar (Rp)</span><input type="number" name="pricePerHectare" min="0" step="1000" value="${u.pricePerHectare}" required/></label>
        <label class="field"><span>Stok unit siap</span><input type="number" name="stock" min="0" value="${u.stock}" required/></label>
        <label class="field"><span>Urutan tampil</span><input type="number" name="sort" value="${u.sort}"/></label>
      </div>
      <label class="field"><span>Kata kunci / sebutan client</span><input type="text" name="aliases" value="${esc(u.aliases.join(", "))}" placeholder="t40, agras t40"/><div class="hint">Dipisah koma. Membantu bot mengenali unit yang dimaksud client.</div></label>
      <label class="field"><span>Deskripsi singkat (untuk AI)</span><textarea name="headline" rows="2">${esc(u.headline)}</textarea></label>
      <label class="field"><span>Cocok untuk</span><input type="text" name="bestFor" value="${esc(u.bestFor)}"/></label>
      <label class="field"><span>Spesifikasi</span><div id="specs">${Object.entries(u.specs).map(([k, v]) => specRow(k, v)).join("")}</div><button type="button" class="btn sm" id="addSpec">+ Spesifikasi</button></label>
      <div class="row" style="align-items:flex-start">
        <label class="field"><span>Foto unit</span><input type="file" accept="image/png,image/jpeg,image/webp" id="photoFile"/><div class="hint">JPG/PNG/WEBP, maks 8 MB. Dikirim bot saat client minta foto.</div></label>
        <div style="flex:0 0 140px">${u.photo_url ? `<img id="photoPrev" src="${u.photo_url}" style="width:140px;border-radius:8px;border:1px solid var(--border)"/>` : `<img id="photoPrev" class="hidden" style="width:140px;border-radius:8px"/>`}</div>
      </div>
      <label class="field"><span>Caption foto</span><input type="text" name="photoCaption" value="${esc(u.photoCaption)}"/></label>
      <label class="switch"><input type="checkbox" name="active" ${u.active ? "checked" : ""}/><span class="track"></span><span>Aktif ditawarkan bot</span></label>
    </form>`,
    `${isNew ? "" : `<button class="btn danger" id="delUnit" style="margin-right:auto">Hapus</button>`}<button class="btn" data-close>Batal</button><button class="btn primary" id="saveUnit">Simpan</button>`);
  const root = m.el;
  let photoData = null;
  $("#addSpec", root).onclick = () => $("#specs", root).insertAdjacentHTML("beforeend", specRow());
  root.addEventListener("click", (e) => { if (e.target.matches("[data-rm]")) e.target.closest(".spec-row").remove(); });
  $("#photoFile", root).onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast("Foto maksimal 8 MB", true); e.target.value = ""; return; }
    const reader = new FileReader();
    reader.onload = () => { photoData = reader.result; const p = $("#photoPrev", root); p.src = photoData; p.classList.remove("hidden"); };
    reader.readAsDataURL(file);
  };
  $("#saveUnit", root).onclick = (e) => {
    const form = $("#unitForm", root);
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const specs = {};
    $$(".spec-row", root).forEach((r) => { const k = $("[data-sk]", r).value.trim(); const v = $("[data-sv]", r).value.trim(); if (k && v) specs[k] = v; });
    const body = {
      key: isNew ? fd.get("key").trim().toLowerCase() : u.key,
      name: fd.get("name"), pricePerHectare: Number(fd.get("pricePerHectare")), stock: Number(fd.get("stock")), sort: Number(fd.get("sort")),
      aliases: fd.get("aliases"), headline: fd.get("headline"), bestFor: fd.get("bestFor"), photoCaption: fd.get("photoCaption"),
      active: form.elements.active.checked, specs, photoData,
    };
    run(e.currentTarget, async () => {
      await api(isNew ? "/api/products" : `/api/products/${encodeURIComponent(u.key)}`, { method: isNew ? "POST" : "PUT", body });
      toast("Produk disimpan - bot memakai data terbaru");
      m.close(); after();
    });
  };
  const del = $("#delUnit", root);
  if (del) del.onclick = (e) => {
    if (!confirm(`Hapus ${u.name}? Bot tidak akan menawarkan unit ini lagi. (Lebih aman: nonaktifkan saja.)`)) return;
    run(e.currentTarget, async () => { await api(`/api/products/${encodeURIComponent(u.key)}`, { method: "DELETE" }); toast("Produk dihapus"); m.close(); after(); });
  };
}

// ------------------------------------------------------------------ view: AI knowledge
async function viewAI(el) {
  const { settings: s, defaultFaq } = await api("/api/settings");
  el.innerHTML = `
    <div class="grid cols-2">
      <div class="card">
        <div class="card-head"><div><h3>Deskripsi & arahan tambahan untuk AI</h3><p class="sub">Promo, info terbaru, gaya bicara, larangan, apa pun yang perlu diketahui bot. Langsung berlaku di chat berikutnya.</p></div></div>
        <textarea id="aiExtra" rows="12" placeholder="Contoh:&#10;- Bulan ini ada promo: order di atas 100 ha gratis biaya mobilisasi.&#10;- Jadwal tim penuh tanggal 20-25, tawarkan tanggal lain.&#10;- Selalu tanyakan jenis tanaman selain sawit.">${esc(s.ai.extraInstructions)}</textarea>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn primary" id="saveExtra">Simpan arahan</button><button class="btn" id="showPrompt">Lihat prompt lengkap</button></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Identitas admin (persona bot)</h3><p class="sub">Nama dan jabatan yang dipakai bot, invoice, dan kwitansi.</p></div></div>
        <form id="personaForm">
          <div class="row"><label class="field"><span>Nama</span><input type="text" name="name" value="${esc(s.persona.name)}" required/></label>
          <label class="field"><span>Jabatan</span><input type="text" name="title" value="${esc(s.persona.title)}" required/></label></div>
          <button class="btn primary" type="submit">Simpan persona</button>
        </form>
        <div class="card-head" style="margin-top:20px"><div><h3>Data perusahaan</h3><p class="sub">Muncul di prompt, invoice, kwitansi, dan pricelist.</p></div></div>
        <form id="companyForm">
          <label class="field"><span>Nama perusahaan</span><input type="text" name="name" value="${esc(s.company.name)}"/></label>
          <div class="row"><label class="field"><span>Nama singkat</span><input type="text" name="shortName" value="${esc(s.company.shortName)}"/></label>
          <label class="field"><span>Lokasi basecamp</span><input type="text" name="location" value="${esc(s.company.location)}"/></label></div>
          <label class="field"><span>Bidang usaha</span><input type="text" name="business" value="${esc(s.company.business)}"/></label>
          <div class="row"><label class="field"><span>WhatsApp kantor</span><input type="text" name="whatsapp" value="${esc(s.company.whatsapp)}"/></label>
          <label class="field"><span>Instagram</span><input type="text" name="instagram" value="${esc(s.company.instagram)}"/></label>
          <label class="field"><span>Email</span><input type="text" name="email" value="${esc(s.company.email)}"/></label></div>
          <button class="btn primary" type="submit">Simpan data perusahaan</button>
        </form>
      </div>
    </div>
    <div class="grid cols-2 section-gap">
      <div class="card">
        <div class="card-head"><div><h3>Pengetahuan operasional (FAQ)</h3><p class="sub">Layanan, wilayah, ketentuan order. Placeholder otomatis: {MIN_HA} {DP_PERSEN} {BANK} {REKENING} {ATAS_NAMA} {BERLAKU_HARI} {LOKASI}. Harga & stok diambil dari menu Produk.</p></div></div>
        <textarea id="faq" rows="20" style="font-family:ui-monospace,Menlo,monospace;font-size:12px">${esc(s.ai.faq)}</textarea>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn primary" id="saveFaq">Simpan FAQ</button><button class="btn" id="resetFaq">Kembalikan default</button></div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Ketentuan komersial & pembayaran</h3><p class="sub">Dipakai untuk hitung DP, invoice, dan jawaban bot.</p></div></div>
        <form id="termsForm">
          <div class="row">
            <label class="field"><span>Minimum order (ha)</span><input type="number" name="minHectare" min="0" value="${s.terms.minHectare}"/></label>
            <label class="field"><span>DP (%)</span><input type="number" name="dpPercent" min="0" max="100" value="${s.terms.dpPercent}"/></label>
            <label class="field"><span>Invoice berlaku (hari)</span><input type="number" name="validityDays" min="1" value="${s.terms.validityDays}"/></label>
          </div>
          <label class="field"><span>Catatan pelunasan</span><textarea name="settlementNote" rows="2">${esc(s.terms.settlementNote)}</textarea></label>
          <div class="row">
            <label class="field"><span>Bank</span><input type="text" name="bank.name" value="${esc(s.terms.bank.name)}"/></label>
            <label class="field"><span>No. rekening</span><input type="text" name="bank.accountNumber" value="${esc(s.terms.bank.accountNumber)}"/></label>
          </div>
          <label class="field"><span>Atas nama</span><input type="text" name="bank.accountHolder" value="${esc(s.terms.bank.accountHolder)}"/></label>
          <button class="btn primary" type="submit">Simpan ketentuan</button>
        </form>
      </div>
    </div>`;
  const save = async (section, body, btn, msg) => run(btn, async () => { await api(`/api/settings/${section}`, { method: "PUT", body }); toast(msg || "Tersimpan"); });
  $("#saveExtra").onclick = (e) => save("ai", { extraInstructions: $("#aiExtra").value }, e.currentTarget, "Arahan AI disimpan");
  $("#saveFaq").onclick = (e) => save("ai", { faq: $("#faq").value }, e.currentTarget, "FAQ disimpan");
  $("#resetFaq").onclick = () => { if (confirm("Ganti isi FAQ dengan versi default? (Belum tersimpan sampai klik Simpan)")) $("#faq").value = defaultFaq; };
  $("#personaForm").onsubmit = (e) => { e.preventDefault(); save("persona", Object.fromEntries(new FormData(e.target)), e.submitter, "Persona disimpan"); };
  $("#companyForm").onsubmit = (e) => { e.preventDefault(); save("company", Object.fromEntries(new FormData(e.target)), e.submitter, "Data perusahaan disimpan"); };
  $("#termsForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    save("terms", {
      minHectare: Number(fd.minHectare), dpPercent: Number(fd.dpPercent), validityDays: Number(fd.validityDays), settlementNote: fd.settlementNote,
      bank: { name: fd["bank.name"], accountNumber: fd["bank.accountNumber"], accountHolder: fd["bank.accountHolder"] },
    }, e.submitter, "Ketentuan disimpan");
  };
  $("#showPrompt").onclick = async () => {
    const { prompt } = await api("/api/prompt");
    modal("System prompt yang dipakai bot saat ini", `<div class="muted small" style="margin-bottom:8px">${fmtNum(prompt.length)} karakter. Disusun otomatis dari persona, produk, FAQ, ketentuan, dan arahan tambahan.</div><pre class="prompt">${esc(prompt)}</pre>`);
  };
}

// ------------------------------------------------------------------ view: stats
async function viewStats(el) {
  const days = state.statsDays || 30;
  const d = await api(`/api/stats?days=${days}`);
  const totals = d.series.reduce((a, r) => ({ leads: a.leads + r.leads, inbound: a.inbound + r.inbound, outbound: a.outbound + r.outbound, invoices: a.invoices + r.invoices, tokens: a.tokens + r.tokens }), { leads: 0, inbound: 0, outbound: 0, invoices: 0, tokens: 0 });
  el.innerHTML = `
    <div class="toolbar"><div class="seg" id="rangeSeg">${[7, 30, 90].map((n) => `<button data-n="${n}" class="${n === days ? "on" : ""}">${n} hari</button>`).join("")}</div><span class="muted small">Semua waktu dalam WIB</span></div>
    <div class="grid kpis">
      <div class="card kpi"><div class="label">Lead baru</div><div class="value num">${fmtNum(totals.leads)}</div><div class="meta">${days} hari terakhir</div></div>
      <div class="card kpi"><div class="label">Pesan masuk</div><div class="value num">${fmtNum(totals.inbound)}</div><div class="meta">${totals.leads ? (totals.inbound / totals.leads).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " pesan per lead" : "&nbsp;"}</div></div>
      <div class="card kpi"><div class="label">Balasan terkirim</div><div class="value num">${fmtNum(totals.outbound)}</div><div class="meta">bot + admin</div></div>
      <div class="card kpi"><div class="label">Invoice dibuat</div><div class="value num">${fmtNum(totals.invoices)}</div><div class="meta">${totals.leads ? pct(totals.invoices / totals.leads) + " dari lead baru" : "&nbsp;"}</div></div>
      <div class="card kpi"><div class="label">Token AI</div><div class="value num">${fmtNum(totals.tokens)}</div><div class="meta">input + output, ${days} hari</div></div>
    </div>
    <div class="grid cols-2 section-gap">
      <div class="card"><h3>Pesan masuk vs balasan</h3><p class="sub">Per hari</p><div id="cMsgs"></div></div>
      <div class="card"><h3>Lead baru & invoice</h3><p class="sub">Per hari</p><div id="cLeads"></div></div>
    </div>
    <div class="grid cols-2 section-gap">
      <div class="card"><h3>Jam ramai chat client</h3><p class="sub">Pesan masuk per hari & jam (30 hari terakhir) - pastikan admin siaga di jam tergelap</p>${heatHtml(d.heatmap)}</div>
      <div class="card"><h3>Corong penjualan</h3><p class="sub">Semua waktu</p>${funnelHtml(d.funnel)}</div>
    </div>
    <div class="grid cols-2 section-gap">
      <div class="card"><h3>Permintaan per unit</h3><p class="sub">Jumlah order/estimasi yang menyebut unit</p>${hbarHtml(d.products.map((p) => ({ label: p.name, value: p.orders })))}
        <div class="table-wrap" style="margin-top:12px"><table class="t"><thead><tr><th>Unit</th><th class="r">Order</th><th class="r">Total ha</th><th class="r">Nilai invoice</th><th class="r">Terbayar</th></tr></thead><tbody>
        ${d.products.map((p) => `<tr><td>${esc(p.name)}</td><td class="r num">${fmtNum(p.orders)}</td><td class="r num">${fmtNum(p.ha)}</td><td class="r num">${rupiahShort(p.value)}</td><td class="r num">${rupiahShort(p.paid)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Belum ada data.</td></tr>`}</tbody></table></div></div>
      <div class="card"><h3>Lokasi lahan terbanyak</h3><p class="sub">Dari data client yang tersimpan</p>${hbarHtml(d.locations.map((l) => ({ label: l.lokasi, value: l.n })))}
        <h3 style="margin-top:20px">Pemakaian AI (30 hari)</h3><p class="sub">Panggilan model per jenis</p>
        <div class="table-wrap"><table class="t"><thead><tr><th>Jenis</th><th class="r">Panggilan</th><th class="r">Token input</th><th class="r">Token output</th></tr></thead><tbody>
        ${d.usage.map((u) => `<tr><td>${esc({ reply: "Balas chat", followup: "Follow-up", analisa: "Analisa lead" }[u.kind] || u.kind)}</td><td class="r num">${fmtNum(u.calls)}</td><td class="r num">${fmtNum(u.input)}</td><td class="r num">${fmtNum(u.output)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Belum ada data (mulai tercatat sejak dashboard dipasang).</td></tr>`}</tbody></table></div></div>
    </div>`;
  timeChart($("#cMsgs"), d.series, [
    { key: "inbound", label: "Pesan masuk", color: "var(--s1)", type: "line" },
    { key: "outbound", label: "Balasan", color: "var(--s2)", type: "line" },
  ]);
  timeChart($("#cLeads"), d.series, [
    { key: "leads", label: "Lead baru", color: "var(--s1)" },
    { key: "invoices", label: "Invoice", color: "var(--s2)" },
  ]);
  bindCellTips(el);
  $$("#rangeSeg button").forEach((b) => (b.onclick = () => { state.statsDays = Number(b.dataset.n); viewStats(el); }));
}

// ------------------------------------------------------------------ view: settings
async function viewSettings(el) {
  const [{ settings: s }] = await Promise.all([api("/api/settings"), loadStatus()]);
  el.innerHTML = `
    <div class="grid cols-2">
      <div class="card" id="waCard"></div>
      <div class="card">
        <div class="card-head"><div><h3>Perilaku bot</h3><p class="sub">Berlaku langsung tanpa restart.</p></div></div>
        <form id="botForm">
          <label class="switch" style="margin-bottom:14px"><input type="checkbox" name="globalEnabled" ${s.bot.globalEnabled ? "checked" : ""}/><span class="track"></span><span><b>Bot membalas otomatis</b> (saklar utama)</span></label>
          <div class="row">
            <label class="field"><span>Follow-up setelah (jam)</span><input type="number" name="followupHours" min="0.1" step="0.5" value="${s.bot.followupHours}"/><div class="hint">Bot menyapa ulang sekali kalau client diam selama ini.</div></label>
            <label class="field"><span>Jeda sebelum membalas (detik)</span><input type="number" name="debounceSeconds" min="0" max="120" value="${s.bot.debounceSeconds}"/><div class="hint">Menggabung chat beruntun supaya terasa manusiawi.</div></label>
          </div>
          <button class="btn primary" type="submit">Simpan</button>
        </form>
        <dl class="kv" style="margin-top:18px">
          <dt>Model AI</dt><dd>${esc(state.status?.model)}</dd>
          <dt>Admin WA</dt><dd>+${esc(state.status?.adminNumber)} (perintah /list /info /off /on /ok tetap jalan)</dd>
          <dt>Uptime</dt><dd>${Math.floor((state.status?.uptimeSec || 0) / 3600)} jam ${Math.floor(((state.status?.uptimeSec || 0) % 3600) / 60)} menit</dd>
          <dt>Memori</dt><dd>${state.status?.memoryMb} MB (proses Node)</dd>
        </dl>
      </div>
    </div>
    <div class="card section-gap">
      <div class="card-head"><div><h3>Log bot</h3><p class="sub">200 baris terakhir data/bot.log</p></div><button class="btn sm" id="reloadLogs">Muat ulang</button></div>
      <div class="log-box" id="logBox">Memuat...</div>
    </div>`;
  renderWaCard();
  $("#botForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    run(e.submitter, async () => {
      await api("/api/settings/bot", { method: "PUT", body: { globalEnabled: e.target.elements.globalEnabled.checked, followupHours: Number(fd.get("followupHours")), debounceSeconds: Number(fd.get("debounceSeconds")) } });
      toast("Pengaturan bot disimpan"); loadStatus();
    });
  };
  const loadLogs = async () => { const { lines } = await api("/api/logs?n=200"); const box = $("#logBox"); if (!box) return; box.textContent = lines.join("\n") || "(kosong)"; box.scrollTop = box.scrollHeight; };
  $("#reloadLogs").onclick = loadLogs;
  loadLogs();
}

function renderWaCard() {
  const card = $("#waCard"); if (!card) return;
  const s = state.status;
  const st = s?.wa.state;
  const body = st === "siap"
    ? `<div class="pill ok"><span class="dot"></span>Tersambung</div><dl class="kv" style="margin-top:12px"><dt>Nomor bot</dt><dd>${esc((s.wa.me || "").replace(/@.*/, "") || "-")}</dd><dt>Sejak</dt><dd>${fmtDateTime(s.wa.readyAt)}</dd></dl>`
    : st === "menunggu_scan"
      ? `<p>Buka WhatsApp di HP bot &rarr; <b>Perangkat tertaut</b> &rarr; <b>Tautkan perangkat</b>, lalu scan kode ini. Kode diperbarui otomatis.</p><div class="qr-box"><img src="/api/wa/qr.svg?t=${Date.now()}" alt="QR WhatsApp"/></div>`
      : `<div class="pill warn"><span class="dot"></span>${esc(st || "memuat")}</div><p class="muted small">Menunggu WhatsApp siap. Halaman ini memperbarui otomatis.</p>`;
  card.innerHTML = `<div class="card-head"><div><h3>Koneksi WhatsApp</h3><p class="sub">Status sesi WhatsApp Web yang dipakai bot</p></div></div>${body}`;
}

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    const me = await api("/api/me");
    state.user = me.user;
  } catch { renderLogin(); return; }
  renderShell();
  await loadStatus();
  api("/api/products").then((p) => (state.products = p)).catch(() => {});
  connectStream();
  window.onhashchange = route;
  route();
  setInterval(loadStatus, 60_000);
}

boot();
