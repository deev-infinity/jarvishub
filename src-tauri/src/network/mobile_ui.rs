pub const MOBILE_MANIFEST_JSON: &str = r##"{
  "name": "JarvisHub Mobile",
  "short_name": "JarvisHub",
  "start_url": "/mobile",
  "display": "standalone",
  "background_color": "#0B0D10",
  "theme_color": "#0B0D10",
  "orientation": "portrait"
}"##;

pub const MOBILE_PWA_HTML: &str = r##"<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#0B0D10" />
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
    .brand { display: flex; align-items: center; gap: 10px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 12px var(--accent); }
    .title { font-size: 15px; font-weight: 700; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: var(--accent); }
    .badge.guest { background: rgba(52,211,153,0.14); border-color: rgba(52,211,153,0.35); color: var(--green); }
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
    .btn-primary { background: rgba(56,189,248,0.18); border-color: rgba(56,189,248,0.45); color: #BAE6FD; }
    .btn-danger { background: rgba(251,113,133,0.15); border-color: rgba(251,113,133,0.4); color: #FECDD3; }
    .btn-green { background: rgba(52,211,153,0.16); border-color: rgba(52,211,153,0.4); color: #A7F3D0; }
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
      <div>
        <div class="title">JarvisHub Mobile</div>
        <div id="deviceSub" class="muted">Подключение...</div>
      </div>
    </div>
    <span id="roleBadge" class="badge">Auth</span>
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
    const urlParams = new URLSearchParams(window.location.search);
    const paramToken = urlParams.get("token");
    if (paramToken) {
      localStorage.setItem(STORAGE_KEY, paramToken.trim());
      urlParams.delete("token");
      const cleanUrl = window.location.pathname + (urlParams.toString() ? "?" + urlParams.toString() : "");
      history.replaceState({}, "", cleanUrl);
    }

    let authToken = localStorage.getItem(STORAGE_KEY) || "";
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
    let selectedGuestNode = null;
    let activeMediaItem = null;

    function showToast(msg) {
      const existing = document.querySelector(".toast");
      if (existing) existing.remove();
      const el = document.createElement("div");
      el.className = "toast";
      el.textContent = msg;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3500);
    }

    async function api(path, opts = {}) {
      const headers = new Headers(opts.headers || {});
      if (authToken) headers.set("Authorization", "Bearer " + authToken);
      const res = await fetch(path, { ...opts, headers });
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
          <input id="tokenInput" class="input" placeholder="jhm-..." value="${escapeHtml(authToken)}" />
          <button id="saveTokenBtn" class="btn btn-primary" style="width:100%;margin-top:10px;">Подключиться</button>
        </div>
      `;
      document.getElementById("saveTokenBtn").onclick = () => {
        authToken = document.getElementById("tokenInput").value.trim();
        localStorage.setItem(STORAGE_KEY, authToken);
        boot();
      };
    }

    function escapeHtml(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function isMediaType(name) {
      const ext = (name.split(".").pop() || "").toLowerCase();
      if (["mp4", "mov", "m4v", "webm"].includes(ext)) return "video";
      if (["mp3", "m4a", "wav", "ogg", "flac", "aac"].includes(ext)) return "audio";
      if (["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext)) return "image";
      return "other";
    }

    function streamUrl(itemId) {
      return `/api/files/${itemId}/stream?token=${encodeURIComponent(authToken)}`;
    }

    async function boot() {
      if (!authToken) {
        renderTokenGate();
        return;
      }
      try {
        identity = await api("/api/auth/me");
        document.getElementById("deviceSub").textContent = `${identity.device.hostname} • ${identity.profileName}`;
        const badge = document.getElementById("roleBadge");
        badge.textContent = identity.role === "admin" ? "Admin" : "Guest";
        badge.className = identity.role === "admin" ? "badge" : "badge guest";

        localTree = await api("/api/tree");
        if (identity.role === "admin") {
          document.getElementById("adminTabs").classList.remove("hidden");
          await refreshAdminData();
          renderAdminTab();
        } else {
          document.getElementById("adminTabs").classList.add("hidden");
          renderGuestPortal();
        }
      } catch (err) {
        renderTokenGate(err.message);
      }
    }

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
            if ("speechSynthesis" in window && res.reply) {
              const u = new SpeechSynthesisUtterance(res.reply);
              u.lang = "ru-RU";
              u.pitch = 0.92;
              u.rate = 1.04;
              const allVoices = window.speechSynthesis.getVoices();
              const customVoice = res.voiceUri
                ? allVoices.find((v) => v.voiceURI === res.voiceUri || v.name === res.voiceUri)
                : null;
              const ruVoices = allVoices.filter((v) => v.lang.toLowerCase().startsWith("ru"));
              const chosen =
                customVoice ||
                ruVoices.find((v) => /юрий|yuri/i.test(v.name)) ||
                ruVoices.find((v) => /dmitry|дмитрий/i.test(v.name)) ||
                ruVoices.find((v) => /pavel|павел/i.test(v.name)) ||
                ruVoices.find((v) => !/milena|милена|irina|ирина|katya|катя|svetlana|светлана|elena|елена|female/i.test(v.name)) ||
                ruVoices[0];
              if (chosen) {
                u.voice = chosen;
                if (chosen.lang) u.lang = chosen.lang;
              }
              window.speechSynthesis.speak(u);
            }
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
        const nodes = (localTree && localTree.nodes) || [];
        root.innerHTML = `
          <div class="card">
            <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Загрузить файл с iPhone на ${escapeHtml(identity.device.hostname)}</div>
            <div style="display:flex;gap:8px;flex-direction:column;">
              <select id="uploadNodeId" class="input">
                ${nodes.map((n) => `<option value="${n.id}">${escapeHtml(n.title)}</option>`).join("")}
              </select>
              <input id="uploadFileInput" type="file" class="input" />
              <button id="uploadBtn" class="btn btn-primary">Загрузить на хаб</button>
            </div>
          </div>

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

        document.getElementById("refreshFilesBtn").onclick = async () => {
          localTree = await api("/api/tree");
          await refreshAdminData();
          renderAdminTab();
        };

        document.getElementById("uploadBtn").onclick = async () => {
          const f = document.getElementById("uploadFileInput").files[0];
          if (!f) { showToast("Выберите файл"); return; }
          const nodeId = document.getElementById("uploadNodeId").value;
          try {
            const res = await fetch("/api/transfer/upload", {
              method: "POST",
              headers: {
                "Authorization": "Bearer " + authToken,
                "x-jarvis-relative-path": encodeURIComponent(f.name).replace(/%2F/g, "/"),
                "x-jarvis-size": String(f.size),
                "x-jarvis-node-id": nodeId,
              },
              body: f,
            });
            if (!res.ok) throw new Error("HTTP " + res.status);
            showToast("Файл загружен на хаб!");
            localTree = await api("/api/tree");
            renderAdminTab();
          } catch (e) {
            showToast("Ошибка загрузки: " + e.message);
          }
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
          <div style="font-weight:600;font-size:13px;margin-bottom:8px;">Гостевые и мобильные профили</div>
          ${accessProfiles.map((pr) => `
            <div class="row" style="padding:8px 0;border-top:1px solid var(--border);">
              <div>
                <div style="font-size:13px;font-weight:600;">${escapeHtml(pr.name)} (${pr.role})</div>
                <div class="muted">${pr.isActive ? "Активен" : "Заблокирован"}</div>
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

    function renderGuestPortal() {
      const root = document.getElementById("appRoot");
      const nodes = (localTree && localTree.nodes) || [];
      const items = (localTree && localTree.items) || [];
      const visibleItems = selectedGuestNode
        ? items.filter((i) => i.nodeId === selectedGuestNode || i.nodePath.includes(selectedGuestNode))
        : items;

      root.innerHTML = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
          <button class="pill ${!selectedGuestNode ? "active" : ""}" data-nid="">Все доступные (${items.length})</button>
          ${nodes.map((n) => `<button class="pill ${selectedGuestNode == n.id ? "active" : ""}" data-nid="${n.id}">${escapeHtml(n.title)}</button>`).join("")}
        </div>
        ${activeMediaItem ? renderMediaPlayerCard(activeMediaItem) : ""}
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
          selectedGuestNode = p.dataset.nid ? Number(p.dataset.nid) : null;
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

    function renderMediaPlayerCard(item) {
      const src = streamUrl(item.id);
      let body = `<a href="${src}" target="_blank" class="btn btn-primary">Открыть файл</a>`;
      if (item.mediaType === "video") {
        body = `<video controls playsinline autoplay src="${src}"></video>`;
      } else if (item.mediaType === "audio") {
        body = `<audio controls autoplay src="${src}"></audio>`;
      } else if (item.mediaType === "image") {
        body = `<img class="preview" src="${src}" alt="${escapeHtml(item.name)}" />`;
      }
      return `
        <div class="card">
          <div class="row">
            <strong>${escapeHtml(item.name)}</strong>
            <button class="pill" onclick="activeMediaItem=null;renderGuestPortal();">Закрыть</button>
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
