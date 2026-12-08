import type {
  JarvisChatThread,
  JarvisMessageAttachment,
  JarvisMessageRecord,
  JarvisToolCallLog,
} from "../types";

export const CORE_SPLIT_HEIGHT_STORAGE_KEY = "jarvishub_core_split_height";
export const DEFAULT_CORE_SPLIT_HEIGHT = 220;
export const MIN_CORE_SPLIT_HEIGHT = 176;
export const MIN_CHAT_SPLIT_HEIGHT = 165;
export const MAX_CORE_SPLIT_HEIGHT = 460;

export const JARVIS_THREADS_STORAGE_KEY = "jarvishub_chat_threads";
export const JARVIS_ACTIVE_THREAD_STORAGE_KEY = "jarvishub_active_thread_id";

export function clampCoreSplitHeight(
  rawHeight: number,
  containerHeight?: number | null
): number {
  const numeric = Number.isFinite(rawHeight)
    ? Math.round(rawHeight)
    : DEFAULT_CORE_SPLIT_HEIGHT;
  const maxByContainer =
    containerHeight && containerHeight > MIN_CORE_SPLIT_HEIGHT + MIN_CHAT_SPLIT_HEIGHT
      ? Math.min(MAX_CORE_SPLIT_HEIGHT, containerHeight - MIN_CHAT_SPLIT_HEIGHT)
      : MAX_CORE_SPLIT_HEIGHT;
  const safeMax = Math.max(MIN_CORE_SPLIT_HEIGHT, maxByContainer);
  return Math.max(MIN_CORE_SPLIT_HEIGHT, Math.min(safeMax, numeric));
}

export function readCoreSplitHeight(): number {
  if (typeof window === "undefined" || !window.localStorage) {
    return DEFAULT_CORE_SPLIT_HEIGHT;
  }
  try {
    const raw = window.localStorage.getItem(CORE_SPLIT_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_CORE_SPLIT_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_CORE_SPLIT_HEIGHT;
    return clampCoreSplitHeight(parsed);
  } catch {
    return DEFAULT_CORE_SPLIT_HEIGHT;
  }
}

export function writeCoreSplitHeight(height: number): number {
  const clamped = clampCoreSplitHeight(height);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(CORE_SPLIT_HEIGHT_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }
  return clamped;
}

let threadSeq = 0;

export function createThreadId(): string {
  threadSeq += 1;
  return `chat-${Date.now()}-${threadSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

export function deriveThreadTitle(
  messages: JarvisMessageRecord[],
  createdAt?: string
): string {
  const preferred =
    messages.find((m) => m.role === "user" && m.content.trim()) ??
    messages.find((m) => m.content.trim());
  if (preferred) {
    const compact = preferred.content.replace(/\s+/g, " ").trim();
    return compact.length > 42 ? `${compact.slice(0, 41)}…` : compact;
  }
  if (createdAt) {
    const dt = new Date(createdAt);
    if (!Number.isNaN(dt.getTime())) {
      const hh = String(dt.getHours()).padStart(2, "0");
      const mm = String(dt.getMinutes()).padStart(2, "0");
      return `Новый чат • ${hh}:${mm}`;
    }
  }
  return "Новый чат";
}

export function createEmptyThread(nowIso = new Date().toISOString()): JarvisChatThread {
  return {
    id: createThreadId(),
    title: "Новый чат",
    messages: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function persistJarvisThreads(
  threads: JarvisChatThread[],
  activeThreadId: string
): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(JARVIS_THREADS_STORAGE_KEY, JSON.stringify(threads));
    window.localStorage.setItem(JARVIS_ACTIVE_THREAD_STORAGE_KEY, activeThreadId);
  } catch {
    // Retry without large base64 attachments if localStorage quota is tight
    try {
      const compacted = threads.map((t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.attachment ? { ...m, attachment: null } : m
        ),
      }));
      window.localStorage.setItem(
        JARVIS_THREADS_STORAGE_KEY,
        JSON.stringify(compacted)
      );
      window.localStorage.setItem(JARVIS_ACTIVE_THREAD_STORAGE_KEY, activeThreadId);
    } catch {
      // ignore storage quota errors
    }
  }
}

export function parseSerializedThreads(
  rawJson: string | null | undefined,
  savedActiveId?: string | null
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const sanitized: JarvisChatThread[] = parsed
      .filter((t): t is JarvisChatThread =>
        Boolean(t && typeof t === "object" && typeof (t as JarvisChatThread).id === "string")
      )
      .map((t) => {
        const msgs = Array.isArray(t.messages) ? t.messages : [];
        return {
          id: t.id,
          title:
            typeof t.title === "string" && t.title.trim()
              ? t.title
              : deriveThreadTitle(msgs, t.createdAt),
          isCustomTitle: Boolean(t.isCustomTitle),
          messages: msgs,
          createdAt: t.createdAt || new Date().toISOString(),
          updatedAt: t.updatedAt || t.createdAt || new Date().toISOString(),
        };
      });
    if (sanitized.length === 0) return null;
    const active = sanitized.find((t) => t.id === savedActiveId) ?? sanitized[0];
    return {
      threads: sanitized,
      activeThreadId: active.id,
      activeMessages: active.messages,
    };
  } catch {
    return null;
  }
}

export function serializeThreadsForSqlite(threads: JarvisChatThread[]): string {
  const compacted = threads.map((t) => ({
    ...t,
    messages: t.messages.map((m) =>
      m.attachment?.base64 && m.attachment.base64.length > 200_000
        ? {
            ...m,
            attachment: { ...m.attachment, base64: undefined },
          }
        : m
    ),
  }));
  return JSON.stringify(compacted);
}

export function loadOrMigrateJarvisThreads(
  legacyMessages: JarvisMessageRecord[] = [],
  sqliteThreadsJson?: string | null,
  sqliteActiveThreadId?: string | null
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} {
  const fromSqlite = parseSerializedThreads(
    sqliteThreadsJson,
    sqliteActiveThreadId
  );

  if (typeof window !== "undefined" && window.localStorage) {
    const rawLocal = window.localStorage.getItem(JARVIS_THREADS_STORAGE_KEY);
    const savedActiveLocal = window.localStorage.getItem(
      JARVIS_ACTIVE_THREAD_STORAGE_KEY
    );
    const fromLocal = parseSerializedThreads(rawLocal, savedActiveLocal);

    if (fromSqlite && fromLocal) {
      // Pick whichever store was updated most recently (preserving SQLite renames/edits cleanly)
      const sqliteMax = fromSqlite.threads.reduce(
        (max, t) => (t.updatedAt > max ? t.updatedAt : max),
        ""
      );
      const localMax = fromLocal.threads.reduce(
        (max, t) => (t.updatedAt > max ? t.updatedAt : max),
        ""
      );
      const chosen = sqliteMax >= localMax ? fromSqlite : fromLocal;
      persistJarvisThreads(chosen.threads, chosen.activeThreadId);
      return chosen;
    }

    if (fromSqlite) {
      persistJarvisThreads(fromSqlite.threads, fromSqlite.activeThreadId);
      return fromSqlite;
    }

    if (fromLocal) {
      return fromLocal;
    }
  } else if (fromSqlite) {
    return fromSqlite;
  }

  // First-run migration from legacy single-list SQLite `jarvis_messages`
  const nowIso = new Date().toISOString();
  const initialThread: JarvisChatThread =
    legacyMessages.length > 0
      ? {
          id: createThreadId(),
          title: deriveThreadTitle(legacyMessages, legacyMessages[0]?.created_at ?? nowIso),
          messages: legacyMessages,
          createdAt: legacyMessages[0]?.created_at ?? nowIso,
          updatedAt:
            legacyMessages[legacyMessages.length - 1]?.created_at ?? nowIso,
        }
      : createEmptyThread(nowIso);

  const threads = [initialThread];
  persistJarvisThreads(threads, initialThread.id);
  return {
    threads,
    activeThreadId: initialThread.id,
    activeMessages: initialThread.messages,
  };
}

let msgSeq = 0;

export function appendMessageToThreads(
  threads: JarvisChatThread[],
  activeThreadId: string,
  entry: {
    role: "user" | "assistant" | "system";
    content: string;
    toolCalls?: JarvisToolCallLog[];
    attachment?: JarvisMessageAttachment | null;
  }
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
  appended: JarvisMessageRecord;
} {
  const nowIso = new Date().toISOString();
  msgSeq += 1;
  let baseThreads = threads;
  let targetId = activeThreadId;

  if (!baseThreads.some((t) => t.id === targetId)) {
    const fresh = createEmptyThread(nowIso);
    baseThreads = [fresh, ...baseThreads];
    targetId = fresh.id;
  }

  const target = baseThreads.find((t) => t.id === targetId)!;
  const maxExistingId = target.messages.reduce(
    (max, m) => Math.max(max, Number.isFinite(m.id) ? m.id : 0),
    0
  );
  const appended: JarvisMessageRecord = {
    id: Math.max(maxExistingId + 1, Date.now() * 100 + (msgSeq % 100)),
    role: entry.role,
    content: entry.content,
    tool_calls: entry.toolCalls ?? [],
    attachment: entry.attachment ?? null,
    created_at: nowIso,
  };

  const nextMessages = [...target.messages, appended];
  const updatedThread: JarvisChatThread = {
    ...target,
    messages: nextMessages,
    title: target.isCustomTitle
      ? target.title
      : deriveThreadTitle(nextMessages, target.createdAt),
    updatedAt: nowIso,
  };

  const nextThreads = [
    updatedThread,
    ...baseThreads.filter((t) => t.id !== targetId),
  ];
  persistJarvisThreads(nextThreads, targetId);

  return {
    threads: nextThreads,
    activeThreadId: targetId,
    activeMessages: nextMessages,
    appended,
  };
}

export function createNewThreadState(
  threads: JarvisChatThread[],
  activeThreadId: string
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} {
  const current = threads.find((t) => t.id === activeThreadId);
  // Keep current thread saved if it has messages; reuse if already empty
  if (current && current.messages.length === 0) {
    persistJarvisThreads(threads, current.id);
    return {
      threads,
      activeThreadId: current.id,
      activeMessages: [],
    };
  }

  const fresh = createEmptyThread();
  const nextThreads = [fresh, ...threads];
  persistJarvisThreads(nextThreads, fresh.id);
  return {
    threads: nextThreads,
    activeThreadId: fresh.id,
    activeMessages: [],
  };
}

export function switchThreadState(
  threads: JarvisChatThread[],
  targetThreadId: string
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} | null {
  const target = threads.find((t) => t.id === targetThreadId);
  if (!target) return null;
  persistJarvisThreads(threads, target.id);
  return {
    threads,
    activeThreadId: target.id,
    activeMessages: target.messages,
  };
}

export function renameThreadState(
  threads: JarvisChatThread[],
  targetThreadId: string,
  newTitle: string
): JarvisChatThread[] | null {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return null;
  if (!threads.some((t) => t.id === targetThreadId)) return null;
  const nowIso = new Date().toISOString();
  const nextThreads = threads.map((t) =>
    t.id === targetThreadId
      ? {
          ...t,
          title: cleanTitle,
          isCustomTitle: true,
          updatedAt: nowIso,
        }
      : t
  );
  const activeId =
    typeof window !== "undefined" && window.localStorage
      ? window.localStorage.getItem(JARVIS_ACTIVE_THREAD_STORAGE_KEY) || targetThreadId
      : targetThreadId;
  persistJarvisThreads(nextThreads, activeId);
  return nextThreads;
}

export function clearActiveThreadState(
  threads: JarvisChatThread[],
  activeThreadId: string
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} {
  const nowIso = new Date().toISOString();
  const exists = threads.some((t) => t.id === activeThreadId);
  if (!exists) {
    const fresh = createEmptyThread(nowIso);
    const nextThreads = [fresh, ...threads];
    persistJarvisThreads(nextThreads, fresh.id);
    return {
      threads: nextThreads,
      activeThreadId: fresh.id,
      activeMessages: [],
    };
  }

  const nextThreads = threads.map((t) =>
    t.id === activeThreadId
      ? {
          ...t,
          messages: [],
          title: t.isCustomTitle ? t.title : "Новый чат",
          updatedAt: nowIso,
        }
      : t
  );
  persistJarvisThreads(nextThreads, activeThreadId);
  return {
    threads: nextThreads,
    activeThreadId,
    activeMessages: [],
  };
}

export function deleteThreadState(
  threads: JarvisChatThread[],
  activeThreadId: string,
  targetThreadId: string
): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} {
  const remaining = threads.filter((t) => t.id !== targetThreadId);
  if (remaining.length === 0) {
    const fresh = createEmptyThread();
    const nextThreads = [fresh];
    persistJarvisThreads(nextThreads, fresh.id);
    return {
      threads: nextThreads,
      activeThreadId: fresh.id,
      activeMessages: [],
    };
  }

  const nextActive =
    activeThreadId === targetThreadId
      ? remaining[0]
      : remaining.find((t) => t.id === activeThreadId) ?? remaining[0];
  persistJarvisThreads(remaining, nextActive.id);
  return {
    threads: remaining,
    activeThreadId: nextActive.id,
    activeMessages: nextActive.messages,
  };
}

export function clearAllThreadsState(): {
  threads: JarvisChatThread[];
  activeThreadId: string;
  activeMessages: JarvisMessageRecord[];
} {
  const fresh = createEmptyThread();
  const threads = [fresh];
  persistJarvisThreads(threads, fresh.id);
  return {
    threads,
    activeThreadId: fresh.id,
    activeMessages: [],
  };
}
