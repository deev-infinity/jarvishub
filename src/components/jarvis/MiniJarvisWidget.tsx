import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import {
  Activity,
  Check,
  ChevronDown,
  Eraser,
  ExternalLink,
  History,
  Layers,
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
  X,
} from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";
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
  clampWidgetGeometryToScreen,
  matchesWidgetToggleShortcut,
  readStoredWidgetConfig,
  UNIVERSAL_ACTION_OPTIONS,
  WIDGET_CAPSULE_SIZE,
  WIDGET_EXPANDED_SIZE,
  writeStoredWidgetConfig,
} from "../../services/widgetConfig";
import { useJarvisStore } from "../../store/useJarvisStore";
import type { JarvisCoreState } from "../../types";
import { ToolCallCard } from "./ToolCallCard";

function MiniCoreOrb({
  state,
  audioLevel,
  size = 36,
  statusTitle,
  onClick,
}: {
  state: JarvisCoreState;
  audioLevel: number;
  size?: number;
  statusTitle: string;
  onClick: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const audioRef = useRef(audioLevel);
  stateRef.current = state;
  audioRef.current = audioLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const frame = () => {
      const dpr = window.devicePixelRatio || 1;
      const px = Math.round(size * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const st = stateRef.current;
      phase +=
        st === "thinking"
          ? 0.08
          : st === "speaking" || st === "listening"
          ? 0.055
          : st === "wake_waiting"
          ? 0.028
          : 0.014;

      const cx = size / 2;
      const cy = size / 2;
      const boost =
        st === "listening"
          ? Math.min(1, Math.max(0.15, audioRef.current)) * 3.5
          : st === "speaking"
          ? 1.5 + Math.abs(Math.sin(phase * 3)) * 2
          : st === "thinking"
          ? 1.6
          : st === "wake_waiting"
          ? 0.8 + Math.sin(phase * 2) * 0.8
          : 0;
      const r = size * 0.36 + boost * 0.35;

      const ringColor =
        st === "speaking"
          ? "#34D399"
          : st === "listening"
          ? "#22D3EE"
          : st === "thinking"
          ? "#818CF8"
          : st === "wake_waiting"
          ? "#38BDF8"
          : "#475569";

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          r,
          phase + (i * Math.PI * 2) / 3,
          phase + (i * Math.PI * 2) / 3 + 1.25
        );
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.72, -phase * 1.4, -phase * 1.4 + Math.PI * 1.35);
      ctx.strokeStyle =
        st === "idle" ? "rgba(100,116,139,0.5)" : "rgba(56,189,248,0.65)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 0.56);
      grad.addColorStop(0, st === "idle" ? "#CBD5E1" : "#E0F2FE");
      grad.addColorStop(
        0.55,
        st === "speaking"
          ? "rgba(52,211,153,0.75)"
          : st === "thinking"
          ? "rgba(129,140,248,0.75)"
          : st === "idle"
          ? "rgba(56,189,248,0.22)"
          : "rgba(34,211,238,0.72)"
      );
      grad.addColorStop(1, "rgba(11,13,16,0.05)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  const activeGlow =
    state === "listening" || state === "speaking"
      ? "ring-1 ring-cyan-400/70 shadow-[0_0_16px_rgba(34,211,238,0.45)]"
      : state === "wake_waiting"
      ? "ring-1 ring-sky-400/45 shadow-[0_0_10px_rgba(56,189,248,0.25)]"
      : "ring-1 ring-[#1F2430] hover:ring-sky-400/60";

  return (
    <button
      type="button"
      data-no-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={statusTitle}
      style={{ width: size, height: size }}
      className={`relative rounded-full bg-[#0B0D10] flex items-center justify-center shrink-0 cursor-pointer transition-all hover:scale-105 active:scale-95 focus:outline-none ${activeGlow}`}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block pointer-events-none"
      />
    </button>
  );
}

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
    universalAction,
    universalAppName,
    focusModeActive,
    isInitialized,
    peers,
    activePeerId,
    pendingActionConfirmation,
    pendingSkillProposal,
    initialize,
    setAudioFocusOwner,
    setFocusModeActiveState,
    syncThreadsFromStorage,
    syncThreadsFromSqlite,
    refreshMemories,
    setPendingFileAttachment,
    setSessionWakeWordEnabled,
    toggleFocusMode,
    runUniversalButtonAction,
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

  // Apply persisted position, size, and alwaysOnTop; persist subsequent moves/resizes cleanly across Retina/HiDPI displays
  useEffect(() => {
    let unlistenMove: (() => void) | undefined;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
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
        const clamped = clampWidgetGeometryToScreen(
          {
            x: stored.x,
            y: stored.y,
            width: targetSize.width,
            height: targetSize.height,
          },
          window.screen
        );
        if (clamped.wasReset) {
          const healed = { ...stored, x: clamped.x, y: clamped.y };
          writeStoredWidgetConfig(healed);
          setCfg(healed);
        }
        await win
          .setPosition(new LogicalPosition(clamped.x, clamped.y))
          .catch(() => {});

        const scheduleSave = (patch: Partial<typeof stored>) => {
          window.clearTimeout(saveTimer);
          saveTimer = window.setTimeout(() => {
            const latest = readStoredWidgetConfig();
            const merged = { ...latest, ...patch };
            writeStoredWidgetConfig(merged);
            setCfg(merged);
          }, 180);
        };

        unlistenMove = await win.onMoved(async (ev) => {
          const visibleNow = await win.isVisible().catch(() => true);
          if (!visibleNow) return;
          const dpr = window.devicePixelRatio || 1;
          const nextX = Math.round(ev.payload.x / dpr);
          const nextY = Math.round(ev.payload.y / dpr);
          const current = readStoredWidgetConfig();
          const curW = current.collapsedCapsule ? WIDGET_CAPSULE_SIZE.width : current.width;
          const curH = current.collapsedCapsule ? WIDGET_CAPSULE_SIZE.height : current.height;
          const check = clampWidgetGeometryToScreen(
            { x: nextX, y: nextY, width: curW, height: curH },
            window.screen
          );
          if (!check.wasReset) {
            scheduleSave({ x: check.x, y: check.y });
          }
        });
        unlistenResize = await win.onResized((ev) => {
          const current = readStoredWidgetConfig();
          if (!current.collapsedCapsule) {
            const dpr = window.devicePixelRatio || 1;
            scheduleSave({
              width: Math.round(ev.payload.width / dpr),
              height: Math.round(ev.payload.height / dpr),
            });
          }
        });
        unlistenFocus = await win.onFocusChanged(({ payload: focused }) => {
          if (!focused) {
            const latest = readStoredWidgetConfig();
            if (latest.alwaysOnTop) {
              void setWidgetAlwaysOnTop(true).catch(() => {});
            }
          }
        });
      } catch {
        // ignore outside Tauri runtime
      }
    };

    const onBlurReassert = () => {
      const latest = readStoredWidgetConfig();
      if (latest.alwaysOnTop) {
        void setWidgetAlwaysOnTop(true).catch(() => {});
      }
    };
    window.addEventListener("blur", onBlurReassert);

    void setupWindowGeometry();
    return () => {
      window.clearTimeout(saveTimer);
      window.removeEventListener("blur", onBlurReassert);
      unlistenMove?.();
      unlistenResize?.();
      unlistenFocus?.();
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
          await listen<{ active?: boolean }>("jarvis-focus-mode-changed", (ev) => {
            setFocusModeActiveState(Boolean(ev.payload?.active));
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
    setFocusModeActiveState,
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
      const latest = readStoredWidgetConfig();
      const nextCfg = { ...latest, ...cfg, collapsedCapsule: nextCollapsed };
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
        const clamped = clampWidgetGeometryToScreen(
          {
            x: nextCfg.x,
            y: nextCfg.y,
            width: size.width,
            height: size.height,
          },
          window.screen
        );
        await win.setPosition(new LogicalPosition(clamped.x, clamped.y)).catch(() => {});
        if (clamped.wasReset) {
          const healed = { ...nextCfg, x: clamped.x, y: clamped.y };
          setCfg(healed);
          writeStoredWidgetConfig(healed);
        }
        await setWidgetAlwaysOnTop(nextCfg.alwaysOnTop).catch(() => {});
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

  const handleWidgetDragStart = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "button, input, textarea, select, a, [role='button'], [data-no-drag='true']"
      )
    ) {
      return;
    }
    void getCurrentWindow()
      .startDragging()
      .catch(() => {});
  };

  const universalMeta = UNIVERSAL_ACTION_OPTIONS.find(
    (o) => o.id === universalAction
  );
  const universalLabel =
    universalAction === "launch_app"
      ? universalAppName.trim() || "Запуск"
      : universalMeta?.shortLabel ?? "Универс.";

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
        onPointerDown={handleWidgetDragStart}
        onContextMenu={(e) => e.preventDefault()}
        className="h-screen w-screen bg-[#0B0D10] border border-cyan-500/35 rounded-2xl px-3 flex items-center justify-between gap-2 select-none overflow-hidden shadow-2xl cursor-grab active:cursor-grabbing"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2.5 min-w-0 flex-1"
        >
          <MiniCoreOrb
            state={coreState}
            audioLevel={live.audioLevel}
            size={38}
            statusTitle={`${statusText} — нажмите для активации/остановки голоса`}
            onClick={() => void handleToggleVoice()}
          />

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

        <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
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
    <div
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest("input, textarea")) {
          e.preventDefault();
        }
      }}
      className="relative h-screen w-screen bg-[#0B0D10] text-slate-100 border border-[#1F2430] flex flex-col overflow-hidden select-none"
    >
      {/* Custom Draggable Top Bar */}
      <header
        data-tauri-drag-region
        onPointerDown={handleWidgetDragStart}
        className="px-3 py-2 border-b border-[#1F2430] bg-[#0E1116]/95 flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          <MiniCoreOrb
            state={coreState}
            audioLevel={live.audioLevel}
            size={32}
            statusTitle={`${statusText} — нажмите для активации/остановки голоса`}
            onClick={() => void handleToggleVoice()}
          />

          <div data-tauri-drag-region className="min-w-0 flex-1">
            <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
              <span data-tauri-drag-region className="text-xs font-semibold text-slate-100 truncate">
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
            <p data-tauri-drag-region className="text-[10px] font-mono text-slate-400 truncate">
              {statusText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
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

      {/* Compact Interactive Core & Quick Action Strip (Draggable background!) */}
      <div
        data-tauri-drag-region
        onPointerDown={handleWidgetDragStart}
        className="px-3 py-2 border-b border-[#1F2430] bg-[#0B0D10]/90 flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5">
          <MiniCoreOrb
            state={coreState}
            audioLevel={live.audioLevel}
            size={44}
            statusTitle={`${statusText} — нажмите на ядро для голоса`}
            onClick={() => void handleToggleVoice()}
          />
          <button
            type="button"
            onClick={() => void handleToggleVoice()}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-all ${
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
        </div>

        <div className="flex items-center gap-1 flex-wrap justify-end">
          <button
            type="button"
            onClick={() => void toggleFocusMode("widget")}
            title={
              focusModeActive
                ? "Выключить режим «Фокус» главного окна"
                : "Включить режим «Фокус» (компактный JarvisHub поверх всех окон)"
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] transition-colors ${
              focusModeActive
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.25)]"
                : "bg-[#12151C] hover:bg-[#171B24] border-[#1F2430] text-slate-300 hover:text-sky-300"
            }`}
          >
            <Layers className="w-3 h-3 text-sky-400" />
            <span>{focusModeActive ? "Фокус ●" : "Фокус"}</span>
          </button>

          <button
            type="button"
            onClick={() => void runUniversalButtonAction("widget")}
            title={`Универсальная: ${universalMeta?.label ?? universalAction}`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] text-slate-300 hover:text-cyan-300 max-w-[92px]"
          >
            <Sparkles className="w-3 h-3 text-sky-400 shrink-0" />
            <span className="truncate">{universalLabel}</span>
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
      <div
        data-no-drag="true"
        className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5 select-text"
      >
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
