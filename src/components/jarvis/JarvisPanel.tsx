import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Box,
  Check,
  ChevronDown,
  Clipboard,
  Copy,
  Cpu,
  Eraser,
  FileText,
  FileWarning,
  Globe,
  GripHorizontal,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Mic,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pencil,
  PictureInPicture2,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useGeminiLive } from "../../hooks/useGeminiLive";
import { useWakeWord } from "../../hooks/useWakeWord";
import { executeTool } from "../../services/jarvisAgent";
import {
  clampCoreSplitHeight,
  DEFAULT_CORE_SPLIT_HEIGHT,
  readCoreSplitHeight,
  writeCoreSplitHeight,
} from "../../services/jarvisThreads";
import {
  claimAudioFocus,
  copyToClipboard,
  getGeminiApiKey,
  pickChatAttachmentFile,
  readActiveBrowserTab,
  readChatAttachment,
  readLocalClipboard,
  toggleWidgetWindow,
} from "../../services/tauri";
import {
  formatShortcutLabel,
  matchesWidgetToggleShortcut,
  UNIVERSAL_ACTION_OPTIONS,
} from "../../services/widgetConfig";
import { useJarvisStore } from "../../store/useJarvisStore";
import type { AssistantPersonaMode, JarvisCoreState } from "../../types";
import { JarvisCore } from "./JarvisCore";
import {
  JarvisSettingsModal,
  type JarvisSettingsTab,
} from "./JarvisSettingsModal";
import { ToolCallCard } from "./ToolCallCard";

const PERSONA_PILLS: Array<{ id: AssistantPersonaMode; label: string }> = [
  { id: "core", label: "Core" },
  { id: "dev", label: "Dev" },
  { id: "ops", label: "Ops" },
  { id: "voice", label: "Voice" },
];

const QUICK_PROMPTS = [
  "Статус системы",
  "Найди проекты",
  "Заметка: Идея | Проверить релиз",
];

export function JarvisPanel() {
  const {
    jarvisMessages,
    jarvisThreads,
    activeThreadId,
    jarvisPanelMode,
    rightPanelWidth,
    jarvisThinking,
    jarvisLiveVoice,
    assistantName,
    assistantMode,
    activeToolName,
    pendingVisionCapture,
    pendingFileAttachment,
    visionCapturing,
    visionAutoAnalyze,
    wakeWordEnabled,
    wakeWordPhrase,
    wakeIdleTimeoutSec,
    liveAutoStart,
    startupGreetingEnabled,
    startupGreetingText,
    audioFocusOwner,
    widgetVisible,
    widgetToggleShortcut,
    universalAction,
    universalAppName,
    focusModeActive,
    isInitialized,
    pendingActionConfirmation,
    pendingSkillProposal,
    setJarvisPanelMode,
    toggleJarvisFullscreen,
    setWidgetVisibleState,
    setAssistantName,
    setAssistantMode,
    setPendingVisionCapture,
    setPendingFileAttachment,
    setVisionAutoAnalyze,
    setSessionWakeWordEnabled,
    captureVisionScreenshot,
    toggleFocusMode,
    runUniversalButtonAction,
    sendJarvisPrompt,
    appendJarvisExchange,
    clearJarvisHistory,
    createNewJarvisChat,
    switchJarvisThread,
    renameJarvisThread,
    deleteJarvisThread,
    clearAllJarvisThreads,
    resolveActionConfirmation,
    approvePendingSkillProposal,
    rejectPendingSkillProposal,
    pushToast,
  } = useJarvisStore();

  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<JarvisSettingsTab>("general");
  const [editingName, setEditingName] = useState(false);
  const jobs = useJarvisStore((s) => s.jobs);
  const [nameDraft, setNameDraft] = useState(assistantName);
  const [speakingMessageId, setSpeakingMessageId] = useState<number | null>(null);
  const [coreSplitHeight, setCoreSplitHeight] = useState<number>(() =>
    readCoreSplitHeight()
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [threadTitleDraft, setThreadTitleDraft] = useState("");
  const [attachingFile, setAttachingFile] = useState(false);
  const [startupCheckDone, setStartupCheckDone] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const splitAreaRef = useRef<HTMLDivElement | null>(null);
  const startupGreetedRef = useRef(false);

  useEffect(() => {
    setNameDraft(assistantName);
  }, [assistantName]);

  const handleSubmitPrompt = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      const stateNow = useJarvisStore.getState();
      const hasAttachment = Boolean(
        stateNow.pendingVisionCapture || stateNow.pendingFileAttachment
      );
      if (!clean && !hasAttachment) return;
      setInput("");
      await sendJarvisPrompt(clean);
    },
    [sendJarvisPrompt]
  );

  const handlePickChatFile = async () => {
    if (attachingFile || jarvisThinking) return;
    setAttachingFile(true);
    try {
      const pickedPath = await pickChatAttachmentFile();
      if (!pickedPath) return;
      const loaded = await readChatAttachment(pickedPath);
      setPendingFileAttachment(loaded);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось прикрепить файл",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAttachingFile(false);
    }
  };

  const live = useGeminiLive({
    voiceName: jarvisLiveVoice,
    idleAutoReturn: wakeWordEnabled,
    idleTimeoutSec: wakeIdleTimeoutSec,
    onIdleTimeout: () => {
      pushToast({
        type: "info",
        title: "Возврат в ожидание",
        description: `Скажите «${wakeWordPhrase}», чтобы снова активировать голос.`,
      });
    },
    onCommitMessage: appendJarvisExchange,
    onError: (msg) => {
      pushToast({
        type: "warning",
        title: "Gemini Live",
        description: msg,
      });
    },
  });

  const hasAudioFocus = audioFocusOwner === "main";

  const wakeWord = useWakeWord({
    enabled: wakeWordEnabled,
    paused:
      !hasAudioFocus ||
      !isInitialized ||
      !startupCheckDone ||
      live.isActive ||
      live.isConnecting ||
      live.isReconnecting,
    phrase: wakeWordPhrase,
    assistantName,
    onDetected: (commandTail, matchedPhrase) => {
      if (!hasAudioFocus) return;
      if (jarvisPanelMode === "collapsed" && !focusModeActive) {
        setJarvisPanelMode("dock");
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

  useEffect(() => {
    if (!isInitialized || startupGreetedRef.current) return;
    startupGreetedRef.current = true;

    void (async () => {
      const shouldGreetAtLaunch = startupGreetingEnabled || liveAutoStart;
      if (!shouldGreetAtLaunch) {
        setStartupCheckDone(true);
        return;
      }
      const key = (await getGeminiApiKey().catch(() => "")).trim();
      if (key && startupGreetingEnabled && !useJarvisStore.getState().wakeWordEnabled) {
        setSessionWakeWordEnabled(true);
      }
      setStartupCheckDone(true);
      if (key && !live.isActive && useJarvisStore.getState().audioFocusOwner === "main") {
        void live.startSession({
          greetOnStart: true,
          startupGreetingText,
        });
      }
    })();
  }, [
    isInitialized,
    live,
    liveAutoStart,
    setSessionWakeWordEnabled,
    startupGreetingEnabled,
    startupGreetingText,
  ]);

  const handleClipboardAction = async (
    actionLabel: "Перевести" | "Выжимка" | "Ответить" | "Разобрать код"
  ) => {
    try {
      const clip = await readLocalClipboard();
      if (!clip.trim()) {
        pushToast({ type: "warning", title: "Буфер обмена пуст" });
        return;
      }
      const promptMap: Record<typeof actionLabel, string> = {
        Перевести: `Переведи следующий текст из буфера обмена (на русский, если он иностранный, или на английский, если он на русском):\n\n${clip}`,
        Выжимка: `Сделай краткую структурную выжимку (главные тезисы) из следующего текста:\n\n${clip}`,
        Ответить: `Подготовь вежливый, чёткий и готовый к отправке ответ на следующее сообщение:\n\n${clip}`,
        "Разобрать код": `Разбери этот фрагмент кода/ошибки из буфера, объясни суть и предложи исправление:\n\n${clip}`,
      };
      await handleSubmitPrompt(promptMap[actionLabel]);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось прочитать буфер",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleBlackboxFromClipboard = async () => {
    try {
      const clip = await readLocalClipboard();
      if (!clip.trim()) {
        pushToast({ type: "warning", title: "Буфер обмена пуст" });
        return;
      }
      const { output, log } = await executeTool("blackbox_process_note", {
        text: clip,
        source: "inline",
        output_kind: "auto",
        save_as_note: false,
      });
      await appendJarvisExchange("user", "Чёрный ящик: структурировать буфер обмена");
      await appendJarvisExchange(
        "assistant",
        String(output.markdown ?? "Готово."),
        [log]
      );
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка Чёрного ящика",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSummarizeBrowserTab = async () => {
    try {
      const tab = await readActiveBrowserTab();
      const prompt = [
        `Перескажи кратко и по сути открытую страницу (${tab.browser}).`,
        tab.title ? `Заголовок: ${tab.title}` : "",
        tab.url ? `URL: ${tab.url}` : "",
        tab.text
          ? `Содержимое:\n${tab.text}`
          : "Текст страницы пуст — дай краткую справку по заголовку и URL.",
      ]
        .filter(Boolean)
        .join("\n");
      await handleSubmitPrompt(prompt);
    } catch (err) {
      pushToast({
        type: "warning",
        title: "Вкладка браузера",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [
    jarvisMessages,
    jarvisThinking,
    jarvisPanelMode,
    pendingActionConfirmation,
    live.liveUserText,
    live.liveModelText,
    live.liveTools,
  ]);

  // Tray Menu / Global Wake-Word Toggle Event ("jarvis-toggle-wake")
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        unlisten = await listen("jarvis-toggle-wake", () => {
          const nextEnabled = !useJarvisStore.getState().wakeWordEnabled;
          setSessionWakeWordEnabled(nextEnabled);
          pushToast({
            type: "info",
            title: nextEnabled ? "Слушать: ВКЛ" : "Микрофон выкл (сессия)",
            description: nextEnabled
              ? `Ожидаю «${wakeWordPhrase}» (⌘⇧J / Ctrl+Shift+J)`
              : "Прослушивание отключено в текущей сессии",
          });
        });
      } catch {
        // ignore outside Tauri
      }
    })();
    return () => {
      unlisten?.();
    };
  }, [pushToast, setSessionWakeWordEnabled, wakeWordPhrase]);

  // Global shortcuts: Widget shortcut (Cmd/Ctrl+Shift+M by default), Cmd/Ctrl+Shift+J -> wake-word, Cmd/Ctrl+Shift+E -> Vision, Cmd/Ctrl+Shift+V -> Voice, Cmd/Ctrl+J -> Fullscreen HUD
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (matchesWidgetToggleShortcut(e, widgetToggleShortcut)) {
        e.preventDefault();
        void toggleWidgetWindow()
          .then((visibleNow) => setWidgetVisibleState(visibleNow))
          .catch(() => {});
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        const nextEnabled = !wakeWordEnabled;
        if (nextEnabled) {
          void claimAudioFocus("main");
        }
        setSessionWakeWordEnabled(nextEnabled);
        pushToast({
          type: "info",
          title: nextEnabled ? "Слушать: ВКЛ" : "Микрофон выкл (сессия)",
          description: nextEnabled
            ? `Ожидаю «${wakeWordPhrase}» (⌘⇧J / Ctrl+Shift+J)`
            : "Прослушивание отключено только до следующего запуска (⌘⇧J / Ctrl+Shift+J)",
        });
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        void captureVisionScreenshot("screen", { openPanel: true }).then((cap) => {
          if (cap) {
            window.setTimeout(() => inputRef.current?.focus(), 60);
          }
        });
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        void claimAudioFocus("main");
        if (jarvisPanelMode === "collapsed" && !focusModeActive) {
          setJarvisPanelMode("dock");
        }
        live.toggleSession();
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleJarvisFullscreen();
      } else if (e.key === "Escape" && jarvisPanelMode === "fullscreen") {
        setJarvisPanelMode("dock");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    captureVisionScreenshot,
    focusModeActive,
    jarvisPanelMode,
    live,
    pushToast,
    setJarvisPanelMode,
    setSessionWakeWordEnabled,
    setWidgetVisibleState,
    toggleJarvisFullscreen,
    wakeWordEnabled,
    wakeWordPhrase,
    widgetToggleShortcut,
  ]);

  const handleBriefingTrigger = useCallback(() => {
    const prompt =
      "Сделай краткий брифинг: статус устройства, текущий раздел, подключённые пиры в сети и приоритетные задачи CRM.";
    if (live.isActive && live.sendTextTurn(prompt)) {
      return;
    }
    void handleSubmitPrompt(prompt);
  }, [handleSubmitPrompt, live]);

  const handleSpeakMessage = useCallback(
    (msgId: number, text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const synth = window.speechSynthesis;
      if (speakingMessageId === msgId) {
        synth.cancel();
        setSpeakingMessageId(null);
        return;
      }
      synth.cancel();
      const clean = text.replace(/[`*_#>-]/g, " ").trim();
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      const voices = synth.getVoices();
      const preferredMale = voices.find((v) =>
        /(?:Юрий|Yuri|Dmitry|Pavel)/i.test(v.name)
      );
      if (preferredMale) utter.voice = preferredMale;
      utter.pitch = 0.92;
      utter.rate = 1.03;
      utter.onend = () => setSpeakingMessageId(null);
      utter.onerror = () => setSpeakingMessageId(null);
      setSpeakingMessageId(msgId);
      synth.speak(utter);
    },
    [speakingMessageId]
  );

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleSplitPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = coreSplitHeight;
      const containerHeight =
        splitAreaRef.current?.getBoundingClientRect().height ?? null;

      let latestHeight = startHeight;
      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = "ns-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: PointerEvent) => {
        const delta = ev.clientY - startY;
        latestHeight = clampCoreSplitHeight(startHeight + delta, containerHeight);
        setCoreSplitHeight(latestHeight);
      };

      const onUp = () => {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        writeCoreSplitHeight(latestHeight);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [coreSplitHeight]
  );

  const handleResetCoreSplitHeight = useCallback(() => {
    const reset = writeCoreSplitHeight(DEFAULT_CORE_SPLIT_HEIGHT);
    setCoreSplitHeight(reset);
  }, []);

  const coreState: JarvisCoreState =
    jarvisThinking || live.isConnecting || live.isReconnecting
      ? "thinking"
      : live.isSpeaking
      ? "speaking"
      : live.isListening
      ? "listening"
      : wakeWordEnabled && wakeWord.isListening
      ? "wake_waiting"
      : "idle";

  if (jarvisPanelMode === "collapsed" && !focusModeActive) {
    return (
      <aside className="w-12 shrink-0 h-full bg-[#0E1116] border-l border-[#1F2430] flex flex-col items-center py-4 justify-between">
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => setJarvisPanelMode("dock")}
            title="Открыть Джарвис Ассистент"
            className="p-2 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-400 hover:bg-sky-500/25 transition-colors"
          >
            <PanelRightOpen className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleJarvisFullscreen}
            title="Пульт Джарвиса (Cmd/Ctrl+J)"
            className="p-2 rounded-lg bg-[#12151C] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        </div>

        <span className="text-[10px] font-mono tracking-widest uppercase text-slate-600 [writing-mode:vertical-rl] rotate-180">
          J.A.R.V.I.S
        </span>

        <button
          type="button"
          onClick={() => {
            void claimAudioFocus("main");
            live.toggleSession();
          }}
          title={
            live.isActive
              ? "Завершить Gemini Live"
              : `Запустить Gemini Live (${jarvisLiveVoice})`
          }
          className={`p-2 rounded-lg border transition-colors ${
            live.isActive
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 animate-pulse"
              : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-sky-300"
          }`}
        >
          {live.isActive ? (
            <Square className="w-4 h-4" />
          ) : (
            <Mic className="w-4 h-4" />
          )}
        </button>
      </aside>
    );
  }

  const isFullscreen = jarvisPanelMode === "fullscreen" && !focusModeActive;
  const activeThread =
    jarvisThreads.find((t) => t.id === activeThreadId) ?? jarvisThreads[0] ?? null;
  const headerDisplayName =
    assistantName === "Джарвис Ассистент" ? "Джарвис" : assistantName;

  const containerClass = focusModeActive
    ? "relative flex-1 min-w-0 h-full bg-[#0E1116] flex flex-col"
    : isFullscreen
    ? "fixed inset-0 z-40 bg-[#0B0D10]/95 backdrop-blur-xl flex flex-col"
    : "relative shrink-0 h-full bg-[#0E1116] border-l border-[#1F2430] flex flex-col";

  return (
    <aside
      className={containerClass}
      style={isFullscreen || focusModeActive ? undefined : { width: `${rightPanelWidth}px` }}
    >
      {/* Assistant Header */}
      <div
        data-tauri-drag-region={focusModeActive ? true : undefined}
        onPointerDown={(e) => {
          if (!focusModeActive || e.button !== 0) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest("button, input, textarea, select, a")) return;
          void import("@tauri-apps/api/window")
            .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
            .catch(() => {});
        }}
        className={`px-3.5 py-2.5 border-b border-[#1F2430] flex items-center justify-between gap-2 ${
          focusModeActive ? "cursor-grab active:cursor-grabbing" : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            {editingName ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditingName(false);
                  void setAssistantName(nameDraft);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => {
                    setEditingName(false);
                    void setAssistantName(nameDraft);
                  }}
                  className="w-32 rounded bg-[#0B0D10] border border-sky-500/60 px-1.5 py-0.5 text-xs text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  className="p-0.5 rounded text-emerald-400 hover:text-emerald-300"
                  title="Сохранить имя"
                >
                  <Check className="w-3 h-3" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1 min-w-0">
                <h2 className="text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0">
                  {isFullscreen ? `${headerDisplayName} • Пульт` : headerDisplayName}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  title="Переименовать ассистента"
                  className="p-0.5 rounded text-slate-500 hover:text-sky-300 transition-colors shrink-0"
                >
                  <Pencil className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
            <p className="text-[10px] text-slate-400 font-mono whitespace-nowrap truncate">
              {live.isReconnecting
                ? "Обновляю сессию…"
                : live.isActive
                ? `LIVE • ${jarvisLiveVoice}`
                : live.hasError
                ? "Ошибка Live"
                : wakeWordEnabled && wakeWord.isListening
                ? `Жду «${wakeWordPhrase}»`
                : !wakeWordEnabled
                ? "Микрофон выкл"
                : isFullscreen
                ? "Fullscreen HUD • Esc"
                : `${assistantMode.toUpperCase()} • HUD`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {live.isReconnecting && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-amber-500/15 border border-amber-500/35 text-amber-300">
              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              Обновл.
            </span>
          )}
          {live.isActive && !live.isReconnecting && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
              <Radio className="w-2.5 h-2.5 animate-pulse" />
              LIVE
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setSettingsTab("jobs");
              setSettingsOpen(true);
            }}
            title="Фоновые воркеры и распределённые узлы"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] font-mono text-emerald-300 hover:border-emerald-500/40 transition-colors"
          >
            <Cpu className="w-3 h-3" />
            <span>{jobs.filter((j) => j.enabled).length}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void toggleWidgetWindow()
                .then((visibleNow) => setWidgetVisibleState(visibleNow))
                .catch((err) => {
                  pushToast({
                    type: "error",
                    title: "Не удалось переключить виджет «Мини-Джарвис»",
                    description: String(err),
                  });
                })
            }
            title={
              widgetVisible
                ? `Скрыть виджет «Мини-Джарвис» (${formatShortcutLabel(widgetToggleShortcut)})`
                : `Открыть виджет «Мини-Джарвис» (${formatShortcutLabel(widgetToggleShortcut)})`
            }
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors ${
              widgetVisible
                ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-100 shadow-[0_0_12px_rgba(34,211,238,0.22)]"
                : "bg-[#12151C] hover:bg-[#171B24] border-[#2B3345] text-cyan-200 hover:border-cyan-500/50"
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span>Виджет</span>
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                widgetVisible
                  ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                  : "bg-slate-600"
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsTab("general");
              setSettingsOpen(true);
            }}
            title="Настройки Джарвиса (API Key, голос и wake-word)"
            className="p-1.5 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleJarvisFullscreen}
            title={
              isFullscreen
                ? "Свернуть в панель (Cmd/Ctrl+J)"
                : "Пульт Джарвиса во весь экран (Cmd/Ctrl+J)"
            }
            className="p-1.5 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>

          {!isFullscreen && (
            <button
              type="button"
              onClick={() => setJarvisPanelMode("collapsed")}
              title="Свернуть панель"
              className="p-1.5 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-slate-200 transition-colors"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Persona Mode Switcher */}
      <div className="px-3 py-1.5 border-b border-[#1F2430] bg-[#0B0D10]/70 flex items-center justify-between gap-2">
        <span className="text-[10px] text-slate-500 font-mono">Режим:</span>
        <div className="flex items-center gap-1">
          {PERSONA_PILLS.map((m) => {
            const active = assistantMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => void setAssistantMode(m.id)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                  active
                    ? "bg-sky-500/20 border-sky-400/50 text-sky-200"
                    : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Neural Core + Conversation Area */}
      <div
        ref={splitAreaRef}
        className={`flex-1 min-h-0 flex ${
          isFullscreen ? "flex-col lg:flex-row max-w-6xl w-full mx-auto" : "flex-col"
        }`}
      >
        {/* Holographic Core Orb */}
        <div
          style={!isFullscreen ? { height: `${coreSplitHeight}px` } : undefined}
          className={`flex flex-col items-center justify-center border-[#1F2430] ${
            isFullscreen
              ? "lg:w-96 py-8 px-6 border-b lg:border-b-0 lg:border-r"
              : "shrink-0 min-h-[176px] py-2 px-3 bg-[#0B0D10]/60 overflow-hidden"
          }`}
        >
          <JarvisCore
            state={coreState}
            audioLevel={live.audioLevel}
            size={
              isFullscreen
                ? 220
                : Math.max(108, Math.min(148, coreSplitHeight - 82))
            }
            assistantName={assistantName}
            wakeWordPhrase={wakeWordPhrase}
            wakeWordEnabled={wakeWordEnabled}
            activeToolName={activeToolName}
            isLiveActive={live.isActive}
            isCapturingScreen={visionCapturing}
            focusActive={focusModeActive}
            onClick={() => {
              void claimAudioFocus("main");
              live.toggleSession();
            }}
            onFocusSwitch={() => void toggleFocusMode("main")}
            onUniversalAction={() => void runUniversalButtonAction("main")}
            onOpenUniversalConfig={() => {
              setSettingsTab("general");
              setSettingsOpen(true);
            }}
            universalLabel={
              universalAction === "launch_app"
                ? universalAppName.trim() || "Запуск"
                : UNIVERSAL_ACTION_OPTIONS.find((o) => o.id === universalAction)
                    ?.shortLabel ?? "Универс."
            }
            universalDescription={`Универсальная кнопка: ${
              UNIVERSAL_ACTION_OPTIONS.find((o) => o.id === universalAction)
                ?.label ?? universalAction
            }${universalAction === "launch_app" ? ` (${universalAppName})` : ""}`}
            onBriefing={handleBriefingTrigger}
            onToggleWakeWord={() => {
              if (!wakeWordEnabled) void claimAudioFocus("main");
              setSessionWakeWordEnabled(!wakeWordEnabled);
            }}
          />

          {!live.isActive && wakeWordEnabled && wakeWord.status === "unsupported" && (
            <div className="mt-1 flex justify-center">
              <span className="px-2 py-0.5 rounded-full bg-[#12151C] border border-[#1F2430] text-[10px] text-slate-400">
                SpeechRecognition недоступен — используйте «Голос»
              </span>
            </div>
          )}

          {live.isActive && (
            <div className="mt-2 flex items-center gap-1.5 flex-wrap justify-center">
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-mono ${
                  live.isReconnecting
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                    : "bg-cyan-500/10 border-cyan-500/30 text-cyan-200"
                }`}
              >
                {live.isReconnecting
                  ? "Обновляю сессию…"
                  : live.isConnecting
                  ? "Подключение к Gemini Live..."
                  : live.isSpeaking
                  ? "Говорит (можно перебить)"
                  : "Hands-Free слушает..."}
              </span>
              <button
                type="button"
                onClick={() =>
                  void setAssistantMode(
                    assistantMode === "voice" ? "core" : "voice"
                  )
                }
                title="Переключить краткий режим «В дороге / без воды»"
                className={`px-2 py-0.5 rounded-md text-[10px] border transition-colors ${
                  assistantMode === "voice"
                    ? "bg-sky-500/20 border-sky-400 text-sky-200"
                    : "bg-[#12151C] border-[#1F2430] text-slate-300 hover:text-sky-300"
                }`}
              >
                В дороге
              </button>
              {live.isSpeaking && (
                <button
                  type="button"
                  onClick={live.interruptPlayback}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-amber-500/15 border border-amber-500/35 text-amber-200 hover:bg-amber-500/25"
                >
                  <Square className="w-2.5 h-2.5" />
                  Перебить
                </button>
              )}
              <button
                type="button"
                onClick={live.stopSession}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25"
              >
                <Square className="w-2.5 h-2.5" />
                Выйти
              </button>
            </div>
          )}

          {live.hasError && live.errorMessage && (
            <div className="mt-2 flex items-center gap-2 flex-wrap justify-center">
              <span className="px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-[10px] text-rose-200 max-w-[260px] truncate">
                {live.errorMessage}
              </span>
              <button
                type="button"
                onClick={live.reconnectSession}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-medium bg-sky-500/15 border border-sky-500/35 text-sky-200 hover:bg-sky-500/25"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                Переподключить
              </button>
            </div>
          )}

          {!live.isActive &&
            wakeWordEnabled &&
            wakeWord.status === "error" &&
            wakeWord.errorMessage && (
              <div className="mt-2 flex items-center gap-2 flex-wrap justify-center">
                <span className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 max-w-[240px] truncate">
                  {wakeWord.errorMessage}
                </span>
                <button
                  type="button"
                  onClick={wakeWord.retryWakeWord}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/25"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  Повторить
                </button>
              </div>
            )}
        </div>

        {/* Interactive Split Divider */}
        {!isFullscreen && (
          <div
            role="separator"
            aria-orientation="horizontal"
            title="Потяните, чтобы изменить высоту ядра и чата (двойной клик — сброс)"
            onPointerDown={handleSplitPointerDown}
            onDoubleClick={handleResetCoreSplitHeight}
            className="h-2.5 shrink-0 flex items-center justify-center border-y border-[#1F2430] bg-[#0B0D10]/85 hover:bg-sky-500/15 cursor-ns-resize select-none group transition-colors"
          >
            <GripHorizontal className="w-4 h-3 text-slate-600 group-hover:text-sky-400 transition-colors" />
          </div>
        )}

        {/* Messages + Input */}
        <div className="relative flex-1 min-h-[165px] flex flex-col">
          {/* Chat Session Control Bar */}
          <div className="px-3 py-1.5 border-b border-[#1F2430] bg-[#0B0D10]/70 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setConfirmClearAll(false);
                setHistoryOpen((prev) => !prev);
              }}
              title={`История чатов (${jarvisThreads.length})`}
              className={`min-w-0 flex-1 inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors ${
                historyOpen
                  ? "bg-sky-500/15 border-sky-400/50 text-sky-200"
                  : "bg-[#12151C] hover:bg-[#171B24] border-[#1F2430] text-slate-300"
              }`}
            >
              <History className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate font-medium">
                {activeThread?.title || "Новый чат"}
              </span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                ({jarvisThreads.length})
              </span>
              <ChevronDown
                className={`w-3 h-3 text-slate-400 shrink-0 ml-auto transition-transform ${
                  historyOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  createNewJarvisChat();
                  setHistoryOpen(false);
                }}
                title="Новый чат (сохранить текущий и начать чистый)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-[#12151C] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
              >
                <MessageSquarePlus className="w-3 h-3" />
                <span>Новый</span>
              </button>

              {jarvisMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearJarvisHistory()}
                  title="Очистить сообщения в текущем чате"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-[#12151C] hover:bg-rose-500/15 border border-[#1F2430] hover:border-rose-500/35 text-slate-400 hover:text-rose-300 transition-colors"
                >
                  <Eraser className="w-3 h-3" />
                  <span>Очистить</span>
                </button>
              )}
            </div>
          </div>

          {/* Chat History Dropdown */}
          {historyOpen && (
            <div className="absolute top-9 left-2 right-2 z-30 rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
              <div className="px-3 py-2 border-b border-[#1F2430] flex items-center justify-between bg-[#0B0D10]/90">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <History className="w-3.5 h-3.5 text-sky-400" />
                  <span>История чатов ({jarvisThreads.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearAll(false);
                    setHistoryOpen(false);
                  }}
                  className="p-0.5 rounded text-slate-500 hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="max-h-60 overflow-y-auto divide-y divide-[#1F2430]/70">
                {jarvisThreads.map((thread) => {
                  const isActiveThread = thread.id === activeThreadId;
                  const dt = new Date(thread.updatedAt);
                  const dateLabel = Number.isNaN(dt.getTime())
                    ? ""
                    : dt.toLocaleString("ru-RU", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      });

                  const isEditingThisThread = editingThreadId === thread.id;

                  const commitThreadRename = () => {
                    const nextTitle = threadTitleDraft.trim();
                    setEditingThreadId(null);
                    if (nextTitle && nextTitle !== thread.title) {
                      void renameJarvisThread(thread.id, nextTitle);
                    }
                  };

                  return (
                    <div
                      key={thread.id}
                      className={`flex items-center gap-1.5 px-3 py-2 transition-colors ${
                        isActiveThread
                          ? "bg-sky-500/10"
                          : "hover:bg-[#171B24]/90"
                      }`}
                    >
                      {isEditingThisThread ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitThreadRename();
                          }}
                          className="min-w-0 flex-1 flex items-center gap-1"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={threadTitleDraft}
                            onChange={(e) => setThreadTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setEditingThreadId(null);
                              }
                            }}
                            onBlur={commitThreadRename}
                            className="w-full rounded bg-[#0B0D10] border border-sky-500/60 px-2 py-1 text-xs text-slate-100 focus:outline-none"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            switchJarvisThread(thread.id);
                            setConfirmClearAll(false);
                            setHistoryOpen(false);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isActiveThread ? "bg-sky-400" : "bg-slate-600"
                              }`}
                            />
                            <span
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setEditingThreadId(thread.id);
                                setThreadTitleDraft(thread.title);
                              }}
                              title="Двойной клик для переименования чата"
                              className="text-xs font-medium text-slate-100 truncate"
                            >
                              {thread.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[10px] font-mono text-slate-500 pl-3">
                            <span>{thread.messages.length} сообщ.</span>
                            {dateLabel && <span>• {dateLabel}</span>}
                          </div>
                        </button>
                      )}

                      {!isEditingThisThread && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingThreadId(thread.id);
                            setThreadTitleDraft(thread.title);
                          }}
                          title="Переименовать чат"
                          className="p-1.5 rounded hover:bg-[#1F2430] text-slate-500 hover:text-sky-300 shrink-0 transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (editingThreadId === thread.id) {
                            setEditingThreadId(null);
                          }
                          deleteJarvisThread(thread.id);
                        }}
                        title="Удалить этот чат"
                        className="p-1.5 rounded hover:bg-rose-500/15 text-slate-500 hover:text-rose-400 shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="px-3 py-2 border-t border-[#1F2430] bg-[#0B0D10]/85 flex items-center justify-between gap-2">
                {confirmClearAll ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void clearAllJarvisThreads();
                        setConfirmClearAll(false);
                        setHistoryOpen(false);
                      }}
                      className="flex-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-200 transition-colors"
                    >
                      Подтвердить удаление всех?
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-1 rounded-md text-[11px] bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-slate-100"
                    >
                      Отмена
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-rose-500/15 border border-[#1F2430] hover:border-rose-500/35 text-slate-400 hover:text-rose-300 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Удалить всю историю
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {jarvisMessages.length === 0 &&
            !live.liveUserText &&
            !live.liveModelText &&
            live.liveTools.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-3 py-6 space-y-3">
                <p className="text-xs text-slate-400 leading-relaxed max-w-xs">
                  Готов к работе. Пишите команды текстом для тихих ответов или
                  нажмите микрофон для живого диалога в Gemini Live.
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void handleSubmitPrompt(q)}
                      className="px-2.5 py-1 rounded-lg text-[11px] bg-[#12151C] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              jarvisMessages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? "bg-sky-500/15 border border-sky-500/35 text-slate-100"
                          : "bg-[#12151C] border border-[#1F2430] text-slate-200"
                      }`}
                    >
                      {msg.attachment?.kind === "image" && msg.attachment.base64 && (
                        <div className="mb-2 rounded-lg overflow-hidden border border-sky-500/30 bg-[#0B0D10]">
                          <img
                            src={`data:${msg.attachment.mimeType};base64,${msg.attachment.base64}`}
                            alt={msg.attachment.name || "Скриншот экрана"}
                            className="max-h-40 w-full object-contain bg-black/50"
                          />
                          {(msg.attachment.width || msg.attachment.name) && (
                            <div className="px-2 py-0.5 text-[9px] font-mono text-slate-400 border-t border-[#1F2430] flex items-center justify-between gap-2">
                              <span className="truncate">
                                {msg.attachment.name
                                  ? msg.attachment.name
                                  : `Vision • ${
                                      msg.attachment.mode === "active_window"
                                        ? "Окно"
                                        : "Экран"
                                    }`}
                              </span>
                              {msg.attachment.width && msg.attachment.height && (
                                <span className="shrink-0">
                                  {msg.attachment.width}×{msg.attachment.height}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {msg.attachment?.kind === "file" && (
                        <div className="mb-2 rounded-lg border border-sky-500/30 bg-[#0B0D10] px-2.5 py-1.5 flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-medium text-sky-200 truncate">
                              {msg.attachment.name || "Прикреплённый файл"}
                            </p>
                            {msg.attachment.sizeBytes !== undefined && (
                              <p className="text-[9px] font-mono text-slate-500">
                                {msg.attachment.sizeBytes < 1024
                                  ? `${msg.attachment.sizeBytes} Б`
                                  : `${(msg.attachment.sizeBytes / 1024).toFixed(1)} КБ`}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {msg.content}

                      {!isUser && (
                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSpeakMessage(msg.id, msg.content)}
                            title={
                              speakingMessageId === msg.id
                                ? "Остановить озвучку"
                                : "Озвучить ответ"
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] border transition-colors ${
                              speakingMessageId === msg.id
                                ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300"
                                : "text-slate-400 hover:text-sky-300 bg-[#0B0D10] border-[#1F2430]"
                            }`}
                          >
                            {speakingMessageId === msg.id ? (
                              <VolumeX className="w-2.5 h-2.5" />
                            ) : (
                              <Volume2 className="w-2.5 h-2.5" />
                            )}
                            {speakingMessageId === msg.id ? "Стоп" : "Озвучить"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void copyToClipboard(msg.content).then(() =>
                                pushToast({
                                  type: "success",
                                  title: "Ответ скопирован в буфер",
                                })
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-400 hover:text-sky-300 bg-[#0B0D10] border border-[#1F2430] transition-colors"
                          >
                            <Copy className="w-2.5 h-2.5" />
                            Скопировать ответ
                          </button>
                        </div>
                      )}

                      {msg.tool_calls.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-[#1F2430] space-y-1.5">
                          {msg.tool_calls.map((tc, idx) => (
                            <ToolCallCard
                              key={`${tc.name}-${idx}`}
                              toolCall={tc}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {live.liveUserText && (
              <div className="flex flex-col items-end">
                <div className="max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words bg-cyan-500/15 border border-cyan-500/40 text-cyan-100">
                  {live.liveUserText}
                </div>
              </div>
            )}

            {(live.liveModelText || live.liveTools.length > 0) && (
              <div className="flex flex-col items-start">
                <div className="max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words bg-[#12151C] border border-emerald-500/35 text-slate-200 space-y-2">
                  {live.liveModelText && <div>{live.liveModelText}</div>}
                  {live.liveTools.length > 0 && (
                    <div className="space-y-1.5">
                      {live.liveTools.map((tc, idx) => (
                        <ToolCallCard
                          key={`live-${tc.name}-${idx}`}
                          toolCall={tc}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {jarvisThinking && (
              <div className="flex items-start">
                <div className="rounded-xl px-3.5 py-2 bg-[#12151C] border border-[#1F2430] text-xs text-sky-300 animate-pulse">
                  Анализирую и выполняю команду...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Human-in-the-loop Skill / Rule Proposal Card */}
          {pendingSkillProposal && (
            <div className="mx-3 mb-2 rounded-xl bg-cyan-500/10 border border-cyan-500/45 p-3 space-y-2">
              <div className="flex items-start gap-2">
                <BookOpen className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                      {pendingSkillProposal.kind === "rule" ? "Правило" : "Навык"}
                    </span>
                    <p className="text-xs font-semibold text-cyan-100 truncate">
                      {pendingSkillProposal.title}
                    </p>
                  </div>
                  {pendingSkillProposal.triggerHint && (
                    <p className="text-[10px] font-mono text-sky-300/90 mt-1">
                      Триггер: {pendingSkillProposal.triggerHint}
                    </p>
                  )}
                  <pre className="mt-1.5 max-h-24 overflow-y-auto rounded bg-[#0B0D10] border border-[#1F2430] p-2 text-[10px] font-mono text-slate-200 whitespace-pre-wrap break-words">
                    {pendingSkillProposal.content}
                  </pre>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => rejectPendingSkillProposal()}
                  className="px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                >
                  Отклонить
                </button>
                <button
                  type="button"
                  onClick={() => void approvePendingSkillProposal()}
                  className="px-3 py-1 rounded-md text-[11px] font-medium bg-cyan-400 hover:bg-cyan-300 text-slate-950"
                >
                  Сохранить
                </button>
              </div>
            </div>
          )}

          {/* Unified Confirmation Card for Destructive / System / File-Edit Tools */}
          {pendingActionConfirmation && (
            <div
              className={`mx-3 mb-2 rounded-xl border p-3 space-y-2 ${
                pendingActionConfirmation.dangerLevel === "danger"
                  ? "bg-rose-500/10 border-rose-500/45"
                  : "bg-amber-500/10 border-amber-500/40"
              }`}
            >
              <div className="flex items-start gap-2">
                {pendingActionConfirmation.dangerLevel === "danger" ? (
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <FileWarning className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-xs font-semibold ${
                      pendingActionConfirmation.dangerLevel === "danger"
                        ? "text-rose-200"
                        : "text-amber-200"
                    }`}
                  >
                    {pendingActionConfirmation.title}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                    {pendingActionConfirmation.description}
                  </p>
                  {pendingActionConfirmation.targetLabel && (
                    <p className="text-[10px] font-mono text-slate-400 truncate mt-1">
                      {pendingActionConfirmation.targetLabel}
                    </p>
                  )}
                  {pendingActionConfirmation.preview && (
                    <pre className="mt-1.5 max-h-24 overflow-y-auto rounded bg-[#0B0D10] border border-[#1F2430] p-2 text-[10px] font-mono text-slate-300 whitespace-pre-wrap break-all">
                      {pendingActionConfirmation.preview}
                    </pre>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => resolveActionConfirmation(false)}
                  className="px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => resolveActionConfirmation(true)}
                  className={`px-3 py-1 rounded-md text-[11px] font-medium text-slate-950 ${
                    pendingActionConfirmation.dangerLevel === "danger"
                      ? "bg-rose-400 hover:bg-rose-300"
                      : "bg-amber-400 hover:bg-amber-300"
                  }`}
                >
                  Подтвердить
                </button>
              </div>
            </div>
          )}

          {/* Quick Surfing & Clipboard Actions Bar */}
          <div className="px-3 py-2 border-t border-[#1F2430] bg-[#0B0D10]/50 space-y-1.5">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 mr-1">
                <Clipboard className="w-3 h-3 text-sky-400" />
                Из буфера:
              </span>
              {(
                ["Перевести", "Выжимка", "Ответить", "Разобрать код"] as const
              ).map((lbl) => (
                <button
                  key={lbl}
                  type="button"
                  disabled={jarvisThinking}
                  onClick={() => void handleClipboardAction(lbl)}
                  className="px-2 py-0.5 rounded text-[10px] bg-[#12151C] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 disabled:opacity-40 transition-colors"
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                disabled={jarvisThinking}
                onClick={() => void handleBlackboxFromClipboard()}
                title="Разобрать содержимое буфера в структурированный Markdown-конспект/чек-лист"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-200 disabled:opacity-40 transition-colors"
              >
                <Box className="w-2.5 h-2.5" />
                Чёрный ящик
              </button>
            </div>

            <div className="flex items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 mr-1">
                <Globe className="w-3 h-3 text-cyan-400" />
                Браузер:
              </span>
              <button
                type="button"
                disabled={jarvisThinking}
                onClick={() => void handleSummarizeBrowserTab()}
                className="px-2 py-0.5 rounded text-[10px] bg-[#12151C] hover:bg-cyan-500/15 border border-[#1F2430] hover:border-cyan-500/40 text-slate-300 hover:text-cyan-300 disabled:opacity-40 transition-colors"
              >
                Пересказать активную вкладку
              </button>
            </div>
          </div>

          {/* Pending Vision Screenshot Attachment Preview */}
          {pendingVisionCapture && (
            <div className="mx-3 mb-2 rounded-xl bg-[#0B0D10] border border-sky-500/40 p-2 flex items-center gap-2.5">
              <img
                src={`data:${pendingVisionCapture.mimeType};base64,${pendingVisionCapture.base64}`}
                alt="Превью скриншота"
                className="w-16 h-11 rounded-md object-cover border border-[#1F2430] shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-sky-200 truncate">
                  Скриншот прикреплён ({pendingVisionCapture.width}×
                  {pendingVisionCapture.height})
                </div>
                <label className="mt-0.5 inline-flex items-center gap-1.5 text-[10px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visionAutoAnalyze}
                    onChange={(e) => void setVisionAutoAnalyze(e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Авто-анализ по ⌘⇧E</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => setPendingVisionCapture(null)}
                title="Убрать скриншот"
                className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-rose-300 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending File Attachment Preview */}
          {pendingFileAttachment && (
            <div className="mx-3 mb-2 rounded-xl bg-[#0B0D10] border border-emerald-500/40 p-2 flex items-center gap-2.5">
              {pendingFileAttachment.kind === "image" && pendingFileAttachment.base64 ? (
                <img
                  src={`data:${pendingFileAttachment.mimeType};base64,${pendingFileAttachment.base64}`}
                  alt={pendingFileAttachment.name}
                  className="w-12 h-10 rounded-md object-cover border border-[#1F2430] shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-300 shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-emerald-200 truncate">
                  {pendingFileAttachment.name}
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate">
                  {pendingFileAttachment.kind === "pdf"
                    ? "PDF"
                    : pendingFileAttachment.kind === "image"
                    ? "Изображение"
                    : pendingFileAttachment.kind === "text"
                    ? "Текст / Код"
                    : "Файл"}{" "}
                  •{" "}
                  {pendingFileAttachment.sizeBytes < 1024
                    ? `${pendingFileAttachment.sizeBytes} Б`
                    : `${(pendingFileAttachment.sizeBytes / 1024).toFixed(1)} КБ`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingFileAttachment(null)}
                title="Убрать прикреплённый файл"
                className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-rose-300 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmitPrompt(input);
            }}
            className="p-3 border-t border-[#1F2430] bg-[#0B0D10]/80 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={() => {
              void claimAudioFocus("main");
              live.toggleSession();
            }}
              title={
                live.isActive
                  ? "Остановить Gemini Live и вернуться в текстовый режим"
                  : `Запустить голосовой режим Gemini Live (${jarvisLiveVoice})`
              }
              className={`p-2 rounded-lg border shrink-0 transition-all ${
                live.isActive
                  ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.3)]"
                  : "bg-[#12151C] hover:bg-[#171B24] border-[#1F2430] text-slate-300 hover:text-sky-300"
              }`}
            >
              {live.isActive ? (
                <Square className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={attachingFile || jarvisThinking}
              onClick={() => void handlePickChatFile()}
              title="Прикрепить любой файл с диска (PDF, DOCX, код, текст, фото)"
              className="p-2 rounded-lg border shrink-0 bg-[#12151C] hover:bg-emerald-500/15 border-[#1F2430] hover:border-emerald-500/45 text-slate-300 hover:text-emerald-300 disabled:opacity-40 transition-all"
            >
              {attachingFile ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              ) : (
                <Paperclip className="w-4 h-4" />
              )}
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={jarvisThinking}
              placeholder={`Команда: ${assistantName}...`}
              className="flex-1 min-w-0 rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
            />

            <button
              type="submit"
              disabled={
                (!input.trim() && !pendingVisionCapture && !pendingFileAttachment) ||
                jarvisThinking
              }
              className="p-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
              title="Отправить"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {settingsOpen && (
        <JarvisSettingsModal
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </aside>
  );
}
