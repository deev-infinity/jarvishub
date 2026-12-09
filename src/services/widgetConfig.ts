export const WIDGET_CONFIG_STORAGE_KEY = "jarvishub_widget_window_config_v1";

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
