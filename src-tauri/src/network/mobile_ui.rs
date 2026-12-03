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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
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
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      padding-bottom: env(safe-area-inset-bottom);
    }
    header {
      padding: calc(12px + env(safe-area-inset-top)) 16px 12px;
      background: rgba(18, 21, 28, 0.9);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 12px var(--accent); flex-shrink: 0; }
    .title { font-size: 15px; font-weight: 700; }
    .header-badges { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: var(--accent); }
    .badge.guest { background: rgba(52,211,153,0.14); border-color: rgba(52,211,153,0.35); color: var(--green); }
    .badge.backup { background: rgba(251,191,36,0.14); border-color: rgba(251,191,36,0.35); color: var(--amber); }
    .conn-pill { font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--muted); cursor: pointer; }
    .conn-pill.lan { border-color: rgba(52,211,153,0.4); color: var(--green); background: rgba(52,211,153,0.1); }
    .conn-pill.tailscale { border-color: rgba(56,189,248,0.4); color: var(--accent); background: rgba(56,189,248,0.1); }
    .conn-pill.offline { border-color: rgba(251,113,133,0.4); color: var(--red); background: rgba(251,113,133,0.1); }
    main { flex: 1; padding: 14px 16px 86px; max-width: 780px; width: 100%; margin: 0 auto; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px;
      margin-bottom: 12px;
    }
    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--elevated);
      color: var(--text);
      border-radius: 10px;
      padding: 10px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary { background: rgba(56,189,248,0.18); border-color: rgba(56,189,248,0.45); color: #BAE6FD; }
    .btn-danger { background: rgba(251,113,133,0.15); border-color: rgba(251,113,133,0.4); color: #FECDD3; }
    .btn-green { background: rgba(52,211,153,0.16); border-color: rgba(52,211,153,0.4); color: #A7F3D0; }
    .btn-amber { background: rgba(251,191,36,0.15); border-color: rgba(251,191,36,0.4); color: #FDE68A; }
    .input {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 14px;
      outline: none;
    }
    .input:focus { border-color: var(--accent); }
    nav.tabs {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: rgba(14, 17, 22, 0.96);
      backdrop-filter: blur(14px);
      border-top: 1px solid var(--border);
      display: flex;
      padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
      gap: 8px;
      z-index: 30;
    }
    nav.tabs button {
      flex: 1;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      padding: 9px 6px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 600;
    }
    nav.tabs button.active {
      background: rgba(56,189,248,0.14);
      border-color: rgba(56,189,248,0.35);
      color: var(--accent);
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .muted { color: var(--muted); font-size: 12px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); word-break: break-all; }
    .grid2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .pill { font-size: 11px; padding: 4px 9px; border-radius: 8px; background: var(--bg); border: 1px solid var(--border); color: var(--muted); cursor: pointer; }
    .pill.active { border-color: var(--accent); color: var(--accent); background: rgba(56,189,248,0.12); }
    .msg { padding: 10px 12px; border-radius: 12px; margin-bottom: 8px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
    .msg.user { background: rgba(56,189,248,0.16); border: 1px solid rgba(56,189,248,0.35); margin-left: 28px; }
    .msg.bot { background: var(--surface); border: 1px solid var(--border); margin-right: 28px; }
    .core-wrap { display: flex; flex-direction: column; align-items: center; padding: 8px 0 12px; }
    .q-item { padding: 10px 0; border-top: 1px solid var(--border); }
    .q-bar-wrap { height: 6px; width: 100%; background: var(--bg); border-radius: 999px; overflow: hidden; margin-top: 6px; border: 1px solid var(--border); }
    .q-bar { height: 100%; background: linear-gradient(90deg, var(--accent), var(--green)); transition: width 0.15s ease; }
    .q-bar.error { background: var(--red); }
    .hint-box { border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.45; background: rgba(52,211,153,0.08); border: 1px solid rgba(52,211,153,0.3); color: #A7F3D0; margin-top: 10px; }
    video, audio, img.preview { width: 100%; border-radius: 12px; margin-top: 8px; background: #000; }
    .toast {
      position: fixed; top: 68px; left: 50%; transform: translateX(-50%);
      background: #171B24; border: 1px solid var(--accent); color: var(--text);
      padding: 8px 14px; border-radius: 10px; font-size: 12px; z-index: 50;
      box-shadow: 0 10px 28px rgba(0,0,0,0.5);
    }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="dot"></div>
      <div style="min-width:0;">
        <div class="title">JarvisHub Mobile</div>
        <div id="deviceSub" class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Подключение...</div>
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
    <button data-tab="projects">Проекты</button>
    <button data-tab="files">Файлы</button>
    <button data-tab="remote">Пульт ПК</button>
  </nav>

  <script>
    const STORAGE_KEY = "jarvis_mobile_token";
    const LAN_URL_KEY = "jarvis_mobile_lan_url";
    const EXT_URL_KEY = "jarvis_mobile_ext_url";

    const urlParams = new URLSearchParams(window.location.search);
    const paramToken = urlParams.get("token");
    const paramLan = urlParams.get("lan");
    const paramExt = urlParams.get("ext");
    let paramsChanged = false;
    if (paramToken) {
      localStorage.setItem(STORAGE_KEY, paramToken.trim());
      urlParams.delete("token");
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
    let lanUrl = localStorage.getItem(LAN_URL_KEY) || "";
    let extUrl = localStorage.getItem(EXT_URL_KEY) || "";
    let activeBaseUrl = window.location.origin;
    let connMode = "lan";

    let identity = null;
    let activeTab = "jarvis";
    let localTree = null;
    let peersList = [];
    let selectedPeerId = null;
    let remoteCache = [];
    let hardwareStats = null;
    let accessProfiles = [];
    let projectsList = [];
    let jarvisCoreMode = "idle";
    let jarvisChat = [];
    let selectedFilterNode = null;
    let activeMediaItem = null;

    let uploadQueue = [];
    let selectedUploadNodeId = "";
    let uploadRunning = false;

    function showToast(msg) {
      const existing = document.querySelector(".toast");
      if (existing) existing.remove();
      const el = document.createElement("div");
      el.className = "toast";
      el.textContent = msg;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3500);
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

    function updateConnBadge() {
      const pill = document.getElementById("connPill");
      if (!pill) return;
      if (connMode === "lan") {
        pill.textContent = "🟢 Локально";
        pill.className = "conn-pill lan";
      } else if (connMode === "tailscale") {
        pill.textContent = "🔵 Tailscale";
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
      try {
        const res = await fetch(baseUrl + "/api/ping", { signal: ctrl.signal, cache: "no-store" });
        return res.ok;
      } catch {
        return false;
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

      if (lanUrl) pushCand(lanUrl, "lan");
      pushCand(window.location.origin, classifyEndpoint(window.location.origin));
      if (extUrl) pushCand(extUrl, "tailscale");

      for (const c of candidates) {
        const timeout = c.mode === "lan" ? 1600 : 2800;
        if (await pingUrl(c.url, timeout)) {
          activeBaseUrl = c.url;
          connMode = c.mode;
          updateConnBadge();
          return true;
        }
      }

      connMode = "offline";
      updateConnBadge();
      return false;
    }

    document.getElementById("connPill").onclick = async () => {
      showToast("Проверка связи (Wi-Fi / Tailscale)...");
      const ok = await resolveActiveEndpoint();
      showToast(ok ? (connMode === "lan" ? "Подключено локально" : "Подключено через Tailscale") : "Хаб недоступен (Офлайн)");
    };

    async function api(path, opts = {}) {
      const headers = new Headers(opts.headers || {});
      if (authToken) headers.set("Authorization", "Bearer " + authToken);
      let res;
      try {
        res = await fetch((activeBaseUrl || "") + path, { ...opts, headers });
      } catch (firstErr) {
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

    function renderTokenGate(errorMsg = "") {
      document.getElementById("adminTabs").classList.add("hidden");
      document.getElementById("roleBadge").textContent = "Нет доступа";
      document.getElementById("deviceSub").textContent = "Требуется QR или токен";
      const root = document.getElementById("appRoot");
      root.innerHTML = `
        <div class="card">
          <div style="font-weight:700;margin-bottom:6px;">Вход в JarvisHub Mobile</div>
          <div class="muted" style="margin-bottom:12px;">Отсканируйте QR-код из приложения на компьютере или вставьте токен <code>jhm-...</code>.</div>
          ${errorMsg ? `<div style="color:var(--red);font-size:12px;margin-bottom:10px;">${escapeHtml(errorMsg)}</div>` : ""}
          <label class="muted">Токен доступа</label>
          <input id="tokenInput" class="input" style="margin:4px 0 10px;" placeholder="jhm-..." value="${escapeHtml(authToken)}" />
          <label class="muted">Адрес дома (Wi-Fi LAN)</label>
          <input id="lanInput" class="input" style="margin:4px 0 10px;" placeholder="http://192.168.1.x:47821" value="${escapeHtml(lanUrl || window.location.origin)}" />
          <label class="muted">Второй адрес (Tailscale — с улицы)</label>
          <input id="extInput" class="input" style="margin:4px 0 12px;" placeholder="http://100.x.y.z:47821" value="${escapeHtml(extUrl)}" />
          <button id="saveTokenBtn" class="btn btn-primary" style="width:100%;">Подключиться</button>
        </div>
      `;
      document.getElementById("saveTokenBtn").onclick = () => {
        authToken = document.getElementById("tokenInput").value.trim();
        lanUrl = document.getElementById("lanInput").value.trim().replace(/\/+$/, "");
        extUrl = document.getElementById("extInput").value.trim().replace(/\/+$/, "");
        localStorage.setItem(STORAGE_KEY, authToken);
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
        if (identity.role === "admin") {
          document.getElementById("adminTabs").classList.remove("hidden");
          await refreshAdminData();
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
      if (authToken) void resolveActiveEndpoint();
    }, 15000);
    window.addEventListener("online", () => { if (authToken) void resolveActiveEndpoint(); });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && authToken) void resolveActiveEndpoint();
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
              <div style="font-weight:700;font-size:14px;">Выгрузка с iPhone на SSD / хаб</div>
              ${bCfg.targetDir ? `<div class="mono" style="margin-top:2px;">Папка назначения: ${escapeHtml(bCfg.targetDir)}</div>` : ""}
            </div>
            <span class="pill">${connMode === "tailscale" ? "Через Tailscale" : connMode === "lan" ? "Через Wi-Fi" : "Офлайн"}</span>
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
              ${errorCount > 0 ? `<button id="retryFailedBtn" class="btn btn-amber" ${uploadRunning ? "disabled" : ""}>Повторить ошибки (${errorCount})</button>` : ""}
              ${doneCount > 0 ? `<button id="clearDoneBtn" class="btn" ${uploadRunning ? "disabled" : ""}>Очистить завершённые (${doneCount})</button>` : ""}
            </div>
          </div>

          ${uploadQueue.length > 0 ? `
            <div style="margin-top:12px;">
              ${uploadQueue.map((item) => {
                const statusText =
                  item.status === "done"
                    ? "Сохранено на SSD"
                    : item.status === "uploading"
                    ? `Загрузка ${item.progress}%`
                    : item.status === "error"
                    ? `Ошибка: ${item.errorMsg || "обрыв связи"}`
                    : "В очереди";
                const statusColor =
                  item.status === "done"
                    ? "var(--green)"
                    : item.status === "error"
                    ? "var(--red)"
                    : item.status === "uploading"
                    ? "var(--accent)"
                    : "var(--muted)";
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

          ${doneCount > 0 ? `
            <div class="hint-box">
              ✅ Загружено файлов: ${doneCount}. Копии проверены по размеру и сохранены на диск/SSD — после просмотра можете безопасно удалить их из галереи / «Файлов» iPhone для освобождения памяти.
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
        if (item.nodeId) {
          xhr.setRequestHeader("x-jarvis-node-id", String(item.nodeId));
        }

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
          if (xhr.status >= 200 && xhr.status < 300) {
            item.status = "done";
            item.progress = 100;
            item.errorMsg = "";
            resolve(true);
          } else {
            let errMsg = "HTTP " + xhr.status;
            try {
              const j = JSON.parse(xhr.responseText);
              if (j.error) errMsg = j.error;
            } catch {}
            item.status = "error";
            item.errorMsg = errMsg;
            resolve(false);
          }
        };

        xhr.onerror = () => {
          item.status = "error";
          item.errorMsg = "Обрыв сети";
          resolve(false);
        };

        xhr.ontimeout = () => {
          item.status = "error";
          item.errorMsg = "Таймаут сети";
          resolve(false);
        };

        xhr.send(item.file);
      });
    }

    async function processUploadQueue(onlyIds, rerenderFn) {
      if (uploadRunning) return;
      uploadRunning = true;
      rerenderFn();

      await resolveActiveEndpoint();
      const targets = uploadQueue.filter((q) =>
        onlyIds ? onlyIds.includes(q.id) : (q.status === "pending" || q.status === "error")
      );

      for (const item of targets) {
        item.status = "uploading";
        item.progress = 0;
        item.errorMsg = "";
        rerenderFn();

        let ok = await uploadSingleQueueItem(item);
        if (!ok && (item.errorMsg === "Обрыв сети" || item.errorMsg === "Таймаут сети")) {
          const switched = await resolveActiveEndpoint();
          if (switched) {
            item.status = "uploading";
            item.progress = 0;
            rerenderFn();
            ok = await uploadSingleQueueItem(item);
          }
        }
        rerenderFn();
      }

      uploadRunning = false;
      try {
        localTree = await api("/api/tree");
      } catch {}
      rerenderFn();
    }

    function wireUploadQueueCard(rerenderFn) {
      const sel = document.getElementById("uploadNodeId");
      if (sel) {
        sel.onchange = () => { selectedUploadNodeId = sel.value; };
      }

      const input = document.getElementById("uploadFileInput");
      if (input) {
        input.onchange = () => {
          const files = Array.from(input.files || []);
          for (const f of files) {
            uploadQueue.push({
              id: Date.now() + "_" + Math.random().toString(36).slice(2, 7),
              file: f,
              name: f.name || "file.bin",
              size: f.size,
              nodeId: selectedUploadNodeId || "",
              progress: 0,
              status: "pending",
              errorMsg: "",
            });
          }
          input.value = "";
          rerenderFn();
        };
      }

      const startBtn = document.getElementById("startUploadQueueBtn");
      if (startBtn) {
        startBtn.onclick = () => void processUploadQueue(null, rerenderFn);
      }

      const retryAllBtn = document.getElementById("retryFailedBtn");
      if (retryAllBtn) {
        retryAllBtn.onclick = () => {
          const errIds = uploadQueue.filter((q) => q.status === "error").map((q) => q.id);
          void processUploadQueue(errIds, rerenderFn);
        };
      }

      const clearBtn = document.getElementById("clearDoneBtn");
      if (clearBtn) {
        clearBtn.onclick = () => {
          uploadQueue = uploadQueue.filter((q) => q.status !== "done");
          rerenderFn();
        };
      }

      document.querySelectorAll(".retryOneBtn").forEach((b) => {
        b.onclick = () => void processUploadQueue([b.dataset.qid], rerenderFn);
      });
    }

    function drawMiniCore(canvas, mode) {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      let phase = 0;
      function frame() {
        if (!document.body.contains(canvas)) return;
        const size = 132;
        canvas.width = size * 2;
        canvas.height = size * 2;
        ctx.save();
        ctx.scale(2, 2);
        ctx.clearRect(0, 0, size, size);
        phase += mode === "thinking" ? 0.06 : mode === "listening" ? 0.04 : 0.015;
        const cx = size / 2, cy = size / 2;
        const r = 42 + Math.sin(phase * 2) * (mode === "idle" ? 2 : 5);
        ctx.strokeStyle = mode === "speaking" ? "#34D399" : "#38BDF8";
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
        const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 0.4);
        grad.addColorStop(0, "#E0F2FE");
        grad.addColorStop(1, "rgba(56,189,248,0.1)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }

    function renderAdminTab() {
      const root = document.getElementById("appRoot");
      if (activeTab === "jarvis") {
        root.innerHTML = `
          <div class="card core-wrap">
            <canvas id="mobileCoreCanvas" style="width:132px;height:132px;"></canvas>
            <div class="muted" id="coreStatusText">Джарвис • Готов к команде</div>
            <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;justify-content:center;">
              <button class="pill" data-q="Статус системы">Статус</button>
              <button class="pill" data-q="Найди проекты">Найти проекты</button>
              <button class="pill" data-q="Разбуди ПК">Разбудить ПК</button>
            </div>
          </div>
          <div id="chatBox">
            ${jarvisChat.map((m) => `<div class="msg ${m.role === "user" ? "user" : "bot"}">${escapeHtml(m.text)}</div>`).join("")}
          </div>
          <div class="card" style="display:flex;gap:8px;align-items:center;">
            <button id="micBtn" class="btn">🎤</button>
            <input id="jarvisInput" class="input" placeholder="Команда Джарвису..." />
            <button id="sendJarvisBtn" class="btn btn-primary">→</button>
          </div>
        `;
        drawMiniCore(document.getElementById("mobileCoreCanvas"), jarvisCoreMode);

        async function sendPrompt(text) {
          if (!text.trim()) return;
          jarvisChat.push({ role: "user", text });
          jarvisCoreMode = "thinking";
          renderAdminTab();
          try {
            const res = await api("/api/jarvis/chat", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ prompt: text }),
            });
            jarvisChat.push({ role: "bot", text: res.reply });
          } catch (err) {
            jarvisChat.push({ role: "bot", text: "Ошибка: " + err.message });
          } finally {
            jarvisCoreMode = "idle";
            renderAdminTab();
          }
        }

        document.querySelectorAll("[data-q]").forEach((p) => {
          p.onclick = () => sendPrompt(p.dataset.q);
        });
        document.getElementById("sendJarvisBtn").onclick = () => sendPrompt(document.getElementById("jarvisInput").value);
        document.getElementById("jarvisInput").onkeydown = (e) => {
          if (e.key === "Enter") sendPrompt(e.target.value);
        };
        document.getElementById("micBtn").onclick = () => {
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) {
            showToast("Web Speech API недоступен — введите текст");
            return;
          }
          const rec = new SR();
          rec.lang = "ru-RU";
          jarvisCoreMode = "listening";
          rec.onresult = (ev) => {
            const t = ev.results[0][0].transcript;
            sendPrompt(t);
          };
          rec.onerror = () => { jarvisCoreMode = "idle"; };
          rec.start();
        };
        return;
      }

      if (activeTab === "projects") {
        const statusLabels = { idea: "Идея", development: "В разработке", mvp: "MVP", production: "Продакшн" };
        root.innerHTML = `
          <div class="card">
            <div class="row" style="margin-bottom:8px;">
              <strong>CRM Проектов (${projectsList.length})</strong>
              <button id="refreshProjectsBtn" class="pill">Обновить</button>
            </div>
            <div style="display:flex;gap:8px;margin-bottom:4px;">
              <input id="newProjTitle" class="input" placeholder="Новый проект..." />
              <button id="addProjBtn" class="btn btn-primary">+</button>
            </div>
          </div>
          ${projectsList.map((p) => {
            const tasks = p.tasks || [];
            const doneCount = tasks.filter((t) => t.done).length;
            return `
              <div class="card">
                <div class="row">
                  <div>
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
                    <div class="muted" style="margin-bottom:6px;">Задачи: ${doneCount}/${tasks.length}</div>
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
          }).join("") || '<div class="card muted">Проектов пока нет</div>'}
        `;

        document.getElementById("refreshProjectsBtn").onclick = async () => {
          await refreshAdminData();
          renderAdminTab();
        };
        document.getElementById("addProjBtn").onclick = async () => {
          const title = document.getElementById("newProjTitle").value.trim();
          if (!title) return;
          try {
            await api("/api/projects", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ title, status: "idea" }),
            });
            await refreshAdminData();
            renderAdminTab();
          } catch (e) { showToast(e.message); }
        };
        document.querySelectorAll(".taskChk").forEach((chk) => {
          chk.onchange = async () => {
            try {
              await api("/api/projects", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ projectId: Number(chk.dataset.pid), toggleTaskId: chk.dataset.tid }),
              });
              await refreshAdminData();
              renderAdminTab();
            } catch (e) { showToast(e.message); }
          };
        });
        return;
      }

      if (activeTab === "files") {
        const localItems = (localTree && localTree.items) || [];
        root.innerHTML = `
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
                    <div>
                      <div style="font-size:13px;font-weight:600;">${escapeHtml(it.name)}</div>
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

        wireUploadQueueCard(renderAdminTab);

        document.getElementById("refreshFilesBtn").onclick = async () => {
          localTree = await api("/api/tree");
          await refreshAdminData();
          renderAdminTab();
        };

        document.querySelectorAll(".playBtn").forEach((b) => {
          b.onclick = () => openMediaModal(b.dataset.id, b.dataset.name, b.dataset.m);
        });
        return;
      }

      // Remote PC Control Tab
      const st = hardwareStats || {};
      root.innerHTML = `
        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>Ресурсы хаба</strong>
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
          <div style="font-weight:600;font-size:13px;margin-bottom:10px;">Управление вторым ПК (WoL)</div>
          ${peersList.map((p) => `
            <div style="padding:8px 0;border-top:1px solid var(--border);">
              <div class="row">
                <div>
                  <div style="font-size:13px;font-weight:600;">${escapeHtml(p.deviceName)} (${p.status})</div>
                  <div class="mono">${escapeHtml(p.lastIp)} • MAC: ${escapeHtml(p.macAddress || "не задан")}</div>
                </div>
                <button class="btn btn-green wakeBtn" data-id="${p.id}">⚡ Включить (WoL)</button>
              </div>
            </div>
          `).join("") || '<div class="muted">Вторые ПК не добавлены</div>'}
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:10px;">Сессия и аккаунт Kids</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <button class="btn btn-primary kidsBtn" data-min="30">Kids: 30 мин</button>
            <button class="btn btn-primary kidsBtn" data-min="60">Kids: 60 мин</button>
            <button class="btn btn-primary kidsBtn" data-min="120">Kids: 120 мин</button>
            <button class="btn btn-danger" id="lockPcBtn">🔒 Заблокировать ПК</button>
          </div>
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Отправить в буфер обмена</div>
          <div style="display:flex;gap:8px;">
            <input id="clipInput" class="input" placeholder="Текст или ссылка..." />
            <button id="sendClipBtn" class="btn btn-primary">Отправить</button>
          </div>
        </div>

        <div class="card">
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Мобильные профили доступа</div>
          ${accessProfiles.map((pr) => `
            <div class="row" style="padding:8px 0;border-top:1px solid var(--border);">
              <div>
                <div style="font-size:13px;font-weight:600;">${escapeHtml(pr.name)} (${pr.role})</div>
                <div class="muted">${pr.isActive ? "Активен" : "Заблокирован"}${pr.targetDir ? " • " + escapeHtml(pr.targetDir) : ""}</div>
              </div>
              <button class="pill toggleProfBtn" data-id="${pr.id}" data-active="${pr.isActive ? "0" : "1"}">${pr.isActive ? "Заблокировать" : "Включить"}</button>
            </div>
          `).join("")}
        </div>
      `;

      document.getElementById("refreshStatsBtn").onclick = async () => { await refreshAdminData(); renderAdminTab(); };
      document.querySelectorAll(".wakeBtn").forEach((b) => {
        b.onclick = async () => {
          try {
            const r = await api(`/api/peers/${b.dataset.id}/wake`, { method: "POST" });
            showToast(r.message || "Magic Packet отправлен");
          } catch (e) { showToast(e.message); }
        };
      });
      document.querySelectorAll(".kidsBtn").forEach((b) => {
        b.onclick = async () => {
          try {
            const r = await api("/api/session/control", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "unlock_kids", durationMinutes: Number(b.dataset.min) }),
            });
            showToast(r.message);
          } catch (e) { showToast(e.message); }
        };
      });
      document.getElementById("lockPcBtn").onclick = async () => {
        try {
          const r = await api("/api/session/control", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "lock" }),
          });
          showToast(r.message);
        } catch (e) { showToast(e.message); }
      };
      document.getElementById("sendClipBtn").onclick = async () => {
        const text = document.getElementById("clipInput").value;
        if (!text.trim()) return;
        try {
          await api("/api/clipboard", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text, senderHostname: "iPhone Mobile" }),
          });
          document.getElementById("clipInput").value = "";
          showToast("Скопировано в буфер хаба");
        } catch (e) { showToast(e.message); }
      };
      document.querySelectorAll(".toggleProfBtn").forEach((b) => {
        b.onclick = async () => {
          try {
            await api(`/api/profiles/${b.dataset.id}/toggle`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ isActive: b.dataset.active === "1" }),
            });
            await refreshAdminData();
            renderAdminTab();
          } catch (e) { showToast(e.message); }
        };
      });
    }

    function renderBackupPortal() {
      const root = document.getElementById("appRoot");
      const items = (localTree && localTree.items) || [];
      root.innerHTML = `
        ${renderUploadQueueCard(renderBackupPortal)}
        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>Сохранённые файлы в разделе (${items.length})</strong>
            <button id="refreshBackupBtn" class="pill">Обновить</button>
          </div>
          ${activeMediaItem ? renderMediaPlayerCard(activeMediaItem, renderBackupPortal) : ""}
          ${items.map((it) => {
            const mt = isMediaType(it.name);
            return `
              <div style="padding:8px 0;border-top:1px solid var(--border);">
                <div class="row">
                  <div>
                    <div style="font-size:13px;font-weight:600;">${escapeHtml(it.name)}</div>
                    <div class="muted">${escapeHtml(it.nodePath)}</div>
                  </div>
                  ${it.itemType === "file" ? `<button class="btn btn-primary guestPlay" data-id="${it.id}" data-name="${escapeHtml(it.name)}" data-m="${mt}">${mt === "image" ? "🖼 Фото" : mt === "video" ? "▶ Видео" : "Открыть"}</button>` : `<span class="muted">Папка</span>`}
                </div>
              </div>
            `;
          }).join("") || '<div class="muted">В этом разделе пока нет загруженных файлов</div>'}
        </div>
      `;

      wireUploadQueueCard(renderBackupPortal);

      document.getElementById("refreshBackupBtn").onclick = async () => {
        localTree = await api("/api/tree");
        renderBackupPortal();
      };
      document.querySelectorAll(".guestPlay").forEach((b) => {
        b.onclick = () => {
          activeMediaItem = { id: b.dataset.id, name: b.dataset.name, mediaType: b.dataset.m };
          renderBackupPortal();
        };
      });
    }

    function renderGuestPortal() {
      const root = document.getElementById("appRoot");
      const nodes = (localTree && localTree.nodes) || [];
      const items = (localTree && localTree.items) || [];
      const visibleItems = selectedFilterNode
        ? items.filter((i) => i.nodeId === selectedFilterNode || i.nodePath.includes(selectedFilterNode))
        : items;

      root.innerHTML = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
          <button class="pill ${!selectedFilterNode ? "active" : ""}" data-nid="">Все доступные (${items.length})</button>
          ${nodes.map((n) => `<button class="pill ${selectedFilterNode == n.id ? "active" : ""}" data-nid="${n.id}">${escapeHtml(n.title)}</button>`).join("")}
        </div>
        ${activeMediaItem ? renderMediaPlayerCard(activeMediaItem, renderGuestPortal) : ""}
        ${visibleItems.map((it) => {
          const mt = isMediaType(it.name);
          return `
            <div class="card row">
              <div>
                <div style="font-size:14px;font-weight:600;">${escapeHtml(it.name)}</div>
                <div class="muted">${escapeHtml(it.nodePath)}</div>
              </div>
              ${it.itemType === "file" ? `<button class="btn btn-primary guestPlay" data-id="${it.id}" data-name="${escapeHtml(it.name)}" data-m="${mt}">${mt === "video" ? "▶ Смотреть" : mt === "audio" ? "🎵 Слушать" : mt === "image" ? "🖼 Открыть" : "Скачать"}</button>` : `<span class="muted">Папка</span>`}
            </div>
          `;
        }).join("") || '<div class="card muted">В разрешённых разделах пока пусто</div>'}
      `;

      document.querySelectorAll("[data-nid]").forEach((p) => {
        p.onclick = () => {
          selectedFilterNode = p.dataset.nid ? Number(p.dataset.nid) : null;
          renderGuestPortal();
        };
      });
      document.querySelectorAll(".guestPlay").forEach((b) => {
        b.onclick = () => {
          activeMediaItem = { id: b.dataset.id, name: b.dataset.name, mediaType: b.dataset.m };
          renderGuestPortal();
        };
      });
    }

    function renderMediaPlayerCard(item, rerenderFn) {
      const src = streamUrl(item.id);
      let body = `<a href="${src}" target="_blank" class="btn btn-primary">Открыть файл</a>`;
      if (item.mediaType === "video") {
        body = `<video controls playsinline autoplay src="${src}"></video>`;
      } else if (item.mediaType === "audio") {
        body = `<audio controls autoplay src="${src}"></audio>`;
      } else if (item.mediaType === "image") {
        body = `<img class="preview" src="${src}" alt="${escapeHtml(item.name)}" />`;
      }
      setTimeout(() => {
        const btn = document.getElementById("closeMediaPreviewBtn");
        if (btn) btn.onclick = () => { activeMediaItem = null; rerenderFn(); };
      }, 0);
      return `
        <div class="card">
          <div class="row">
            <strong>${escapeHtml(item.name)}</strong>
            <button id="closeMediaPreviewBtn" class="pill">Закрыть</button>
          </div>
          ${body}
        </div>
      `;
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
