import {
  detectBrowserKind,
  fetchSyncedThreads,
  loadExtensionConfig,
  pairExtensionWithPin,
  pingHubEndpoint,
  pushExtensionContext,
  pushSyncedThreads,
  runHubAction,
  saveExtensionConfig,
  sendExtensionChat,
  syncPinnedSiteToMemory,
} from "./bridge";
import type {
  BrowserTabSummary,
  ChatMessage,
  ExtensionBridgeStatus,
  ExtensionConfig,
  JarvisThread,
  LayoutPreset,
  PinnedSite,
} from "./types";

function esc(raw: unknown): string {
  return String(raw ?? "").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

let cfg: ExtensionConfig;
let bridgeStatus: ExtensionBridgeStatus | null = null;
let hubPing: { ok: boolean; rttMs: number | null; hostname?: string } = {
  ok: false,
  rttMs: null,
};
let openTabs: BrowserTabSummary[] = [];
let historyItems: chrome.history.HistoryItem[] = [];
let threads: JarvisThread[] = [];
let activeThreadId = "";
let chatMessages: ChatMessage[] = [];
let activeCategory = "Все";
let tabOrHistoryQuery = "";
let showSettingsModal = false;
let isSendingChat = false;
let coreAnimPhase = 0;

function computeGridColumns(): string {
  const cols: string[] = [];
  if (cfg.showLeftCol) {
    cols.push(cfg.layoutPreset === "sites_focus" ? "1.35fr" : "1fr");
  }
  if (cfg.showCenterCol) {
    cols.push("1.25fr");
  }
  if (cfg.showRightCol) {
    cols.push(cfg.layoutPreset === "balanced" ? "1.1fr" : "0.95fr");
  }
  if (cols.length === 0) return "1fr";
  return cols.join(" ");
}

async function refreshTabsAndHistory(): Promise<void> {
  const res = (await chrome.runtime
    .sendMessage<{ ok: boolean; data?: { tabs?: BrowserTabSummary[] } }>({
      type: "jarvis_ext_exec",
      command: "list_tabs",
    })
    .catch(() => null)) as { ok: boolean; data?: { tabs?: BrowserTabSummary[] } } | null;
  openTabs = res?.data?.tabs ?? [];

  try {
    historyItems = await chrome.history.search({
      text: tabOrHistoryQuery.trim(),
      maxResults: 35,
    });
  } catch {
    historyItems = [];
  }
}

async function refreshHubAndThreads(): Promise<void> {
  const [stRes, pingRes] = await Promise.all([
    chrome.runtime
      .sendMessage<{ ok: boolean; status?: ExtensionBridgeStatus }>({
        type: "jarvis_ext_get_status",
      })
      .catch(() => null),
    pingHubEndpoint(cfg.activeHubUrl, 1500),
  ]);
  if (stRes && (stRes as { status?: ExtensionBridgeStatus }).status) {
    bridgeStatus = (stRes as { status: ExtensionBridgeStatus }).status;
  }
  hubPing = pingRes;

  if (cfg.token && pingRes.ok) {
    try {
      const th = await fetchSyncedThreads(cfg);
      if (Array.isArray(th.threads) && th.threads.length > 0) {
        threads = th.threads;
        activeThreadId = th.activeThreadId || th.threads[0].id;
        const found = threads.find((t) => t.id === activeThreadId) ?? threads[0];
        activeThreadId = found.id;
        chatMessages = found.messages ?? [];
        return;
      }
    } catch {
      // ignore if unauthorized
    }
  }

  if (threads.length === 0) {
    const id = `chat-ext-${Date.now()}`;
    threads = [
      {
        id,
        title: "Чат новой вкладки",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [],
      },
    ];
    activeThreadId = id;
    chatMessages = [];
  }
}

function drawMiniOrb(): void {
  const canvas = document.getElementById("ntCoreCanvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const size = 64;
  canvas.width = size * 2;
  canvas.height = size * 2;
  ctx.scale(2, 2);

  function frame(): void {
    const c = document.getElementById("ntCoreCanvas") as HTMLCanvasElement | null;
    if (!c) return;
    ctx!.clearRect(0, 0, size, size);
    coreAnimPhase += isSendingChat ? 0.07 : 0.02;
    const cx = size / 2;
    const cy = size / 2;
    const r = 21 + Math.sin(coreAnimPhase * 2) * (isSendingChat ? 3 : 1.4);
    ctx!.strokeStyle = hubPing.ok ? "#38BDF8" : "#64748B";
    ctx!.lineWidth = 1.8;
    for (let i = 0; i < 3; i++) {
      ctx!.beginPath();
      ctx!.arc(
        cx,
        cy,
        r,
        coreAnimPhase + (i * Math.PI * 2) / 3,
        coreAnimPhase + (i * Math.PI * 2) / 3 + 1.1
      );
      ctx!.stroke();
    }
    const g = ctx!.createRadialGradient(cx, cy, 1, cx, cy, r * 0.45);
    g.addColorStop(0, "#E0F2FE");
    g.addColorStop(1, "rgba(56,189,248,0.12)");
    ctx!.fillStyle = g;
    ctx!.beginPath();
    ctx!.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx!.fill();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function render(): void {
  const root = document.getElementById("newtabRoot");
  if (!root) return;

  const browserLabel = detectBrowserKind() === "opera" ? "Opera" : "Chrome";
  const connText = !cfg.token
    ? `${browserLabel} • Нужен PIN`
    : hubPing.ok
    ? `${hubPing.hostname ?? "JarvisHub"} • ${hubPing.rttMs ?? 1}ms${
        bridgeStatus?.wsConnected ? " • WS" : ""
      }`
    : "Хаб офлайн";

  const categories = [
    "Все",
    ...Array.from(new Set(cfg.pinnedSites.map((s) => s.category || "Работа"))),
  ];
  const visibleSites =
    activeCategory === "Все"
      ? cfg.pinnedSites
      : cfg.pinnedSites.filter((s) => s.category === activeCategory);

  const q = tabOrHistoryQuery.trim().toLowerCase();
  const filteredTabs = q
    ? openTabs.filter(
        (t) =>
          t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)
      )
    : openTabs;
  const filteredHistory = historyItems.slice(0, 28);

  root.innerHTML = `
    <header class="topbar">
      <div class="brand" style="max-width:340px;">
        <div class="dot ${hubPing.ok && bridgeStatus?.wsConnected ? "ok" : cfg.token ? "" : "err"}"></div>
        <div style="min-width:0;">
          <div class="title">JarvisHub Workspace</div>
          <div class="muted truncate" title="${esc(cfg.activeHubUrl)}">${esc(connText)}</div>
        </div>
      </div>

      <div class="search-wrap">
        <input id="globalSearchInput" placeholder="Поиск Google, YouTube или введите URL..." />
        <button id="searchGoogleBtn" class="btn btn-primary" title="Найти в Google">Google</button>
        <button id="searchYtBtn" class="btn" title="Найти на YouTube">YT</button>
      </div>

      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
        <button class="pill ${cfg.showLeftCol ? "active" : ""}" data-col="showLeftCol">Сайты</button>
        <button class="pill ${cfg.showCenterCol ? "active" : ""}" data-col="showCenterCol">Вкладки</button>
        <button class="pill ${cfg.showRightCol ? "active" : ""}" data-col="showRightCol">Джарвис</button>
        <select id="presetSelect" style="width:auto;padding:4px 8px;font-size:11px;">
          <option value="balanced" ${cfg.layoutPreset === "balanced" ? "selected" : ""}>Сетка: Баланс</option>
          <option value="sites_focus" ${cfg.layoutPreset === "sites_focus" ? "selected" : ""}>Сетка: Сайты+</option>
          <option value="no_chat" ${cfg.layoutPreset === "no_chat" ? "selected" : ""}>Сетка: Компакт</option>
        </select>
        <button id="openBridgeModalBtn" class="btn ${cfg.token ? "" : "btn-amber"}">
          ${cfg.token ? "⚙ Мост" : "🔑 Привязать PIN"}
        </button>
      </div>
    </header>

    <main class="dashboard-grid" style="grid-template-columns:${computeGridColumns()};">
      ${
        cfg.showLeftCol
          ? `
        <section class="panel">
          <div class="panel-head">
            <div class="title">Закреплённые сайты (${cfg.pinnedSites.length})</div>
            <div style="display:flex;gap:5px;">
              <button id="syncSitesMemBtn" class="pill" title="Сохранить закладки в jarvis_memory.db">🧠 В память</button>
              <button id="toggleAddSiteBtn" class="btn btn-primary" style="padding:4px 9px;">+</button>
            </div>
          </div>
          <div class="panel-body">
            <div id="addSiteBox" class="hidden" style="padding:10px;border-radius:10px;background:var(--bg);border:1px solid var(--border-hi);margin-bottom:10px;">
              <input id="newSiteTitle" placeholder="Название (например, Notion)" style="margin-bottom:6px;" />
              <input id="newSiteUrl" placeholder="https://notion.so" style="margin-bottom:6px;" />
              <div class="row">
                <input id="newSiteCat" placeholder="Категория (Работа, AI...)" value="Работа" style="flex:1;" />
                <button id="saveNewSiteBtn" class="btn btn-green">Добавить</button>
              </div>
            </div>

            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px;">
              ${categories
                .map(
                  (cat) =>
                    `<button class="pill ${cat === activeCategory ? "active" : ""}" data-cat="${esc(cat)}">${esc(cat)}</button>`
                )
                .join("")}
            </div>

            <div class="site-grid">
              ${visibleSites
                .map(
                  (site) => `
                <div class="site-card">
                  <div class="row">
                    <a href="${esc(site.url)}" style="color:var(--text);text-decoration:none;font-weight:700;font-size:12.5px;min-width:0;flex:1;" class="truncate">${esc(site.title)}</a>
                    <button class="pill removeSiteBtn" data-sid="${esc(site.id)}" style="padding:1px 6px;" title="Удалить">×</button>
                  </div>
                  <div class="mono truncate">${esc(site.url.replace(/^https?:\/\//i, ""))}</div>
                  <div class="row">
                    <span class="muted" style="font-size:10px;">${esc(site.category)}</span>
                    <div style="display:flex;gap:3px;">
                      <button class="pill moveSiteUp" data-sid="${esc(site.id)}" style="padding:1px 5px;" title="Выше">↑</button>
                      <button class="pill moveSiteDown" data-sid="${esc(site.id)}" style="padding:1px 5px;" title="Ниже">↓</button>
                    </div>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        </section>
      `
          : ""
      }

      ${
        cfg.showCenterCol
          ? `
        <section class="panel">
          <div class="panel-head">
            <div class="title">Вкладки (${openTabs.length}) и История</div>
            <button id="refreshTabsBtn" class="pill">Обновить</button>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:6px;margin-bottom:10px;">
              <input id="filterTabsInput" value="${esc(tabOrHistoryQuery)}" placeholder="Фильтр по вкладкам и истории..." />
              <button id="groupVisibleTabsBtn" class="btn" title="Сгруппировать найденные вкладки">Сгруппировать</button>
            </div>

            <div class="muted" style="font-weight:600;margin-bottom:6px;">Открытые вкладки (${filteredTabs.length})</div>
            <div style="margin-bottom:14px;">
              ${
                filteredTabs
                  .map(
                    (tab) => `
                <div class="list-item">
                  <div style="min-width:0;flex:1;cursor:pointer;" class="switchTabTrigger" data-tid="${tab.id}">
                    <div style="font-size:12.5px;font-weight:600;" class="truncate">${
                      tab.active ? "● " : ""
                    }${esc(tab.title)}</div>
                    <div class="mono truncate">${esc(tab.url)}</div>
                  </div>
                  <div style="display:flex;gap:4px;shrink:0;">
                    <button class="pill reloadTabBtn" data-tid="${tab.id}" title="Обновить">↻</button>
                    <button class="pill closeTabBtn" data-tid="${tab.id}" title="Закрыть">×</button>
                  </div>
                </div>
              `
                  )
                  .join("") || '<div class="muted">Подходящих вкладок нет</div>'
              }
            </div>

            <div class="muted" style="font-weight:600;margin-bottom:6px;">Недавняя история</div>
            <div>
              ${
                filteredHistory
                  .map(
                    (h) => `
                <div class="list-item">
                  <a href="${esc(h.url ?? "#")}" style="min-width:0;flex:1;text-decoration:none;color:var(--text);">
                    <div style="font-size:12px;font-weight:600;" class="truncate">${esc(h.title || h.url || "Страница")}</div>
                    <div class="mono truncate">${esc(h.url ?? "")}</div>
                  </a>
                </div>
              `
                  )
                  .join("") || '<div class="muted">История пуста</div>'
              }
            </div>
          </div>
        </section>
      `
          : ""
      }

      ${
        cfg.showRightCol
          ? `
        <section class="panel">
          <div class="panel-head">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
              <canvas id="ntCoreCanvas" style="width:32px;height:32px;flex-shrink:0;"></canvas>
              <div style="min-width:0;">
                <div class="title">Джарвис</div>
                <div class="muted truncate">${isSendingChat ? "Думает..." : hubPing.ok ? "Подключён к Хабу" : "Автономный режим"}</div>
              </div>
            </div>
            <div style="display:flex;gap:5px;align-items:center;">
              <select id="ntThreadSel" style="max-width:130px;padding:4px 6px;font-size:11px;">
                ${threads
                  .map(
                    (t) =>
                      `<option value="${esc(t.id)}" ${t.id === activeThreadId ? "selected" : ""}>${esc(t.title)} (${(t.messages ?? []).length})</option>`
                  )
                  .join("")}
              </select>
              <button id="ntNewThreadBtn" class="pill" title="Новый чат">+</button>
            </div>
          </div>

          <div class="panel-body" id="ntChatScroll">
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px;">
              <button class="pill ntQuickAct" data-act="capture_screen">📸 Экран ПК</button>
              <button class="pill ntQuickAct" data-act="toggle_widget">✨ Мини-Джарвис</button>
              <button class="pill ntQuickAct" data-act="open_main">🖥️ Хаб</button>
              <button class="pill" id="ntTabClipBtn">📋 Буфер → ПК</button>
            </div>

            <div class="chat-stream">
              ${
                chatMessages
                  .map(
                    (m) => `
                <div class="msg ${m.role === "user" ? "user" : "bot"}">
                  <div>${esc(m.content)}</div>
                  ${
                    m.imageBase64
                      ? `<img class="shot" src="data:${esc(m.mimeType || "image/jpeg")};base64,${m.imageBase64}" alt="Экран ПК" />`
                      : ""
                  }
                </div>
              `
                  )
                  .join("") ||
                '<div class="muted" style="text-align:center;padding:18px 8px;">Напишите команду для JarvisHub или браузера (например: «Скриншот экрана», «Открой Chrome», «Статус»).</div>'
              }
            </div>
          </div>

          <div style="padding:10px 12px;border-top:1px solid var(--border);display:flex;gap:6px;">
            <input id="ntChatInput" placeholder="Команда или вопрос Джарвису..." />
            <button id="ntSendBtn" class="btn btn-primary" ${isSendingChat ? "disabled" : ""}>→</button>
          </div>
        </section>
      `
          : ""
      }
    </main>

    ${
      showSettingsModal
        ? `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="row" style="margin-bottom:12px;">
            <div class="title" style="font-size:15px;">Подключение к JarvisHub (${esc(browserLabel)})</div>
            <button id="closeSettingsBtn" class="pill">✕</button>
          </div>
          <label class="muted">Адрес локального JarvisHub (LAN / localhost)</label>
          <input id="cfgHubUrl" value="${esc(cfg.activeHubUrl)}" style="margin:4px 0 10px;" placeholder="http://127.0.0.1:47821" />
          <label class="muted">6-значный PIN спаривания с экрана JarvisHub</label>
          <input id="cfgPin" value="${esc(cfg.pin)}" maxlength="6" style="margin:4px 0 10px;letter-spacing:0.2em;font-weight:700;" placeholder="123456" />
          <div style="display:flex;gap:8px;margin-bottom:10px;">
            <button id="pairPinSubmitBtn" class="btn btn-amber" style="flex:1;">Привязаться по PIN</button>
            <button id="reconnectWsBtn" class="btn" style="flex:1;">Переподключить WS</button>
          </div>
          <div id="pairStatusMsg" class="muted"></div>
        </div>
      </div>
    `
        : ""
    }
  `;

  drawMiniOrb();
  wireEvents();
  const chatScroll = document.getElementById("ntChatScroll");
  if (chatScroll) {
    chatScroll.scrollTop = chatScroll.scrollHeight;
  }
}

async function handleSendChat(rawPrompt: string): Promise<void> {
  const clean = rawPrompt.trim();
  if (!clean || isSendingChat) return;
  if (!cfg.token) {
    showSettingsModal = true;
    render();
    return;
  }

  chatMessages.push({
    id: `m-${Date.now()}`,
    role: "user",
    content: clean,
    createdAt: new Date().toISOString(),
  });
  isSendingChat = true;
  render();

  try {
    const res = await sendExtensionChat(cfg, clean);
    chatMessages.push({
      id: `m-${Date.now() + 1}`,
      role: "assistant",
      content: res.reply,
      imageBase64: res.imageBase64 ?? null,
      mimeType: res.mimeType ?? "image/jpeg",
      toolActions: res.toolActions ?? [],
      createdAt: new Date().toISOString(),
    });
    const th = threads.find((t) => t.id === activeThreadId);
    if (th) {
      if (th.messages.length === 0) th.title = clean.slice(0, 38);
      th.messages = [...chatMessages];
      th.updatedAt = new Date().toISOString();
      await pushSyncedThreads(cfg, threads, activeThreadId).catch(() => {});
    }
  } catch (err) {
    chatMessages.push({
      role: "assistant",
      content: `Ошибка: ${err instanceof Error ? err.message : String(err)}`,
    });
  } finally {
    isSendingChat = false;
    render();
  }
}

function wireEvents(): void {
  const searchInput = document.getElementById("globalSearchInput") as HTMLInputElement | null;
  const openSearch = (engine: "google" | "youtube"): void => {
    const q = searchInput?.value.trim() ?? "";
    if (!q) return;
    const url =
      /^https?:\/\//i.test(q) || (/^[a-z0-9-]+\.[a-z]{2,}/i.test(q) && !q.includes(" "))
        ? /^https?:\/\//i.test(q)
          ? q
          : `https://${q}`
        : engine === "youtube"
        ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
        : `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    window.location.href = url;
  };
  document.getElementById("searchGoogleBtn")?.addEventListener("click", () => openSearch("google"));
  document.getElementById("searchYtBtn")?.addEventListener("click", () => openSearch("youtube"));
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") openSearch("google");
  });

  document.querySelectorAll<HTMLElement>("[data-col]").forEach((btn) => {
    btn.onclick = async () => {
      const key = btn.dataset.col as "showLeftCol" | "showCenterCol" | "showRightCol";
      cfg = await saveExtensionConfig({ [key]: !cfg[key] });
      render();
    };
  });

  const presetSel = document.getElementById("presetSelect") as HTMLSelectElement | null;
  if (presetSel) {
    presetSel.onchange = async () => {
      const preset = presetSel.value as LayoutPreset;
      const patch: Partial<ExtensionConfig> = { layoutPreset: preset };
      if (preset === "no_chat") patch.showRightCol = false;
      else if (preset === "balanced") {
        patch.showLeftCol = true;
        patch.showCenterCol = true;
        patch.showRightCol = true;
      }
      cfg = await saveExtensionConfig(patch);
      render();
    };
  }

  document.getElementById("openBridgeModalBtn")?.addEventListener("click", () => {
    showSettingsModal = true;
    render();
  });
  document.getElementById("closeSettingsBtn")?.addEventListener("click", () => {
    showSettingsModal = false;
    render();
  });

  document.getElementById("pairPinSubmitBtn")?.addEventListener("click", async () => {
    const url = (document.getElementById("cfgHubUrl") as HTMLInputElement).value.trim();
    const pin = (document.getElementById("cfgPin") as HTMLInputElement).value.trim();
    const msgEl = document.getElementById("pairStatusMsg");
    try {
      cfg = await pairExtensionWithPin(url, pin, detectBrowserKind());
      await chrome.runtime.sendMessage({ type: "jarvis_ext_reconnect" }).catch(() => {});
      showSettingsModal = false;
      await refreshHubAndThreads();
      render();
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = err instanceof Error ? err.message : String(err);
        msgEl.style.color = "var(--red)";
      }
    }
  });

  document.getElementById("reconnectWsBtn")?.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "jarvis_ext_reconnect" }).catch(() => {});
    await refreshHubAndThreads();
    render();
  });

  // Left column (Sites)
  document.getElementById("toggleAddSiteBtn")?.addEventListener("click", () => {
    document.getElementById("addSiteBox")?.classList.toggle("hidden");
  });
  document.getElementById("saveNewSiteBtn")?.addEventListener("click", async () => {
    const title = (document.getElementById("newSiteTitle") as HTMLInputElement).value.trim();
    let url = (document.getElementById("newSiteUrl") as HTMLInputElement).value.trim();
    const category =
      (document.getElementById("newSiteCat") as HTMLInputElement).value.trim() || "Работа";
    if (!title || !url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    const nextSite: PinnedSite = {
      id: `site-${Date.now()}`,
      title,
      url,
      category,
    };
    cfg = await saveExtensionConfig({
      pinnedSites: [...cfg.pinnedSites, nextSite],
    });
    render();
  });

  document.getElementById("syncSitesMemBtn")?.addEventListener("click", async () => {
    if (!cfg.token) {
      showSettingsModal = true;
      render();
      return;
    }
    for (const s of cfg.pinnedSites.slice(0, 12)) {
      await syncPinnedSiteToMemory(cfg, s).catch(() => {});
    }
    chatMessages.push({
      role: "assistant",
      content: `Закреплённые сайты (${cfg.pinnedSites.length}) синхронизированы в jarvis_memory.db.`,
    });
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-cat]").forEach((p) => {
    p.onclick = () => {
      activeCategory = p.dataset.cat ?? "Все";
      render();
    };
  });

  document.querySelectorAll<HTMLElement>(".removeSiteBtn").forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.sid;
      cfg = await saveExtensionConfig({
        pinnedSites: cfg.pinnedSites.filter((s) => s.id !== id),
      });
      render();
    };
  });

  const moveSite = async (id: string, dir: -1 | 1): Promise<void> => {
    const arr = [...cfg.pinnedSites];
    const idx = arr.findIndex((s) => s.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    cfg = await saveExtensionConfig({ pinnedSites: arr });
    render();
  };
  document.querySelectorAll<HTMLElement>(".moveSiteUp").forEach((b) => {
    b.onclick = () => void moveSite(b.dataset.sid!, -1);
  });
  document.querySelectorAll<HTMLElement>(".moveSiteDown").forEach((b) => {
    b.onclick = () => void moveSite(b.dataset.sid!, 1);
  });

  // Center column (Tabs & History)
  document.getElementById("refreshTabsBtn")?.addEventListener("click", async () => {
    await refreshTabsAndHistory();
    render();
  });
  const filterInput = document.getElementById("filterTabsInput") as HTMLInputElement | null;
  if (filterInput) {
    filterInput.oninput = async () => {
      tabOrHistoryQuery = filterInput.value;
      await refreshTabsAndHistory();
      render();
      const restored = document.getElementById("filterTabsInput") as HTMLInputElement | null;
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    };
  }

  document.getElementById("groupVisibleTabsBtn")?.addEventListener("click", async () => {
    const q = tabOrHistoryQuery.trim().toLowerCase();
    const ids = (q
      ? openTabs.filter(
          (t) =>
            t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)
        )
      : openTabs
    ).map((t) => t.id);
    if (ids.length === 0) return;
    await chrome.runtime.sendMessage({
      type: "jarvis_ext_exec",
      command: "group_tabs",
      args: { tabIds: ids.slice(0, 12), groupTitle: tabOrHistoryQuery.trim() || "Jarvis" },
    });
    await refreshTabsAndHistory();
    render();
  });

  document.querySelectorAll<HTMLElement>(".switchTabTrigger").forEach((el) => {
    el.onclick = async () => {
      await chrome.runtime.sendMessage({
        type: "jarvis_ext_exec",
        command: "switch_tab",
        args: { tabId: Number(el.dataset.tid) },
      });
    };
  });
  document.querySelectorAll<HTMLElement>(".reloadTabBtn").forEach((el) => {
    el.onclick = async () => {
      await chrome.runtime.sendMessage({
        type: "jarvis_ext_exec",
        command: "reload_tab",
        args: { tabId: Number(el.dataset.tid) },
      });
    };
  });
  document.querySelectorAll<HTMLElement>(".closeTabBtn").forEach((el) => {
    el.onclick = async () => {
      await chrome.runtime.sendMessage({
        type: "jarvis_ext_exec",
        command: "close_tab",
        args: { tabId: Number(el.dataset.tid) },
      });
      await refreshTabsAndHistory();
      render();
    };
  });

  // Right column (Jarvis Chat)
  const thSel = document.getElementById("ntThreadSel") as HTMLSelectElement | null;
  if (thSel) {
    thSel.onchange = () => {
      activeThreadId = thSel.value;
      const found = threads.find((t) => t.id === activeThreadId);
      chatMessages = found?.messages ?? [];
      render();
    };
  }
  document.getElementById("ntNewThreadBtn")?.addEventListener("click", async () => {
    const id = `chat-ext-${Date.now()}`;
    threads.unshift({
      id,
      title: "Чат из браузера",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [],
    });
    activeThreadId = id;
    chatMessages = [];
    if (cfg.token) await pushSyncedThreads(cfg, threads, activeThreadId).catch(() => {});
    render();
  });

  document.querySelectorAll<HTMLElement>(".ntQuickAct").forEach((btn) => {
    btn.onclick = async () => {
      if (!cfg.token) {
        showSettingsModal = true;
        render();
        return;
      }
      const act = btn.dataset.act!;
      try {
        const res = await runHubAction(cfg, act);
        chatMessages.push({
          role: "assistant",
          content: res.message,
          imageBase64: res.imageBase64 ?? null,
          mimeType: res.mimeType ?? "image/jpeg",
        });
      } catch (err) {
        chatMessages.push({
          role: "assistant",
          content: `Ошибка: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      render();
    };
  });

  document.getElementById("ntTabClipBtn")?.addEventListener("click", async () => {
    if (!cfg.token) {
      showSettingsModal = true;
      render();
      return;
    }
    const active = openTabs.find((t) => t.active);
    if (!active) return;
    await pushExtensionContext(cfg, {
      title: active.title,
      url: active.url,
      target: "clipboard",
    }).catch(() => {});
    chatMessages.push({
      role: "assistant",
      content: `Ссылка «${active.title}» скопирована в буфер обмена ПК.`,
    });
    render();
  });

  const chatInp = document.getElementById("ntChatInput") as HTMLInputElement | null;
  document.getElementById("ntSendBtn")?.addEventListener("click", () => {
    if (chatInp) void handleSendChat(chatInp.value);
  });
  chatInp?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void handleSendChat(chatInp.value);
  });
}

async function init(): Promise<void> {
  cfg = await loadExtensionConfig();
  await Promise.all([refreshTabsAndHistory(), refreshHubAndThreads()]);
  render();
}

void init();
