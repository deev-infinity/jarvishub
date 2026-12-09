import {
  detectBrowserKind,
  loadExtensionConfig,
  pairExtensionWithPin,
  pingHubEndpoint,
  pushExtensionContext,
  runHubAction,
  sendExtensionChat,
  uploadFileViaDrop,
} from "./bridge";
import type { ExtensionBridgeStatus, ExtensionConfig } from "./types";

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

interface ActivePageInfo {
  tabId?: number;
  title: string;
  url: string;
  selection: string;
  visibleText?: string;
}

export async function mountCompanionPanel(
  root: HTMLElement,
  opts: { isPopup: boolean }
): Promise<void> {
  let cfg: ExtensionConfig = await loadExtensionConfig();
  let bridgeStatus: ExtensionBridgeStatus | null = null;
  let pingOk = false;
  let activePage: ActivePageInfo = { title: "", url: "", selection: "" };
  let includeTabContext = true;
  let statusNotice = "";
  let messages: Array<{ role: "user" | "bot"; text: string; imageBase64?: string | null }> = [];
  let busy = false;

  async function refreshState(): Promise<void> {
    cfg = await loadExtensionConfig();
    const [stRes, pingRes, pageRes] = await Promise.all([
      chrome.runtime
        .sendMessage<{ ok: boolean; status?: ExtensionBridgeStatus }>({
          type: "jarvis_ext_get_status",
        })
        .catch(() => null),
      pingHubEndpoint(cfg.activeHubUrl, 1300),
      chrome.runtime
        .sendMessage<{ ok: boolean; data?: ActivePageInfo }>({
          type: "jarvis_ext_exec",
          command: "read_page",
        })
        .catch(() => null),
    ]);

    if (stRes && (stRes as { status?: ExtensionBridgeStatus }).status) {
      bridgeStatus = (stRes as { status: ExtensionBridgeStatus }).status;
    }
    pingOk = pingRes.ok;
    if (pageRes && (pageRes as { ok?: boolean; data?: ActivePageInfo }).ok && pageRes.data) {
      activePage = {
        tabId: pageRes.data.tabId,
        title: pageRes.data.title || "Текущая вкладка",
        url: pageRes.data.url || "",
        selection: pageRes.data.selection || "",
        visibleText: pageRes.data.visibleText || "",
      };
    } else {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      if (tabs[0]) {
        activePage = {
          tabId: tabs[0].id,
          title: tabs[0].title || "Текущая вкладка",
          url: tabs[0].url || "",
          selection: "",
        };
      }
    }
  }

  function render(): void {
    const browserLabel = detectBrowserKind() === "opera" ? "Opera" : "Chrome";
    root.innerHTML = `
      <div class="row" style="padding-bottom:6px;border-bottom:1px solid var(--border);">
        <div class="brand">
          <div class="dot ${pingOk && bridgeStatus?.wsConnected ? "ok" : cfg.token ? "" : "err"}"></div>
          <div style="min-width:0;">
            <div class="title">JarvisHub (${esc(browserLabel)})</div>
            <div class="muted truncate">${pingOk ? (bridgeStatus?.wsConnected ? "Мост и WS активны" : "HTTP доступен") : "Хаб не найден"}</div>
          </div>
        </div>
        <div style="display:flex;gap:5px;">
          <button id="openNewTabDashBtn" class="pill">Дашборд</button>
          ${opts.isPopup ? `<button id="openSidePanelBtn" class="pill">Боковая</button>` : ""}
        </div>
      </div>

      ${
        !cfg.token || !cfg.pin
          ? `
        <div style="padding:10px;border-radius:10px;background:var(--surface);border:1px solid var(--border-hi);">
          <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:var(--amber);">Привязка к JarvisHub по PIN</div>
          <input id="pHubUrl" value="${esc(cfg.activeHubUrl)}" style="margin-bottom:6px;" placeholder="http://127.0.0.1:47821" />
          <input id="pPin" maxlength="6" style="margin-bottom:8px;letter-spacing:0.2em;" placeholder="6-значный PIN" />
          <button id="pPairBtn" class="btn btn-amber" style="width:100%;">Подключить расширение</button>
        </div>
      `
          : ""
      }

      <div style="padding:9px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--border);">
        <div class="row" style="margin-bottom:6px;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:12px;font-weight:700;" class="truncate">${esc(activePage.title || "Нет активной страницы")}</div>
            <div class="mono truncate">${esc(activePage.url || "")}</div>
          </div>
          <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--muted);cursor:pointer;white-space:nowrap;">
            <input id="ctxChk" type="checkbox" style="width:auto;" ${includeTabContext ? "checked" : ""} />
            В контекст
          </label>
        </div>

        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button id="sendClipBtn" class="btn" style="padding:5px 8px;">📋 В буфер ПК</button>
          <button id="dropNoteBtn" class="btn btn-green" style="padding:5px 8px;">📥 JarvisDrop (.md)</button>
          <button id="shotPcBtn" class="btn" style="padding:5px 8px;">📸 Экран ПК</button>
          <label class="btn btn-primary" style="padding:5px 8px;cursor:pointer;">
            📤 Файл Drop
            <input id="panelDropFile" type="file" style="display:none;" />
          </label>
        </div>
        ${statusNotice ? `<div class="muted" style="margin-top:6px;color:var(--accent);">${esc(statusNotice)}</div>` : ""}
      </div>

      <div style="flex:1;min-height:140px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;" id="pChatList">
        ${
          messages
            .map(
              (m) => `
          <div class="msg ${m.role === "user" ? "user" : "bot"}">
            <div>${esc(m.text)}</div>
            ${m.imageBase64 ? `<img class="shot" src="data:image/jpeg;base64,${m.imageBase64}" />` : ""}
          </div>
        `
            )
            .join("") ||
          '<div class="muted" style="text-align:center;padding:12px;">Отправьте вопрос по странице или команду для JarvisHub.</div>'
        }
      </div>

      <div style="display:flex;gap:6px;">
        <input id="pChatInput" placeholder="Команда или запрос к странице..." />
        <button id="pSendBtn" class="btn btn-primary" ${busy ? "disabled" : ""}>→</button>
      </div>
    `;

    wireEvents();
    const list = document.getElementById("pChatList");
    if (list) list.scrollTop = list.scrollHeight;
  }

  async function submitPrompt(raw: string): Promise<void> {
    const clean = raw.trim();
    if (!clean || busy) return;
    if (!cfg.token) {
      statusNotice = "Сначала введите 6-значный PIN с экрана JarvisHub.";
      render();
      return;
    }

    const enriched =
      includeTabContext && activePage.url
        ? `${clean}\n\n[Контекст вкладки браузера: ${activePage.title} | ${activePage.url}${
            activePage.selection
              ? ` | Выделено: ${activePage.selection.slice(0, 600)}`
              : ""
          }]`
        : clean;

    messages.push({ role: "user", text: clean });
    busy = true;
    render();

    try {
      const res = await sendExtensionChat(cfg, enriched);
      messages.push({
        role: "bot",
        text: res.reply,
        imageBase64: res.imageBase64 ?? null,
      });
    } catch (err) {
      messages.push({
        role: "bot",
        text: `Ошибка: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      busy = false;
      render();
    }
  }

  function wireEvents(): void {
    document.getElementById("openNewTabDashBtn")?.addEventListener("click", () => {
      void chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
    });

    document.getElementById("openSidePanelBtn")?.addEventListener("click", async () => {
      try {
        if (chrome.sidePanel?.open && activePage.tabId) {
          const tab = await chrome.tabs.get(activePage.tabId);
          await chrome.sidePanel.open({ windowId: tab.windowId });
          window.close();
          return;
        }
      } catch {
        // Fallback for older Opera builds without chrome.sidePanel.open
      }
      await chrome.tabs.create({ url: chrome.runtime.getURL("sidepanel.html") });
    });

    document.getElementById("pPairBtn")?.addEventListener("click", async () => {
      const url = (document.getElementById("pHubUrl") as HTMLInputElement).value.trim();
      const pin = (document.getElementById("pPin") as HTMLInputElement).value.trim();
      try {
        cfg = await pairExtensionWithPin(url, pin, detectBrowserKind());
        await chrome.runtime.sendMessage({ type: "jarvis_ext_reconnect" }).catch(() => {});
        await refreshState();
        statusNotice = "Расширение подключено к JarvisHub!";
        render();
      } catch (err) {
        statusNotice = err instanceof Error ? err.message : String(err);
        render();
      }
    });

    document.getElementById("ctxChk")?.addEventListener("change", (e) => {
      includeTabContext = (e.target as HTMLInputElement).checked;
    });

    document.getElementById("sendClipBtn")?.addEventListener("click", async () => {
      if (!cfg.token) return;
      try {
        await pushExtensionContext(cfg, {
          title: activePage.title,
          url: activePage.url,
          selection: activePage.selection,
          target: "clipboard",
        });
        statusNotice = "Отправлено в буфер обмена ПК";
      } catch (err) {
        statusNotice = err instanceof Error ? err.message : String(err);
      }
      render();
    });

    document.getElementById("dropNoteBtn")?.addEventListener("click", async () => {
      if (!cfg.token) return;
      try {
        const res = await pushExtensionContext(cfg, {
          title: activePage.title,
          url: activePage.url,
          selection: activePage.selection || activePage.visibleText?.slice(0, 1500) || "",
          target: "drop",
        });
        statusNotice = `Сохранено в JarvisDrop: ${res.fileName ?? "ok"}`;
      } catch (err) {
        statusNotice = err instanceof Error ? err.message : String(err);
      }
      render();
    });

    document.getElementById("shotPcBtn")?.addEventListener("click", async () => {
      if (!cfg.token) return;
      try {
        const res = await runHubAction(cfg, "capture_screen", { mode: "screen" });
        messages.push({
          role: "bot",
          text: res.message,
          imageBase64: res.imageBase64 ?? null,
        });
      } catch (err) {
        statusNotice = err instanceof Error ? err.message : String(err);
      }
      render();
    });

    document.getElementById("panelDropFile")?.addEventListener("change", async (e) => {
      const inp = e.target as HTMLInputElement;
      const f = inp.files?.[0];
      if (!f || !cfg.token) return;
      statusNotice = `Передача ${f.name}...`;
      render();
      try {
        const r = await uploadFileViaDrop(cfg, f);
        statusNotice = `✅ Доставлено: ${r.savedPath}`;
      } catch (err) {
        statusNotice = err instanceof Error ? err.message : String(err);
      }
      render();
    });

    const inp = document.getElementById("pChatInput") as HTMLInputElement | null;
    document.getElementById("pSendBtn")?.addEventListener("click", () => {
      if (inp) void submitPrompt(inp.value);
    });
    inp?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") void submitPrompt(inp.value);
    });
  }

  await refreshState();
  render();
}
