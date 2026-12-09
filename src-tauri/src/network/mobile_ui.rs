pub const MOBILE_MANIFEST_JSON: &str = r##"{
  "name": "JarvisHub Mobile",
  "short_name": "JarvisHub",
  "start_url": "/mobile",
  "scope": "/mobile",
  "display": "standalone",
  "background_color": "#0B0D10",
  "theme_color": "#0B0D10",
  "orientation": "portrait",
  "icons": [
    {
      "src": "/mobile/icon.png",
      "sizes": "256x256",
      "type": "image/png",
      "purpose": "any maskable"
    }
  ]
}"##;

pub const MOBILE_PWA_HTML: &str = r##"<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="JarvisHub" />
  <meta name="theme-color" content="#0B0D10" />
  <link rel="apple-touch-icon" href="/mobile/icon.png" />
  <link rel="icon" type="image/png" href="/mobile/icon.png" />
  <link rel="manifest" href="/mobile/manifest.json" />
  <title>JarvisHub Mobile</title>
  <style>
    :root {
      --bg: #0B0D10;
      --surface: #12151C;
      --elevated: #171B24;
      --border: #1F2430;
      --accent: #38BDF8;
      --cyan: #22D3EE;
      --text: #F1F5F9;
      --muted: #94A3B8;
      --green: #34D399;
      --red: #FB7185;
      --amber: #FBBF24;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
      min-height: 100dvh;
      overflow-x: hidden;
    }
    body {
      display: flex;
      flex-direction: column;
      padding-bottom: env(safe-area-inset-bottom);
    }
    header {
      padding: calc(10px + env(safe-area-inset-top)) 14px 10px;
      background: rgba(18, 21, 28, 0.92);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      position: sticky;
      top: 0;
      z-index: 25;
    }
    .brand { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 10px var(--accent); flex-shrink: 0; }
    .brand-txt { min-width: 0; flex: 1; }
    .title { font-size: 15px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .header-badges { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: var(--accent); white-space: nowrap; }
    .badge.guest { background: rgba(52,211,153,0.14); border-color: rgba(52,211,153,0.35); color: var(--green); }
    .badge.backup { background: rgba(251,191,36,0.14); border-color: rgba(251,191,36,0.35); color: var(--amber); }
    .conn-pill { font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--muted); cursor: pointer; white-space: nowrap; }
    .conn-pill.lan { border-color: rgba(52,211,153,0.4); color: var(--green); background: rgba(52,211,153,0.1); }
    .conn-pill.tailscale { border-color: rgba(56,189,248,0.4); color: var(--accent); background: rgba(56,189,248,0.1); }
    .conn-pill.offline { border-color: rgba(251,113,133,0.4); color: var(--red); background: rgba(251,113,133,0.1); }
    main {
      flex: 1;
      padding: 12px 14px calc(84px + env(safe-area-inset-bottom));
      max-width: 780px;
      width: 100%;
      margin: 0 auto;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 13px;
      margin-bottom: 12px;
      min-width: 0;
    }
    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--elevated);
      color: var(--text);
      border-radius: 10px;
      padding: 10px 13px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-decoration: none;
      white-space: nowrap;
    }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-sm { padding: 7px 10px; font-size: 12px; border-radius: 9px; }
    .btn-primary { background: rgba(56,189,248,0.18); border-color: rgba(56,189,248,0.45); color: #BAE6FD; }
    .btn-danger { background: rgba(251,113,133,0.15); border-color: rgba(251,113,133,0.4); color: #FECDD3; }
    .btn-green { background: rgba(52,211,153,0.16); border-color: rgba(52,211,153,0.4); color: #A7F3D0; }
    .btn-amber { background: rgba(251,191,36,0.15); border-color: rgba(251,191,36,0.4); color: #FDE68A; }
    .input, input[type="text"], input[type="password"], input[type="number"], textarea, select {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 16px;
      line-height: 1.35;
      outline: none;
      min-width: 0;
    }
    .input:focus, textarea:focus, select:focus { border-color: var(--accent); }
    nav.tabs {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: rgba(14, 17, 22, 0.96);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border-top: 1px solid var(--border);
      display: flex;
      padding: 7px 10px calc(8px + env(safe-area-inset-bottom));
      gap: 6px;
      z-index: 30;
    }
    nav.tabs button {
      flex: 1;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      padding: 9px 4px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 600;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    nav.tabs button.active {
      background: rgba(56,189,248,0.14);
      border-color: rgba(56,189,248,0.35);
      color: var(--accent);
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-width: 0; }
    .muted { color: var(--muted); font-size: 12px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); word-break: break-all; }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .pill {
      font-size: 11px;
      padding: 5px 10px;
      border-radius: 9px;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--muted);
      cursor: pointer;
      white-space: nowrap;
    }
    .pill.active { border-color: var(--accent); color: var(--accent); background: rgba(56,189,248,0.12); }
    .deck { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
    .deck::-webkit-scrollbar { display: none; }
    .hub-bar { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; margin-bottom: 10px; scrollbar-width: none; }
    .hub-chip {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px; border-radius: 999px; font-size: 11px; font-weight: 600;
      background: var(--surface); border: 1px solid var(--border); color: var(--muted);
      cursor: pointer; white-space: nowrap; flex-shrink: 0;
    }
    .hub-chip.active { border-color: rgba(56,189,248,0.5); background: rgba(56,189,248,0.14); color: var(--text); }
    .hub-dot { width: 7px; height: 7px; border-radius: 50%; background: #64748B; }
    .hub-dot.on { background: var(--green); box-shadow: 0 0 6px var(--green); }
    .msg { padding: 10px 12px; border-radius: 12px; margin-bottom: 8px; font-size: 14px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }
    .msg.user { background: rgba(56,189,248,0.16); border: 1px solid rgba(56,189,248,0.35); margin-left: 24px; }
    .msg.bot { background: var(--surface); border: 1px solid var(--border); margin-right: 24px; }
    .msg img.shot { width: 100%; border-radius: 10px; margin-top: 8px; border: 1px solid var(--border); }
    .tool-tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 6px; }
    .tool-tag { font-size: 10px; font-family: ui-monospace, monospace; padding: 2px 6px; border-radius: 6px; background: rgba(52,211,153,0.12); border: 1px solid rgba(52,211,153,0.3); color: var(--green); }
    .core-wrap { display: flex; flex-direction: column; align-items: center; padding: 8px 12px 12px; }
    .q-item { padding: 10px 0; border-top: 1px solid var(--border); }
    .q-bar-wrap { height: 6px; width: 100%; background: var(--bg); border-radius: 999px; overflow: hidden; margin-top: 6px; border: 1px solid var(--border); }
    .q-bar { height: 100%; background: linear-gradient(90deg, var(--accent), var(--green)); transition: width 0.15s ease; }
    .q-bar.error { background: var(--red); }
    .hint-box { border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.45; background: rgba(52,211,153,0.08); border: 1px solid rgba(52,211,153,0.3); color: #A7F3D0; margin-top: 10px; }
    .drop-alert {
      border-radius: 12px; padding: 10px 12px; margin-bottom: 10px;
      background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.4);
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    video, audio, img.preview { width: 100%; border-radius: 12px; margin-top: 8px; background: #000; }
    .toast {
      position: fixed; top: calc(62px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
      background: #171B24; border: 1px solid var(--accent); color: var(--text);
      padding: 8px 14px; border-radius: 10px; font-size: 12px; z-index: 60;
      box-shadow: 0 10px 28px rgba(0,0,0,0.5); max-width: 90vw; text-align: center;
    }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="dot" id="wsDot"></div>
      <div class="brand-txt">
        <div class="title">JarvisHub Mobile</div>
        <div id="deviceSub" class="sub">Подключение...</div>
      </div>
    </div>
    <div class="header-badges">
      <button id="connPill" class="conn-pill" title="Проверить связь (LAN / Tailscale)">Сеть...</button>
      <span id="roleBadge" class="badge">Auth</span>
    </div>
  </header>

  <main id="appRoot"></main>

  <nav id="adminTabs" class="tabs hidden">
    <button data-tab="jarvis" class="active">Джарвис</button>
    <button data-tab="projects">Штаб</button>
    <button data-tab="files">Файлы</button>
    <button data-tab="remote">Пульт ПК</button>
  </nav>

  <script>
    const STORAGE_KEY = "jarvis_mobile_token";
    const PIN_STORAGE_KEY = "jarvis_mobile_pin";
    const LAN_URL_KEY = "jarvis_mobile_lan_url";
    const EXT_URL_KEY = "jarvis_mobile_ext_url";
    const HUBS_STORAGE_KEY = "jarvis_mobile_hubs";

    const urlParams = new URLSearchParams(window.location.search);
    const paramToken = urlParams.get("token");
    const paramPin = urlParams.get("pin");
    const paramLan = urlParams.get("lan");
    const paramExt = urlParams.get("ext");
    let paramsChanged = false;
    if (paramToken) {
      localStorage.setItem(STORAGE_KEY, paramToken.trim());
      urlParams.delete("token");
      paramsChanged = true;
    }
    if (paramPin) {
      localStorage.setItem(PIN_STORAGE_KEY, paramPin.trim());
      urlParams.delete("pin");
      paramsChanged = true;
    }
    if (paramLan) {
      localStorage.setItem(LAN_URL_KEY, paramLan.trim().replace(/\/+$/, ""));
      urlParams.delete("lan");
      paramsChanged = true;
    }
    if (paramExt) {
      localStorage.setItem(EXT_URL_KEY, paramExt.trim().replace(/\/+$/, ""));
      urlParams.delete("ext");
      paramsChanged = true;
    }
    if (paramsChanged) {
      const cleanUrl = window.location.pathname + (urlParams.toString() ? "?" + urlParams.toString() : "");
      history.replaceState({}, "", cleanUrl);
    }

    let authToken = localStorage.getItem(STORAGE_KEY) || "";
    let pairingPin = localStorage.getItem(PIN_STORAGE_KEY) || "";
    let lanUrl = localStorage.getItem(LAN_URL_KEY) || "";
    let extUrl = localStorage.getItem(EXT_URL_KEY) || "";
    let activeBaseUrl = window.location.origin;
    let connMode = "lan";
    let lastPingMs = null;

    let hubsList = [];
    try { hubsList = JSON.parse(localStorage.getItem(HUBS_STORAGE_KEY) || "[]"); } catch { hubsList = []; }
    if (!Array.isArray(hubsList)) hubsList = [];

    let identity = null;
    let activeTab = "jarvis";
    let localTree = null;
    let peersList = [];
    let discoveredPeers = [];
    let selectedPeerId = null;
    let remoteCache = [];
    let hardwareStats = null;
    let accessProfiles = [];
    let projectsList = [];
    let memoriesList = [];
    let mobileDrops = [];
    let latestDropBanner = null;
    let syncedClipboardText = "";

    let jarvisCoreMode = "idle";
    let threadsList = [];
    let activeThreadId = "";
    let jarvisChat = [];
    let selectedFilterNode = null;
    let activeMediaItem = null;
    let wsConn = null;
    let wsReconnectTimer = null;

    let uploadQueue = [];
    let selectedUploadNodeId = "";
    let uploadRunning = false;
    let dropQueue = [];
    let dropRunning = false;

    function showToast(msg) {
      const existing = document.querySelector(".toast");
      if (existing) existing.remove();
      const el = document.createElement("div");
      el.className = "toast";
      el.textContent = msg;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3400);
    }

    function escapeHtml(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return "0 Б";
      if (bytes < 1024) return bytes + " Б";
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " КБ";
      if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
      return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " ГБ";
    }

    function saveHubs() {
      try { localStorage.setItem(HUBS_STORAGE_KEY, JSON.stringify(hubsList.slice(0, 8))); } catch {}
    }

    function upsertHubRecord(rec) {
      const cleanUrl = (rec.url || "").trim().replace(/\/+$/, "");
      if (!cleanUrl) return;
      const idx = hubsList.findIndex((h) => h.url === cleanUrl);
      const next = {
        name: rec.name || "JarvisHub",
        os: rec.os || "",
        url: cleanUrl,
        extUrl: rec.extUrl || "",
        token: rec.token || authToken,
        pin: rec.pin || pairingPin,
        online: rec.online !== undefined ? rec.online : true,
        rttMs: rec.rttMs ?? null,
      };
      if (idx >= 0) {
        hubsList[idx] = { ...hubsList[idx], ...next };
      } else {
        hubsList.unshift(next);
      }
      saveHubs();
    }

    function updateConnBadge() {
      const pill = document.getElementById("connPill");
      if (!pill) return;
      const msTxt = lastPingMs != null ? ` • ${lastPingMs}ms` : "";
      if (connMode === "lan") {
        pill.textContent = "🟢 LAN" + msTxt;
        pill.className = "conn-pill lan";
      } else if (connMode === "tailscale") {
        pill.textContent = "🔵 TS" + msTxt;
        pill.className = "conn-pill tailscale";
      } else {
        pill.textContent = "🔴 Офлайн";
        pill.className = "conn-pill offline";
      }
    }

    function classifyEndpoint(url) {
      const clean = (url || "").toLowerCase();
      if (extUrl && clean === extUrl.toLowerCase()) return "tailscale";
      if (/\.ts\.net|\/\/100\./.test(clean)) return "tailscale";
      return "lan";
    }

    async function pingUrl(baseUrl, timeoutMs) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const t0 = performance.now();
      try {
        const res = await fetch(baseUrl + "/api/ping", { signal: ctrl.signal, cache: "no-store" });
        if (!res.ok) return null;
        return Math.max(1, Math.round(performance.now() - t0));
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    }

    async function resolveActiveEndpoint() {
      const candidates = [];
      const pushCand = (url, mode) => {
        const clean = (url || "").trim().replace(/\/+$/, "");
        if (!clean || candidates.some((c) => c.url === clean)) return;
        candidates.push({ url: clean, mode: mode || classifyEndpoint(clean) });
      };

      pushCand(activeBaseUrl, classifyEndpoint(activeBaseUrl));
      if (lanUrl) pushCand(lanUrl, "lan");
      pushCand(window.location.origin, classifyEndpoint(window.location.origin));
      if (extUrl) pushCand(extUrl, "tailscale");

      for (const c of candidates) {
        const timeout = c.mode === "lan" ? 1600 : 2800;
        const rtt = await pingUrl(c.url, timeout);
        if (rtt !== null) {
          activeBaseUrl = c.url;
          connMode = c.mode;
          lastPingMs = rtt;
          updateConnBadge();
          return true;
        }
      }

      connMode = "offline";
      lastPingMs = null;
      updateConnBadge();
      return false;
    }

    async function pingAllKnownHubs() {
      await Promise.all(
        hubsList.map(async (h) => {
          const rtt = await pingUrl(h.url, 1400);
          h.online = rtt !== null;
          h.rttMs = rtt;
        })
      );
      saveHubs();
    }

    async function switchActiveHub(hubUrl) {
      const hub = hubsList.find((h) => h.url === hubUrl);
      if (!hub) return;
      showToast(`Переключение на ${hub.name}...`);
      activeBaseUrl = hub.url;
      lanUrl = hub.url;
      if (hub.extUrl) extUrl = hub.extUrl;
      if (hub.token) authToken = hub.token;
      if (hub.pin) pairingPin = hub.pin;
      localStorage.setItem(LAN_URL_KEY, lanUrl);
      if (authToken) localStorage.setItem(STORAGE_KEY, authToken);
      if (pairingPin) localStorage.setItem(PIN_STORAGE_KEY, pairingPin);
      closeWebSocket();
      await boot();
    }

    document.getElementById("connPill").onclick = async () => {
      showToast("Проверка связи (Wi-Fi / Tailscale)...");
      const ok = await resolveActiveEndpoint();
      if (ok) connectWebSocket();
      showToast(ok ? (connMode === "lan" ? `Локально (${lastPingMs}ms)` : `Tailscale (${lastPingMs}ms)`) : "Хаб недоступен (Офлайн)");
    };

    async function api(path, opts = {}, customBase) {
      const headers = new Headers(opts.headers || {});
      if (authToken) headers.set("Authorization", "Bearer " + authToken);
      if (pairingPin) headers.set("x-jarvis-pin", pairingPin);
      const base = customBase !== undefined ? customBase : (activeBaseUrl || "");
      let res;
      try {
        res = await fetch(base + path, { ...opts, headers });
      } catch (firstErr) {
        if (customBase !== undefined) throw firstErr;
        const switched = await resolveActiveEndpoint();
        if (!switched) throw firstErr;
        res = await fetch((activeBaseUrl || "") + path, { ...opts, headers });
      }
      if (!res.ok) {
        let errText = res.statusText;
        try {
          const j = await res.json();
          if (j.error) errText = j.error;
        } catch {}
        throw new Error(errText || ("HTTP " + res.status));
      }
      const ct = res.headers.get("content-type") || "";
      return ct.includes("application/json") ? res.json() : res.text();
    }

    function closeWebSocket() {
      if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
      if (wsConn) { try { wsConn.close(); } catch {} wsConn = null; }
    }

    function connectWebSocket() {
      if (!authToken || !identity || identity.role !== "admin") return;
      if (wsConn && (wsConn.readyState === WebSocket.OPEN || wsConn.readyState === WebSocket.CONNECTING)) return;
      try {
        const base = activeBaseUrl || window.location.origin;
        const wsBase = base.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
        const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(authToken)}`);
        wsConn = ws;
        ws.onopen = () => {
          const dot = document.getElementById("wsDot");
          if (dot) dot.style.background = "var(--green)";
        };
        ws.onmessage = async (ev) => {
          const raw = ev.data || "";
          if (raw === "tree_changed") {
            try { localTree = await api("/api/tree"); if (activeTab === "files") renderAdminTab(); } catch {}
            return;
          }
          if (raw === "clipboard_received") {
            showToast("📋 Буфер обмена синхронизирован");
            return;
          }
          try {
            const msg = JSON.parse(raw);
            if (msg.type === "mobile_drop_pushed" && msg.drop) {
              mobileDrops.unshift(msg.drop);
              latestDropBanner = msg.drop;
              showToast(`📥 Файл с ПК: ${msg.drop.name}`);
              renderAdminTab();
            } else if (msg.type === "threads_updated") {
              await loadSyncedThreads();
              if (activeTab === "jarvis") renderAdminTab();
            } else if (msg.type === "memories_updated") {
              await loadSyncedMemories();
              if (activeTab === "remote") renderAdminTab();
            }
          } catch {}
        };
        ws.onclose = () => {
          const dot = document.getElementById("wsDot");
          if (dot) dot.style.background = "var(--amber)";
          wsConn = null;
          if (!document.hidden && authToken) {
            wsReconnectTimer = setTimeout(() => { void resolveActiveEndpoint().then(() => connectWebSocket()); }, 3500);
          }
        };
      } catch {}
    }

    function renderTokenGate(errorMsg = "") {
      closeWebSocket();
      document.getElementById("adminTabs").classList.add("hidden");
      document.getElementById("roleBadge").textContent = "Вход";
      document.getElementById("deviceSub").textContent = "Требуется PIN или QR-токен";
      const root = document.getElementById("appRoot");
      root.innerHTML = `
        <div class="card">
          <div style="font-weight:700;font-size:15px;margin-bottom:6px;">Подключение к JarvisHub</div>
          <div class="muted" style="margin-bottom:12px;">Отсканируйте QR-код на компьютере или введите 6-значный PIN с экрана JarvisHub.</div>
          ${errorMsg ? `<div style="color:var(--red);font-size:12px;margin-bottom:10px;">${escapeHtml(errorMsg)}</div>` : ""}

          <div style="padding:10px;border-radius:10px;background:var(--bg);border:1px solid var(--border);margin-bottom:12px;">
            <div style="font-size:12px;font-weight:600;margin-bottom:8px;color:var(--amber);">⚡ Быстрый вход по 6-значному PIN</div>
            <label class="muted">Адрес компьютера (LAN / Tailscale)</label>
            <input id="pinHostInput" class="input" style="margin:4px 0 8px;" placeholder="http://192.168.1.x:47821" value="${escapeHtml(lanUrl || window.location.origin)}" />
            <label class="muted">PIN-код спаривания</label>
            <input id="pinOnlyInput" class="input" inputmode="numeric" maxlength="6" style="margin:4px 0 10px;letter-spacing:0.25em;font-weight:700;" placeholder="123456" value="${escapeHtml(pairingPin)}" />
            <button id="pairPinBtn" class="btn btn-amber" style="width:100%;">Войти по PIN-коду</button>
          </div>

          <details style="margin-top:6px;">
            <summary class="muted" style="cursor:pointer;">Расширенный вход по токену (jhm-...)</summary>
            <div style="margin-top:10px;">
              <label class="muted">Токен доступа</label>
              <input id="tokenInput" class="input" style="margin:4px 0 10px;" placeholder="jhm-..." value="${escapeHtml(authToken)}" />
              <label class="muted">6-значный PIN (для команд ПК)</label>
              <input id="advPinInput" class="input" inputmode="numeric" maxlength="6" style="margin:4px 0 10px;" placeholder="123456" value="${escapeHtml(pairingPin)}" />
              <label class="muted">Адрес дома (Wi-Fi LAN)</label>
              <input id="lanInput" class="input" style="margin:4px 0 10px;" placeholder="http://192.168.1.x:47821" value="${escapeHtml(lanUrl || window.location.origin)}" />
              <label class="muted">Второй адрес (Tailscale — с улицы)</label>
              <input id="extInput" class="input" style="margin:4px 0 12px;" placeholder="http://100.x.y.z:47821" value="${escapeHtml(extUrl)}" />
              <button id="saveTokenBtn" class="btn btn-primary" style="width:100%;">Подключиться по токену</button>
            </div>
          </details>
        </div>
      `;

      document.getElementById("pairPinBtn").onclick = async () => {
        const host = document.getElementById("pinHostInput").value.trim().replace(/\/+$/, "") || window.location.origin;
        const pin = document.getElementById("pinOnlyInput").value.trim();
        if (!pin) { showToast("Введите 6-значный PIN"); return; }
        try {
          const res = await fetch(host + "/api/mobile/pair", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pin, deviceName: navigator.platform || "iPhone / iPad" }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Ошибка PIN");
          authToken = data.token;
          pairingPin = data.pin || pin;
          lanUrl = data.lanUrl || host;
          activeBaseUrl = host;
          if (data.extUrl) extUrl = data.extUrl;
          localStorage.setItem(STORAGE_KEY, authToken);
          localStorage.setItem(PIN_STORAGE_KEY, pairingPin);
          localStorage.setItem(LAN_URL_KEY, lanUrl);
          if (extUrl) localStorage.setItem(EXT_URL_KEY, extUrl);
          showToast("Устройство привязано!");
          await boot();
        } catch (err) {
          showToast(err.message || "Не удалось подключиться по PIN");
        }
      };

      document.getElementById("saveTokenBtn").onclick = () => {
        authToken = document.getElementById("tokenInput").value.trim();
        pairingPin = document.getElementById("advPinInput").value.trim();
        lanUrl = document.getElementById("lanInput").value.trim().replace(/\/+$/, "");
        extUrl = document.getElementById("extInput").value.trim().replace(/\/+$/, "");
        localStorage.setItem(STORAGE_KEY, authToken);
        if (pairingPin) localStorage.setItem(PIN_STORAGE_KEY, pairingPin);
        if (lanUrl) localStorage.setItem(LAN_URL_KEY, lanUrl);
        if (extUrl) localStorage.setItem(EXT_URL_KEY, extUrl);
        boot();
      };
    }

    function isMediaType(name) {
      const ext = (name.split(".").pop() || "").toLowerCase();
      if (["mp4", "mov", "m4v", "webm"].includes(ext)) return "video";
      if (["mp3", "m4a", "wav", "ogg", "flac", "aac"].includes(ext)) return "audio";
      if (["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext)) return "image";
      return "other";
    }

    function streamUrl(itemId) {
      return `${activeBaseUrl || ""}/api/files/${itemId}/stream?token=${encodeURIComponent(authToken)}`;
    }

    function mobileDropUrl(dropId) {
      return `${activeBaseUrl || ""}/api/mobile/drops/${encodeURIComponent(dropId)}?token=${encodeURIComponent(authToken)}`;
    }

    async function loadSyncedThreads() {
      try {
        const res = await api("/api/mobile/threads");
        if (Array.isArray(res.threads) && res.threads.length > 0) {
          threadsList = res.threads;
          activeThreadId = res.activeThreadId || threadsList[0].id;
          const active = threadsList.find((t) => t.id === activeThreadId) || threadsList[0];
          activeThreadId = active.id;
          jarvisChat = (active.messages || []).map((m) => ({
            id: m.id,
            role: m.role === "user" ? "user" : "bot",
            text: m.content || m.text || "",
            imageBase64: m.imageBase64 || null,
            mimeType: m.mimeType || "image/jpeg",
            toolActions: m.toolActions || [],
          }));
        } else if (threadsList.length === 0) {
          const id = "chat-mobile-" + Date.now();
          threadsList = [{ id, title: "Мобильный чат", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }];
          activeThreadId = id;
          jarvisChat = [];
        }
      } catch {}
    }

    async function pushSyncedThreads() {
      try {
        await api("/api/mobile/threads", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ threads: threadsList, activeThreadId }),
        });
      } catch {}
    }

    async function loadSyncedMemories() {
      try {
        const res = await api("/api/mobile/memory?limit=30");
        memoriesList = res.memories || [];
      } catch {}
    }

    async function loadMobileDrops() {
      try {
        const res = await api("/api/mobile/drops");
        mobileDrops = res.drops || [];
      } catch {}
    }

    async function boot() {
      updateConnBadge();
      if (!authToken) {
        renderTokenGate();
        return;
      }
      await resolveActiveEndpoint();
      try {
        identity = await api("/api/auth/me");
        if (identity.lanUrl && !lanUrl) {
          lanUrl = identity.lanUrl;
          localStorage.setItem(LAN_URL_KEY, lanUrl);
        }
        if (identity.extUrl) {
          extUrl = identity.extUrl;
          localStorage.setItem(EXT_URL_KEY, extUrl);
        }
        if (identity.device) {
          upsertHubRecord({
            name: identity.device.hostname,
            os: identity.device.os,
            url: activeBaseUrl || lanUrl || window.location.origin,
            extUrl: extUrl,
            token: authToken,
            pin: pairingPin,
            online: true,
            rttMs: lastPingMs,
          });
        }

        document.getElementById("deviceSub").textContent = `${identity.device.hostname} • ${identity.profileName}`;
        const badge = document.getElementById("roleBadge");
        if (identity.role === "admin") {
          badge.textContent = "Admin";
          badge.className = "badge";
        } else if (identity.role === "backup") {
          badge.textContent = "Backup";
          badge.className = "badge backup";
        } else {
          badge.textContent = "Guest";
          badge.className = "badge guest";
        }

        localTree = await api("/api/tree");
        await loadMobileDrops();
        if (identity.role === "admin") {
          document.getElementById("adminTabs").classList.remove("hidden");
          await Promise.all([refreshAdminData(), loadSyncedThreads(), loadSyncedMemories()]);
          connectWebSocket();
          renderAdminTab();
        } else if (identity.role === "backup") {
          document.getElementById("adminTabs").classList.add("hidden");
          renderBackupPortal();
        } else {
          document.getElementById("adminTabs").classList.add("hidden");
          renderGuestPortal();
        }
      } catch (err) {
        renderTokenGate(err.message);
      }
    }

    setInterval(() => {
      if (authToken && !document.hidden) {
        void resolveActiveEndpoint().then((ok) => { if (ok) connectWebSocket(); });
      }
    }, 15000);
    window.addEventListener("online", () => { if (authToken) void resolveActiveEndpoint().then((ok) => { if (ok) connectWebSocket(); }); });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && authToken) {
        void resolveActiveEndpoint().then(async (ok) => {
          if (ok) {
            connectWebSocket();
            if (identity && identity.role === "admin") {
              await Promise.all([loadMobileDrops(), loadSyncedThreads()]);
              renderAdminTab();
            }
          }
        });
      }
    });

    async function refreshAdminData() {
      try {
        const [peersRes, statsRes, profilesRes, projectsRes] = await Promise.all([
          api("/api/peers"),
          api("/api/stats"),
          api("/api/profiles"),
          api("/api/projects"),
        ]);
        peersList = peersRes.peers || [];
        discoveredPeers = peersRes.discovered || [];
        for (const p of peersList) {
          if (p.lastIp && p.port) {
            upsertHubRecord({
              name: p.deviceName,
              os: p.os,
              url: `http://${p.lastIp}:${p.port}`,
              online: p.status === "online",
            });
          }
        }
        for (const d of discoveredPeers) {
          if (d.ip && d.port) {
            upsertHubRecord({ name: d.hostname, os: d.os, url: `http://${d.ip}:${d.port}`, online: true });
          }
        }
        await pingAllKnownHubs();

        if (!selectedPeerId && peersList.length > 0) selectedPeerId = peersList[0].id;
        if (selectedPeerId) {
          const cacheRes = await api(`/api/peers/${selectedPeerId}/cache`);
          remoteCache = cacheRes.items || [];
        }
        hardwareStats = statsRes;
        accessProfiles = profilesRes.profiles || [];
        projectsList = projectsRes.projects || [];
      } catch {}
    }

    document.querySelectorAll("#adminTabs button").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("#adminTabs button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeTab = btn.dataset.tab;
        renderAdminTab();
      };
    });

    function renderHubSwitcherBar() {
      if (hubsList.length === 0) return "";
      return `
        <div class="hub-bar">
          ${hubsList.map((h) => {
            const active = (activeBaseUrl || "").replace(/\/+$/, "") === h.url;
            return `
              <button class="hub-chip ${active ? "active" : ""}" data-hub="${escapeHtml(h.url)}">
                <span class="hub-dot ${h.online ? "on" : ""}"></span>
                <span>${escapeHtml(h.name)}</span>
                ${h.rttMs != null ? `<span class="muted">${h.rttMs}ms</span>` : ""}
              </button>
            `;
          }).join("")}
        </div>
      `;
    }

    function wireHubSwitcherBar() {
      document.querySelectorAll("[data-hub]").forEach((b) => {
        b.onclick = () => void switchActiveHub(b.dataset.hub);
      });
    }

    function renderIncomingDropBanner() {
      if (!latestDropBanner) return "";
      const dl = mobileDropUrl(latestDropBanner.id);
      return `
        <div class="drop-alert">
          <div style="min-width:0;flex:1;">
            <div style="font-size:12px;font-weight:700;">📥 С компьютера ${escapeHtml(latestDropBanner.senderHostname)}</div>
            <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(latestDropBanner.name)} (${formatBytes(latestDropBanner.sizeBytes)})</div>
          </div>
          <div style="display:flex;gap:6px;shrink:0;">
            <a href="${dl}" download="${escapeHtml(latestDropBanner.name)}" class="btn btn-primary btn-sm">Скачать</a>
            <button id="dismissDropBannerBtn" class="pill">✕</button>
          </div>
        </div>
      `;
    }

    function renderJarvisDropSenderCard() {
      const doneCount = dropQueue.filter((q) => q.status === "done").length;
      const pendingCount = dropQueue.filter((q) => q.status === "pending" || q.status === "error").length;
      return `
        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <div>
              <div style="font-weight:700;font-size:14px;">📤 Отправить на ПК / Mac (JarvisDrop)</div>
              <div class="muted">Сохраняется в ~/Downloads/JarvisDrop на ${escapeHtml(identity?.device?.hostname || "ПК")}</div>
            </div>
            <span class="pill">${connMode === "tailscale" ? "Tailscale" : connMode === "lan" ? "LAN" : "Офлайн"}</span>
          </div>
          <input id="dropFileInput" type="file" multiple class="input" style="margin-bottom:8px;" />
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <button id="startDropBtn" class="btn btn-green" ${dropRunning || pendingCount === 0 ? "disabled" : ""}>
              ${dropRunning ? "Передача..." : `Отправить файлы (${pendingCount})`}
            </button>
            ${doneCount > 0 ? `<button id="clearDropDoneBtn" class="btn btn-sm">Очистить (${doneCount})</button>` : ""}
          </div>
          ${dropQueue.map((it) => `
            <div class="q-item">
              <div class="row">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(it.name)}</div>
                  <div class="muted" id="dtxt-${it.id}">${formatBytes(it.size)} • ${it.status === "done" ? "✅ Доставлено в JarvisDrop" : it.status === "error" ? "❌ " + escapeHtml(it.errorMsg) : it.status === "uploading" ? it.progress + "%" : "В очереди"}</div>
                </div>
              </div>
              <div class="q-bar-wrap"><div id="dprog-${it.id}" class="q-bar ${it.status === "error" ? "error" : ""}" style="width:${it.status === "done" ? 100 : it.progress}%;"></div></div>
            </div>
          `).join("")}
        </div>
      `;
    }

    function wireJarvisDropSenderCard() {
      const input = document.getElementById("dropFileInput");
      if (input) {
        input.onchange = () => {
          const files = Array.from(input.files || []);
          for (const f of files) {
            dropQueue.push({
              id: Date.now() + "_" + Math.random().toString(36).slice(2, 7),
              file: f,
              name: f.name || "drop.bin",
              size: f.size,
              progress: 0,
              status: "pending",
              errorMsg: "",
            });
          }
          input.value = "";
          renderAdminTab();
        };
      }
      const startBtn = document.getElementById("startDropBtn");
      if (startBtn) {
        startBtn.onclick = async () => {
          if (dropRunning) return;
          dropRunning = true;
          renderAdminTab();
          for (const item of dropQueue.filter((q) => q.status === "pending" || q.status === "error")) {
            item.status = "uploading";
            item.progress = 0;
            renderAdminTab();
            await new Promise((resolve) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", (activeBaseUrl || "") + "/api/drop/upload", true);
              xhr.timeout = 120000;
              xhr.setRequestHeader("Authorization", "Bearer " + authToken);
              xhr.setRequestHeader("x-jarvis-relative-path", encodeURIComponent(item.name));
              xhr.setRequestHeader("x-jarvis-size", String(item.size));
              xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable && ev.total > 0) {
                  item.progress = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
                  const bar = document.getElementById("dprog-" + item.id);
                  const txt = document.getElementById("dtxt-" + item.id);
                  if (bar) bar.style.width = item.progress + "%";
                  if (txt) txt.textContent = `${formatBytes(item.size)} • ${item.progress}%`;
                }
              };
              xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                  item.status = "done"; item.progress = 100; item.errorMsg = "";
                } else {
                  item.status = "error"; item.errorMsg = "HTTP " + xhr.status;
                }
                resolve();
              };
              xhr.onerror = () => { item.status = "error"; item.errorMsg = "Обрыв сети"; resolve(); };
              xhr.ontimeout = () => { item.status = "error"; item.errorMsg = "Таймаут"; resolve(); };
              xhr.send(item.file);
            });
          }
          dropRunning = false;
          showToast("Передача JarvisDrop завершена");
          renderAdminTab();
        };
      }
      const clrBtn = document.getElementById("clearDropDoneBtn");
      if (clrBtn) {
        clrBtn.onclick = () => { dropQueue = dropQueue.filter((q) => q.status !== "done"); renderAdminTab(); };
      }
    }

    function renderUploadQueueCard(rerenderFn) {
      const nodes = (localTree && localTree.nodes) || [];
      const bCfg = (identity && identity.backupConfig) || {};
      if (!selectedUploadNodeId) {
        if (bCfg.defaultNodeId) {
          selectedUploadNodeId = String(bCfg.defaultNodeId);
        } else if (nodes.length > 0) {
          selectedUploadNodeId = String(nodes[0].id);
        }
      }

      const doneCount = uploadQueue.filter((q) => q.status === "done").length;
      const pendingOrErrCount = uploadQueue.filter((q) => q.status === "pending" || q.status === "error").length;
      const errorCount = uploadQueue.filter((q) => q.status === "error").length;

      return `
        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <div>
              <div style="font-weight:700;font-size:14px;">Выгрузка фото/видео в хаб / SSD</div>
              ${bCfg.targetDir ? `<div class="mono" style="margin-top:2px;">Папка: ${escapeHtml(bCfg.targetDir)}</div>` : ""}
            </div>
            <span class="pill">${connMode === "tailscale" ? "Tailscale" : connMode === "lan" ? "Wi-Fi" : "Офлайн"}</span>
          </div>

          <div style="display:flex;gap:8px;flex-direction:column;">
            ${nodes.length > 0 ? `
              <select id="uploadNodeId" class="input">
                ${nodes.map((n) => `<option value="${n.id}" ${String(n.id) === String(selectedUploadNodeId) ? "selected" : ""}>${escapeHtml(n.title)}</option>`).join("")}
              </select>
            ` : `<div class="muted">Файлы будут сохранены в папку бэкапа.</div>`}

            <input id="uploadFileInput" type="file" multiple accept="image/*,video/*,*/*" class="input" />

            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="startUploadQueueBtn" class="btn btn-primary" ${uploadRunning || pendingOrErrCount === 0 ? "disabled" : ""}>
                ${uploadRunning ? "Идёт загрузка..." : `Загрузить (${pendingOrErrCount})`}
              </button>
              ${errorCount > 0 ? `<button id="retryFailedBtn" class="btn btn-amber" ${uploadRunning ? "disabled" : ""}>Повторить (${errorCount})</button>` : ""}
              ${doneCount > 0 ? `<button id="clearDoneBtn" class="btn" ${uploadRunning ? "disabled" : ""}>Очистить (${doneCount})</button>` : ""}
            </div>
          </div>

          ${uploadQueue.length > 0 ? `
            <div style="margin-top:12px;">
              ${uploadQueue.map((item) => {
                const statusText =
                  item.status === "done"
                    ? "Сохранено"
                    : item.status === "uploading"
                    ? `Загрузка ${item.progress}%`
                    : item.status === "error"
                    ? `Ошибка: ${item.errorMsg || "обрыв"}`
                    : "В очереди";
                const statusColor =
                  item.status === "done" ? "var(--green)" : item.status === "error" ? "var(--red)" : item.status === "uploading" ? "var(--accent)" : "var(--muted)";
                return `
                  <div class="q-item">
                    <div class="row">
                      <div style="min-width:0;flex:1;">
                        <div style="font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(item.name)}</div>
                        <div class="muted" id="qtxt-${item.id}" style="color:${statusColor};">${formatBytes(item.size)} • ${escapeHtml(statusText)}</div>
                      </div>
                      ${item.status === "error" ? `<button class="pill retryOneBtn" data-qid="${item.id}" ${uploadRunning ? "disabled" : ""}>Повторить</button>` : ""}
                    </div>
                    <div class="q-bar-wrap">
                      <div id="qprog-${item.id}" class="q-bar ${item.status === "error" ? "error" : ""}" style="width:${item.status === "done" ? 100 : item.progress}%;"></div>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          ` : ""}
        </div>
      `;
    }

    function uploadSingleQueueItem(item) {
      return new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        const url = (activeBaseUrl || "") + "/api/backup/upload";
        xhr.open("POST", url, true);
        xhr.timeout = 120000;
        xhr.setRequestHeader("Authorization", "Bearer " + authToken);
        xhr.setRequestHeader("x-jarvis-relative-path", encodeURIComponent(item.name));
        xhr.setRequestHeader("x-jarvis-size", String(item.size));
        if (item.nodeId) xhr.setRequestHeader("x-jarvis-node-id", String(item.nodeId));
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            item.progress = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
            const bar = document.getElementById("qprog-" + item.id);
            const txt = document.getElementById("qtxt-" + item.id);
            if (bar) bar.style.width = item.progress + "%";
            if (txt) txt.textContent = `${formatBytes(item.size)} • Загрузка ${item.progress}%`;
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) { item.status = "done"; item.progress = 100; item.errorMsg = ""; resolve(true); }
          else { item.status = "error"; item.errorMsg = "HTTP " + xhr.status; resolve(false); }
        };
        xhr.onerror = () => { item.status = "error"; item.errorMsg = "Обрыв сети"; resolve(false); };
        xhr.ontimeout = () => { item.status = "error"; item.errorMsg = "Таймаут сети"; resolve(false); };
        xhr.send(item.file);
      });
    }

    async function processUploadQueue(onlyIds, rerenderFn) {
      if (uploadRunning) return;
      uploadRunning = true;
      rerenderFn();
      await resolveActiveEndpoint();
      const targets = uploadQueue.filter((q) => onlyIds ? onlyIds.includes(q.id) : (q.status === "pending" || q.status === "error"));
      for (const item of targets) {
        item.status = "uploading"; item.progress = 0; item.errorMsg = "";
        rerenderFn();
        await uploadSingleQueueItem(item);
        rerenderFn();
      }
      uploadRunning = false;
      try { localTree = await api("/api/tree"); } catch {}
      rerenderFn();
    }

    function wireUploadQueueCard(rerenderFn) {
      const sel = document.getElementById("uploadNodeId");
      if (sel) sel.onchange = () => { selectedUploadNodeId = sel.value; };
      const input = document.getElementById("uploadFileInput");
      if (input) {
        input.onchange = () => {
          for (const f of Array.from(input.files || [])) {
            uploadQueue.push({
              id: Date.now() + "_" + Math.random().toString(36).slice(2, 7),
              file: f, name: f.name || "file.bin", size: f.size,
              nodeId: selectedUploadNodeId || "", progress: 0, status: "pending", errorMsg: "",
            });
          }
          input.value = "";
          rerenderFn();
        };
      }
      const startBtn = document.getElementById("startUploadQueueBtn");
      if (startBtn) startBtn.onclick = () => void processUploadQueue(null, rerenderFn);
      const retryAllBtn = document.getElementById("retryFailedBtn");
      if (retryAllBtn) retryAllBtn.onclick = () => void processUploadQueue(uploadQueue.filter((q) => q.status === "error").map((q) => q.id), rerenderFn);
      const clearBtn = document.getElementById("clearDoneBtn");
      if (clearBtn) clearBtn.onclick = () => { uploadQueue = uploadQueue.filter((q) => q.status !== "done"); rerenderFn(); };
      document.querySelectorAll(".retryOneBtn").forEach((b) => { b.onclick = () => void processUploadQueue([b.dataset.qid], rerenderFn); });
    }

    function drawMiniCore(canvas, mode) {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      let phase = 0;
      function frame() {
        if (!document.body.contains(canvas)) return;
        const size = 104;
        canvas.width = size * 2;
        canvas.height = size * 2;
        ctx.save();
        ctx.scale(2, 2);
        ctx.clearRect(0, 0, size, size);
        phase += mode === "thinking" ? 0.06 : mode === "listening" ? 0.04 : 0.015;
        const cx = size / 2, cy = size / 2;
        const r = 34 + Math.sin(phase * 2) * (mode === "idle" ? 2 : 4);
        ctx.strokeStyle = mode === "listening" ? "#34D399" : "#38BDF8";
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, phase + i * Math.PI / 2, phase + i * Math.PI / 2 + 1.0);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.65, -phase * 1.4, -phase * 1.4 + Math.PI * 1.3);
        ctx.strokeStyle = "rgba(34,211,238,0.65)";
        ctx.stroke();
        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 0.42);
        grad.addColorStop(0, "#E0F2FE");
        grad.addColorStop(1, "rgba(56,189,248,0.1)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }

    async function runMobileAction(action, args = {}) {
      try {
        const res = await api("/api/mobile/action", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, args, pin: pairingPin || null }),
        });
        if (res.imageBase64) {
          jarvisChat.push({
            role: "bot",
            text: res.message || "Снимок экрана ПК",
            imageBase64: res.imageBase64,
            mimeType: res.mimeType || "image/jpeg",
            toolActions: [action],
          });
          activeTab = "jarvis";
          document.querySelectorAll("#adminTabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === "jarvis"));
          renderAdminTab();
        } else {
          showToast(res.message || "Выполнено");
        }
        return res;
      } catch (err) {
        if (String(err.message || "").includes("PIN")) {
          const entered = window.prompt("Введите 6-значный PIN с экрана JarvisHub:", pairingPin || "");
          if (entered && entered.trim()) {
            pairingPin = entered.trim();
            localStorage.setItem(PIN_STORAGE_KEY, pairingPin);
            return runMobileAction(action, args);
          }
        }
        showToast("Ошибка: " + err.message);
        return null;
      }
    }

    function wireDropBanner() {
      const b = document.getElementById("dismissDropBannerBtn");
      if (b) b.onclick = () => { latestDropBanner = null; renderAdminTab(); };
    }

    function renderAdminTab() {
      const root = document.getElementById("appRoot");
      if (activeTab === "jarvis") {
        const coreStatusLabel =
          jarvisCoreMode === "listening"
            ? "Слушаю голосовую команду..."
            : jarvisCoreMode === "thinking"
            ? "Выполняю на " + (identity?.device?.hostname || "ПК") + "..."
            : "Готов • " + (identity?.device?.hostname || "JarvisHub");

        root.innerHTML = `
          ${renderIncomingDropBanner()}
          ${renderHubSwitcherBar()}

          <div class="card" style="padding:10px 12px;">
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
              <select id="threadSelect" class="input" style="padding:6px 10px;">
                ${threadsList.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === activeThreadId ? "selected" : ""}>${escapeHtml(t.title || "Чат")} (${(t.messages || []).length})</option>`).join("")}
              </select>
              <button id="newThreadBtn" class="btn btn-sm btn-primary">+ Новый</button>
            </div>

            <div class="core-wrap">
              <canvas id="mobileCoreCanvas" style="width:104px;height:104px;"></canvas>
              <div class="muted" id="coreStatusText" style="margin-top:4px;font-weight:600;color:${jarvisCoreMode === "listening" ? "var(--green)" : "var(--muted)"};">${escapeHtml(coreStatusLabel)}</div>
            </div>

            <div class="deck">
              <button class="pill qAction" data-act="launch_app" data-app="Google Chrome">🌐 Chrome</button>
              <button class="pill qAction" data-act="launch_app" data-app="Opera">⭕ Opera</button>
              <button class="pill qAction" data-act="capture_screen">📸 Экран ПК</button>
              <button class="pill qAction" data-act="toggle_widget">✨ Мини-Джарвис</button>
              <button class="pill qAction" data-act="open_main">🖥️ Хаб</button>
              <button class="pill" id="pullClipQuickBtn">📥 Буфер ПК</button>
              <button class="pill" data-q="Статус системы">📊 Статус</button>
            </div>
          </div>

          <div id="chatBox">
            ${jarvisChat.map((m) => `
              <div class="msg ${m.role === "user" ? "user" : "bot"}">
                <div>${escapeHtml(m.text)}</div>
                ${m.imageBase64 ? `<img class="shot" src="data:${escapeHtml(m.mimeType || "image/jpeg")};base64,${m.imageBase64}" alt="Экран ПК" />` : ""}
                ${(m.toolActions && m.toolActions.length > 0) ? `<div class="tool-tags">${m.toolActions.map((t) => `<span class="tool-tag">⚡ ${escapeHtml(t)}</span>`).join("")}</div>` : ""}
              </div>
            `).join("") || '<div class="card muted" style="text-align:center;">Отдайте текстовую или голосовую команду для выбранного ПК, либо нажмите быструю кнопку выше.</div>'}
          </div>

          <div class="card" style="display:flex;gap:8px;align-items:center;">
            <button id="micBtn" class="btn ${jarvisCoreMode === "listening" ? "btn-green" : ""}" title="Голосовой ввод">${jarvisCoreMode === "listening" ? "⏹" : "🎤"}</button>
            <input id="jarvisInput" class="input" placeholder="Команда для ${escapeHtml(identity?.device?.hostname || "ПК")}..." />
            <button id="sendJarvisBtn" class="btn btn-primary">→</button>
          </div>
        `;
        wireIncomingAndCommon();
        drawMiniCore(document.getElementById("mobileCoreCanvas"), jarvisCoreMode);

        async function appendAndSyncMessage(role, text, extra = {}) {
          jarvisChat.push({ role, text, ...extra });
          let t = threadsList.find((x) => x.id === activeThreadId);
          if (!t) {
            t = { id: activeThreadId || ("chat-mobile-" + Date.now()), title: text.slice(0, 38), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
            threadsList.unshift(t);
            activeThreadId = t.id;
          }
          if (t.messages.length === 0 && role === "user") {
            t.title = text.slice(0, 40);
          }
          t.messages.push({
            id: "m-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
            role: role === "user" ? "user" : "assistant",
            content: text,
            createdAt: new Date().toISOString(),
          });
          t.updatedAt = new Date().toISOString();
        }

        async function sendPrompt(text) {
          const clean = (text || "").trim();
          if (!clean) return;
          await appendAndSyncMessage("user", clean);
          jarvisCoreMode = "thinking";
          renderAdminTab();
          try {
            const res = await api("/api/jarvis/chat", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ prompt: clean, pin: pairingPin || null }),
            });
            await appendAndSyncMessage("bot", res.reply, {
              imageBase64: res.imageBase64 || null,
              mimeType: res.mimeType || "image/jpeg",
              toolActions: res.toolActions || [],
            });
            void pushSyncedThreads();
            if (res.requiresPin) {
              const entered = window.prompt("Для выполнения команд на ПК введите 6-значный PIN:", pairingPin || "");
              if (entered && entered.trim()) {
                pairingPin = entered.trim();
                localStorage.setItem(PIN_STORAGE_KEY, pairingPin);
              }
            }
          } catch (err) {
            jarvisChat.push({ role: "bot", text: "Ошибка: " + err.message });
          } finally {
            jarvisCoreMode = "idle";
            renderAdminTab();
            window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
          }
        }

        document.getElementById("threadSelect").onchange = (e) => {
          activeThreadId = e.target.value;
          const active = threadsList.find((t) => t.id === activeThreadId);
          jarvisChat = active ? (active.messages || []).map((m) => ({ role: m.role === "user" ? "user" : "bot", text: m.content || "" })) : [];
          renderAdminTab();
        };
        document.getElementById("newThreadBtn").onclick = () => {
          const id = "chat-mobile-" + Date.now();
          threadsList.unshift({ id, title: "Мобильный чат", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] });
          activeThreadId = id;
          jarvisChat = [];
          void pushSyncedThreads();
          renderAdminTab();
        };
        document.querySelectorAll(".qAction").forEach((b) => {
          b.onclick = () => {
            const act = b.dataset.act;
            const args = act === "launch_app" ? { appName: b.dataset.app } : {};
            void runMobileAction(act, args);
          };
        });
        document.getElementById("pullClipQuickBtn").onclick = async () => {
          try {
            const res = await api("/api/clipboard");
            syncedClipboardText = res.text || "";
            if (!syncedClipboardText) { showToast("Буфер ПК пуст"); return; }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(syncedClipboardText).catch(() => {});
            }
            showToast("Скопировано с ПК: " + syncedClipboardText.slice(0, 40));
          } catch (e) { showToast(e.message); }
        };
        document.querySelectorAll("[data-q]").forEach((p) => {
          p.onclick = () => void sendPrompt(p.dataset.q);
        });
        document.getElementById("sendJarvisBtn").onclick = () => void sendPrompt(document.getElementById("jarvisInput").value);
        document.getElementById("jarvisInput").onkeydown = (e) => {
          if (e.key === "Enter") void sendPrompt(e.target.value);
        };
        document.getElementById("micBtn").onclick = () => {
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) { showToast("Web Speech API недоступен — введите текст"); return; }
          const rec = new SR();
          rec.lang = "ru-RU";
          jarvisCoreMode = "listening";
          renderAdminTab();
          rec.onresult = (ev) => {
            const t = ev.results[0][0].transcript;
            void sendPrompt(t);
          };
          rec.onerror = () => { jarvisCoreMode = "idle"; renderAdminTab(); };
          rec.start();
        };
        return;
      }

      if (activeTab === "projects") {
        const statusLabels = { idea: "Идея", development: "В разработке", mvp: "MVP", production: "Продакшн" };
        root.innerHTML = `
          ${renderIncomingDropBanner()}
          ${renderHubSwitcherBar()}
          <div class="card">
            <div class="row" style="margin-bottom:8px;">
              <strong>Штаб / Миссии (${projectsList.length})</strong>
              <button id="refreshProjectsBtn" class="pill">Обновить</button>
            </div>
            <div style="display:flex;gap:8px;margin-bottom:4px;">
              <input id="newProjTitle" class="input" placeholder="Новая миссия / проект..." />
              <button id="addProjBtn" class="btn btn-primary">+</button>
            </div>
          </div>
          ${projectsList.map((p) => {
            const tasks = p.tasks || [];
            const doneCount = tasks.filter((t) => t.done).length;
            return `
              <div class="card">
                <div class="row">
                  <div style="min-width:0;flex:1;">
                    <div style="font-size:14px;font-weight:700;">${escapeHtml(p.title)}</div>
                    <div class="muted">${escapeHtml(p.stack || "Стек не указан")}</div>
                  </div>
                  <span class="badge">${statusLabels[p.status] || p.status}</span>
                </div>
                ${p.description ? `<div class="muted" style="margin-top:6px;">${escapeHtml(p.description)}</div>` : ""}
                <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
                  ${p.githubUrl ? `<a href="${escapeHtml(p.githubUrl)}" target="_blank" class="pill">GitHub</a>` : ""}
                  ${p.deployUrl ? `<a href="${escapeHtml(p.deployUrl)}" target="_blank" class="pill">Сайт</a>` : ""}
                </div>
                ${tasks.length > 0 ? `
                  <div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px;">
                    <div class="muted" style="margin-bottom:6px;">Этапы: ${doneCount}/${tasks.length}</div>
                    ${tasks.map((t) => `
                      <label style="display:flex;align-items:center;gap:8px;padding:3px 0;font-size:13px;cursor:pointer;">
                        <input type="checkbox" class="taskChk" data-pid="${p.id}" data-tid="${escapeHtml(t.id)}" ${t.done ? "checked" : ""} />
                        <span style="${t.done ? "text-decoration:line-through;color:var(--muted);" : ""}">${escapeHtml(t.text)}</span>
                      </label>
                    `).join("")}
                  </div>
                ` : ""}
              </div>
            `;
          }).join("") || '<div class="card muted">Миссий пока нет</div>'}
        `;
        wireIncomingAndCommon();
        document.getElementById("refreshProjectsBtn").onclick = async () => { await refreshAdminData(); renderAdminTab(); };
        document.getElementById("addProjBtn").onclick = async () => {
          const title = document.getElementById("newProjTitle").value.trim();
          if (!title) return;
          try {
            await api("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, status: "idea" }) });
            await refreshAdminData(); renderAdminTab();
          } catch (e) { showToast(e.message); }
        };
        document.querySelectorAll(".taskChk").forEach((chk) => {
          chk.onchange = async () => {
            try {
              await api("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: Number(chk.dataset.pid), toggleTaskId: chk.dataset.tid }) });
              await refreshAdminData(); renderAdminTab();
            } catch (e) { showToast(e.message); }
          };
        });
        return;
      }

      if (activeTab === "files") {
        const localItems = (localTree && localTree.items) || [];
        root.innerHTML = `
          ${renderIncomingDropBanner()}
          ${renderHubSwitcherBar()}
          ${renderJarvisDropSenderCard()}

          <div class="card">
            <div class="row" style="margin-bottom:8px;">
              <strong>📥 Входящие с ПК на телефон (${mobileDrops.length})</strong>
              <button id="refreshDropsBtn" class="pill">Обновить</button>
            </div>
            ${mobileDrops.map((d) => {
              const dl = mobileDropUrl(d.id);
              const isImg = (d.mimeType || "").startsWith("image/");
              return `
                <div style="padding:8px 0;border-top:1px solid var(--border);">
                  <div class="row">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(d.name)}</div>
                      <div class="muted">${formatBytes(d.sizeBytes)} • от ${escapeHtml(d.senderHostname)}</div>
                    </div>
                    <a href="${dl}" download="${escapeHtml(d.name)}" target="_blank" class="btn btn-primary btn-sm">Скачать</a>
                  </div>
                  ${isImg ? `<img class="preview" src="${dl}" alt="${escapeHtml(d.name)}" />` : ""}
                </div>
              `;
            }).join("") || '<div class="muted">Когда на компьютере нажмут «На телефон», файлы сразу появятся здесь.</div>'}
          </div>

          ${renderUploadQueueCard(renderAdminTab)}

          <div class="card">
            <div class="row" style="margin-bottom:8px;">
              <strong>Файлы этого ПК (${localItems.length})</strong>
              <button id="refreshFilesBtn" class="pill">Обновить</button>
            </div>
            ${localItems.slice(0, 40).map((it) => {
              const mtype = isMediaType(it.name);
              return `
                <div style="padding:8px 0;border-top:1px solid var(--border);">
                  <div class="row">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(it.name)}</div>
                      <div class="muted">${escapeHtml(it.nodePath)}</div>
                    </div>
                    ${it.itemType === "file" ? `<button class="pill playBtn" data-id="${it.id}" data-name="${escapeHtml(it.name)}" data-m="${mtype}">Открыть</button>` : `<span class="muted">Папка</span>`}
                  </div>
                </div>
              `;
            }).join("") || '<div class="muted">Пока нет привязанных файлов</div>'}
          </div>

          ${peersList.length > 0 ? `
            <div class="card">
              <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Кэш второго ПК (${remoteCache.length})</div>
              ${remoteCache.slice(0, 30).map((r) => `
                <div style="padding:7px 0;border-top:1px solid var(--border);">
                  <div style="font-size:13px;font-weight:600;">${escapeHtml(r.name)}</div>
                  <div class="mono">${escapeHtml(r.nodePath)} • ${escapeHtml(r.physicalPath)}</div>
                </div>
              `).join("") || '<div class="muted">Кэш пуст</div>'}
            </div>
          ` : ""}
        `;
        wireIncomingAndCommon();
        wireJarvisDropSenderCard();
        wireUploadQueueCard(renderAdminTab);
        document.getElementById("refreshDropsBtn").onclick = async () => { await loadMobileDrops(); renderAdminTab(); };
        document.getElementById("refreshFilesBtn").onclick = async () => { localTree = await api("/api/tree"); await refreshAdminData(); renderAdminTab(); };
        document.querySelectorAll(".playBtn").forEach((b) => { b.onclick = () => openMediaModal(b.dataset.id, b.dataset.name, b.dataset.m); });
        return;
      }

      // Remote PC Control Tab
      const st = hardwareStats || {};
      root.innerHTML = `
        ${renderIncomingDropBanner()}
        ${renderHubSwitcherBar()}

        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>Ресурсы: ${escapeHtml(identity?.device?.hostname || "ПК")}</strong>
            <button id="refreshStatsBtn" class="pill">Обновить</button>
          </div>
          <div class="grid2">
            <div><div class="muted">CPU</div><div style="font-size:16px;font-weight:700;">${st.cpuPercent ?? "-"}%</div></div>
            <div><div class="muted">RAM</div><div style="font-size:16px;font-weight:700;">${st.ramUsedGb ?? "-"} / ${st.ramTotalGb ?? "-"} ГБ</div></div>
            <div><div class="muted">Диск свободно</div><div style="font-size:16px;font-weight:700;">${st.diskFreeGb ?? "-"} ГБ</div></div>
            <div><div class="muted">Батарея</div><div style="font-size:16px;font-weight:700;color:${st.lowBatteryWarning ? "var(--red)" : "var(--text)"}">${st.hasBattery && st.batteryPercent != null ? st.batteryPercent + "%" + (st.isCharging ? " ⚡" : "") : "Сеть"}</div></div>
          </div>
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">🚀 Удалённый запуск на ПК</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <button class="btn btn-sm rAct" data-act="launch_app" data-app="Google Chrome">Chrome</button>
            <button class="btn btn-sm rAct" data-act="launch_app" data-app="Opera">Opera</button>
            <button class="btn btn-sm rAct" data-act="launch_app" data-app="Telegram">Telegram</button>
            <button class="btn btn-sm rAct" data-act="capture_screen">📸 Скриншот</button>
            <button class="btn btn-sm rAct" data-act="toggle_widget">✨ Мини-Джарвис</button>
            <button class="btn btn-sm rAct" data-act="open_main">🖥️ Хаб</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:8px;">
            <input id="remoteUrlInput" class="input" placeholder="Ссылка или поиск Google / YouTube..." />
            <button id="openRemoteUrlBtn" class="btn btn-primary btn-sm">Открыть</button>
          </div>
          <div style="display:flex;gap:8px;">
            <input id="remoteAppInput" class="input" placeholder="Имя программы (VS Code, Winamp...)" />
            <button id="launchCustomAppBtn" class="btn btn-sm">Запуск</button>
          </div>
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">📋 Двусторонний буфер обмена</div>
          <div style="display:flex;gap:8px;margin-bottom:8px;">
            <input id="clipInput" class="input" placeholder="Текст или ссылка на ПК..." />
            <button id="sendClipBtn" class="btn btn-primary btn-sm">На ПК</button>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button id="pullClipBtn" class="btn btn-sm">Забрать с ПК</button>
            ${syncedClipboardText ? `<span class="mono" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(syncedClipboardText)}</span>` : `<span class="muted">Буфер ПК не загружен</span>`}
          </div>
        </div>

        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>🧠 Память UX (${memoriesList.length})</strong>
            <button id="refreshMemBtn" class="pill">Обновить</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:8px;">
            <input id="newMemInput" class="input" placeholder="Запомнить факт или путь..." />
            <button id="addMemBtn" class="btn btn-primary btn-sm">+</button>
          </div>
          ${memoriesList.slice(0, 8).map((m) => `
            <div style="padding:5px 0;border-top:1px solid var(--border);font-size:12px;">
              <span class="pill" style="font-size:10px;padding:1px 6px;">${escapeHtml(m.category)}</span>
              <strong>${escapeHtml(m.memoryKey)}:</strong> <span class="muted">${escapeHtml(m.content)}</span>
            </div>
          `).join("") || '<div class="muted">Записей памяти пока нет</div>'}
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:10px;">Устройства в сети и Wake-on-LAN</div>
          ${peersList.map((p) => `
            <div style="padding:8px 0;border-top:1px solid var(--border);">
              <div class="row">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:13px;font-weight:600;">${escapeHtml(p.deviceName)} (${p.status})</div>
                  <div class="mono">${escapeHtml(p.lastIp)} • MAC: ${escapeHtml(p.macAddress || "не задан")}</div>
                </div>
                <button class="btn btn-green btn-sm wakeBtn" data-id="${p.id}">⚡ WoL</button>
              </div>
            </div>
          `).join("") || '<div class="muted">Вторые ПК не добавлены</div>'}
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:10px;">Сессия и аккаунт Kids</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm kidsBtn" data-min="30">Kids: 30 мин</button>
            <button class="btn btn-primary btn-sm kidsBtn" data-min="60">Kids: 60 мин</button>
            <button class="btn btn-primary btn-sm kidsBtn" data-min="120">Kids: 120 мин</button>
            <button class="btn btn-danger btn-sm" id="lockPcBtn">🔒 Блок ПК</button>
          </div>
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Мобильные профили доступа</div>
          ${accessProfiles.map((pr) => `
            <div class="row" style="padding:8px 0;border-top:1px solid var(--border);">
              <div style="min-width:0;flex:1;">
                <div style="font-size:13px;font-weight:600;">${escapeHtml(pr.name)} (${pr.role})</div>
                <div class="muted">${pr.isActive ? "Активен" : "Заблокирован"}${pr.targetDir ? " • " + escapeHtml(pr.targetDir) : ""}</div>
              </div>
              <button class="pill toggleProfBtn" data-id="${pr.id}" data-active="${pr.isActive ? "0" : "1"}">${pr.isActive ? "Выкл" : "Вкл"}</button>
            </div>
          `).join("")}
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
            <span class="muted">PIN: ${pairingPin ? escapeHtml(pairingPin) : "не задан"}</span>
            <button id="logoutMobileBtn" class="btn btn-danger btn-sm">Сменить токен / PIN</button>
          </div>
        </div>
      `;
      wireIncomingAndCommon();
      document.getElementById("refreshStatsBtn").onclick = async () => { await refreshAdminData(); renderAdminTab(); };
      document.querySelectorAll(".rAct").forEach((b) => {
        b.onclick = () => void runMobileAction(b.dataset.act, b.dataset.app ? { appName: b.dataset.app } : {});
      });
      document.getElementById("openRemoteUrlBtn").onclick = () => {
        const q = document.getElementById("remoteUrlInput").value.trim();
        if (q) void runMobileAction("open_url", { query: q });
      };
      document.getElementById("launchCustomAppBtn").onclick = () => {
        const a = document.getElementById("remoteAppInput").value.trim();
        if (a) void runMobileAction("launch_app", { appName: a });
      };
      document.querySelectorAll(".wakeBtn").forEach((b) => {
        b.onclick = async () => {
          try { const r = await api(`/api/peers/${b.dataset.id}/wake`, { method: "POST" }); showToast(r.message || "Magic Packet отправлен"); } catch (e) { showToast(e.message); }
        };
      });
      document.querySelectorAll(".kidsBtn").forEach((b) => {
        b.onclick = async () => {
          try { const r = await api("/api/session/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "unlock_kids", durationMinutes: Number(b.dataset.min) }) }); showToast(r.message); } catch (e) { showToast(e.message); }
        };
      });
      document.getElementById("lockPcBtn").onclick = async () => {
        try { const r = await api("/api/session/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "lock" }) }); showToast(r.message); } catch (e) { showToast(e.message); }
      };
      document.getElementById("sendClipBtn").onclick = async () => {
        const text = document.getElementById("clipInput").value;
        if (!text.trim()) return;
        try {
          await api("/api/clipboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, senderHostname: "iPhone Mobile" }) });
          document.getElementById("clipInput").value = "";
          showToast("Скопировано в буфер ПК");
        } catch (e) { showToast(e.message); }
      };
      document.getElementById("pullClipBtn").onclick = async () => {
        try {
          const res = await api("/api/clipboard");
          syncedClipboardText = res.text || "";
          if (syncedClipboardText && navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(syncedClipboardText).catch(() => {});
          }
          showToast(syncedClipboardText ? "Буфер ПК получен" : "Буфер ПК пуст");
          renderAdminTab();
        } catch (e) { showToast(e.message); }
      };
      document.getElementById("refreshMemBtn").onclick = async () => { await loadSyncedMemories(); renderAdminTab(); };
      document.getElementById("addMemBtn").onclick = async () => {
        const content = document.getElementById("newMemInput").value.trim();
        if (!content) return;
        try {
          await api("/api/mobile/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ category: "fact", key: "mobile_" + Date.now(), content }) });
          document.getElementById("newMemInput").value = "";
          await loadSyncedMemories();
          renderAdminTab();
          showToast("Запомнено в jarvis_memory.db");
        } catch (e) { showToast(e.message); }
      };
      document.querySelectorAll(".toggleProfBtn").forEach((b) => {
        b.onclick = async () => {
          try { await api(`/api/profiles/${b.dataset.id}/toggle`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ isActive: b.dataset.active === "1" }) }); await refreshAdminData(); renderAdminTab(); } catch (e) { showToast(e.message); }
        };
      });
      document.getElementById("logoutMobileBtn").onclick = () => renderTokenGate();
    }

    function wireIncomingAndCommon() {
      wireHubSwitcherBar();
      wireDropBanner();
    }

    function renderBackupPortal() {
      const root = document.getElementById("appRoot");
      const items = (localTree && localTree.items) || [];
      root.innerHTML = `
        ${renderUploadQueueCard(renderBackupPortal)}
        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>Сохранённые файлы (${items.length})</strong>
            <button id="refreshBackupBtn" class="pill">Обновить</button>
          </div>
          ${activeMediaItem ? renderMediaPlayerCard(activeMediaItem, renderBackupPortal) : ""}
          ${items.map((it) => {
            const mt = isMediaType(it.name);
            return `
              <div style="padding:8px 0;border-top:1px solid var(--border);">
                <div class="row">
                  <div style="min-width:0;flex:1;">
                    <div style="font-size:13px;font-weight:600;">${escapeHtml(it.name)}</div>
                    <div class="muted">${escapeHtml(it.nodePath)}</div>
                  </div>
                  ${it.itemType === "file" ? `<button class="btn btn-primary btn-sm guestPlay" data-id="${it.id}" data-name="${escapeHtml(it.name)}" data-m="${mt}">${mt === "image" ? "🖼 Фото" : mt === "video" ? "▶ Видео" : "Открыть"}</button>` : `<span class="muted">Папка</span>`}
                </div>
              </div>
            `;
          }).join("") || '<div class="muted">Пока нет загруженных файлов</div>'}
        </div>
      `;
      wireUploadQueueCard(renderBackupPortal);
      document.getElementById("refreshBackupBtn").onclick = async () => { localTree = await api("/api/tree"); renderBackupPortal(); };
      document.querySelectorAll(".guestPlay").forEach((b) => {
        b.onclick = () => { activeMediaItem = { id: b.dataset.id, name: b.dataset.name, mediaType: b.dataset.m }; renderBackupPortal(); };
      });
    }

    function renderGuestPortal() {
      const root = document.getElementById("appRoot");
      const nodes = (localTree && localTree.nodes) || [];
      const items = (localTree && localTree.items) || [];
      const visibleItems = selectedFilterNode ? items.filter((i) => i.nodeId === selectedFilterNode || i.nodePath.includes(selectedFilterNode)) : items;
      root.innerHTML = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
          <button class="pill ${!selectedFilterNode ? "active" : ""}" data-nid="">Все (${items.length})</button>
          ${nodes.map((n) => `<button class="pill ${selectedFilterNode == n.id ? "active" : ""}" data-nid="${n.id}">${escapeHtml(n.title)}</button>`).join("")}
        </div>
        ${activeMediaItem ? renderMediaPlayerCard(activeMediaItem, renderGuestPortal) : ""}
        ${visibleItems.map((it) => {
          const mt = isMediaType(it.name);
          return `
            <div class="card row">
              <div style="min-width:0;flex:1;">
                <div style="font-size:14px;font-weight:600;">${escapeHtml(it.name)}</div>
                <div class="muted">${escapeHtml(it.nodePath)}</div>
              </div>
              ${it.itemType === "file" ? `<button class="btn btn-primary btn-sm guestPlay" data-id="${it.id}" data-name="${escapeHtml(it.name)}" data-m="${mt}">${mt === "video" ? "▶ Смотреть" : mt === "audio" ? "🎵 Слушать" : mt === "image" ? "🖼 Открыть" : "Скачать"}</button>` : `<span class="muted">Папка</span>`}
            </div>
          `;
        }).join("") || '<div class="card muted">В разрешённых разделах пока пусто</div>'}
      `;
      document.querySelectorAll("[data-nid]").forEach((p) => { p.onclick = () => { selectedFilterNode = p.dataset.nid ? Number(p.dataset.nid) : null; renderGuestPortal(); }; });
      document.querySelectorAll(".guestPlay").forEach((b) => { b.onclick = () => { activeMediaItem = { id: b.dataset.id, name: b.dataset.name, mediaType: b.dataset.m }; renderGuestPortal(); }; });
    }

    function renderMediaPlayerCard(item, rerenderFn) {
      const src = streamUrl(item.id);
      let body = `<a href="${src}" target="_blank" class="btn btn-primary">Открыть файл</a>`;
      if (item.mediaType === "video") body = `<video controls playsinline autoplay src="${src}"></video>`;
      else if (item.mediaType === "audio") body = `<audio controls autoplay src="${src}"></audio>`;
      else if (item.mediaType === "image") body = `<img class="preview" src="${src}" alt="${escapeHtml(item.name)}" />`;
      setTimeout(() => {
        const btn = document.getElementById("closeMediaPreviewBtn");
        if (btn) btn.onclick = () => { activeMediaItem = null; rerenderFn(); };
      }, 0);
      return `<div class="card"><div class="row"><strong>${escapeHtml(item.name)}</strong><button id="closeMediaPreviewBtn" class="pill">Закрыть</button></div>${body}</div>`;
    }

    function openMediaModal(id, name, mediaType) {
      const root = document.getElementById("appRoot");
      const src = streamUrl(id);
      const wrap = document.createElement("div");
      wrap.className = "card";
      wrap.innerHTML = `
        <div class="row"><strong>${escapeHtml(name)}</strong><button class="pill closePreview">Закрыть</button></div>
        ${mediaType === "video" ? `<video controls playsinline autoplay src="${src}"></video>` :
          mediaType === "audio" ? `<audio controls autoplay src="${src}"></audio>` :
          mediaType === "image" ? `<img class="preview" src="${src}" />` :
          `<div style="margin-top:8px;"><a href="${src}" target="_blank" class="btn btn-primary">Скачать / Открыть</a></div>`}
      `;
      wrap.querySelector(".closePreview").onclick = () => wrap.remove();
      root.prepend(wrap);
    }

    boot();
  </script>
</body>
</html>
"##;
