import {
  ChevronRight,
  Columns2,
  FilePlus2,
  FolderPlus,
  HardDrive,
  Laptop,
  LayoutGrid,
  List,
  MonitorSmartphone,
  RefreshCw,
  Tag,
} from "lucide-react";
import { useState } from "react";
import { pickFiles, pickFolders } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { NodeRecord, SourceViewMode } from "../types";

interface ToolbarProps {
  availableTags: string[];
  visibleCount: number;
}

export function Toolbar({ availableTags, visibleCount }: ToolbarProps) {
  const {
    nodes,
    peers,
    activePeerId,
    selectedNodeId,
    searchQuery,
    selectedTag,
    viewMode,
    sourceViewMode,
    selectNode,
    setSearchQuery,
    setSelectedTag,
    setViewMode,
    setSourceViewMode,
    attachPaths,
    refreshPathInspections,
    syncActivePeer,
    pushToast,
  } = useJarvisStore();

  const [refreshing, setRefreshing] = useState(false);

  const activePeer = peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;

  const breadcrumbs: NodeRecord[] = [];
  if (!searchQuery.trim() && selectedNodeId !== null) {
    let current = nodes.find((n) => n.id === selectedNodeId);
    while (current) {
      breadcrumbs.unshift(current);
      current =
        current.parent_id !== null
          ? nodes.find((n) => n.id === current!.parent_id)
          : undefined;
    }
  }

  const handleAddFiles = async () => {
    try {
      const paths = await pickFiles();
      if (paths.length > 0) {
        await attachPaths(paths);
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось открыть диалог файлов",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleAddFolders = async () => {
    try {
      const paths = await pickFolders();
      if (paths.length > 0) {
        await attachPaths(paths);
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось открыть диалог папок",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshPathInspections();
      if (activePeer && sourceViewMode !== "local") {
        await syncActivePeer(activePeer.id);
      } else {
        pushToast({
          type: "info",
          title: "Состояние путей обновлено",
        });
      }
    } finally {
      setRefreshing(false);
    }
  };

  const sourceModes: Array<{
    id: SourceViewMode;
    label: string;
    icon: JSX.Element;
  }> = [
    {
      id: "local",
      label: "Этот ПК",
      icon: <Laptop className="w-3.5 h-3.5" />,
    },
    {
      id: "remote",
      label: activePeer ? activePeer.device_name : "Второй ПК",
      icon: <MonitorSmartphone className="w-3.5 h-3.5" />,
    },
    {
      id: "split",
      label: "Два экрана",
      icon: <Columns2 className="w-3.5 h-3.5" />,
    },
    {
      id: "drives",
      label: "Диски",
      icon: <HardDrive className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <header className="border-b border-[#1F2430] bg-[#0B0D10]/90 backdrop-blur-md px-6 py-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Breadcrumbs */}
        <div className="flex items-center gap-1.5 min-w-0">
          {searchQuery.trim() ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-400">Глобальный поиск:</span>
              <span className="font-medium text-sky-400 truncate max-w-xs">
                «{searchQuery.trim()}»
              </span>
              <span className="text-xs font-mono text-slate-500">
                ({visibleCount})
              </span>
              <button
                onClick={() => setSearchQuery("")}
                className="ml-1 text-[11px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
              >
                Сбросить
              </button>
            </div>
          ) : sourceViewMode === "drives" ? (
            <div className="flex items-center gap-2 text-sm">
              <HardDrive className="w-4 h-4 text-sky-400" />
              <span className="font-semibold text-slate-100">
                Проводник дисков
              </span>
            </div>
          ) : sourceViewMode === "remote" ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="font-semibold text-slate-100">
                {activePeer
                  ? `${activePeer.device_name} (${
                      activePeer.status === "online" ? "Live" : "Кэш"
                    })`
                  : "Второй ПК"}
              </span>
              <span className="text-xs font-mono text-slate-500">
                ({visibleCount})
              </span>
            </div>
          ) : breadcrumbs.length > 0 ? (
            <nav className="flex items-center gap-1.5 text-sm min-w-0">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div
                    key={crumb.id}
                    className="flex items-center gap-1.5 min-w-0"
                  >
                    {idx > 0 && (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    )}
                    <button
                      type="button"
                      onClick={() => selectNode(crumb.id)}
                      className={`truncate transition-colors ${
                        isLast
                          ? "font-semibold text-slate-100"
                          : "text-slate-400 hover:text-sky-400"
                      }`}
                    >
                      {crumb.title}
                    </button>
                  </div>
                );
              })}
              <span className="ml-1.5 text-xs font-mono text-slate-500">
                ({visibleCount})
              </span>
            </nav>
          ) : (
            <span className="text-sm text-slate-400">Выберите раздел</span>
          )}
        </div>

        {/* Source View Mode Switcher + Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-[#12151C] border border-[#1F2430] p-0.5">
            {sourceModes.map((m) => {
              const active = sourceViewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSourceViewMode(m.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  {m.icon}
                  <span className="max-w-[100px] truncate">{m.label}</span>
                </button>
              );
            })}
          </div>

          {sourceViewMode !== "remote" && (
            <>
              <button
                type="button"
                onClick={handleAddFiles}
                disabled={selectedNodeId === null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Добавить файл
              </button>

              <button
                type="button"
                onClick={handleAddFolders}
                disabled={selectedNodeId === null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] hover:border-sky-500/40 text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5 text-sky-400" />
                Добавить папку
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleRefresh}
            title="Обновить состояние файлов и кэш сети"
            className="p-1.5 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-400 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                refreshing ? "animate-spin text-sky-400" : ""
              }`}
            />
          </button>

          <div className="flex items-center rounded-lg bg-[#12151C] border border-[#1F2430] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Сетка"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === "grid"
                  ? "bg-[#1F2430] text-sky-400"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="Список"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === "list"
                  ? "bg-[#1F2430] text-sky-400"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Tag Filter Bar */}
      {availableTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 mr-1">
            <Tag className="w-3 h-3" />
            Теги:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
              selectedTag === null
                ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
            }`}
          >
            Все
          </button>
          {availableTags.map((tag) => {
            const active = selectedTag === tag;
            return (
              <button
                type="button"
                key={tag}
                onClick={() => setSelectedTag(active ? null : tag)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors ${
                  active
                    ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                    : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
