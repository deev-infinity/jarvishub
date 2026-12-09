import { useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  Camera,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Mic,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { getSetting, saveSetting } from "../../services/database";
import { getGeminiApiKey, saveGeminiApiKey } from "../../services/tauri";
import {
  DEFAULT_STARTUP_GREETING_TEXT,
  deriveDefaultWakePhrase,
  normalizeWakeIdleTimeoutSec,
} from "../../services/wakeWord";
import {
  formatShortcutLabel,
  UNIVERSAL_ACTION_OPTIONS,
  type UniversalButtonAction,
  WIDGET_SHORTCUT_OPTIONS,
} from "../../services/widgetConfig";
import { useJarvisStore } from "../../store/useJarvisStore";
import type {
  AssistantPersonaMode,
  JarvisJobKind,
  JarvisSkillKind,
  JarvisSkillRecord,
} from "../../types";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_LIVE_VOICE = "Charon";

const MODEL_OPTIONS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
];

const LIVE_VOICE_OPTIONS = [
  { id: "Charon", label: "Charon — глубокий, спокойный мужской" },
  { id: "Puck", label: "Puck — энергичный мужской" },
  { id: "Fenrir", label: "Fenrir — выразительный мужской" },
];

const PERSONA_MODE_OPTIONS: Array<{
  id: AssistantPersonaMode;
  label: string;
  desc: string;
}> = [
  { id: "core", label: "Core", desc: "Универсальный баланс для всех задач" },
  { id: "dev", label: "Dev", desc: "Фокус на коде, ошибках, терминале и Штабе" },
  { id: "ops", label: "Ops", desc: "Сеть, диски, WoL, бэкапы и безопасность" },
  { id: "voice", label: "Voice", desc: "Сверхкороткие разговорные ответы (в дороге)" },
];

export type JarvisSettingsTab = "general" | "skills" | "jobs";

export function JarvisSettingsModal({
  onClose,
  initialTab = "general",
}: {
  onClose: () => void;
  initialTab?: JarvisSettingsTab;
}) {
  const {
    assistantName,
    assistantMode,
    visionAutoAnalyze,
    wakeWordEnabled,
    wakeWordPhrase,
    wakeIdleTimeoutSec,
    liveAutoStart,
    startupGreetingEnabled,
    startupGreetingText,
    widgetToggleShortcut,
    universalAction,
    universalAppName,
    skills,
    peers,
    localNodeCapabilities,
    jobs,
    jobRuns,
    memories,
    setAssistantName,
    setAssistantMode,
    setVisionAutoAnalyze,
    setWakeWordEnabled,
    setWakeWordPhrase,
    setWakeIdleTimeoutSec,
    setLiveAutoStart,
    setStartupGreeting,
    setWidgetToggleShortcut,
    setUniversalButtonConfig,
    setJarvisLiveVoice,
    refreshSkills,
    saveSkill,
    setSkillEnabled,
    removeSkill,
    refreshJobsAndRuns,
    createJob,
    toggleJob,
    removeJob,
    runJobNow,
    updateLocalNodeTags,
    refreshMemories,
    forgetMemory,
    pushToast,
  } = useJarvisStore();

  const [tab, setTab] = useState<JarvisSettingsTab>(initialTab);

  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [liveVoice, setLiveVoice] = useState(DEFAULT_LIVE_VOICE);
  const [draftName, setDraftName] = useState(assistantName);
  const [draftMode, setDraftMode] = useState<AssistantPersonaMode>(assistantMode);
  const [draftAutoVision, setDraftAutoVision] = useState(visionAutoAnalyze);
  const [draftWakeEnabled, setDraftWakeEnabled] = useState(wakeWordEnabled);
  const [draftWakePhrase, setDraftWakePhrase] = useState(wakeWordPhrase);
  const [draftWakeTimeoutSec, setDraftWakeTimeoutSec] = useState(wakeIdleTimeoutSec);
  const [draftLiveAutoStart, setDraftLiveAutoStart] = useState(liveAutoStart);
  const [draftStartupGreetingEnabled, setDraftStartupGreetingEnabled] = useState(
    startupGreetingEnabled
  );
  const [draftStartupGreetingText, setDraftStartupGreetingText] = useState(
    startupGreetingText
  );
  const [draftWidgetShortcut, setDraftWidgetShortcut] = useState(
    widgetToggleShortcut
  );
  const [draftUniversalAction, setDraftUniversalAction] =
    useState<UniversalButtonAction>(universalAction);
  const [draftUniversalApp, setDraftUniversalApp] = useState(universalAppName);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<JarvisSkillRecord | null>(null);
  const [skillTitle, setSkillTitle] = useState("");
  const [skillKind, setSkillKind] = useState<JarvisSkillKind>("skill");
  const [skillTrigger, setSkillTrigger] = useState("");
  const [skillContent, setSkillContent] = useState("");
  const [savingSkill, setSavingSkill] = useState(false);

  const [tagsDraft, setTagsDraft] = useState(
    (localNodeCapabilities?.tags ?? []).join(", ")
  );
  const [supportsHeavyDraft, setSupportsHeavyDraft] = useState(
    localNodeCapabilities?.supportsHeavyTasks ?? false
  );
  const [supportsModelsDraft, setSupportsModelsDraft] = useState(
    localNodeCapabilities?.supportsLocalModels ?? false
  );
  const [supportsWorkersDraft, setSupportsWorkersDraft] = useState(
    localNodeCapabilities?.supportsWorkers ?? true
  );
  const [savingCaps, setSavingCaps] = useState(false);

  const [jobTitle, setJobTitle] = useState("");
  const [jobKind, setJobKind] = useState<JarvisJobKind>("url_monitor");
  const [jobTargetNode, setJobTargetNode] = useState("local");
  const [jobInterval, setJobInterval] = useState(30);
  const [jobUrls, setJobUrls] = useState("");
  const [jobCriteria, setJobCriteria] = useState("");
  const [creatingJob, setCreatingJob] = useState(false);
  const [runningJobId, setRunningJobId] = useState<number | null>(null);

  useEffect(() => {
    void refreshSkills();
    void refreshJobsAndRuns();
    void refreshMemories();
    void Promise.all([
      getGeminiApiKey().catch(() => ""),
      getSetting("gemini_model"),
      getSetting("gemini_live_voice"),
    ]).then(([savedKey, savedModel, savedLiveVoice]) => {
      if (savedKey) setApiKey(savedKey);
      if (savedModel && savedModel.trim()) setModel(savedModel.trim());
      if (savedLiveVoice && savedLiveVoice.trim()) {
        setLiveVoice(savedLiveVoice.trim());
      }
    });
  }, [refreshSkills]);

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const cleanLiveVoice = liveVoice.trim() || DEFAULT_LIVE_VOICE;
      await saveGeminiApiKey(apiKey.trim());
      await saveSetting("gemini_model", model.trim() || DEFAULT_MODEL);
      await saveSetting("gemini_live_voice", cleanLiveVoice);
      setJarvisLiveVoice(cleanLiveVoice);
      await setAssistantName(draftName);
      await setAssistantMode(draftMode);
      await setVisionAutoAnalyze(draftAutoVision);
      await setWakeWordEnabled(draftWakeEnabled);
      await setWakeWordPhrase(draftWakePhrase);
      await setWakeIdleTimeoutSec(draftWakeTimeoutSec);
      await setLiveAutoStart(draftLiveAutoStart);
      await setStartupGreeting({
        enabled: draftStartupGreetingEnabled,
        text: draftStartupGreetingText,
      });
      await setWidgetToggleShortcut(draftWidgetShortcut);
      await setUniversalButtonConfig(draftUniversalAction, draftUniversalApp);

      pushToast({
        type: "success",
        title: `Настройки «${draftName.trim() || "Джарвис Ассистент"}» сохранены`,
        description: apiKey.trim()
          ? `Режим: ${draftMode.toUpperCase()} • Чат: ${
              model.trim() || DEFAULT_MODEL
            } • Live: ${cleanLiveVoice}`
          : "API-ключ очищен — активен локальный offline-парсер.",
      });
      onClose();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка сохранения настроек",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const openNewSkillForm = () => {
    setEditingSkill(null);
    setSkillTitle("");
    setSkillKind("skill");
    setSkillTrigger("");
    setSkillContent("");
    setSkillEditorOpen(true);
  };

  const openEditSkillForm = (skill: JarvisSkillRecord) => {
    setEditingSkill(skill);
    setSkillTitle(skill.title);
    setSkillKind(skill.kind);
    setSkillTrigger(skill.triggerHint);
    setSkillContent(skill.content);
    setSkillEditorOpen(true);
  };

  useEffect(() => {
    if (localNodeCapabilities) {
      setTagsDraft(localNodeCapabilities.tags.join(", "));
      setSupportsHeavyDraft(localNodeCapabilities.supportsHeavyTasks);
      setSupportsModelsDraft(localNodeCapabilities.supportsLocalModels);
      setSupportsWorkersDraft(localNodeCapabilities.supportsWorkers);
    }
  }, [localNodeCapabilities]);

  const handleSaveNodeCaps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCaps) return;
    setSavingCaps(true);
    try {
      const parsedTags = tagsDraft
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const updated = await updateLocalNodeTags(parsedTags, {
        supportsHeavyTasks: supportsHeavyDraft,
        supportsLocalModels: supportsModelsDraft,
        supportsWorkers: supportsWorkersDraft,
      });
      if (updated) {
        pushToast({ type: "success", title: "Возможности узла обновлены" });
      }
    } finally {
      setSavingCaps(false);
    }
  };

  const handleCreateJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobTitle.trim() || creatingJob) return;
    setCreatingJob(true);
    try {
      const urlsList = jobUrls
        .split(/[\n,]/)
        .map((u) => u.trim())
        .filter(Boolean);
      const criteriaList = jobCriteria
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);

      const created = await createJob({
        title: jobTitle.trim(),
        jobKind,
        targetNode: jobTargetNode,
        intervalMinutes: Math.max(1, Number(jobInterval) || 30),
        enabled: true,
        config: {
          urls: urlsList.length > 0 ? urlsList : undefined,
          criteria: criteriaList.length > 0 ? criteriaList : undefined,
          commandOrUrl: urlsList[0],
          taskKind: jobKind === "spider_audit" ? "spider_audit" : "url_check",
        },
      });
      if (created) {
        setJobTitle("");
        setJobUrls("");
        setJobCriteria("");
      }
    } finally {
      setCreatingJob(false);
    }
  };

  const handleRunJobNow = async (jobId: number) => {
    setRunningJobId(jobId);
    try {
      await runJobNow(jobId);
    } finally {
      setRunningJobId(null);
    }
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillTitle.trim() || !skillContent.trim() || savingSkill) return;
    setSavingSkill(true);
    try {
      const saved = await saveSkill({
        id: editingSkill?.id ?? null,
        title: skillTitle.trim(),
        kind: skillKind,
        triggerHint: skillTrigger.trim(),
        content: skillContent.trim(),
        enabled: editingSkill?.enabled ?? true,
      });
      if (saved) {
        setSkillEditorOpen(false);
        setEditingSkill(null);
      }
    } finally {
      setSavingSkill(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#1F2430]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Настройки ассистента
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 border-b border-[#1F2430] flex items-center gap-2 bg-[#0E1116]">
          <button
            type="button"
            onClick={() => setTab("general")}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
              tab === "general"
                ? "border-sky-400 text-sky-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            Основные & Gemini
          </button>
          <button
            type="button"
            onClick={() => setTab("skills")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
              tab === "skills"
                ? "border-cyan-400 text-cyan-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Навыки и правила ({skills.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("jobs")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
              tab === "jobs"
                ? "border-emerald-400 text-emerald-300"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Узлы и воркеры ({jobs.filter((j) => j.enabled).length}/{jobs.length})
          </button>
        </div>

        {tab === "general" ? (
          <form
            onSubmit={handleSaveGeneral}
            className="p-5 space-y-4 overflow-y-auto"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                  <Bot className="w-3.5 h-3.5 text-sky-400" />
                  Имя ассистента
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    const prevDefault = deriveDefaultWakePhrase(draftName);
                    setDraftName(nextName);
                    if (
                      !draftWakePhrase.trim() ||
                      draftWakePhrase.trim() === prevDefault
                    ) {
                      setDraftWakePhrase(deriveDefaultWakePhrase(nextName));
                    }
                  }}
                  placeholder="Джарвис Ассистент"
                  className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Режим / Роль
                </label>
                <select
                  value={draftMode}
                  onChange={(e) =>
                    setDraftMode(e.target.value as AssistantPersonaMode)
                  }
                  className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                >
                  {PERSONA_MODE_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.desc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg bg-[#0B0D10] border border-[#1F2430] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={draftAutoVision}
                onChange={(e) => setDraftAutoVision(e.target.checked)}
                className="mt-0.5 accent-sky-400"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <Camera className="w-3.5 h-3.5 text-sky-400" />
                  Авто-анализ при хоткее «Глаза Джарвиса» (⌘⇧E)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Если включено — скриншот сразу отправляется на анализ. Если выключено — прикрепляется превью в поле ввода.
                </p>
              </div>
            </label>

            {/* Hands-Free Wake Word & Auto-Return Settings */}
            <div className="rounded-xl bg-[#0B0D10] border border-cyan-500/25 p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                <Mic className="w-3.5 h-3.5 text-cyan-400" />
                <span>Hands-Free активация по голосу</span>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftWakeEnabled}
                  onChange={(e) => setDraftWakeEnabled(e.target.checked)}
                  className="mt-0.5 accent-cyan-400"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    Отзыв на «{draftWakePhrase.trim() || "Привет Джарвис"}»
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    По умолчанию ждёт фразу в фоне без нажатия кнопок (переключатель ⌘⇧J / Ctrl+Shift+J) и возвращает микрофон в ожидание после паузы тишины.
                  </p>
                </div>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Фраза активации
                  </label>
                  <input
                    type="text"
                    value={draftWakePhrase}
                    onChange={(e) => setDraftWakePhrase(e.target.value)}
                    placeholder="Привет Джарвис"
                    className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Таймаут возврата в ожидание (сек)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={draftWakeTimeoutSec}
                    onChange={(e) =>
                      setDraftWakeTimeoutSec(
                        normalizeWakeIdleTimeoutSec(e.target.value)
                      )
                    }
                    className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-[#1F2430]/70">
                <input
                  type="checkbox"
                  checked={draftLiveAutoStart}
                  onChange={(e) => setDraftLiveAutoStart(e.target.checked)}
                  className="mt-0.5 accent-cyan-400"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    Запускать сразу в активном голосовом диалоге
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Если включено — сразу открывает Gemini Live при старте JarvisHub вместо режима ожидания фразы.
                  </p>
                </div>
              </label>

              <div className="pt-2 border-t border-[#1F2430]/70 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftStartupGreetingEnabled}
                    onChange={(e) =>
                      setDraftStartupGreetingEnabled(e.target.checked)
                    }
                    className="mt-0.5 accent-cyan-400"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200">
                      Голосовое приветствие при каждом запуске
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      При наличии API-ключа каждый новый запуск активирует голос и произносит приветствие (ручное выключение микрофона действует только в текущей сессии).
                    </p>
                  </div>
                </label>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-400">
                      Текст вступительного приветствия
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftStartupGreetingText(DEFAULT_STARTUP_GREETING_TEXT)
                      }
                      className="inline-flex items-center gap-1 text-[10px] text-cyan-300 hover:text-cyan-200"
                      title="Сбросить на стандартное приветствие"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Сбросить
                    </button>
                  </div>
                  <input
                    type="text"
                    value={draftStartupGreetingText}
                    onChange={(e) =>
                      setDraftStartupGreetingText(e.target.value)
                    }
                    placeholder={DEFAULT_STARTUP_GREETING_TEXT}
                    className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Горячая клавиша виджета «Мини-Джарвис»
                  </label>
                  <select
                    value={draftWidgetShortcut}
                    onChange={(e) => setDraftWidgetShortcut(e.target.value)}
                    className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                  >
                    {WIDGET_SHORTCUT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {formatShortcutLabel(opt)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-2 border-t border-[#1F2430]/70 space-y-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Универсальная кнопка возле ядра
                    </label>
                    <select
                      value={draftUniversalAction}
                      onChange={(e) =>
                        setDraftUniversalAction(
                          e.target.value as UniversalButtonAction
                        )
                      }
                      className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                    >
                      {UNIVERSAL_ACTION_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label} — {opt.description}
                        </option>
                      ))}
                    </select>
                  </div>

                  {draftUniversalAction === "launch_app" && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Программа для запуска (Chrome, Opera, VS Code, Cursor…)
                      </label>
                      <input
                        type="text"
                        value={draftUniversalApp}
                        onChange={(e) => setDraftUniversalApp(e.target.value)}
                        placeholder="Google Chrome"
                        className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500/60"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] p-3 text-[11px] text-slate-400 leading-relaxed">
              API-ключ сохраняется в защищённом системном хранилище{" "}
              <code className="text-sky-300">macOS Keychain</code> и используется
              для текстового чата, Vision и Gemini Live.
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                Gemini API Key
              </label>
              <div className="flex gap-1.5">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Вставьте ваш Gemini API ключ..."
                  className="flex-1 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="px-2.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-200"
                  title={showKey ? "Скрыть ключ" : "Показать ключ"}
                >
                  {showKey ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Модель Gemini (текст + Vision)
                </label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                >
                  {MODEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
                  <Radio className="w-3.5 h-3.5 text-cyan-400" />
                  Голос Gemini Live
                </label>
                <select
                  value={liveVoice}
                  onChange={(e) => setLiveVoice(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                >
                  {LIVE_VOICE_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430]"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 transition-colors"
              >
                {saving ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </form>
        ) : tab === "skills" ? (
          <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-400 leading-snug">
                Активные навыки и правила подмешиваются в системный контекст (текст + Live). Агент может только предлагать их через кнопку «Сохранить» в чате.
              </p>
              <button
                type="button"
                onClick={openNewSkillForm}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
            </div>

            {skillEditorOpen && (
              <form
                onSubmit={handleSaveSkill}
                className="rounded-xl bg-[#0B0D10] border border-sky-500/40 p-3.5 space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={skillTitle}
                    onChange={(e) => setSkillTitle(e.target.value)}
                    placeholder="Название навыка или правила"
                    className="sm:col-span-2 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                  />
                  <select
                    value={skillKind}
                    onChange={(e) =>
                      setSkillKind(e.target.value as JarvisSkillKind)
                    }
                    className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2 py-1.5 text-xs text-slate-100 focus:outline-none"
                  >
                    <option value="skill">Навык (Playbook)</option>
                    <option value="rule">Правило (Rule)</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={skillTrigger}
                  onChange={(e) => setSkillTrigger(e.target.value)}
                  placeholder="Триггер / когда применять (необязательно)"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
                />

                <textarea
                  rows={3}
                  required
                  value={skillContent}
                  onChange={(e) => setSkillContent(e.target.value)}
                  placeholder="Точная пошаговая инструкция или правило поведения..."
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 resize-none focus:outline-none focus:border-sky-500/60"
                />

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSkillEditorOpen(false);
                      setEditingSkill(null);
                    }}
                    className="px-2.5 py-1 rounded-md text-[11px] bg-[#171B24] border border-[#1F2430] text-slate-300"
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    disabled={savingSkill || !skillTitle.trim() || !skillContent.trim()}
                    className="px-3 py-1 rounded-md text-[11px] font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40"
                  >
                    {savingSkill ? "Сохранение..." : "Сохранить"}
                  </button>
                </div>
              </form>
            )}

            {skills.length === 0 ? (
              <div className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-6 text-center text-xs text-slate-500">
                Сохранённых навыков и правил пока нет. Попросите Джарвиса предложить правило в чате или добавьте вручную.
              </div>
            ) : (
              <div className="space-y-2">
                {skills.map((skill) => (
                  <div
                    key={skill.id}
                    className={`rounded-xl border p-3 space-y-1.5 transition-colors ${
                      skill.enabled
                        ? "bg-[#0B0D10] border-[#1F2430]"
                        : "bg-[#0B0D10]/50 border-[#1F2430]/50 opacity-65"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase border shrink-0 ${
                            skill.kind === "rule"
                              ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                              : "bg-sky-500/15 border-sky-500/35 text-sky-300"
                          }`}
                        >
                          {skill.kind === "rule" ? "Правило" : "Навык"}
                        </span>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {skill.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="inline-flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={skill.enabled}
                            onChange={(e) =>
                              void setSkillEnabled(skill.id, e.target.checked)
                            }
                            className="accent-sky-400"
                          />
                          Вкл
                        </label>
                        <button
                          type="button"
                          onClick={() => openEditSkillForm(skill)}
                          title="Редактировать"
                          className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-sky-300"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeSkill(skill.id)}
                          title="Удалить"
                          className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {skill.triggerHint && (
                      <p className="text-[10px] font-mono text-cyan-300/80">
                        Триггер: {skill.triggerHint}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-300 whitespace-pre-wrap leading-snug">
                      {skill.content}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* UX Memory Store (jarvis_memory.db) */}
            <div className="pt-3 border-t border-[#1F2430] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Долговременная память UX ({memories.length})
                </span>
                <span className="text-[10px] font-mono text-slate-500">
                  jarvis_memory.db
                </span>
              </div>
              {memories.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Факты, предпочтения («Запомни, что...») и частые пути появятся здесь автоматически.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                  {memories.map((mem) => (
                    <div
                      key={mem.id}
                      className="rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono text-cyan-300">
                          <span>{mem.category}</span>
                          {mem.usageCount > 1 && (
                            <span className="text-slate-500">×{mem.usageCount}</span>
                          )}
                        </div>
                        <p className="text-slate-300 break-words">{mem.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void forgetMemory(String(mem.id))}
                        title="Забыть запись"
                        className="p-1 rounded text-slate-500 hover:text-rose-400 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {/* Local Node Capabilities */}
            <form
              onSubmit={handleSaveNodeCaps}
              className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Server className="w-3.5 h-3.5 text-sky-400" />
                  <span>
                    Текущий узел: {localNodeCapabilities?.hostname ?? "Local"} (
                    {localNodeCapabilities?.os ?? "os"})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshJobsAndRuns()}
                  className="p-1 rounded text-slate-400 hover:text-sky-300"
                  title="Обновить список воркеров"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-slate-400 mb-1">
                  Теги возможностей (через запятую, напр.: apple-silicon, rtx5060, gpu, heavy-tasks)
                </label>
                <input
                  type="text"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 font-mono focus:outline-none focus:border-sky-500/60"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsHeavyDraft}
                    onChange={(e) => setSupportsHeavyDraft(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Тяжёлые задачи
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsModelsDraft}
                    onChange={(e) => setSupportsModelsDraft(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Локальные LLM/GPU
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportsWorkersDraft}
                    onChange={(e) => setSupportsWorkersDraft(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Фоновые воркеры
                </label>
                <button
                  type="submit"
                  disabled={savingCaps}
                  className="ml-auto px-2.5 py-1 rounded-md text-[11px] font-medium bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 disabled:opacity-40"
                >
                  {savingCaps ? "Сохранение..." : "Применить теги"}
                </button>
              </div>
            </form>

            {/* Create Background Job / Spider */}
            <form
              onSubmit={handleCreateJobSubmit}
              className="rounded-xl bg-[#0B0D10] border border-emerald-500/30 p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                Новый фоновый воркер / «Паук»
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Название (напр.: Аудит API / Паук)"
                  className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                />
                <select
                  value={jobKind}
                  onChange={(e) => setJobKind(e.target.value as JarvisJobKind)}
                  className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                >
                  <option value="url_monitor">Мониторинг URL</option>
                  <option value="spider_audit">Паук (аудит и поиск)</option>
                  <option value="distributed_task">Распределённая задача</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={jobTargetNode}
                  onChange={(e) => setJobTargetNode(e.target.value)}
                  className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                >
                  <option value="local">Узел: Текущий ПК (local)</option>
                  <option value="auto">Узел: Автовыбор (GPU/пиры)</option>
                  {peers.map((p) => (
                    <option key={p.id} value={p.device_name}>
                      Пир: {p.device_name} ({p.status})
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400 shrink-0">Интервал (мин):</span>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={jobInterval}
                    onChange={(e) => setJobInterval(Number(e.target.value) || 30)}
                    className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                  />
                </div>
              </div>

              <input
                type="text"
                value={jobUrls}
                onChange={(e) => setJobUrls(e.target.value)}
                placeholder="URL(ы) через запятую (напр.: https://example.com)"
                className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 font-mono focus:outline-none focus:border-emerald-500/60"
              />

              {jobKind === "spider_audit" && (
                <input
                  type="text"
                  value={jobCriteria}
                  onChange={(e) => setJobCriteria(e.target.value)}
                  placeholder="Критерии / ключевые слова через запятую"
                  className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
                />
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creatingJob || !jobTitle.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-400 hover:bg-emerald-300 text-slate-950 disabled:opacity-40"
                >
                  {creatingJob ? "Создание..." : "Создать воркер"}
                </button>
              </div>
            </form>

            {/* Existing Jobs */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">
                Активные и запланированные воркеры ({jobs.length})
              </div>
              {jobs.length === 0 ? (
                <div className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-4 text-center text-xs text-slate-500">
                  Воркеры пока не настроены.
                </div>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      job.enabled
                        ? "bg-[#0B0D10] border-[#1F2430]"
                        : "bg-[#0B0D10]/50 border-[#1F2430]/60 opacity-75"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 shrink-0">
                          {job.jobKind}
                        </span>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {job.title}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">
                          [{job.targetNode} • {job.intervalMinutes}м]
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={runningJobId === job.id}
                          onClick={() => void handleRunJobNow(job.id)}
                          title="Запустить сейчас"
                          className="p-1 rounded hover:bg-emerald-500/15 text-slate-300 hover:text-emerald-300 disabled:opacity-40"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                        <input
                          type="checkbox"
                          checked={job.enabled}
                          onChange={(e) => void toggleJob(job.id, e.target.checked)}
                          className="accent-emerald-400 cursor-pointer"
                          title={job.enabled ? "Поставить на паузу" : "Включить"}
                        />
                        <button
                          type="button"
                          onClick={() => void removeJob(job.id)}
                          title="Удалить воркер"
                          className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {job.lastSummary && (
                      <p className="text-[11px] text-slate-300">
                        <span className="font-mono text-slate-500 mr-1">
                          [{job.lastStatus}]
                        </span>
                        {job.lastSummary}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Recent Job Runs */}
            {jobRuns.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-300">
                  Последние отчёты ({Math.min(6, jobRuns.length)})
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {jobRuns.slice(0, 6).map((run) => (
                    <div
                      key={run.id}
                      className="rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                        <span>
                          Job #{run.jobId} • {run.targetNode} • {run.durationMs} мс
                        </span>
                        <span
                          className={
                            run.status === "ok" ? "text-emerald-400" : "text-rose-400"
                          }
                        >
                          {run.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-slate-200 mt-0.5">{run.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
