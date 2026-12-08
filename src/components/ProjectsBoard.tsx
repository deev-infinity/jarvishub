import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRightLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  CheckSquare,
  Code2,
  Cpu,
  ExternalLink,
  FileText,
  FolderOpen,
  Github,
  Loader2,
  Pencil,
  Play,
  Plus,
  Radar,
  Radio,
  Rocket,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { structureBlackboxMarkdown } from "../services/blackbox";
import {
  assistantCreateFile,
  getGeminiApiKey,
  openInEditor,
  openInSystem,
  openInTerminal,
  openUrl,
  pickSingleFolder,
  runDistributedTask,
  runProjectDevServer,
} from "../services/tauri";
import {
  buildNextStepPrompt,
  buildOfflineNextStepMarkdown,
  buildOnePromptMissionDraft,
  extractMissionActivityLogs,
  findMissionLinkedItems,
  getMissionStageIndex,
  getNextPrimaryLever,
  HQ_PIPELINE_STAGES,
} from "../services/warRoom";
import { useJarvisStore } from "../store/useJarvisStore";
import type {
  JarvisJobRunRecord,
  ProjectRecord,
  ProjectStatus,
  ProjectTask,
} from "../types";
import { isNotepadTextFile } from "./NotepadModal";

const STATUS_OPTIONS: Array<{
  id: ProjectStatus;
  label: string;
  badgeClass: string;
}> = [
  {
    id: "idea",
    label: "Идея / ТЗ",
    badgeClass: "bg-slate-700/40 border-slate-600/50 text-slate-300",
  },
  {
    id: "development",
    label: "Код / Разработка",
    badgeClass: "bg-sky-500/15 border-sky-500/40 text-sky-300",
  },
  {
    id: "mvp",
    label: "Проверка / MVP",
    badgeClass: "bg-amber-500/15 border-amber-500/40 text-amber-300",
  },
  {
    id: "production",
    label: "Релиз / Продакшн",
    badgeClass: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
  },
];

function ProjectFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: ProjectRecord | null;
  onClose: () => void;
  onSaved?: (saved: ProjectRecord) => void;
}) {
  const { nodes, saveProject } = useJarvisStore();

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(
    initial?.status ?? "development"
  );
  const [stack, setStack] = useState(initial?.stack ?? "");
  const [localPath, setLocalPath] = useState(initial?.localPath ?? "");
  const [nodeId, setNodeId] = useState<string>(
    initial?.nodeId ? String(initial.nodeId) : ""
  );
  const [githubUrl, setGithubUrl] = useState(initial?.githubUrl ?? "");
  const [deployUrl, setDeployUrl] = useState(initial?.deployUrl ?? "");
  const [devCommand, setDevCommand] = useState(
    initial?.devCommand ?? "npm run dev"
  );
  const [priority, setPriority] = useState(String(initial?.priority ?? 2));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      const saved = await saveProject({
        id: initial?.id ?? null,
        title: title.trim(),
        description: description.trim(),
        status,
        stack: stack.trim(),
        localPath: localPath.trim() || null,
        nodeId: nodeId ? Number.parseInt(nodeId, 10) : null,
        githubUrl: githubUrl.trim() || null,
        deployUrl: deployUrl.trim() || null,
        devCommand: devCommand.trim() || null,
        tasks: initial?.tasks ?? [
          { id: `${Date.now()}-1`, text: "Идея: Зафиксировать цель", done: true },
          { id: `${Date.now()}-2`, text: "Архитектура/ТЗ: Подготовить план", done: false },
          { id: `${Date.now()}-3`, text: "Код: Реализовать ключевой модуль", done: false },
          { id: `${Date.now()}-4`, text: "Проверка: Тестирование и аудит", done: false },
          { id: `${Date.now()}-5`, text: "Релиз: Сборка и деплой", done: false },
        ],
        priority: Number.parseInt(priority, 10) || 2,
      });
      if (saved) {
        onSaved?.(saved);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <h3 className="text-sm font-semibold text-slate-100">
            {initial ? `Редактировать миссию «${initial.title}»` : "Новая миссия в Штабе"}
          </h3>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">
                Название миссии / проекта
              </label>
              <input
                type="text"
                autoFocus
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Viva Globe Studio"
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Фаза
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-2 text-xs text-slate-100 focus:outline-none"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Цель и описание миссии
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Кратко о цели продукта и текущем фокусе..."
              className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 resize-none focus:outline-none focus:border-sky-500/60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">
                Стек / Контур
              </label>
              <input
                type="text"
                value={stack}
                onChange={(e) => setStack(e.target.value)}
                placeholder="Next.js, TypeScript, Rust, AI"
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Приоритет (1–10)
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Локальная папка / репозиторий
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={localPath}
                onChange={(e) => setLocalPath(e.target.value)}
                placeholder="/path/to/project или C:\Projects\..."
                className="flex-1 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
              <button
                type="button"
                onClick={async () => {
                  const picked = await pickSingleFolder("Выберите папку миссии");
                  if (picked) setLocalPath(picked);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Dev-команда запуска
              </label>
              <input
                type="text"
                value={devCommand}
                onChange={(e) => setDevCommand(e.target.value)}
                placeholder="npm run dev"
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Раздел JarvisHub
              </label>
              <select
                value={nodeId}
                onChange={(e) => setNodeId(e.target.value)}
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
              >
                <option value="">Без привязки к разделу</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.parent_id !== null ? "↳ " : ""}
                    {n.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                GitHub URL
              </label>
              <input
                type="url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/..."
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Deploy / Сайт URL
              </label>
              <input
                type="url"
                value={deployUrl}
                onChange={(e) => setDeployUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430]"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40"
            >
              {saving ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ProjectsBoard() {
  const {
    projects,
    items,
    nodes,
    peers,
    activePeerId,
    deviceInfo,
    localNodeCapabilities,
    networkSettings,
    jarvisMessages,
    jobs,
    jobRuns,
    jarvisPanelMode,
    saveProject,
    removeProject,
    toggleTaskInProject,
    openNotepad,
    setJarvisPanelMode,
    sendJarvisPrompt,
    runJobNow,
    wakeActivePeer,
    pushToast,
  } = useJarvisStore();

  const [selectedMissionId, setSelectedMissionId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(
    null
  );

  // Zone 1: One-Prompt War Room state
  const [onePromptPhrase, setOnePromptPhrase] = useState("");
  const [onePromptFolder, setOnePromptFolder] = useState("");
  const [deployingMission, setDeployingMission] = useState(false);

  // Zone 2: Cockpit interactions
  const [newTaskText, setNewTaskText] = useState("");
  const [runningNextStep, setRunningNextStep] = useState(false);

  // Zone 3: Live Ops & Distributed Dispatch
  const [runningJobId, setRunningJobId] = useState<number | null>(null);
  const [dispatchCommand, setDispatchCommand] = useState("");
  const [dispatchingToPeer, setDispatchingToPeer] = useState(false);

  useEffect(() => {
    if (projects.length === 0) {
      setSelectedMissionId(null);
      return;
    }
    if (
      selectedMissionId === null ||
      !projects.some((p) => p.id === selectedMissionId)
    ) {
      setSelectedMissionId(projects[0].id);
    }
  }, [projects, selectedMissionId]);

  const activeMission = useMemo(
    () =>
      projects.find((p) => p.id === selectedMissionId) ?? projects[0] ?? null,
    [projects, selectedMissionId]
  );

  const activePeer = useMemo(
    () => peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null,
    [peers, activePeerId]
  );

  const linkedItems = useMemo(
    () =>
      activeMission
        ? findMissionLinkedItems(activeMission, items, nodes)
        : [],
    [activeMission, items, nodes]
  );

  const missionLogs = useMemo(
    () =>
      activeMission
        ? extractMissionActivityLogs(activeMission, jarvisMessages, jobRuns)
        : [],
    [activeMission, jarvisMessages, jobRuns]
  );

  const stageIndex = activeMission ? getMissionStageIndex(activeMission) : 0;
  const primaryLever = activeMission
    ? getNextPrimaryLever(activeMission)
    : null;

  const doneCount = activeMission
    ? activeMission.tasks.filter((t) => t.done).length
    : 0;
  const totalCount = activeMission ? activeMission.tasks.length : 0;

  const handleOnePromptCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const phrase = onePromptPhrase.trim();
    if (!phrase || deployingMission) return;
    setDeployingMission(true);
    try {
      const draft = buildOnePromptMissionDraft(phrase, {
        localPath: onePromptFolder.trim() || null,
        nodes,
        items,
      });
      const created = await saveProject(draft);
      if (created) {
        setSelectedMissionId(created.id);
        setOnePromptPhrase("");
        setOnePromptFolder("");
        pushToast({
          type: "success",
          title: `Миссия «${created.title}» развёрнута`,
          description: "Цепочка этапов сохранена в SQLite Штаба.",
        });
      }
    } finally {
      setDeployingMission(false);
    }
  };

  const handleSetStageStatus = async (
    mission: ProjectRecord,
    nextStatus: ProjectStatus
  ) => {
    await saveProject({
      id: mission.id,
      title: mission.title,
      description: mission.description,
      status: nextStatus,
      stack: mission.stack,
      localPath: mission.localPath ?? null,
      nodeId: mission.nodeId ?? null,
      githubUrl: mission.githubUrl ?? null,
      deployUrl: mission.deployUrl ?? null,
      devCommand: mission.devCommand ?? null,
      tasks: mission.tasks,
      priority: mission.priority,
    });
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMission || !newTaskText.trim()) return;
    const nextTasks: ProjectTask[] = [
      ...activeMission.tasks,
      { id: `task-${Date.now()}`, text: newTaskText.trim(), done: false },
    ];
    await saveProject({
      id: activeMission.id,
      title: activeMission.title,
      description: activeMission.description,
      status: activeMission.status,
      stack: activeMission.stack,
      localPath: activeMission.localPath ?? null,
      nodeId: activeMission.nodeId ?? null,
      githubUrl: activeMission.githubUrl ?? null,
      deployUrl: activeMission.deployUrl ?? null,
      devCommand: activeMission.devCommand ?? null,
      tasks: nextTasks,
      priority: activeMission.priority,
    });
    setNewTaskText("");
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!activeMission) return;
    const nextTasks = activeMission.tasks.filter((t) => t.id !== taskId);
    await saveProject({
      id: activeMission.id,
      title: activeMission.title,
      description: activeMission.description,
      status: activeMission.status,
      stack: activeMission.stack,
      localPath: activeMission.localPath ?? null,
      nodeId: activeMission.nodeId ?? null,
      githubUrl: activeMission.githubUrl ?? null,
      deployUrl: activeMission.deployUrl ?? null,
      devCommand: activeMission.devCommand ?? null,
      tasks: nextTasks,
      priority: activeMission.priority,
    });
  };

  const handleDoNextStep = async () => {
    if (!activeMission || !primaryLever || runningNextStep) return;
    setRunningNextStep(true);
    try {
      const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
      if (apiKey) {
        if (jarvisPanelMode === "collapsed") {
          setJarvisPanelMode("dock");
        }
        const prompt = buildNextStepPrompt(
          activeMission,
          linkedItems,
          primaryLever.label
        );
        await sendJarvisPrompt(prompt);
        pushToast({
          type: "success",
          title: "Джарвис выполнил следующий шаг",
          description: `Миссия «${activeMission.title}» обновлена.`,
        });
      } else {
        const md = buildOfflineNextStepMarkdown(
          activeMission,
          linkedItems,
          primaryLever.label
        );
        const safeSlug = activeMission.title
          .toLowerCase()
          .replace(/[^a-zа-яё0-9]+/gi, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 32);
        const fileName = `hq-next-${safeSlug || "mission"}-${Date.now()
          .toString()
          .slice(-4)}.md`;
        const saved = await assistantCreateFile(
          fileName,
          md,
          activeMission.localPath || networkSettings?.defaultTransferDir || null,
          true
        );
        openNotepad(saved.path);
        pushToast({
          type: "success",
          title: "Артефакт следующего шага создан",
          description: `${saved.name} открыт в Блокноте`,
        });
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось выполнить следующий шаг",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunningNextStep(false);
    }
  };

  const handleConvertSignalToMission = async (run: JarvisJobRunRecord) => {
    const jobTitle =
      jobs.find((j) => j.id === run.jobId)?.title ?? `Сигнал #${run.id}`;
    const draft = buildOnePromptMissionDraft(
      `${jobTitle}: ${run.summary || "проработка сигнала"}`,
      { nodes, items }
    );
    const created = await saveProject({
      ...draft,
      description: `Создано из сигнала «${jobTitle}» (${run.targetNode}):\n${
        run.reportText ? run.reportText.slice(0, 260) : run.summary
      }`,
    });
    if (created) {
      setSelectedMissionId(created.id);
    }
  };

  const handleBuildOfferFromSignal = async (run: JarvisJobRunRecord) => {
    const jobTitle =
      jobs.find((j) => j.id === run.jobId)?.title ?? `Сигнал #${run.id}`;
    const rawText = [
      `Источник: ${jobTitle} (узел: ${run.targetNode})`,
      `Резюме: ${run.summary}`,
      run.reportText ? `Детали:\n${run.reportText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
    if (apiKey) {
      if (jarvisPanelMode === "collapsed") setJarvisPanelMode("dock");
      await sendJarvisPrompt(
        `Собери краткое ТЗ или коммерческий оффер в Markdown по этому сигналу «Паука» и сохрани как заметку:\n\n${rawText}`
      );
      return;
    }

    const structured = structureBlackboxMarkdown(rawText, {
      outputKind: "spec",
      title: `ТЗ / Оффер: ${jobTitle}`,
    });
    const saved = await assistantCreateFile(
      `signal-spec-${Date.now().toString().slice(-5)}.md`,
      structured.markdown,
      activeMission?.localPath || networkSettings?.defaultTransferDir || null,
      true
    );
    openNotepad(saved.path);
    pushToast({
      type: "success",
      title: "ТЗ / оффер собран в Блокноте",
      description: saved.name,
    });
  };

  const handleDispatchToSecondPc = async () => {
    if (!activePeer) {
      pushToast({
        type: "warning",
        title: "Второй ПК не подключён",
        description: "Добавьте узел в настройках P2P-сети.",
      });
      return;
    }
    if (activePeer.status !== "online") {
      await wakeActivePeer(activePeer.id);
      return;
    }

    setDispatchingToPeer(true);
    try {
      const cmdOrUrl =
        dispatchCommand.trim() ||
        activeMission?.deployUrl ||
        activeMission?.githubUrl ||
        "";
      const isUrl = /^https?:\/\//i.test(cmdOrUrl);
      const result = await runDistributedTask(String(activePeer.id), {
        taskKind: isUrl ? "url_check" : "system_probe",
        commandOrUrl: cmdOrUrl || null,
      });
      pushToast({
        type: result.ok ? "success" : "warning",
        title: `Выполнено на ${activePeer.device_name} (${result.durationMs} мс)`,
        description: result.output.slice(0, 140),
      });
      setDispatchCommand("");
    } catch (err) {
      pushToast({
        type: "error",
        title: `Ошибка отправки задачи на ${activePeer.device_name}`,
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDispatchingToPeer(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0B0D10]">
      {/* Zone 1: Top Focus Mission Switcher + One-Prompt War Room */}
      <header className="border-b border-[#1F2430] bg-[#0B0D10]/95 px-5 py-3 space-y-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            <div className="inline-flex items-center gap-2 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-300">
                <Radar className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-sm font-semibold text-slate-100 leading-tight">
                  Штаб
                </h1>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Mission Control & Live Ops Deck
                </p>
              </div>
            </div>

            <div className="h-5 w-px bg-[#1F2430] hidden sm:block" />

            {/* Mission Quick Focus Tabs */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {projects.map((mission) => {
                const selected = activeMission?.id === mission.id;
                const statusDot =
                  mission.status === "production"
                    ? "bg-emerald-400"
                    : mission.status === "mvp"
                    ? "bg-amber-400"
                    : mission.status === "development"
                    ? "bg-sky-400"
                    : "bg-slate-400";
                return (
                  <button
                    key={mission.id}
                    type="button"
                    onClick={() => setSelectedMissionId(mission.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      selected
                        ? "bg-sky-500/15 border-sky-500/45 text-sky-200 shadow-sm"
                        : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200 hover:border-slate-700"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                    <span className="truncate max-w-[140px]">
                      {mission.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Новая миссия
          </button>
        </div>

        {/* One-Prompt War Room */}
        <form
          onSubmit={handleOnePromptCreate}
          className="flex flex-wrap items-center gap-2 rounded-xl bg-[#11151E] border border-cyan-500/25 px-3 py-2"
        >
          <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            type="text"
            value={onePromptPhrase}
            onChange={(e) => setOnePromptPhrase(e.target.value)}
            placeholder="Сборка из одной фразы: например «Запустить парсер лидов» или «Подготовить релиз QuoteSnap»..."
            className="flex-1 min-w-[220px] bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={async () => {
              const picked = await pickSingleFolder(
                "Привязать папку к новой миссии"
              );
              if (picked) setOnePromptFolder(picked);
            }}
            title={onePromptFolder || "Привязать папку / репозиторий"}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
              onePromptFolder
                ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
                : "bg-[#171B24] border-[#1F2430] text-slate-400 hover:text-slate-200"
            }`}
          >
            <FolderOpen className="w-3 h-3" />
            <span>
              {onePromptFolder
                ? onePromptFolder.split(/[/\\]/).filter(Boolean).pop() ||
                  "Папка"
                : "Папка"}
            </span>
          </button>
          <button
            type="submit"
            disabled={!onePromptPhrase.trim() || deployingMission}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 disabled:opacity-40 transition-colors"
          >
            {deployingMission ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Rocket className="w-3.5 h-3.5" />
            )}
            <span>Развернуть миссию</span>
          </button>
        </form>
      </header>

      {/* Main Scroll Area: Zone 2 (Cockpit) + Zone 3 (Live Ops & Signal Deck) */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Zone 2: Central Mission Cockpit */}
        {activeMission ? (
          <section className="rounded-2xl bg-[#10141D] border border-[#1F2430] p-4 space-y-4 shadow-xl">
            {/* Mission Title, Stage Chain, Quick Links */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-semibold text-slate-100">
                    {activeMission.title}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${
                      STATUS_OPTIONS.find((s) => s.id === activeMission.status)
                        ?.badgeClass ??
                      "bg-slate-800 border-slate-700 text-slate-300"
                    }`}
                  >
                    {STATUS_OPTIONS.find((s) => s.id === activeMission.status)
                      ?.label ?? activeMission.status}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {doneCount}/{totalCount} этапов
                  </span>
                </div>

                {activeMission.description && (
                  <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
                    {activeMission.description}
                  </p>
                )}

                {activeMission.stack && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {activeMission.stack
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((chip) => (
                        <span
                          key={chip}
                          className="px-2 py-0.5 rounded bg-[#171B24] border border-[#242B3A] text-[10px] text-slate-300"
                        >
                          {chip}
                        </span>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {activeMission.localPath && (
                  <>
                    <button
                      type="button"
                      onClick={() => void openInSystem(activeMission.localPath!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                    >
                      <FolderOpen className="w-3 h-3 text-amber-300" />
                      Папка
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openInEditor(activeMission.localPath!, "cursor")
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                    >
                      <Sparkles className="w-3 h-3 text-cyan-400" />
                      Cursor
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openInEditor(activeMission.localPath!, "code")
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                    >
                      <Code2 className="w-3 h-3 text-sky-400" />
                      VS Code
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openInTerminal(activeMission.localPath!)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                    >
                      <Terminal className="w-3 h-3 text-slate-400" />
                      Терминал
                    </button>
                    {activeMission.devCommand && (
                      <button
                        type="button"
                        onClick={() =>
                          void runProjectDevServer(
                            activeMission.localPath!,
                            activeMission.devCommand!
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300"
                      >
                        <Play className="w-3 h-3" />
                        Dev
                      </button>
                    )}
                  </>
                )}

                {activeMission.githubUrl && (
                  <button
                    type="button"
                    onClick={() => void openUrl(activeMission.githubUrl!)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
                  >
                    <Github className="w-3 h-3" />
                  </button>
                )}

                {activeMission.deployUrl && (
                  <button
                    type="button"
                    onClick={() => void openUrl(activeMission.deployUrl!)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-sky-300"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingProject(activeMission);
                    setModalOpen(true);
                  }}
                  title="Настроить миссию"
                  className="p-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-200"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void removeProject(activeMission.id)}
                  title="Удалить миссию"
                  className="p-1.5 rounded-lg bg-[#171B24] hover:bg-rose-500/15 border border-[#1F2430] hover:border-rose-500/35 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Live Stage Stepper */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {HQ_PIPELINE_STAGES.map((stage) => {
                const passed = stage.index <= stageIndex;
                const current = stage.index === stageIndex;
                return (
                  <button
                    key={stage.label}
                    type="button"
                    onClick={() =>
                      void handleSetStageStatus(activeMission, stage.status)
                    }
                    title={stage.hint}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
                      current
                        ? "bg-sky-500/15 border-sky-500/45 text-sky-200"
                        : passed
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-[#0B0D10] border-[#1F2430] text-slate-500 hover:text-slate-300"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full text-[10px] font-mono flex items-center justify-center shrink-0 ${
                        current
                          ? "bg-sky-400 text-slate-950 font-bold"
                          : passed
                          ? "bg-emerald-400/25 text-emerald-300"
                          : "bg-[#171B24] text-slate-500"
                      }`}
                    >
                      {stage.index + 1}
                    </span>
                    <span className="text-[11px] font-medium truncate">
                      {stage.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Primary Lever Banner + "Сделай следующий шаг за меня" */}
            {primaryLever && (
              <div className="rounded-xl bg-gradient-to-r from-sky-500/10 via-cyan-500/10 to-[#12151C] border border-sky-500/30 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                    <Zap className="w-3.5 h-3.5 text-amber-300" />
                    <span>
                      Главный рычаг • Фаза «{primaryLever.stageLabel}»
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-100 leading-relaxed">
                    {primaryLever.label}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDoNextStep()}
                  disabled={runningNextStep}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 shadow-lg shadow-sky-500/15 disabled:opacity-50 transition-colors shrink-0"
                >
                  {runningNextStep ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wand2 className="w-4 h-4" />
                  )}
                  <span>
                    {runningNextStep
                      ? "Джарвис готовит шаг..."
                      : "Сделай следующий шаг за меня"}
                  </span>
                </button>
              </div>
            )}

            {/* Cockpit Columns: Checklist + Files | Jarvis Mission Log */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Interactive Stage Checklist */}
              <div className="lg:col-span-5 rounded-xl bg-[#0B0D10] border border-[#1F2430] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <CheckSquare className="w-3.5 h-3.5 text-sky-400" />
                    Чек-лист этапов ({doneCount}/{totalCount})
                  </span>
                </div>

                <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                  {activeMission.tasks.length === 0 ? (
                    <p className="text-[11px] text-slate-500 py-3">
                      Этапы пока не добавлены.
                    </p>
                  ) : (
                    activeMission.tasks.map((task) => (
                      <div
                        key={task.id}
                        className="group flex items-start gap-2 rounded-lg bg-[#12151C] border border-[#1F2430]/80 px-2.5 py-1.5"
                      >
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() =>
                            void toggleTaskInProject(activeMission.id, task.id)
                          }
                          className="mt-0.5 accent-sky-400 cursor-pointer"
                        />
                        <span
                          className={`flex-1 text-xs leading-snug ${
                            task.done
                              ? "line-through text-slate-500"
                              : "text-slate-200"
                          }`}
                        >
                          {task.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(task.id)}
                          className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-300 transition-opacity"
                          title="Удалить этап"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddTask} className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newTaskText}
                    onChange={(e) => setNewTaskText(e.target.value)}
                    placeholder="+ Добавить этап или задачу..."
                    className="flex-1 rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
                  />
                  <button
                    type="submit"
                    disabled={!newTaskText.trim()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-sky-300 text-xs disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              {/* Linked Hub Files (1-click Notepad) */}
              <div className="lg:col-span-4 rounded-xl bg-[#0B0D10] border border-[#1F2430] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <BookOpen className="w-3.5 h-3.5 text-amber-300" />
                    Файлы миссии ({linkedItems.length})
                  </span>
                  <span className="text-[10px] text-slate-500">
                    1 клик → Блокнот
                  </span>
                </div>

                <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1">
                  {linkedItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#1F2430] p-3 text-[11px] text-slate-500 leading-relaxed">
                      Привяжите папку/раздел в параметрах миссии или добавьте файлы с тегом «{activeMission.title}» в проводник — они появятся здесь для открытия в Блокноте.
                    </div>
                  ) : (
                    linkedItems.map((it) => {
                      const canNotepad =
                        it.item_type === "file" && isNotepadTextFile(it.name);
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => {
                            if (canNotepad) {
                              openNotepad(it.physical_path);
                            } else {
                              void openInSystem(it.physical_path);
                            }
                          }}
                          className="w-full text-left flex items-center justify-between gap-2 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] px-2.5 py-1.5 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {canNotepad ? (
                              <FileText className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            ) : (
                              <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            )}
                            <span className="text-xs text-slate-200 truncate">
                              {it.name}
                            </span>
                          </div>
                          <span className="text-[10px] text-sky-300 shrink-0">
                            {canNotepad ? "Блокнот" : "Открыть"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Jarvis Action Log for this Mission */}
              <div className="lg:col-span-3 rounded-xl bg-[#0B0D10] border border-[#1F2430] p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Bot className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Лог действий Джарвиса</span>
                </div>

                <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1">
                  {missionLogs.length === 0 ? (
                    <p className="text-[11px] text-slate-500 py-3">
                      Действий по миссии пока нет. Нажмите «Сделай следующий шаг за меня».
                    </p>
                  ) : (
                    missionLogs.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-lg bg-[#12151C] border border-[#1F2430] px-2.5 py-1.5 space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-200 truncate">
                            <CheckCircle2
                              className={`w-3 h-3 shrink-0 ${
                                entry.ok ? "text-emerald-400" : "text-rose-400"
                              }`}
                            />
                            <span className="truncate">{entry.title}</span>
                          </span>
                          <span className="text-[9px] font-mono text-slate-500 shrink-0">
                            {entry.source === "spider" ? "Паук" : "ИИ"}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 line-clamp-2">
                          {entry.summary}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <div className="rounded-2xl border border-dashed border-[#1F2430] p-8 text-center">
            <p className="text-sm font-semibold text-slate-200">
              Миссий пока нет
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Введите идею в строку «Сборка из одной фразы» выше или нажмите «+ Новая миссия».
            </p>
          </div>
        )}

        {/* Zone 3: Bottom Live Ops & Signal Deck */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Spider Workers & Recent Signals */}
          <div className="lg:col-span-7 rounded-2xl bg-[#10141D] border border-[#1F2430] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-semibold text-slate-100">
                  Диспетчерская «Паука» и сигналы ({jobs.length} воркеров)
                </h3>
              </div>
              <span className="text-[10px] font-mono text-slate-500">
                Активных: {jobs.filter((j) => j.enabled).length}
              </span>
            </div>

            {jobs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {jobs.slice(0, 4).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center gap-2 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 text-[11px]"
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        job.enabled ? "bg-emerald-400" : "bg-slate-600"
                      }`}
                    />
                    <span className="text-slate-200 font-medium">
                      {job.title}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      [{job.targetNode}]
                    </span>
                    <button
                      type="button"
                      disabled={runningJobId === job.id}
                      onClick={async () => {
                        setRunningJobId(job.id);
                        try {
                          await runJobNow(job.id);
                        } finally {
                          setRunningJobId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px]"
                    >
                      {runningJobId === job.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      Старт
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
              {jobRuns.length === 0 ? (
                <p className="text-[11px] text-slate-500 py-2">
                  Фоновых сигналов пока нет — создайте воркер «Паука» или монитор URL в настройках Джарвиса («Узлы и воркеры»).
                </p>
              ) : (
                jobRuns.slice(0, 6).map((run) => {
                  const jobTitle =
                    jobs.find((j) => j.id === run.jobId)?.title ??
                    `Воркер #${run.jobId}`;
                  return (
                    <div
                      key={run.id}
                      className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                              run.status === "ok"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-300"
                            }`}
                          >
                            {run.status.toUpperCase()}
                          </span>
                          <span className="font-medium text-slate-200 truncate">
                            {jobTitle}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {run.targetNode} • {run.durationMs} мс
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {run.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleConvertSignalToMission(run)}
                          className="px-2 py-1 rounded-md text-[10px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300"
                        >
                          Превратить в миссию
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBuildOfferFromSignal(run)}
                          className="px-2 py-1 rounded-md text-[10px] font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200"
                        >
                          Собрать ТЗ / оффер
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Cross-Node Task Distribution (MacBook M1 <-> Devinfinity RTX) */}
          <div className="lg:col-span-5 rounded-2xl bg-[#10141D] border border-[#1F2430] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-cyan-400" />
              <h3 className="text-xs font-semibold text-slate-100">
                Распределение между узлами
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-200 truncate">
                    {deviceInfo?.hostname ?? "Этот ПК"}
                  </span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                </div>
                <p className="text-[10px] font-mono text-slate-500 truncate">
                  {deviceInfo?.os ?? "local"} •{" "}
                  {(localNodeCapabilities?.tags ?? []).slice(0, 3).join(", ") ||
                    "controller"}
                </p>
              </div>

              <div className="rounded-xl bg-[#0B0D10] border border-[#1F2430] p-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-200 truncate">
                    {activePeer?.device_name ?? "Devinfinity RTX"}
                  </span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      activePeer?.status === "online"
                        ? "bg-emerald-400"
                        : "bg-slate-600"
                    }`}
                  />
                </div>
                <p className="text-[10px] font-mono text-slate-500 truncate">
                  {activePeer
                    ? `${activePeer.status === "online" ? "Online" : "Offline"} • ${activePeer.last_ip}`
                    : "Не подключён"}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={dispatchCommand}
                onChange={(e) => setDispatchCommand(e.target.value)}
                placeholder="URL для проверки или пусто (System Probe узла)..."
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDispatchToSecondPc()}
                  disabled={dispatchingToPeer}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 disabled:opacity-40 transition-colors"
                >
                  {dispatchingToPeer ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : activePeer?.status !== "online" && activePeer ? (
                    <Zap className="w-3.5 h-3.5 text-amber-300" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activePeer && activePeer.status !== "online"
                      ? `Разбудить ${activePeer.device_name} (WoL)`
                      : "Перекинуть на второй ПК"}
                  </span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500 leading-relaxed flex items-center gap-1">
                <Radio className="w-3 h-3 text-slate-600 shrink-0" />
                <span>
                  Тяжёлые сборки, индексация и скрапинг отправляются на второй ПК через P2P/Tailscale.
                </span>
              </p>
            </div>
          </div>
        </section>
      </div>

      {modalOpen && (
        <ProjectFormModal
          initial={editingProject}
          onClose={() => {
            setModalOpen(false);
            setEditingProject(null);
          }}
          onSaved={(saved) => setSelectedMissionId(saved.id)}
        />
      )}
    </div>
  );
}

export { ProjectsBoard as WarRoomBoard };
