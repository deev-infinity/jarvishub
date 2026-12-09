import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Loader2,
  RotateCw,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";
import { executeTool } from "../../services/jarvisAgent";
import { openInSystem, openUrl } from "../../services/tauri";
import { useJarvisStore } from "../../store/useJarvisStore";
import type { JarvisToolCallLog, JarvisToolOpenTarget } from "../../types";

const TOOL_LABELS: Record<string, string> = {
  search_items: "Поиск в хабе",
  open_item: "Открыт элемент",
  create_note_or_task: "Заметка / задача",
  transfer_item_to_peer: "Передача файла по сети",
  send_clipboard: "Буфер обмена на второй ПК",
  get_system_status: "Статус системы",
  wake_pc: "Wake-on-LAN",
  lock_pc: "Блокировка экрана",
  unlock_kids_session: "Детский режим Kids",
  launch_app: "Запуск приложения",
  create_file: "Создание файла",
  read_file: "Чтение файла",
  append_or_edit_file: "Редактирование файла",
  open_url: "Открыта ссылка",
  open_url_or_search: "Браузер / Поиск",
  read_active_browser_tab: "Активная вкладка браузера",
  read_local_clipboard: "Чтение буфера обмена",
  write_local_clipboard: "Запись в буфер обмена",
  create_or_update_project: "Миссия в Штабе",
  add_project_task: "Этап миссии (Штаб)",
  open_project_workspace: "Окружение миссии",
  hub_list_structure: "Структура разделов",
  fs_create_directory: "Создание папки",
  fs_move_or_copy: "Операция с файлами",
  list_or_manage_files: "Файловый менеджер",
  hub_add_item: "Привязка в раздел",
  hub_remove_item: "Открепление из раздела",
  hub_create_section: "Создан раздел",
  hub_create_subsection: "Создан подраздел",
  hub_rename_section: "Переименование раздела",
  hub_delete_section: "Удаление раздела",
  hub_update_item: "Обновление элемента",
  crm_toggle_task: "Статус этапа (Штаб)",
  crm_delete_project: "Удаление миссии (Штаб)",
  remote_fs_roots: "Диски устройства",
  remote_fs_list: "Список папки на диске",
  remote_fs_search: "Поиск на дисках",
  remote_fs_pull: "Скачивание со второго ПК",
  network_wake_peer: "Wake-on-LAN",
  network_sync_peer: "Синхронизация P2P",
  system_power_action: "Управление питанием",
  vision_capture_screen: "Снимок экрана (Vision)",
  capture_screen_on_demand: "Снимок экрана (по требованию)",
  skill_propose_save: "Предложение навыка",
  distributed_node_capabilities: "Профиль узла",
  distributed_run_task: "Распределённая задача",
  job_create: "Создание воркера",
  job_run_now: "Запуск воркера",
  job_toggle: "Статус воркера",
  job_list: "Список воркеров",
  browser_automate: "Браузер («Руки»)",
  browser_tabs_control: "Вкладки Chrome / Opera",
  browser_dom_interact: "DOM-страница браузера",
  blackbox_process_note: "Чёрный ящик",
  set_startup_greeting: "Приветствие при запуске",
  memory_remember: "Память Джарвиса",
  memory_search: "Поиск в памяти",
  open_main_jarvishub: "Открытие JarvisHub",
  toggle_mini_jarvis_widget: "Мини-Джарвис (Виджет)",
  ui_set_view_mode: "Режим отображения",
  ui_open_section: "Переход в раздел",
  ui_set_filters: "Фильтры интерфейса",
  ui_toggle_modal: "Окно / вкладка",
  ui_drives_navigate: "Навигация в Дисках",
};

function deriveTargetLabel(tc: JarvisToolCallLog): string | null {
  if (tc.targetLabel && tc.targetLabel.trim()) return tc.targetLabel;
  const a = tc.args ?? {};
  const candidates = [
    a.sectionPath,
    a.attachedSectionPath,
    a.peer,
    a.path,
    a.remotePath,
    a.project,
    a.title,
    a.name,
    a.app_name,
    a.url,
    a.query,
    a.section_name_or_id,
    a.mode,
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function deriveOpenTarget(tc: JarvisToolCallLog): JarvisToolOpenTarget | null {
  if (!tc.ok) return null;
  if (tc.openTarget) return tc.openTarget;

  const a = tc.args ?? {};
  if (tc.name === "open_url" && typeof a.url === "string" && a.url) {
    return { kind: "url", value: a.url };
  }
  if (
    (tc.name === "create_file" ||
      tc.name === "append_or_edit_file" ||
      tc.name === "fs_create_directory") &&
    typeof a.path === "string" &&
    a.path
  ) {
    return { kind: "path", value: a.path };
  }
  if (
    (tc.name === "create_or_update_project" ||
      tc.name === "add_project_task" ||
      tc.name === "crm_toggle_task")
  ) {
    return { kind: "crm" };
  }
  return null;
}

const NON_REPEATABLE_TOOLS = new Set(["hub_delete_section", "crm_delete_project"]);

export function ToolCallCard({ toolCall }: { toolCall: JarvisToolCallLog }) {
  const { setMainView, setSourceViewMode, selectNode, setActiveModal, navigateDrives, pushToast } =
    useJarvisStore();
  const [rerunning, setRerunning] = useState(false);

  const actionTitle =
    toolCall.actionLabel || TOOL_LABELS[toolCall.name] || toolCall.name;
  const targetLabel = deriveTargetLabel(toolCall);
  const openTarget = deriveOpenTarget(toolCall);
  const canRetry = !NON_REPEATABLE_TOOLS.has(toolCall.name);

  const handleOpen = async () => {
    if (!openTarget) return;
    try {
      if (openTarget.kind === "section" && openTarget.nodeId !== undefined) {
        setMainView("explorer");
        setActiveModal("none");
        setSourceViewMode("local");
        selectNode(openTarget.nodeId);
      } else if (openTarget.kind === "crm") {
        setActiveModal("none");
        setMainView("projects");
      } else if (openTarget.kind === "modal" && openTarget.modal) {
        setMainView("explorer");
        setActiveModal(openTarget.modal);
      } else if (openTarget.kind === "drives") {
        await navigateDrives({
          path: openTarget.value ?? null,
          rootPath: openTarget.rootPath ?? null,
          deviceId: openTarget.peerId ?? null,
        });
      } else if (openTarget.kind === "url" && openTarget.value) {
        await openUrl(openTarget.value);
      } else if (openTarget.kind === "path" && openTarget.value) {
        await openInSystem(openTarget.value);
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось открыть",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRetry = async () => {
    if (rerunning) return;
    setRerunning(true);
    try {
      const { log } = await executeTool(toolCall.name, toolCall.args ?? {});
      pushToast({
        type: log.ok ? "success" : log.cancelled ? "info" : "error",
        title: actionTitle,
        description: log.resultSummary,
      });
    } finally {
      setRerunning(false);
    }
  };

  const borderClass = toolCall.ok
    ? "border-[#1F2430] hover:border-sky-500/35"
    : toolCall.cancelled
    ? "border-amber-500/35 bg-amber-500/5"
    : "border-rose-500/35 bg-rose-500/5";

  const isDriveTool =
    toolCall.name.startsWith("remote_fs_") ||
    toolCall.name === "ui_drives_navigate";

  return (
    <div
      className={`rounded-lg bg-[#0B0D10]/90 border px-2.5 py-2 space-y-1.5 transition-colors ${borderClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {toolCall.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : toolCall.cancelled ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          )}
          <span className="text-[11px] font-semibold text-slate-100 truncate">
            {actionTitle}
          </span>
          {toolCall.requiresConfirmation && (
            <span
              title="Защищено подтверждением пользователя"
              className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9px] font-mono bg-amber-500/10 border border-amber-500/30 text-amber-300 shrink-0"
            >
              <ShieldAlert className="w-2.5 h-2.5" />
            </span>
          )}
        </div>

        <span className="text-[9px] font-mono text-sky-400/80 bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 rounded shrink-0">
          {toolCall.name}
        </span>
      </div>

      {targetLabel && (
        <div className="flex items-center gap-1 text-[10px] font-mono text-cyan-300/90 min-w-0">
          {isDriveTool ? (
            <HardDrive className="w-2.5 h-2.5 shrink-0 text-cyan-400" />
          ) : (
            <Wrench className="w-2.5 h-2.5 shrink-0 text-sky-400" />
          )}
          <span className="truncate" title={targetLabel}>
            {targetLabel}
          </span>
        </div>
      )}

      <p className="text-[10px] text-slate-400 leading-snug break-words">
        {toolCall.resultSummary}
      </p>

      {(openTarget || canRetry) && (
        <div className="flex items-center justify-end gap-1.5 pt-0.5">
          {openTarget && (
            <button
              type="button"
              onClick={() => void handleOpen()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 transition-colors"
            >
              {openTarget.kind === "section" || openTarget.kind === "drives" ? (
                <FolderOpen className="w-2.5 h-2.5" />
              ) : (
                <ExternalLink className="w-2.5 h-2.5" />
              )}
              Открыть
            </button>
          )}
          {canRetry && (
            <button
              type="button"
              disabled={rerunning}
              onClick={() => void handleRetry()}
              title="Повторить действие"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-sky-300 disabled:opacity-40 transition-colors"
            >
              {rerunning ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <RotateCw className="w-2.5 h-2.5" />
              )}
              Повтор
            </button>
          )}
        </div>
      )}
    </div>
  );
}
