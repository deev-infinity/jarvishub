import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clipboard,
  Copy,
  FileWarning,
  Globe,
  Maximize2,
  Mic,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import { useGeminiLive } from "../../hooks/useGeminiLive";
import {
  copyToClipboard,
  readActiveBrowserTab,
  readLocalClipboard,
} from "../../services/tauri";
import { useJarvisStore } from "../../store/useJarvisStore";
import type { JarvisCoreState } from "../../types";
import { JarvisCore } from "./JarvisCore";
import { JarvisSettingsModal } from "./JarvisSettingsModal";

const QUICK_PROMPTS = [
  "Статус системы",
  "Найди проекты",
  "Заметка: Идея | Проверить релиз",
];

export function JarvisPanel() {
  const {
    jarvisMessages,
    jarvisPanelMode,
    jarvisThinking,
    jarvisLiveVoice,
    pendingFileEdit,
    setJarvisPanelMode,
    toggleJarvisFullscreen,
    sendJarvisPrompt,
    appendJarvisExchange,
    clearJarvisHistory,
    resolveFileEditConfirmation,
    pushToast,
  } = useJarvisStore();

  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmitPrompt = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;
      setInput("");
      await sendJarvisPrompt(clean);
    },
    [sendJarvisPrompt]
  );

  const live = useGeminiLive({
    voiceName: jarvisLiveVoice,
    onCommitMessage: appendJarvisExchange,
    onError: (msg) => {
      pushToast({
        type: "warning",
        title: "Gemini Live",
        description: msg,
      });
    },
  });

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
    live.liveUserText,
    live.liveModelText,
  ]);

  // Global Cmd+J / Ctrl+J shortcut for Fullscreen "Пульт Джарвиса"
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleJarvisFullscreen();
      } else if (e.key === "Escape" && jarvisPanelMode === "fullscreen") {
        setJarvisPanelMode("dock");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [jarvisPanelMode, setJarvisPanelMode, toggleJarvisFullscreen]);

  const coreState: JarvisCoreState =
    jarvisThinking || live.isConnecting || live.isReconnecting
      ? "thinking"
      : live.isSpeaking
      ? "speaking"
      : live.isListening
      ? "listening"
      : "idle";

  if (jarvisPanelMode === "collapsed") {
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
          onClick={live.toggleSession}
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

  const isFullscreen = jarvisPanelMode === "fullscreen";

  const containerClass = isFullscreen
    ? "fixed inset-0 z-40 bg-[#0B0D10]/95 backdrop-blur-xl flex flex-col"
    : "w-[368px] shrink-0 h-full bg-[#0E1116] border-l border-[#1F2430] flex flex-col";

  return (
    <aside className={containerClass}>
      {/* Assistant Header */}
      <div className="px-4 py-3 border-b border-[#1F2430] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-100 truncate">
              {isFullscreen ? "Пульт Джарвиса" : "Джарвис Ассистент"}
            </h2>
            <p className="text-[10px] text-slate-500 font-mono">
              {live.isReconnecting
                ? "Обновляю сессию…"
                : live.isActive
                ? `LIVE • ${jarvisLiveVoice}`
                : live.hasError
                ? "Ошибка Live-соединения"
                : isFullscreen
                ? "Fullscreen HUD • Esc"
                : "Текстовый режим • ⌘J"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {live.isReconnecting && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-amber-500/15 border border-amber-500/35 text-amber-300">
              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
              Обновление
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
            onClick={() => setSettingsOpen(true)}
            title="Настройки Джарвиса (API Key и голос Gemini Live)"
            className="p-1.5 rounded-md bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>

          {jarvisMessages.length > 0 && (
            <button
              type="button"
              onClick={() => void clearJarvisHistory()}
              title="Очистить историю диалога"
              className="p-1.5 rounded-md bg-[#12151C] hover:bg-rose-500/15 border border-[#1F2430] text-slate-400 hover:text-rose-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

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

      {/* Neural Core + Conversation Area */}
      <div
        className={`flex-1 min-h-0 flex ${
          isFullscreen ? "flex-col lg:flex-row max-w-6xl w-full mx-auto" : "flex-col"
        }`}
      >
        {/* Holographic Core Orb */}
        <div
          className={`flex flex-col items-center justify-center border-[#1F2430] ${
            isFullscreen
              ? "lg:w-96 py-8 px-6 border-b lg:border-b-0 lg:border-r"
              : "py-3 px-4 border-b bg-[#0B0D10]/60"
          }`}
        >
          <JarvisCore
            state={coreState}
            audioLevel={live.audioLevel}
            size={isFullscreen ? 240 : 148}
            onClick={live.toggleSession}
          />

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
                  ? "Джарвис говорит (можно перебить)"
                  : "Gemini Live слушает..."}
              </span>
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
        </div>

        {/* Messages + Input */}
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {jarvisMessages.length === 0 && !live.liveUserText && !live.liveModelText ? (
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
                      {msg.content}

                      {!isUser && (
                        <div className="mt-2 flex justify-end">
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
                        <div className="mt-2 pt-2 border-t border-[#1F2430] space-y-1">
                          {msg.tool_calls.map((tc, idx) => (
                            <div
                              key={`${tc.name}-${idx}`}
                              className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400"
                            >
                              {tc.ok ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                              ) : (
                                <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                              )}
                              <Wrench className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                              <span className="text-sky-300">{tc.name}:</span>
                              <span className="truncate">{tc.resultSummary}</span>
                            </div>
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

            {live.liveModelText && (
              <div className="flex flex-col items-start">
                <div className="max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words bg-[#12151C] border border-emerald-500/35 text-slate-200">
                  {live.liveModelText}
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

          {/* Confirmation card for append_or_edit_file */}
          {pendingFileEdit && (
            <div className="mx-3 mb-2 rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 space-y-2">
              <div className="flex items-start gap-2">
                <FileWarning className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-amber-200">
                    Подтвердите изменение файла ({pendingFileEdit.mode === "append" ? "дописать" : "заменить"})
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                    {pendingFileEdit.path}
                  </p>
                  <pre className="mt-1.5 max-h-24 overflow-y-auto rounded bg-[#0B0D10] border border-[#1F2430] p-2 text-[10px] font-mono text-slate-300 whitespace-pre-wrap break-all">
                    {pendingFileEdit.content}
                  </pre>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => resolveFileEditConfirmation(false)}
                  className="px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => resolveFileEditConfirmation(true)}
                  className="px-3 py-1 rounded-md text-[11px] font-medium bg-amber-400 hover:bg-amber-300 text-slate-950"
                >
                  Подтвердить запись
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
              onClick={live.toggleSession}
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

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={jarvisThinking}
              placeholder="Команда Джарвису..."
              className="flex-1 min-w-0 rounded-lg bg-[#12151C] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
            />

            <button
              type="submit"
              disabled={!input.trim() || jarvisThinking}
              className="p-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
              title="Отправить"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {settingsOpen && (
        <JarvisSettingsModal onClose={() => setSettingsOpen(false)} />
      )}
    </aside>
  );
}
