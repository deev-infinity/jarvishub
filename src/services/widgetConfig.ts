export const WIDGET_CONFIG_STORAGE_KEY = "jarvishub_widget_window_config_v1";
export const UNIVERSAL_BUTTON_STORAGE_KEY = "jarvishub_universal_button_v1";

export type UniversalButtonAction =
  | "capture_screen"
  | "toggle_window"
  | "launch_app"
  | "send_clipboard"
  | "briefing";

export const DEFAULT_UNIVERSAL_ACTION: UniversalButtonAction = "capture_screen";
export const DEFAULT_UNIVERSAL_APP = "Google Chrome";

export const UNIVERSAL_ACTION_OPTIONS: Array<{
  id: UniversalButtonAction;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "capture_screen",
    label: "Захват экрана",
    shortLabel: "Экран",
    description: "Разовый снимок экрана для анализа Джарвисом",
  },
  {
    id: "toggle_window",
    label: "Окно JarvisHub / Виджет",
    shortLabel: "Окно",
    description: "Открыть или переключить виджет «Мини-Джарвис» и главное окно",
  },
  {
    id: "launch_app",
    label: "Запуск программы",
    shortLabel: "Запуск",
    description: "Мгновенно запустить выбранную программу (Chrome, Opera, VS Code и др.)",
  },
  {
    id: "send_clipboard",
    label: "Буфер на второй ПК",
    shortLabel: "Буфер",
    description: "Отправить текст буфера обмена на активный второй компьютер",
  },
  {
    id: "briefing",
    label: "Быстрый брифинг",
    shortLabel: "Брифинг",
    description: "Сформировать оперативную сводку по хабу, Штабу и сети",
  },
];

export const DEFAULT_WIDGET_SHORTCUT = "CmdOrCtrl+Shift+W";
export const WIDGET_SHORTCUT_OPTIONS = [
  "CmdOrCtrl+Shift+W",
  "CmdOrCtrl+Shift+M",
  "CmdOrCtrl+Shift+K",
] as const;

export const WIDGET_EXPANDED_SIZE = { width: 356, height: 500 };
export const WIDGET_CAPSULE_SIZE = { width: 236, height: 74 };

export interface WidgetWindowConfig {
  alwaysOnTop: boolean;
  collapsedCapsule: boolean;
  x?: number | null;
  y?: number | null;
  width: number;
  height: number;
  toggleShortcut: string;
}

export function normalizeWidgetShortcut(raw?: string | null): string {
  const clean = (raw ?? "").trim();
  if ((WIDGET_SHORTCUT_OPTIONS as readonly string[]).includes(clean)) {
    return clean;
  }
  return DEFAULT_WIDGET_SHORTCUT;
}

export function formatShortcutLabel(shortcut: string): string {
  return shortcut
    .replace("CmdOrCtrl", "⌘/Ctrl")
    .replace(/\+Shift\+/i, "+⇧+");
}

export function matchesWidgetToggleShortcut(
  e: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; key: string },
  shortcut: string
): boolean {
  const normalized = normalizeWidgetShortcut(shortcut);
  const modPressed = Boolean(e.metaKey || e.ctrlKey);
  if (!modPressed || !e.shiftKey || e.altKey) return false;
  const targetKey = normalized.split("+").pop()?.toLowerCase() ?? "w";
  return e.key.toLowerCase() === targetKey;
}

export function readStoredWidgetConfig(): WidgetWindowConfig {
  const fallback: WidgetWindowConfig = {
    alwaysOnTop: true,
    collapsedCapsule: false,
    x: null,
    y: null,
    width: WIDGET_EXPANDED_SIZE.width,
    height: WIDGET_EXPANDED_SIZE.height,
    toggleShortcut: DEFAULT_WIDGET_SHORTCUT,
  };
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(WIDGET_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WidgetWindowConfig>;
    return {
      alwaysOnTop: parsed.alwaysOnTop !== undefined ? Boolean(parsed.alwaysOnTop) : true,
      collapsedCapsule: Boolean(parsed.collapsedCapsule),
      x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? Math.round(parsed.x) : null,
      y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? Math.round(parsed.y) : null,
      width:
        typeof parsed.width === "number" && Number.isFinite(parsed.width)
          ? Math.max(220, Math.min(640, Math.round(parsed.width)))
          : WIDGET_EXPANDED_SIZE.width,
      height:
        typeof parsed.height === "number" && Number.isFinite(parsed.height)
          ? Math.max(280, Math.min(820, Math.round(parsed.height)))
          : WIDGET_EXPANDED_SIZE.height,
      toggleShortcut: normalizeWidgetShortcut(parsed.toggleShortcut),
    };
  } catch {
    return fallback;
  }
}

export function writeStoredWidgetConfig(cfg: WidgetWindowConfig): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(WIDGET_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeUniversalAction(raw?: string | null): UniversalButtonAction {
  const clean = (raw ?? "").trim();
  if (UNIVERSAL_ACTION_OPTIONS.some((o) => o.id === clean)) {
    return clean as UniversalButtonAction;
  }
  return DEFAULT_UNIVERSAL_ACTION;
}

export function readUniversalButtonConfig(): {
  action: UniversalButtonAction;
  appName: string;
} {
  const fallback = {
    action: DEFAULT_UNIVERSAL_ACTION,
    appName: DEFAULT_UNIVERSAL_APP,
  };
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(UNIVERSAL_BUTTON_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { action?: string; appName?: string };
    return {
      action: normalizeUniversalAction(parsed.action),
      appName: (parsed.appName ?? "").trim() || DEFAULT_UNIVERSAL_APP,
    };
  } catch {
    return fallback;
  }
}

export function writeUniversalButtonConfig(
  action: UniversalButtonAction,
  appName: string
): { action: UniversalButtonAction; appName: string } {
  const next = {
    action: normalizeUniversalAction(action),
    appName: appName.trim() || DEFAULT_UNIVERSAL_APP,
  };
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(UNIVERSAL_BUTTON_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}
