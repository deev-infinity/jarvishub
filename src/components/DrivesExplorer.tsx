import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Download,
  File as FileIcon,
  Folder,
  FolderPlus,
  HardDrive,
  Laptop,
  Loader2,
  MonitorSmartphone,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { openInSystem, remoteFsPull } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { RemoteFsEntry } from "../types";

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 Б";
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

function buildBreadcrumbs(rootPath: string, currentPath: string) {
  const normRoot = rootPath.replace(/[\\/]+$/, "");
  const normCur = currentPath.replace(/[\\/]+$/, "");
  const sep = normRoot.includes("\\") ? "\\" : "/";

  if (!normRoot || normCur === normRoot) {
    return [{ label: rootPath, path: rootPath }];
  }

  const rel = normCur.slice(normRoot.length).replace(/^[\\/]+/, "");
  const parts = rel ? rel.split(/[\\/]/).filter(Boolean) : [];
  const crumbs = [{ label: rootPath, path: rootPath }];

  let acc = normRoot;
  for (const part of parts) {
    acc = `${acc}${sep}${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

export function DrivesExplorer() {
  const {
    deviceInfo,
    peers,
    activePeerId,
    selectedNodeId,
    nodes,
    drivesDeviceId: selectedDeviceId,
    drivesDeviceInitialized,
    drivesRoots: roots,
    drivesRootPath: activeRoot,
    drivesCurrentPath: currentPath,
    drivesParentPath: parentPath,
    drivesSelectedEntryPath,
    drivesEntries: entries,
    drivesLoadingRoots: loadingRoots,
    drivesLoadingList: loadingList,
    drivesError: errorText,
    drivesSearchResults: searchResults,
    drivesSearchTruncated: searchTruncated,
    drivesSearching: searching,
    setDrivesDevice,
    loadDrivesRoots,
    openDrivesDirectory,
    searchDrives,
    clearDrivesSearch,
    selectDriveEntry,
    attachPaths,
    refreshLocalItems,
    wakeActivePeer,
    pushToast,
  } = useJarvisStore();

  const [searchInput, setSearchInput] = useState("");
  const [pullingPath, setPullingPath] = useState<string | null>(null);
  const [attachOnPull, setAttachOnPull] = useState(true);

  const selectedPeer = useMemo(
    () =>
      selectedDeviceId !== null
        ? peers.find((p) => p.id === selectedDeviceId) ?? null
        : null,
    [peers, selectedDeviceId]
  );

  const activeNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  useEffect(() => {
    if (!drivesDeviceInitialized) {
      void loadDrivesRoots(activePeerId ?? null);
    }
  }, [activePeerId, drivesDeviceInitialized, loadDrivesRoots]);

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await searchDrives(searchInput, selectedDeviceId, activeRoot || null);
  };

  const handlePullFile = async (entry: RemoteFsEntry) => {
    if (selectedDeviceId === null || entry.isDir || pullingPath) return;
    setPullingPath(entry.path);
    try {
      const attachNodeId =
        attachOnPull && selectedNodeId !== null ? selectedNodeId : null;
      const res = await remoteFsPull(
        selectedDeviceId,
        entry.path,
        null,
        attachNodeId
      );
      if (attachNodeId !== null) {
        await refreshLocalItems();
      }
      pushToast({
        type: "success",
        title: `Файл «${res.fileName}» получен`,
        description: `Сохранено: ${res.savedPath} (${formatSize(res.sizeBytes)})`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Ошибка переноса файла",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPullingPath(null);
    }
  };

  const displayList = searchResults ?? entries;
  const breadcrumbs = useMemo(
    () =>
      activeRoot && currentPath
        ? buildBreadcrumbs(activeRoot, currentPath)
        : [],
    [activeRoot, currentPath]
  );

  return (
    <div className="space-y-4">
      {/* Device Selector Bar */}
      <div className="rounded-xl bg-[#0E1116] border border-[#1F2430] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-slate-400 mr-1">
            Устройство:
          </span>

          <button
            type="button"
            onClick={() => void setDrivesDevice(null)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              selectedDeviceId === null
                ? "bg-sky-500/15 border-sky-500/45 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            {deviceInfo?.hostname ?? "Этот ПК"} (Local)
          </button>

          {peers.map((peer) => {
            const isOnline = peer.status === "online";
            const active = selectedDeviceId === peer.id;
            return (
              <div key={peer.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void setDrivesDevice(peer.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? "bg-cyan-500/15 border-cyan-500/45 text-cyan-300"
                      : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <MonitorSmartphone className="w-3.5 h-3.5" />
                  <span>{peer.device_name}</span>
                  {isOnline ? (
                    <Wifi className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <WifiOff className="w-3 h-3 text-slate-500" />
                  )}
                </button>
                {!isOnline && (
                  <button
                    type="button"
                    onClick={() => void wakeActivePeer(peer.id)}
                    title="Разбудить по Wake-on-LAN"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 transition-colors"
                  >
                    <Zap className="w-3 h-3" />
                    WoL
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadDrivesRoots(selectedDeviceId)}
          disabled={loadingRoots || loadingList}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-sky-300 transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              loadingRoots || loadingList ? "animate-spin text-sky-400" : ""
            }`}
          />
          Обновить
        </button>
      </div>

      {/* Whitelisted Roots / Drives */}
      {roots.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {roots.map((root) => {
            const isSelected = activeRoot === root.path;
            const usedPct =
              root.totalBytes > 0
                ? Math.min(
                    100,
                    Math.round(
                      ((root.totalBytes - root.availableBytes) /
                        root.totalBytes) *
                        100
                    )
                  )
                : 0;
            return (
              <button
                key={root.path}
                type="button"
                onClick={() => {
                  void openDrivesDirectory(root.path, selectedDeviceId);
                }}
                className={`text-left rounded-xl p-3 border transition-all ${
                  isSelected
                    ? "bg-sky-500/10 border-sky-500/45 shadow-[0_0_20px_rgba(56,189,248,0.08)]"
                    : "bg-[#12151C] border-[#1F2430] hover:border-[#2E3648]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <HardDrive
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? "text-sky-400" : "text-slate-400"
                      }`}
                    />
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {root.label}
                    </span>
                  </div>
                  {root.totalBytes > 0 && (
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {formatSize(root.availableBytes)} своб.
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] font-mono text-slate-500 truncate">
                  {root.path}
                </p>
                {root.totalBytes > 0 && (
                  <div className="mt-2 h-1 rounded-full bg-[#0B0D10] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-cyan-400"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Breadcrumbs + Search + Transfer Option */}
      <div className="rounded-xl bg-[#0E1116] border border-[#1F2430] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {parentPath && !searchResults && (
              <button
                type="button"
                onClick={() =>
                  void openDrivesDirectory(parentPath, selectedDeviceId)
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 hover:text-sky-300"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Наверх
              </button>
            )}

            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1 && !searchResults;
              return (
                <div
                  key={crumb.path}
                  className="flex items-center gap-1 min-w-0 text-xs"
                >
                  {idx > 0 && (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void openDrivesDirectory(crumb.path, selectedDeviceId)
                    }
                    className={`px-1.5 py-0.5 rounded truncate max-w-[200px] transition-colors ${
                      isLast
                        ? "bg-sky-500/15 text-sky-300 font-semibold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {crumb.label}
                  </button>
                </div>
              );
            })}
          </div>

          {selectedDeviceId !== null && activeNode && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={attachOnPull}
                onChange={(e) => setAttachOnPull(e.target.checked)}
                className="accent-sky-400"
              />
              <span>Привязывать в «{activeNode.title}»</span>
            </label>
          )}
        </div>

        <form onSubmit={handleRunSearch} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={`Поиск по разрешённым дискам (${
                selectedPeer ? selectedPeer.device_name : "Этот ПК"
              })...`}
              className="w-full rounded-lg bg-[#12151C] border border-[#1F2430] pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  clearDrivesSearch();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching || !searchInput.trim()}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 disabled:opacity-40 transition-colors"
          >
            {searching ? "Поиск..." : "Найти"}
          </button>
        </form>
      </div>

      {/* Results / Entries */}
      {errorText ? (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-4 flex items-center justify-between gap-3">
          <p className="text-xs text-rose-200">{errorText}</p>
          {selectedPeer && selectedPeer.status !== "online" && (
            <button
              type="button"
              onClick={() => void wakeActivePeer(selectedPeer.id)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25"
            >
              <Zap className="w-3.5 h-3.5" />
              Разбудить {selectedPeer.device_name}
            </button>
          )}
        </div>
      ) : loadingRoots || loadingList || searching ? (
        <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2.5">
          <Loader2 className="w-6 h-6 text-sky-400 animate-spin" />
          <span className="text-xs">
            {searching
              ? "Сканирую разрешённые директории..."
              : "Загрузка списка файлов..."}
          </span>
        </div>
      ) : displayList.length === 0 ? (
        <div className="rounded-xl bg-[#12151C] border border-[#1F2430] p-8 text-center text-xs text-slate-500">
          {searchResults
            ? "По вашему запросу ничего не найдено в разрешённых директориях."
            : "Папка пуста (или список разрешённых корней ещё не настроен в меню «Сеть»)."}
        </div>
      ) : (
        <div className="rounded-xl bg-[#12151C] border border-[#1F2430] overflow-hidden divide-y divide-[#1F2430]/80">
          {searchResults && (
            <div className="px-4 py-2 bg-[#0B0D10] flex items-center justify-between text-[11px] text-slate-400">
              <span>
                Найдено: {displayList.length}
                {searchTruncated ? " (показаны первые результаты)" : ""}
              </span>
              <button
                type="button"
                onClick={() => clearDrivesSearch()}
                className="text-sky-400 hover:text-sky-300"
              >
                Вернуться в папку
              </button>
            </div>
          )}

          {displayList.map((entry) => {
            const isPulling = pullingPath === entry.path;
            const isEntrySelected = drivesSelectedEntryPath === entry.path;
            return (
              <div
                key={entry.path}
                onClick={() => selectDriveEntry(entry.path)}
                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                  isEntrySelected
                    ? "bg-sky-500/10"
                    : "hover:bg-[#171B24]/60"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    selectDriveEntry(entry.path);
                    if (entry.isDir) {
                      void openDrivesDirectory(entry.path, selectedDeviceId);
                    }
                  }}
                  className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                    entry.isDir ? "cursor-pointer" : "cursor-default"
                  }`}
                >
                  {entry.isDir ? (
                    <Folder className="w-4 h-4 text-sky-400 shrink-0" />
                  ) : (
                    <FileIcon className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-100 truncate">
                      {entry.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {entry.path}
                      {!entry.isDir ? ` • ${formatSize(entry.size)}` : ""}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {entry.isDir ? (
                    <button
                      type="button"
                      onClick={() =>
                        void openDrivesDirectory(entry.path, selectedDeviceId)
                      }
                      className="px-2.5 py-1 rounded-md text-[11px] bg-[#0B0D10] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
                    >
                      Открыть
                    </button>
                  ) : selectedDeviceId !== null ? (
                    <button
                      type="button"
                      disabled={Boolean(pullingPath)}
                      onClick={() => void handlePullFile(entry)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 disabled:opacity-40 transition-colors"
                    >
                      {isPulling ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      {isPulling ? "Загрузка..." : "Забрать на этот ПК"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void openInSystem(entry.path)}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-[#0B0D10] hover:bg-[#171B24] border border-[#1F2430] text-slate-300 transition-colors"
                      >
                        Открыть
                      </button>
                      {activeNode && (
                        <button
                          type="button"
                          onClick={() =>
                            void attachPaths([entry.path], activeNode.id)
                          }
                          title={`Привязать в «${activeNode.title}»`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 transition-colors"
                        >
                          <FolderPlus className="w-3 h-3" />
                          В раздел
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
