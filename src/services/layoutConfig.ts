import type { JarvisMemoryRecord } from "../types";

export const LAYOUT_CONFIG_STORAGE_KEY = "jarvishub_layout_config_v1";

export const DEFAULT_LEFT_SIDEBAR_WIDTH = 280;
export const MIN_LEFT_SIDEBAR_WIDTH = 210;
export const MAX_LEFT_SIDEBAR_WIDTH = 440;
export const COLLAPSED_LEFT_SIDEBAR_WIDTH = 48;

export const DEFAULT_RIGHT_PANEL_WIDTH = 380;
export const MIN_RIGHT_PANEL_WIDTH = 300;
export const MAX_RIGHT_PANEL_WIDTH = 620;
export const MIN_CENTER_PANEL_WIDTH = 320;

export interface LayoutConfig {
  leftWidth: number;
  leftCollapsed: boolean;
  rightWidth: number;
}

export function clampLeftWidth(raw: number, viewportWidth = 1440): number {
  const safe = Number.isFinite(raw) ? raw : DEFAULT_LEFT_SIDEBAR_WIDTH;
  const maxAllowed = Math.max(
    MIN_LEFT_SIDEBAR_WIDTH,
    Math.min(MAX_LEFT_SIDEBAR_WIDTH, Math.round(viewportWidth * 0.34))
  );
  return Math.round(Math.min(maxAllowed, Math.max(MIN_LEFT_SIDEBAR_WIDTH, safe)));
}

export function clampRightWidth(raw: number, viewportWidth = 1440): number {
  const safe = Number.isFinite(raw) ? raw : DEFAULT_RIGHT_PANEL_WIDTH;
  const maxAllowed = Math.max(
    MIN_RIGHT_PANEL_WIDTH,
    Math.min(MAX_RIGHT_PANEL_WIDTH, Math.round(viewportWidth * 0.45))
  );
  return Math.round(Math.min(maxAllowed, Math.max(MIN_RIGHT_PANEL_WIDTH, safe)));
}

export function readStoredLayoutConfig(): LayoutConfig {
  const fallback: LayoutConfig = {
    leftWidth: DEFAULT_LEFT_SIDEBAR_WIDTH,
    leftCollapsed: false,
    rightWidth: DEFAULT_RIGHT_PANEL_WIDTH,
  };
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(LAYOUT_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LayoutConfig>;
    const vw = typeof window.innerWidth === "number" ? window.innerWidth : 1440;
    return {
      leftWidth: clampLeftWidth(parsed.leftWidth ?? DEFAULT_LEFT_SIDEBAR_WIDTH, vw),
      leftCollapsed: Boolean(parsed.leftCollapsed),
      rightWidth: clampRightWidth(parsed.rightWidth ?? DEFAULT_RIGHT_PANEL_WIDTH, vw),
    };
  } catch {
    return fallback;
  }
}

export function writeStoredLayoutConfig(cfg: LayoutConfig): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(LAYOUT_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function formatMemoryContextForPrompt(
  memories: JarvisMemoryRecord[],
  maxItems = 14
): string {
  if (!memories || memories.length === 0) return "";
  const sorted = [...memories]
    .sort((a, b) => {
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, maxItems);

  const labelMap: Record<string, string> = {
    fact: "Факт",
    preference: "Предпочтение",
    project_path: "Путь проекта",
    app_habit: "Привычка ПО",
    command_pattern: "Частая команда",
  };

  const lines = sorted.map(
    (m) =>
      `- [${labelMap[m.category] ?? m.category}${m.usageCount > 1 ? ` ×${m.usageCount}` : ""}] ${m.content}`
  );

  return `ДОЛГОВРЕМЕННАЯ ПАМЯТЬ О ПОЛЬЗОВАТЕЛЕ (jarvis_memory.db):\n${lines.join("\n")}`;
}
