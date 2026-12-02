import { useMemo, useState } from "react";
import {
  CheckSquare,
  Code2,
  ExternalLink,
  FolderOpen,
  Github,
  Kanban,
  List,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  openInEditor,
  openUrl,
  pickSingleFolder,
  runProjectDevServer,
} from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { ProjectRecord, ProjectStatus, ProjectTask } from "../types";

const STATUS_COLUMNS: Array<{
  id: ProjectStatus;
  label: string;
  accent: string;
}> = [
  { id: "idea", label: "Идея", accent: "border-slate-600/60 text-slate-300" },
  {
    id: "development",
    label: "В разработке",
    accent: "border-sky-500/50 text-sky-300",
  },
  { id: "mvp", label: "MVP", accent: "border-amber-500/50 text-amber-300" },
  {
    id: "production",
    label: "Продакшн",
    accent: "border-emerald-500/50 text-emerald-300",
  },
];

function ProjectFormModal({
  initial,
  onClose,
}: {
  initial?: ProjectRecord | null;
  onClose: () => void;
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
  const [priority, setPriority] = useState(String(initial?.priority ?? 1));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await saveProject({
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
        tasks: initial?.tasks ?? [],
        priority: Number.parseInt(priority, 10) || 1,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <h3 className="text-sm font-semibold text-slate-100">
            {initial ? `Редактировать «${initial.title}»` : "Новый IT-проект"}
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
                Название проекта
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
                Статус
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-2 text-xs text-slate-100 focus:outline-none"
              >
                {STATUS_COLUMNS.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Описание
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
                Стек технологий
              </label>
              <input
                type="text"
                value={stack}
                onChange={(e) => setStack(e.target.value)}
                placeholder="Next.js, TypeScript, Tailwind, Supabase"
                className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Приоритет (1–5)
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
              Локальная папка проекта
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
                  const picked = await pickSingleFolder(
                    "Выберите папку проекта"
                  );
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

function ProjectCard({
  project,
  onEdit,
}: {
  project: ProjectRecord;
  onEdit: (p: ProjectRecord) => void;
}) {
  const { saveProject, removeProject, toggleTaskInProject, pushToast } =
    useJarvisStore();
  const [newTaskText, setNewTaskText] = useState("");

  const doneCount = project.tasks.filter((t) => t.done).length;
  const totalCount = project.tasks.length;
  const progressPct =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const stackChips = project.stack
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const handleStatusChange = async (nextStatus: ProjectStatus) => {
    await saveProject({
      id: project.id,
      title: project.title,
      description: project.description,
      status: nextStatus,
      stack: project.stack,
      localPath: project.localPath ?? null,
      nodeId: project.nodeId ?? null,
      githubUrl: project.githubUrl ?? null,
      deployUrl: project.deployUrl ?? null,
      devCommand: project.devCommand ?? null,
      tasks: project.tasks,
      priority: project.priority,
    });
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newTaskText.trim();
    if (!text) return;
    const nextTask: ProjectTask = {
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      done: false,
    };
    setNewTaskText("");
    await saveProject({
      id: project.id,
      title: project.title,
      description: project.description,
      status: project.status,
      stack: project.stack,
      localPath: project.localPath ?? null,
      nodeId: project.nodeId ?? null,
      githubUrl: project.githubUrl ?? null,
      deployUrl: project.deployUrl ?? null,
      devCommand: project.devCommand ?? null,
      tasks: [...project.tasks, nextTask],
      priority: project.priority,
    });
  };

  const handleDeleteTask = async (taskId: string) => {
    await saveProject({
      id: project.id,
      title: project.title,
      description: project.description,
      status: project.status,
      stack: project.stack,
      localPath: project.localPath ?? null,
      nodeId: project.nodeId ?? null,
      githubUrl: project.githubUrl ?? null,
      deployUrl: project.deployUrl ?? null,
      devCommand: project.devCommand ?? null,
      tasks: project.tasks.filter((t) => t.id !== taskId),
      priority: project.priority,
    });
  };

  const runAction = async (fn: () => Promise<unknown>, errTitle: string) => {
    try {
      await fn();
    } catch (err) {
      pushToast({
        type: "error",
        title: errTitle,
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div className="rounded-xl bg-[#12151C] border border-[#1F2430] hover:border-sky-500/35 p-3.5 space-y-3 transition-all">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h4 className="text-xs font-semibold text-slate-100 truncate">
              {project.title}
            </h4>
            {project.priority > 1 && (
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                P{project.priority}
              </span>
            )}
          </div>
          {project.description && (
            <p className="mt-1 text-[11px] text-slate-400 line-clamp-2 leading-snug">
              {project.description}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onEdit(project)}
            title="Редактировать"
            className="p-1 rounded hover:bg-[#1F2430] text-slate-400 hover:text-sky-300"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => void removeProject(project.id)}
            title="Удалить проект"
            className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-400"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Status Selector */}
      <div className="flex items-center justify-between gap-2">
        <select
          value={project.status}
          onChange={(e) =>
            void handleStatusChange(e.target.value as ProjectStatus)
          }
          className="rounded-md bg-[#0B0D10] border border-[#1F2430] px-2 py-1 text-[10px] text-slate-200 focus:outline-none focus:border-sky-500/60"
        >
          {STATUS_COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>

        {project.localPath && (
          <span
            className="text-[10px] font-mono text-slate-500 truncate max-w-[160px]"
            title={project.localPath}
          >
            {project.localPath}
          </span>
        )}
      </div>

      {/* Stack Badges */}
      {stackChips.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {stackChips.map((s) => (
            <span
              key={s}
              className="px-1.5 py-0.5 rounded text-[10px] bg-sky-500/10 text-sky-300 border border-sky-500/20"
            >
              {s}
            </span>
          ))}
        </div>
      )}

      {/* Checklist + Progress */}
      <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <CheckSquare className="w-3 h-3 text-sky-400" />
            Задачи: {doneCount}/{totalCount}
          </span>
          {totalCount > 0 && (
            <span className="font-mono text-sky-400">{progressPct}%</span>
          )}
        </div>

        {totalCount > 0 && (
          <div className="w-full h-1.5 rounded-full bg-[#171B24] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {project.tasks.length > 0 && (
          <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
            {project.tasks.map((task) => (
              <div
                key={task.id}
                className="group flex items-center justify-between gap-1.5 text-[11px]"
              >
                <label className="flex items-center gap-1.5 min-w-0 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={task.done}
                    onChange={() =>
                      void toggleTaskInProject(project.id, task.id)
                    }
                    className="accent-sky-400 shrink-0"
                  />
                  <span
                    className={`truncate ${
                      task.done
                        ? "line-through text-slate-500"
                        : "text-slate-300"
                    }`}
                  >
                    {task.text}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleDeleteTask(task.id)}
                  className="hidden group-hover:block text-slate-500 hover:text-rose-400 shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddTask} className="flex gap-1 pt-0.5">
          <input
            type="text"
            value={newTaskText}
            onChange={(e) => setNewTaskText(e.target.value)}
            placeholder="Новая задача..."
            className="flex-1 min-w-0 rounded bg-[#12151C] border border-[#1F2430] px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
          />
          <button
            type="submit"
            disabled={!newTaskText.trim()}
            className="px-2 py-1 rounded bg-[#171B24] hover:bg-sky-500/20 border border-[#1F2430] text-sky-300 disabled:opacity-40"
          >
            <Plus className="w-3 h-3" />
          </button>
        </form>
      </div>

      {/* 1-Click Launch & Links */}
      <div className="flex flex-wrap gap-1 pt-1 border-t border-[#1F2430]">
        {project.localPath && (
          <>
            <button
              type="button"
              onClick={() =>
                void runAction(
                  () => openInEditor(project.localPath!, "cursor"),
                  "Ошибка запуска Cursor"
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#171B24] hover:bg-cyan-500/15 border border-[#1F2430] hover:border-cyan-500/40 text-cyan-300"
            >
              <Sparkles className="w-3 h-3" />
              Cursor
            </button>
            <button
              type="button"
              onClick={() =>
                void runAction(
                  () => openInEditor(project.localPath!, "code"),
                  "Ошибка запуска VS Code"
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#171B24] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-sky-300"
            >
              <Code2 className="w-3 h-3" />
              VS Code
            </button>
          </>
        )}

        {project.localPath && project.devCommand && (
          <button
            type="button"
            onClick={() =>
              void runAction(
                async () => {
                  const msg = await runProjectDevServer(
                    project.localPath!,
                    project.devCommand!
                  );
                  pushToast({
                    type: "success",
                    title: "Dev-сервер запущен",
                    description: msg,
                  });
                },
                "Ошибка запуска Dev-сервера"
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300"
          >
            <Play className="w-3 h-3" />
            Dev
          </button>
        )}

        {project.githubUrl && (
          <button
            type="button"
            onClick={() =>
              void runAction(
                () => openUrl(project.githubUrl!),
                "Некорректный GitHub URL"
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
          >
            <Github className="w-3 h-3" />
            GitHub
          </button>
        )}

        {project.deployUrl && (
          <button
            type="button"
            onClick={() =>
              void runAction(
                () => openUrl(project.deployUrl!),
                "Некорректный Deploy URL"
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#171B24] hover:bg-sky-500/15 border border-[#1F2430] text-sky-300"
          >
            <ExternalLink className="w-3 h-3" />
            Сайт
          </button>
        )}
      </div>
    </div>
  );
}

export function ProjectsBoard() {
  const { projects } = useJarvisStore();
  const [boardMode, setBoardMode] = useState<"kanban" | "list">("kanban");
  const [filterText, setFilterText] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(
    null
  );

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.stack.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, filterText]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <header className="border-b border-[#1F2430] bg-[#0B0D10]/90 backdrop-blur-md px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold text-slate-100">
            CRM Проектов
          </h1>
          <span className="text-xs font-mono text-slate-500">
            ({filtered.length})
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Фильтр по названию и стеку..."
              className="rounded-lg bg-[#12151C] border border-[#1F2430] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
            />
          </div>

          <div className="flex items-center rounded-lg bg-[#12151C] border border-[#1F2430] p-0.5">
            <button
              type="button"
              onClick={() => setBoardMode("kanban")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${
                boardMode === "kanban"
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              Канбан
            </button>
            <button
              type="button"
              onClick={() => setBoardMode("list")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${
                boardMode === "list"
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Список
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Новый проект
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6">
        {boardMode === "kanban" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {STATUS_COLUMNS.map((col) => {
              const colProjects = filtered.filter((p) => p.status === col.id);
              return (
                <div
                  key={col.id}
                  className="rounded-xl bg-[#0E1116] border border-[#1F2430] p-3 space-y-3"
                >
                  <div
                    className={`flex items-center justify-between pb-2 border-b ${col.accent}`}
                  >
                    <span className="text-xs font-semibold">{col.label}</span>
                    <span className="text-[11px] font-mono opacity-75">
                      {colProjects.length}
                    </span>
                  </div>

                  {colProjects.length === 0 ? (
                    <p className="text-[11px] text-slate-600 text-center py-6">
                      Пусто
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {colProjects.map((project) => (
                        <ProjectCard
                          key={project.id}
                          project={project}
                          onEdit={(p) => {
                            setEditingProject(p);
                            setModalOpen(true);
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <p className="text-sm font-semibold text-slate-300">
              Проекты пока не добавлены
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Создайте первый IT-проект через «+ Новый проект» или голосом через
              Джарвиса.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onEdit={(p) => {
                  setEditingProject(p);
                  setModalOpen(true);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {modalOpen && (
        <ProjectFormModal
          initial={editingProject}
          onClose={() => {
            setModalOpen(false);
            setEditingProject(null);
          }}
        />
      )}
    </div>
  );
}
