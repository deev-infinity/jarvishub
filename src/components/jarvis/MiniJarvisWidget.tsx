import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import {
  Activity,
  Camera,
  Check,
  ChevronDown,
  Eraser,
  ExternalLink,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Mic,
  Minimize2,
  Paperclip,
  Pin,
  PinOff,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useGeminiLive } from "../../hooks/useGeminiLive";
import { useWakeWord } from "../../hooks/useWakeWord";
import {
  claimAudioFocus,
  getGeminiApiKey,
  hideWidgetWindow,
  openMainWindow,
  pickChatAttachmentFile,
  readChatAttachment,
  setWidgetAlwaysOnTop,
} from "../../services/tauri";
import {
  matchesWidgetToggleShortcut,
  readStoredWidgetConfig,
  WIDGET_CAPSULE_SIZE,
  WIDGET_EXPANDED_SIZE,
  writeStoredWidgetConfig,
} from "../../services/widgetConfig";
import { useJarvisStore } from "../../store/useJarvisStore";
import type { JarvisCoreState } from "../../types";
import { ToolCallCard } from "./ToolCallCard";

export function MiniJarvisWidget() {
  const {
    jarvisMessages,
    jarvisThreads,
    activeThreadId,
    jarvisThinking,
    jarvisLiveVoice,
    assistantName,
    activeToolName,
    pendingFileAttachment,
    wakeWordEnabled,
    wakeWordPhrase,
    wakeIdleTimeoutSec,
    audioFocusOwner,
    widgetToggleShortcut,
    isInitialized,
    peers,
    activePeerId,
    pendingActionConfirmation,
    pendingSkillProposal,
    initialize,
    setAudioFocusOwner,
    syncThreadsFromStorage,
    syncThreadsFromSqlite,
    refreshMemories,
    setPendingFileAttachment,
    setSessionWakeWordEnabled,
    captureVisionScreenshot,
    sendJarvisPrompt,
    appendJarvisExchange,
    createNewJarvisChat,
    switchJarvisThread,
    clearJarvisHistory,
    deleteJarvisThread,
    clearAllJarvisThreads,
    resolveActionConfirmation,
    approvePendingSkillProposal,
    rejectPendingSkillProposal,
    dropToPeer,
    pushToast,
  } = useJarvisStore();

  const [cfg, setCfg] = useState(() => readStoredWidgetConfig());
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isDragOverDrop, setIsDragOverDrop] = useState(false);
  const [dropNotice, setDropNotice] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activePeer =
    peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;

  useEffect(() => {
    void initialize();
  }, [initialize]);

  // Apply persisted position, size, and alwaysOnTop; persist subsequent moves/resizes per device
  useEffect(() => {
    let unlistenMove: (() => void) | undefined;
    let unlistenResize: (() => void) | undefined;
    let saveTimer: number | undefined;

    const win = getCurrentWindow();
    const setupWindowGeometry = async () => {
      try {
        const stored = readStoredWidgetConfig();
        await setWidgetAlwaysOnTop(stored.alwaysOnTop).catch(() => {});
        const targetSize = stored.collapsedCapsule
          ? WIDGET_CAPSULE_SIZE
          : { width: stored.width, height: stored.height };
        await win
          .setSize(new LogicalSize(targetSize.width, targetSize.height))
          .catch(() => {});
        if (
          typeof stored.x === "number" &&
          typeof stored.y === "number" &&
          stored.x >= -100 &&
          stored.y >= -40
        ) {
          await win
            .setPosition(new LogicalPosition(stored.x, stored.y))
            .catch(() => {});
        }

        const scheduleSave = (patch: Partial<typeof stored>) => {
          window.clearTimeout(saveTimer);
          saveTimer = window.setTimeout(() => {
            const latest = readStoredWidgetConfig();
            writeStoredWidgetConfig({ ...latest, ...patch });
          }, 220);
        };

        unlistenMove = await win.onMoved((ev) => {
          scheduleSave({ x: ev.payload.x, y: ev.payload.y });
        });
        unlistenResize = await win.onResized((ev) => {
          const current = readStoredWidgetConfig();
          if (!current.collapsedCapsule) {
            scheduleSave({
              width: ev.payload.width,
              height: ev.payload.height,
            });
          }
        });
      } catch {
        // ignore outside Tauri runtime
      }
    };

    void setupWindowGeometry();
    return () => {
      window.clearTimeout(saveTimer);
      unlistenMove?.();
      unlistenResize?.();
    };
  }, []);

  // Sync audio focus, chat threads, memories, and JarvisDrop drag-and-drop across windows
  useEffect(() => {
    const unlisteners: Array<() => void> = [];

    const setupListeners = async () => {
      try {
        unlisteners.push(
          await listen<{ owner: string }>("jarvis-audio-owner-changed", (ev) => {
            setAudioFocusOwner(ev.payload?.owner === "widget" ? "widget" : "main");
          })
        );
        unlisteners.push(
          await listen<{ activeThreadId?: string; source?: string }>(
            "jarvis-threads-updated",
            (ev) => {
              if (ev.payload?.source === "mobile") {
                void syncThreadsFromSqlite();
              } else {
                syncThreadsFromStorage();
              }
            }
          )
        );
        unlisteners.push(
          await listen("jarvis-memories-updated", () => {
            void refreshMemories();
          })
        );

        const webview = getCurrentWebview();
        unlisteners.push(
          await webview.onDragDropEvent((event) => {
            if (event.payload.type === "enter" || event.payload.type === "over") {
              setIsDragOverDrop(true);
            } else if (event.payload.type === "leave") {
              setIsDragOverDrop(false);
            } else if (event.payload.type === "drop") {
              setIsDragOverDrop(false);
              const paths = event.payload.paths;
              if (paths.length === 0) return;
              const currentPeer =
                useJarvisStore
                  .getState()
                  .peers.find((p) => p.id === useJarvisStore.getState().activePeerId) ??
                useJarvisStore.getState().peers[0];
              if (currentPeer && currentPeer.status === "online") {
                void dropToPeer(currentPeer.id, paths);
                setDropNotice(`JarvisDrop → ${currentPeer.device_name}`);
                window.setTimeout(() => setDropNotice(null), 3200);
              } else if (paths[0]) {
                void readChatAttachment(paths[0])
                  .then((att) => setPendingFileAttachment(att))
                  .catch(() => {});
              }
            }
          })
        );
      } catch {
        // ignore outside Tauri
      }
    };

    void setupListeners();

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === "jarvishub_chat_threads" ||
        e.key === "jarvishub_active_thread_id"
      ) {
        syncThreadsFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      for (const u of unlisteners) u();
      window.removeEventListener("storage", onStorage);
    };
  }, [
    dropToPeer,
    refreshMemories,
    setAudioFocusOwner,
    setPendingFileAttachment,
    syncThreadsFromSqlite,
    syncThreadsFromStorage,
  ]);

  const hasAudioFocus = audioFocusOwner === "widget";

  const live = useGeminiLive({
    voiceName: jarvisLiveVoice,
    idleAutoReturn: wakeWordEnabled,
    idleTimeoutSec: wakeIdleTimeoutSec,
    onIdleTimeout: () => {
      // Automatically returns mic control to local wake-word detector when idle
    },
    onCommitMessage: appendJarvisExchange,
    onError: (msg) => {
      pushToast({
        type: "warning",
        title: "Мини-Джарвис Live",
        description: msg,
      });
    },
  });

  const wakeWord = useWakeWord({
    enabled: wakeWordEnabled,
    paused:
      !isInitialized ||
      !hasAudioFocus ||
      live.isActive ||
      live.isConnecting ||
      live.isReconnecting,
    phrase: wakeWordPhrase,
    assistantName,
    onDetected: (commandTail, matchedPhrase) => {
      if (!hasAudioFocus) return;
      if (cfg.collapsedCapsule) {
        void toggleCapsuleMode(false);
      }
      void live.startSession({
        initialPrompt: commandTail || undefined,
        triggeredByWakeWord: true,
        matchedPhrase,
      });
    },
  });

  useEffect(() => {
    if (!hasAudioFocus && live.isActive) {
      live.stopSession();
    }
  }, [hasAudioFocus, live]);

  // Keyboard shortcuts inside widget
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (matchesWidgetToggleShortcut(e, widgetToggleShortcut) || e.key === "Escape") {
        e.preventDefault();
        if (historyOpen) {
          setHistoryOpen(false);
        } else {
          void hideWidgetWindow();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyOpen, widgetToggleShortcut]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [jarvisMessages, jarvisThinking, live.liveUserText, live.liveModelText]);

  const toggleAlwaysOnTop = async () => {
    const next = !cfg.alwaysOnTop;
    await setWidgetAlwaysOnTop(next).catch(() => {});
    const updated = { ...cfg, alwaysOnTop: next };
    setCfg(updated);
    writeStoredWidgetConfig(updated);
  };

  const toggleCapsuleMode = useCallback(
    async (explicitCollapsed?: boolean) => {
      const nextCollapsed =
        explicitCollapsed !== undefined
          ? explicitCollapsed
          : !cfg.collapsedCapsule;
      const nextCfg = { ...cfg, collapsedCapsule: nextCollapsed };
      setCfg(nextCfg);
      writeStoredWidgetConfig(nextCfg);
      try {
        const win = getCurrentWindow();
        const size = nextCollapsed
          ? WIDGET_CAPSULE_SIZE
          : {
              width: nextCfg.width || WIDGET_EXPANDED_SIZE.width,
              height: nextCfg.height || WIDGET_EXPANDED_SIZE.height,
            };
        await win.setSize(new LogicalSize(size.width, size.height));
      } catch {
        // ignore outside Tauri
      }
    },
    [cfg]
  );

  const handleToggleVoice = async () => {
    const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
    if (!apiKey) {
      await openMainWindow();
      return;
    }
    await claimAudioFocus("widget");
    if (!wakeWordEnabled) {
      setSessionWakeWordEnabled(true);
    }
    live.toggleSession();
  };

  const handleSendText = async (overrideText?: string) => {
    const clean = (overrideText ?? input).trim();
    if ((!clean && !pendingFileAttachment) || jarvisThinking) return;
    if (!overrideText) setInput("");
    await sendJarvisPrompt(clean || "Разбери прикреплённый файл.");
  };

  const handlePickFile = async () => {
    const path = await pickChatAttachmentFile("Прикрепить файл в Мини-Джарвис");
    if (!path) return;
    try {
      const att = await readChatAttachment(path);
      setPendingFileAttachment(att);
    } catch {
      // ignore read errors
    }
  };

  const coreState: JarvisCoreState = activeToolName
    ? "thinking"
    : jarvisThinking
    ? "thinking"
    : live.isSpeaking
    ? "speaking"
    : live.isActive
    ? "listening"
    : hasAudioFocus && wakeWordEnabled && wakeWord.isListening
    ? "wake_waiting"
    : "idle";

  const statusText = activeToolName
    ? `Выполняю: ${activeToolName}`
    : live.isReconnecting
    ? "Переподключение Live…"
    : live.isSpeaking
    ? `Отвечаю (${jarvisLiveVoice})`
    : live.isActive
    ? `Слушаю • ${jarvisLiveVoice}`
    : hasAudioFocus && wakeWordEnabled && wakeWord.isListening
    ? `Жду «${wakeWordPhrase}»`
    : !hasAudioFocus
    ? "Аудио в основном окне"
    : "Готов • текст/голос";

  const activeThread =
    jarvisThreads.find((t) => t.id === activeThreadId) ?? jarvisThreads[0] ?? null;

  // Mode 1: Ultra-compact Floating Capsule / Sphere
  if (cfg.collapsedCapsule) {
    return (
      <div
        data-tauri-drag-region
        className="h-screen w-screen bg-[#0B0D10] border border-cyan-500/35 rounded-2xl px-3 flex items-center justify-between gap-2 select-none overflow-hidden shadow-2xl"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          <button
            type="button"
            onClick={() => void handleToggleVoice()}
            title={live.isActive ? "Остановить голос" : "Активировать голос"}
            className={`w-9 h-9 rounded-full flex items-center justify-center border shrink-0 transition-all ${
              coreState === "speaking" || coreState === "listening"
                ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 animate-pulse shadow-[0_0_16px_rgba(34,211,238,0.4)]"
                : coreState === "wake_waiting"
                ? "bg-sky-500/15 border-sky-400/50 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-300 hover:border-sky-400/50"
            }`}
          >
            {live.isActive ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </button>

          <div data-tauri-drag-region className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-100 truncate">
              {assistantName === "Джарвис Ассистент"
                ? "Мини-Джарвис"
                : assistantName}
            </div>
            <div className="text-[10px] font-mono text-cyan-300/90 truncate">
              {statusText}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void toggleCapsuleMode(false)}
            title="Развернуть мини-чат"
            className="p-1.5 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-sky-300"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void openMainWindow()}
            title="Открыть полный JarvisHub"
            className="p-1.5 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-sky-300"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // Mode 2: Full Futuristic Floating Mini-Jarvis HUD
  return (
    <div className="relative h-screen w-screen bg-[#0B0D10] text-slate-100 border border-[#1F2430] flex flex-col overflow-hidden select-none">
      {/* Custom Draggable Top Bar */}
      <header
        data-tauri-drag-region
        className="px-3 py-2 border-b border-[#1F2430] bg-[#0E1116]/95 flex items-center justify-between gap-2 shrink-0"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          <div
            data-tauri-drag-region
            className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
              live.isActive
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 animate-pulse"
                : coreState === "wake_waiting"
                ? "bg-sky-500/15 border-sky-400/50 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-sky-400"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </div>

          <div data-tauri-drag-region className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-slate-100 truncate">
                {assistantName === "Джарвис Ассистент"
                  ? "Мини-Джарвис"
                  : assistantName}
              </span>
              {live.isActive && (
                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-mono bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 shrink-0">
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  LIVE
                </span>
              )}
            </div>
            <p className="text-[10px] font-mono text-slate-400 truncate">
              {statusText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void toggleAlwaysOnTop()}
            title={
              cfg.alwaysOnTop
                ? "Закреплён поверх окон (открепить)"
                : "Закрепить поверх всех окон"
            }
            className={`p-1 rounded-md border transition-colors ${
              cfg.alwaysOnTop
                ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-500 hover:text-slate-200"
            }`}
          >
            {cfg.alwaysOnTop ? (
              <Pin className="w-3.5 h-3.5" />
            ) : (
              <PinOff className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void toggleCapsuleMode(true)}
            title="Свернуть в капсулу"
            className="p-1 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void openMainWindow()}
            title="Открыть полный JarvisHub"
            className="px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-[10px] font-medium text-sky-200 inline-flex items-center gap-1"
          >
            <ExternalLink className="w-3 h-3" />
            <span className="hidden sm:inline">Хаб</span>
          </button>

          <button
            type="button"
            onClick={() => void hideWidgetWindow()}
            title="Скрыть виджет в фон"
            className="p-1 rounded-md bg-[#12151C] hover:bg-rose-500/15 border border-[#1F2430] text-slate-400 hover:text-rose-300"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Compact Core & Quick Action Strip */}
      <div className="px-3 py-2 border-b border-[#1F2430] bg-[#0B0D10]/90 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void handleToggleVoice()}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all ${
            live.isActive
              ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.2)]"
              : "bg-[#12151C] hover:bg-[#171B24] border-[#1F2430] text-slate-200"
          }`}
        >
          {live.isActive ? (
            <Square className="w-3 h-3 text-cyan-300" />
          ) : (
            <Mic className="w-3 h-3 text-sky-400" />
          )}
          <span>{live.isActive ? "Стоп" : "Голос"}</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              void captureVisionScreenshot("active_window", {
                openPanel: false,
                autoAnalyze: true,
                analysisPrompt:
                  "Разбери проблему или содержимое переднего окна и предложи чёткие пошаговые действия.",
              })
            }
            title="Разовый снимок активного окна и подсказка"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] text-slate-300 hover:text-sky-300"
          >
            <Camera className="w-3 h-3 text-sky-400" />
            <span>Окно</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void handleSendText(
                "Сделай краткий брифинг по хабу, активным миссиям в Штабе и устройствам."
              )
            }
            title="Быстрый системный брифинг"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] text-slate-300 hover:text-cyan-300"
          >
            <Activity className="w-3 h-3 text-cyan-400" />
            <span>Брифинг</span>
          </button>
        </div>
      </div>

      {/* Synced Thread Bar */}
      <div className="relative px-3 py-1.5 border-b border-[#1F2430] bg-[#0D1017] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            setConfirmClearAll(false);
            setHistoryOpen((p) => !p);
          }}
          className="inline-flex items-center gap-1 min-w-0 px-2 py-0.5 rounded bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] text-slate-300"
        >
          <History className="w-3 h-3 text-sky-400 shrink-0" />
          <span className="truncate max-w-[140px]">
            {activeThread?.title || "Новый чат"}
          </span>
          <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              createNewJarvisChat();
              setHistoryOpen(false);
            }}
            title="Новый чат"
            className="p-1 rounded bg-[#12151C] hover:bg-sky-500/15 border border-[#1F2430] text-sky-300"
          >
            <MessageSquarePlus className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={jarvisMessages.length === 0}
            onClick={() => void clearJarvisHistory()}
            title="Очистить текущий чат"
            className="p-1 rounded bg-[#12151C] hover:bg-rose-500/15 border border-[#1F2430] text-slate-400 hover:text-rose-300 disabled:opacity-40"
          >
            <Eraser className="w-3 h-3" />
          </button>
        </div>

        {historyOpen && (
          <div className="absolute left-3 right-3 top-full mt-1 z-30 rounded-xl bg-[#12151C] border border-[#283042] shadow-2xl overflow-hidden">
            <div className="max-h-44 overflow-y-auto divide-y divide-[#1F2430]/70">
              {jarvisThreads.map((t) => {
                const selected = t.id === activeThreadId;
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px] ${
                      selected ? "bg-sky-500/15 text-sky-200" : "hover:bg-[#171B24] text-slate-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        switchJarvisThread(t.id);
                        setHistoryOpen(false);
                      }}
                      className="flex-1 text-left truncate"
                    >
                      {t.title} ({t.messages.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteJarvisThread(t.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400"
                      title="Удалить чат"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="px-2.5 py-1.5 border-t border-[#1F2430] bg-[#0B0D10] flex items-center justify-between">
              {confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => {
                    void clearAllJarvisThreads();
                    setConfirmClearAll(false);
                    setHistoryOpen(false);
                  }}
                  className="text-[10px] font-semibold text-rose-300 hover:text-rose-200"
                >
                  Подтвердить удаление всей истории
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="text-[10px] text-slate-400 hover:text-rose-300"
                >
                  Удалить всю историю
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="text-[10px] text-slate-500 hover:text-slate-300"
              >
                Закрыть
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Chat Stream */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5">
        {jarvisMessages.length === 0 ? (
          <div className="rounded-xl bg-[#12151C]/70 border border-[#1F2430] p-3 text-[11px] text-slate-400 space-y-1.5">
            <p className="text-slate-200 font-medium">
              Мини-Джарвис готов к работе
            </p>
            <p>
              Пишите или говорите команды: запуск приложений («Открой Chrome / Opera»), поиск в YouTube/Google, заметки, «Штаб» и перенос файлов на 2-й ПК.
            </p>
          </div>
        ) : (
          jarvisMessages.map((msg) => (
            <div key={msg.id} className="space-y-1.5">
              <div
                className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  msg.role === "user"
                    ? "bg-sky-500/15 border border-sky-500/30 text-slate-100 ml-5"
                    : "bg-[#12151C] border border-[#1F2430] text-slate-200 mr-3"
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{msg.content}</p>
              </div>
              {msg.tool_calls && msg.tool_calls.length > 0 && (
                <div className="space-y-1 mr-3">
                  {msg.tool_calls.map((tc, i) => (
                    <ToolCallCard key={`${msg.id}-${i}`} toolCall={tc} />
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {live.liveUserText && (
          <div className="rounded-xl px-3 py-2 text-xs bg-sky-500/10 border border-sky-400/30 text-sky-100 ml-5">
            <p className="whitespace-pre-wrap">{live.liveUserText}</p>
          </div>
        )}
        {live.liveModelText && (
          <div className="rounded-xl px-3 py-2 text-xs bg-[#12151C] border border-cyan-400/35 text-cyan-100 mr-3">
            <p className="whitespace-pre-wrap">{live.liveModelText}</p>
          </div>
        )}

        {jarvisThinking && (
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
            <span>Думаю / выполняю...</span>
          </div>
        )}

        {pendingActionConfirmation && (
          <div className="rounded-xl bg-amber-950/35 border border-amber-500/45 p-2.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{pendingActionConfirmation.title}</span>
            </div>
            <p className="text-[11px] text-slate-300">
              {pendingActionConfirmation.description}
            </p>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => resolveActionConfirmation(false)}
                className="px-2.5 py-1 rounded text-[11px] bg-[#12151C] border border-[#1F2430] text-slate-300"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => resolveActionConfirmation(true)}
                className="px-2.5 py-1 rounded text-[11px] font-medium bg-amber-400 text-slate-950"
              >
                Подтвердить
              </button>
            </div>
          </div>
        )}

        {pendingSkillProposal && (
          <div className="rounded-xl bg-cyan-950/35 border border-cyan-500/45 p-2.5 space-y-2">
            <div className="text-xs font-semibold text-cyan-200 truncate">
              Сохранить правило: {pendingSkillProposal.title}
            </div>
            <p className="text-[11px] text-slate-300 line-clamp-3">
              {pendingSkillProposal.content}
            </p>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => rejectPendingSkillProposal()}
                className="px-2.5 py-1 rounded text-[11px] bg-[#12151C] border border-[#1F2430] text-slate-300"
              >
                Отклонить
              </button>
              <button
                type="button"
                onClick={() => void approvePendingSkillProposal()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-cyan-400 text-slate-950"
              >
                <Check className="w-3 h-3" />
                Сохранить
              </button>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* JarvisDrop Notification Pill */}
      {dropNotice && (
        <div className="mx-3 mb-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[10px] text-emerald-200 flex items-center gap-1.5">
          <UploadCloud className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{dropNotice}</span>
        </div>
      )}

      {/* Pending File Attachment */}
      {pendingFileAttachment && (
        <div className="mx-3 mb-1.5 px-2.5 py-1 rounded-lg bg-[#12151C] border border-[#1F2430] flex items-center justify-between gap-2 text-[10px]">
          <span className="truncate text-slate-200">
            {pendingFileAttachment.name}
          </span>
          <button
            type="button"
            onClick={() => setPendingFileAttachment(null)}
            className="text-slate-400 hover:text-rose-300"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Drag Overlay for JarvisDrop onto Widget */}
      {isDragOverDrop && (
        <div className="absolute inset-0 z-40 bg-[#0B0D10]/85 backdrop-blur-sm border-2 border-dashed border-emerald-400/70 flex flex-col items-center justify-center p-4 text-center pointer-events-none">
          <UploadCloud className="w-7 h-7 text-emerald-400 mb-2" />
          <p className="text-xs font-semibold text-slate-100">
            {activePeer?.status === "online"
              ? `JarvisDrop → ${activePeer.device_name}`
              : "Прикрепить файл к запросу"}
          </p>
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendText();
        }}
        className="p-2.5 border-t border-[#1F2430] bg-[#0E1116] flex items-center gap-1.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => void handlePickFile()}
          title="Прикрепить файл"
          className="p-1.5 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 shrink-0"
        >
          <Paperclip className="w-3.5 h-3.5" />
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Команда или вопрос..."
          className="flex-1 min-w-0 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
        />

        <button
          type="submit"
          disabled={(!input.trim() && !pendingFileAttachment) || jarvisThinking}
          className="p-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
