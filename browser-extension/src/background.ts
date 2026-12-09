import { detectBrowserKind, loadExtensionConfig } from "./bridge";
import type {
  BrowserTabSummary,
  ExtensionBridgeStatus,
  ExtensionCommandMessage,
} from "./types";

const KEEPALIVE_ALARM = "jarvis_ws_keepalive";

let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let lastWsError: string | null = null;
let activeTabCache: { id?: number; title?: string; url?: string } | null = null;
let tabsCountCache = 0;

function normalizeHttpOrSearchUrl(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "https://www.google.com";
  if (/^https?:\/\//i.test(clean)) return clean;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(clean) && !clean.includes(" ")) {
    return `https://${clean}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(clean)}`;
}

async function resolveTargetTabId(explicitId?: unknown): Promise<number> {
  if (typeof explicitId === "number" && Number.isFinite(explicitId)) {
    return explicitId;
  }
  const active = await chrome.tabs.query({ active: true, currentWindow: true });
  const fallback =
    active[0] ?? (await chrome.tabs.query({ active: true }))[0];
  if (!fallback?.id) {
    throw new Error("Не найдена активная вкладка браузера");
  }
  return fallback.id;
}

async function listAllTabs(): Promise<BrowserTabSummary[]> {
  const tabs = await chrome.tabs.query({});
  return tabs
    .filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === "number")
    .map((t) => ({
      id: t.id,
      windowId: t.windowId ?? 0,
      title: t.title ?? "Без названия",
      url: t.url ?? "",
      active: Boolean(t.active),
      pinned: Boolean(t.pinned),
      groupId: typeof t.groupId === "number" ? t.groupId : -1,
      favIconUrl: t.favIconUrl,
    }));
}

export async function executeExtensionCommand(
  command: string,
  args: Record<string, unknown> = {}
): Promise<unknown> {
  switch (command) {
    case "list_tabs": {
      const tabs = await listAllTabs();
      return { total: tabs.length, tabs };
    }

    case "open_tab": {
      const rawUrl = String(args.url ?? args.query ?? "");
      const targetUrl = normalizeHttpOrSearchUrl(rawUrl);
      const tab = await chrome.tabs.create({
        url: targetUrl,
        active: args.active !== false,
        pinned: Boolean(args.pinned),
      });
      return { tabId: tab.id, url: targetUrl, title: tab.title ?? targetUrl };
    }

    case "switch_tab": {
      const tabs = await listAllTabs();
      let target: BrowserTabSummary | undefined;
      if (typeof args.tabId === "number") {
        target = tabs.find((t) => t.id === args.tabId);
      } else if (typeof args.query === "string" && args.query.trim()) {
        const q = args.query.trim().toLowerCase();
        target = tabs.find(
          (t) =>
            t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)
        );
      }
      if (!target) {
        throw new Error("Целевая вкладка для переключения не найдена");
      }
      await chrome.tabs.update(target.id, { active: true });
      if (target.windowId) {
        await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
      }
      return { tabId: target.id, title: target.title, url: target.url };
    }

    case "close_tab": {
      const ids: number[] = [];
      if (typeof args.tabId === "number") ids.push(args.tabId);
      if (Array.isArray(args.tabIds)) {
        for (const id of args.tabIds) {
          if (typeof id === "number") ids.push(id);
        }
      }
      if (ids.length === 0 && typeof args.query === "string" && args.query.trim()) {
        const q = args.query.trim().toLowerCase();
        const tabs = await listAllTabs();
        const found = tabs.find(
          (t) =>
            t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q)
        );
        if (found) ids.push(found.id);
      }
      if (ids.length === 0) {
        ids.push(await resolveTargetTabId(undefined));
      }
      await chrome.tabs.remove(ids);
      return { closedIds: ids };
    }

    case "reload_tab": {
      const tabId = await resolveTargetTabId(args.tabId);
      await chrome.tabs.reload(tabId);
      return { reloadedTabId: tabId };
    }

    case "duplicate_tab": {
      const tabId = await resolveTargetTabId(args.tabId);
      const dup = await chrome.tabs.duplicate(tabId);
      return { originalTabId: tabId, newTabId: dup?.id };
    }

    case "group_tabs": {
      if (typeof chrome.tabs.group !== "function") {
        throw new Error("Группировка вкладок не поддерживается этим браузером");
      }
      const rawIds = Array.isArray(args.tabIds)
        ? args.tabIds.filter((x): x is number => typeof x === "number")
        : [];
      const tabIds =
        rawIds.length > 0 ? rawIds : [await resolveTargetTabId(args.tabId)];
      const groupId = await chrome.tabs.group({ tabIds });
      const title =
        typeof args.groupTitle === "string" ? args.groupTitle.trim() : "";
      if (title && typeof chrome.tabGroups?.update === "function") {
        await chrome.tabGroups
          .update(groupId, { title, color: "cyan" })
          .catch(() => {});
      }
      return { groupId, tabIds, title };
    }

    case "open_window": {
      const url =
        typeof args.url === "string" && args.url.trim()
          ? normalizeHttpOrSearchUrl(args.url)
          : undefined;
      const win = await chrome.windows.create({
        url,
        focused: true,
        incognito: Boolean(args.incognito),
      });
      return { windowId: win.id, url };
    }

    case "read_page":
    case "extract_links": {
      const tabId = await resolveTargetTabId(args.tabId);
      const tab = await chrome.tabs.get(tabId);
      if (
        tab.url?.startsWith("chrome://") ||
        tab.url?.startsWith("opera://") ||
        tab.url?.startsWith("chrome-extension://")
      ) {
        return {
          tabId,
          title: tab.title ?? "",
          url: tab.url ?? "",
          selection: "",
          visibleText: "Системная страница браузера (чтение DOM ограничено политикой браузера).",
          links: [],
        };
      }
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: (linksOnly: boolean) => {
          const selection = window.getSelection()?.toString() ?? "";
          const links = Array.from(document.querySelectorAll("a[href]"))
            .slice(0, 30)
            .map((a) => ({
              text: (a.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
              href: (a as HTMLAnchorElement).href,
            }))
            .filter((l) => Boolean(l.href));
          const headings = Array.from(document.querySelectorAll("h1, h2"))
            .slice(0, 12)
            .map((h) => (h.textContent ?? "").replace(/\s+/g, " ").trim())
            .filter(Boolean);
          const visibleText = linksOnly
            ? ""
            : (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000);
          return {
            title: document.title,
            url: location.href,
            selection,
            headings,
            links,
            formsCount: document.forms.length,
            visibleText,
          };
        },
        args: [command === "extract_links"],
      });
      return results[0]?.result ?? { tabId, title: tab.title, url: tab.url };
    }

    case "scroll_page": {
      const tabId = await resolveTargetTabId(args.tabId);
      const direction = String(args.direction ?? "down").toLowerCase();
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (dir: string) => {
          const h = Math.round(window.innerHeight * 0.8);
          if (dir === "top") window.scrollTo({ top: 0, behavior: "smooth" });
          else if (dir === "bottom")
            window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
          else if (dir === "up") window.scrollBy({ top: -h, behavior: "smooth" });
          else window.scrollBy({ top: h, behavior: "smooth" });
        },
        args: [direction],
      });
      return { tabId, direction };
    }

    case "click_element": {
      const tabId = await resolveTargetTabId(args.tabId);
      const selector = String(args.selector ?? "").trim();
      if (!selector) throw new Error("Укажите CSS-селектор или текст элемента");
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: (sel: string) => {
          let el = document.querySelector<HTMLElement>(sel);
          if (!el) {
            const lower = sel.toLowerCase();
            const candidates = Array.from(
              document.querySelectorAll<HTMLElement>("button, a, [role='button'], input[type='submit']")
            );
            el =
              candidates.find((c) =>
                (c.textContent ?? "").trim().toLowerCase().includes(lower)
              ) ?? null;
          }
          if (!el) return { clicked: false, reason: "Элемент не найден: " + sel };
          el.scrollIntoView({ block: "center" });
          el.click();
          return {
            clicked: true,
            tag: el.tagName,
            text: (el.textContent ?? "").trim().slice(0, 80),
          };
        },
        args: [selector],
      });
      const res = results[0]?.result as { clicked: boolean; reason?: string } | undefined;
      if (!res?.clicked) throw new Error(res?.reason ?? "Не удалось кликнуть по элементу");
      return res;
    }

    case "fill_input": {
      const tabId = await resolveTargetTabId(args.tabId);
      const selector = String(args.selector ?? "input, textarea").trim();
      const text = String(args.text ?? "");
      const submit = Boolean(args.submit);
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: (sel: string, val: string, doSubmit: boolean) => {
          const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel);
          if (!el) return { filled: false, reason: "Поле не найдено: " + sel };
          el.focus();
          el.value = val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          if (doSubmit && el.form) {
            el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
          }
          return { filled: true, tag: el.tagName, submitted: doSubmit && Boolean(el.form) };
        },
        args: [selector, text, submit],
      });
      const res = results[0]?.result as { filled: boolean; reason?: string } | undefined;
      if (!res?.filled) throw new Error(res?.reason ?? "Не удалось заполнить поле");
      return res;
    }

    default:
      throw new Error(`Неизвестная команда браузера: ${command}`);
  }
}

async function refreshTabStats(): Promise<void> {
  try {
    const all = await chrome.tabs.query({});
    tabsCountCache = all.length;
    const active = all.find((t) => t.active) ?? all[0];
    activeTabCache = active
      ? { id: active.id, title: active.title, url: active.url }
      : null;
  } catch {
    // ignore
  }
}

function sendStateOverWs(): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(
      JSON.stringify({
        type: "extension_state",
        browser: detectBrowserKind(),
        activeTab: activeTabCache,
        tabsCount: tabsCountCache,
      })
    );
  } catch {
    // ignore
  }
}

async function connectWebSocket(forceReconnect = false): Promise<void> {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const cfg = await loadExtensionConfig();
  if (!cfg.token || !cfg.pin || !cfg.activeHubUrl) {
    lastWsError = "Требуется привязка к JarvisHub (токен и 6-значный PIN)";
    return;
  }
  if (
    !forceReconnect &&
    socket &&
    (socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  if (socket) {
    try {
      socket.close();
    } catch {
      // ignore
    }
    socket = null;
  }

  await refreshTabStats();
  const browser = detectBrowserKind();
  const wsBase = cfg.activeHubUrl
    .replace(/^http:/i, "ws:")
    .replace(/^https:/i, "wss:");
  const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(
    cfg.token
  )}&pin=${encodeURIComponent(cfg.pin)}&client=extension&browser=${encodeURIComponent(
    browser
  )}`;

  try {
    const ws = new WebSocket(wsUrl);
    socket = ws;

    ws.onopen = () => {
      lastWsError = null;
      ws.send(
        JSON.stringify({
          type: "extension_hello",
          browser,
          version: "1.0.0",
          activeTab: activeTabCache,
          tabsCount: tabsCountCache,
        })
      );
    };

    ws.onmessage = async (ev) => {
      const raw = typeof ev.data === "string" ? ev.data : "";
      if (!raw) return;
      try {
        const msg = JSON.parse(raw) as Partial<ExtensionCommandMessage>;
        if (msg.type === "extension_command" && msg.requestId && msg.command) {
          if (
            msg.targetBrowser &&
            msg.targetBrowser !== "auto" &&
            !msg.targetBrowser.toLowerCase().includes(browser)
          ) {
            return;
          }
          try {
            const data = await executeExtensionCommand(
              msg.command,
              msg.args ?? {}
            );
            ws.send(
              JSON.stringify({
                type: "extension_response",
                requestId: msg.requestId,
                ok: true,
                data,
              })
            );
          } catch (err) {
            ws.send(
              JSON.stringify({
                type: "extension_response",
                requestId: msg.requestId,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          }
        }
      } catch {
        // Ignore non-JSON broadcasts
      }
    };

    ws.onerror = () => {
      lastWsError = "Ошибка WebSocket соединения с JarvisHub";
    };

    ws.onclose = () => {
      socket = null;
      reconnectTimer = setTimeout(() => {
        void connectWebSocket(false);
      }, 5000);
    };
  } catch (err) {
    lastWsError = err instanceof Error ? err.message : String(err);
    reconnectTimer = setTimeout(() => {
      void connectWebSocket(false);
    }, 6000);
  }
}

async function getBridgeStatus(): Promise<ExtensionBridgeStatus> {
  const cfg = await loadExtensionConfig();
  await refreshTabStats();
  return {
    wsConnected: Boolean(socket && socket.readyState === WebSocket.OPEN),
    browser: detectBrowserKind(),
    activeHubUrl: cfg.activeHubUrl,
    hasCredentials: Boolean(cfg.token && cfg.pin),
    activeTab: activeTabCache,
    tabsCount: tabsCountCache,
    lastError: lastWsError,
  };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
  void connectWebSocket(true);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
  void connectWebSocket(true);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    void connectWebSocket(false);
  }
});

chrome.tabs.onActivated.addListener(() => {
  void refreshTabStats().then(sendStateOverWs);
});

chrome.tabs.onUpdated.addListener((_tabId, info) => {
  if (info.status === "complete" || info.title) {
    void refreshTabStats().then(sendStateOverWs);
  }
});

chrome.tabs.onRemoved.addListener(() => {
  void refreshTabStats().then(sendStateOverWs);
});

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") {
    void connectWebSocket(true);
  }
});

chrome.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
  const msg = rawMsg as {
    type?: string;
    command?: string;
    args?: Record<string, unknown>;
  } | null;

  if (!msg?.type) return false;

  if (msg.type === "jarvis_ext_get_status") {
    void getBridgeStatus().then((status) => sendResponse({ ok: true, status }));
    return true;
  }

  if (msg.type === "jarvis_ext_reconnect") {
    void connectWebSocket(true).then(() =>
      getBridgeStatus().then((status) => sendResponse({ ok: true, status }))
    );
    return true;
  }

  if (msg.type === "jarvis_ext_exec" && msg.command) {
    void executeExtensionCommand(msg.command, msg.args ?? {})
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    return true;
  }

  return false;
});

chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
void connectWebSocket(false);
