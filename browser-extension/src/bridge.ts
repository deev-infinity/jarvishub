import type {
  BrowserKind,
  ExtensionConfig,
  JarvisThread,
  PinnedSite,
} from "./types";

const CONFIG_KEY = "jarvishub_ext_config_v1";

export const DEFAULT_PINNED_SITES: PinnedSite[] = [
  { id: "site-gh", title: "GitHub", url: "https://github.com", category: "Работа" },
  { id: "site-yt", title: "YouTube", url: "https://www.youtube.com", category: "Медиа" },
  { id: "site-ai", title: "Google AI Studio", url: "https://aistudio.google.com", category: "AI" },
  { id: "site-mail", title: "Gmail", url: "https://mail.google.com", category: "Работа" },
];

export const DEFAULT_CONFIG: ExtensionConfig = {
  activeHubUrl: "http://127.0.0.1:47821",
  token: "",
  pin: "",
  hubs: [{ name: "Local JarvisHub", url: "http://127.0.0.1:47821" }],
  pinnedSites: DEFAULT_PINNED_SITES,
  layoutPreset: "balanced",
  showLeftCol: true,
  showCenterCol: true,
  showRightCol: true,
};

export function detectBrowserKind(): BrowserKind {
  if (typeof opr !== "undefined") return "opera";
  if (typeof navigator !== "undefined" && /\bOPR\//i.test(navigator.userAgent)) {
    return "opera";
  }
  return "chrome";
}

export async function loadExtensionConfig(): Promise<ExtensionConfig> {
  const res = await chrome.storage.local.get(CONFIG_KEY);
  const raw = res[CONFIG_KEY];
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CONFIG };
  }
  const obj = raw as Partial<ExtensionConfig>;
  return {
    activeHubUrl:
      typeof obj.activeHubUrl === "string" && obj.activeHubUrl.trim()
        ? obj.activeHubUrl.trim().replace(/\/+$/, "")
        : DEFAULT_CONFIG.activeHubUrl,
    token: typeof obj.token === "string" ? obj.token.trim() : "",
    pin: typeof obj.pin === "string" ? obj.pin.trim() : "",
    hubs: Array.isArray(obj.hubs) && obj.hubs.length > 0 ? obj.hubs : DEFAULT_CONFIG.hubs,
    pinnedSites:
      Array.isArray(obj.pinnedSites) && obj.pinnedSites.length > 0
        ? obj.pinnedSites
        : DEFAULT_PINNED_SITES,
    layoutPreset: obj.layoutPreset ?? "balanced",
    showLeftCol: obj.showLeftCol ?? true,
    showCenterCol: obj.showCenterCol ?? true,
    showRightCol: obj.showRightCol ?? true,
  };
}

export async function saveExtensionConfig(
  patch: Partial<ExtensionConfig>
): Promise<ExtensionConfig> {
  const current = await loadExtensionConfig();
  const next: ExtensionConfig = {
    ...current,
    ...patch,
    activeHubUrl: (patch.activeHubUrl ?? current.activeHubUrl)
      .trim()
      .replace(/\/+$/, ""),
  };
  await chrome.storage.local.set({ [CONFIG_KEY]: next });
  return next;
}

export async function apiFetch<T = unknown>(
  cfg: ExtensionConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers ?? {});
  if (cfg.token) headers.set("Authorization", `Bearer ${cfg.token}`);
  if (cfg.pin) headers.set("x-jarvis-pin", cfg.pin);

  const url = `${cfg.activeHubUrl.replace(/\/+$/, "")}${path}`;
  const resp = await fetch(url, { ...init, headers });
  const ct = resp.headers.get("content-type") ?? "";
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    if (ct.includes("application/json")) {
      const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
      if (errBody?.error) msg = errBody.error;
    }
    throw new Error(msg);
  }
  return (ct.includes("application/json") ? resp.json() : resp.text()) as Promise<T>;
}

export async function pingHubEndpoint(
  baseUrl: string,
  timeoutMs = 1500
): Promise<{
  ok: boolean;
  rttMs: number | null;
  hostname?: string;
  os?: string;
}> {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(`${clean}/api/ping`, {
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, rttMs: null };
    const info = (await res.json()) as { hostname?: string; os?: string };
    return {
      ok: true,
      rttMs: Math.max(1, Math.round(performance.now() - t0)),
      hostname: info.hostname,
      os: info.os,
    };
  } catch {
    return { ok: false, rttMs: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function pairExtensionWithPin(
  hubUrl: string,
  pin: string,
  browserLabel: string
): Promise<ExtensionConfig> {
  const cleanUrl = hubUrl.trim().replace(/\/+$/, "");
  const cleanPin = pin.trim();
  const res = await fetch(`${cleanUrl}/api/mobile/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      pin: cleanPin,
      deviceName: `${browserLabel.toUpperCase()} Extension`,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    pin?: string;
    error?: string;
    device?: { hostname?: string; os?: string };
  };
  if (!res.ok || !body.token) {
    throw new Error(body.error ?? "Не удалось привязаться по PIN");
  }

  const current = await loadExtensionConfig();
  const hubs = [...current.hubs];
  if (!hubs.some((h) => h.url === cleanUrl)) {
    hubs.unshift({
      name: body.device?.hostname ?? "JarvisHub",
      url: cleanUrl,
      os: body.device?.os,
      online: true,
    });
  }
  return saveExtensionConfig({
    activeHubUrl: cleanUrl,
    token: body.token,
    pin: body.pin ?? cleanPin,
    hubs,
  });
}

export async function fetchSyncedThreads(cfg: ExtensionConfig): Promise<{
  threads: JarvisThread[];
  activeThreadId: string;
}> {
  return apiFetch(cfg, "/api/mobile/threads");
}

export async function pushSyncedThreads(
  cfg: ExtensionConfig,
  threads: JarvisThread[],
  activeThreadId: string
): Promise<void> {
  await apiFetch(cfg, "/api/mobile/threads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ threads, activeThreadId }),
  });
}

export async function sendExtensionChat(
  cfg: ExtensionConfig,
  prompt: string
): Promise<{
  reply: string;
  imageBase64?: string | null;
  mimeType?: string | null;
  toolActions?: string[];
  requiresPin?: boolean;
}> {
  return apiFetch(cfg, "/api/jarvis/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt, pin: cfg.pin || null }),
  });
}

export async function runHubAction(
  cfg: ExtensionConfig,
  action: string,
  args: Record<string, unknown> = {}
): Promise<{
  ok: boolean;
  message: string;
  imageBase64?: string | null;
  mimeType?: string | null;
}> {
  return apiFetch(cfg, "/api/mobile/action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args, pin: cfg.pin || null }),
  });
}

export async function pushExtensionContext(
  cfg: ExtensionConfig,
  payload: {
    title?: string;
    url?: string;
    selection?: string;
    target: "clipboard" | "drop" | "note";
  }
): Promise<{ ok: boolean; filePath?: string; fileName?: string; preview?: string }> {
  return apiFetch(cfg, "/api/extension/context", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, pin: cfg.pin || null }),
  });
}

export async function syncPinnedSiteToMemory(
  cfg: ExtensionConfig,
  site: PinnedSite
): Promise<void> {
  await apiFetch(cfg, "/api/mobile/memory", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      category: "preference",
      key: `bookmark_${site.id}`,
      content: `${site.title} (${site.category}): ${site.url}`,
    }),
  });
}

export async function uploadFileViaDrop(
  cfg: ExtensionConfig,
  file: File
): Promise<{ ok: boolean; savedPath: string }> {
  const resp = await fetch(`${cfg.activeHubUrl.replace(/\/+$/, "")}/api/drop/upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "x-jarvis-pin": cfg.pin,
      "x-jarvis-relative-path": encodeURIComponent(file.name || "browser-drop.bin"),
      "x-jarvis-size": String(file.size),
    },
    body: file,
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `HTTP ${resp.status}`);
  }
  return resp.json() as Promise<{ ok: boolean; savedPath: string }>;
}
