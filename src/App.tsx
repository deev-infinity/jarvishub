import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  FileUp,
  FolderOpen,
  Laptop,
  Loader2,
  MonitorSmartphone,
  Plus,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DrivesExplorer } from "./components/DrivesExplorer";
import { HardwareStatusBar } from "./components/HardwareStatusBar";
import { ItemCard } from "./components/ItemCard";
import { MobileAccessModal } from "./components/MobileAccessModal";
import { EditItemModal } from "./components/Modals";
import { NotepadModal } from "./components/NotepadModal";
import { PeerNetworkModal, TransferModal } from "./components/NetworkModals";
import { ProjectsBoard } from "./components/ProjectsBoard";
import { RemoteItemCard } from "./components/RemoteItemCard";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { Toolbar } from "./components/Toolbar";
import { JarvisPanel } from "./components/jarvis/JarvisPanel";
import { copyToClipboard, openInSystem, setMainAlwaysOnTop } from "./services/tauri";
import {
  DEFAULT_LEFT_SIDEBAR_WIDTH,
  DEFAULT_RIGHT_PANEL_WIDTH,
} from "./services/layoutConfig";
import { useJarvisStore } from "./store/useJarvisStore";
import type {
  ClipboardReceivedEvent,
  DiscoveredPeer,
  DropReceivedEvent,
  ItemRecord,
  RemoteCachedItem,
  TransferProgressEvent,
} from "./types";

export function App() {
  const {
    deviceInfo,
    nodes,
    items,
    inspections,
    peers,
    activePeerId,
    remoteItems,
    selectedNodeId,
    searchQuery,
    selectedTag,
    viewMode,
    sourceViewMode,
    mainView,
    activeModal,
    activeNotepadPath,
    jarvisPanelMode,
    leftSidebarCollapsed,
    focusModeActive,
    isLoading,
    initialize,
    selectItem,
    setActiveModal,
    closeNotepad,
    attachPaths,
    dropToPeer,
    setLeftSidebarWidth,
    toggleLeftSidebarCollapsed,
    setRightPanelWidth,
    updateItemDetails,
    refreshLocalItems,
    refreshPeersAndCache,
    refreshHardwareStats,
    refreshPeerTelemetry,
    refreshAccessProfiles,
    refreshProjects,
    refreshJobsAndRuns,
    refreshMemories,
    setAudioFocusOwner,
    setWidgetVisibleState,
    setFocusModeActiveState,
    syncThreadsFromStorage,
    syncThreadsFromSqlite,
    upsertDiscoveredPeer,
    setActiveTransfer,
    captureVisionScreenshot,
    pushToast,
  } = useJarvisStore();

  const [editingItem, setEditingItem] = useState<ItemRecord | null>(null);
  const [transferModal, setTransferModal] = useState<{
    mode: "upload" | "download";
    localItem?: ItemRecord;
    remoteItem?: RemoteCachedItem;
  } | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const activePeer =
    peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshHardwareStats();
      void refreshPeerTelemetry();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [refreshHardwareStats, refreshPeerTelemetry]);

  // Tauri event listeners for P2P mesh (clipboard, progress, peer status, remote cache)
  useEffect(() => {
    const unlisteners: Array<() => void> = [];

    const setupEvents = async () => {
      try {
        unlisteners.push(
          await listen<ClipboardReceivedEvent>("clipboard-received", (ev) => {
            const { text, senderHostname } = ev.payload;
            const preview =
              text.length > 90 ? `${text.slice(0, 90)}...` : text;
            pushToast({
              type: "info",
              title: `Буфер обмена от ${senderHostname}`,
              description: preview,
              action: {
                label: "Скопировать",
                onClick: () => {
                  void copyToClipboard(text).then(() =>
                    pushToast({
                      type: "success",
                      title: "Текст скопирован в буфер",
                    })
                  );
                },
              },
            });
          })
        );

        unlisteners.push(
          await listen<TransferProgressEvent>("transfer-progress", (ev) => {
            setActiveTransfer(ev.payload);
          })
        );

        unlisteners.push(
          await listen("peers-updated", () => {
            void refreshPeersAndCache();
          })
        );

        unlisteners.push(
          await listen("remote-cache-updated", () => {
            void refreshPeersAndCache();
          })
        );

        unlisteners.push(
          await listen("local-items-updated", () => {
            void refreshLocalItems();
          })
        );

        unlisteners.push(
          await listen<DiscoveredPeer>("peer-discovered", (ev) => {
            upsertDiscoveredPeer(ev.payload);
          })
        );

        unlisteners.push(
          await listen("profiles-updated", () => {
            void refreshAccessProfiles();
          })
        );

        unlisteners.push(
          await listen("projects-updated", () => {
            void refreshProjects();
          })
        );

        unlisteners.push(
          await listen("jarvis-vision-capture", () => {
            void captureVisionScreenshot("screen", { openPanel: true });
          })
        );

        unlisteners.push(
          await listen("jobs-updated", () => {
            void refreshJobsAndRuns();
          })
        );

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
          await listen<{ visible?: boolean }>("jarvis-widget-visibility-changed", (ev) => {
            setWidgetVisibleState(Boolean(ev.payload?.visible));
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

        unlisteners.push(
          await listen<DropReceivedEvent>("jarvis-drop-received", (ev) => {
            const { fileName, savedPath, senderHostname } = ev.payload;
            pushToast({
              type: "success",
              title: `JarvisDrop от ${senderHostname}`,
              description: `${fileName} сохранён в JarvisDrop`,
              action: {
                label: "Открыть",
                onClick: () => {
                  void openInSystem(savedPath);
                },
              },
            });
          })
        );
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    void setupEvents();

    return () => {
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [
    captureVisionScreenshot,
    pushToast,
    refreshAccessProfiles,
    refreshJobsAndRuns,
    refreshLocalItems,
    refreshMemories,
    refreshPeersAndCache,
    refreshProjects,
    setActiveTransfer,
    setAudioFocusOwner,
    setWidgetVisibleState,
    setFocusModeActiveState,
    syncThreadsFromSqlite,
    syncThreadsFromStorage,
    upsertDiscoveredPeer,
  ]);

  // Re-assert always-on-top in Focus Mode whenever user switches focus to browsers/editors
  useEffect(() => {
    if (!focusModeActive) return;
    const onBlur = () => {
      void setMainAlwaysOnTop(true).catch(() => {});
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [focusModeActive]);

  // Cross-window localStorage thread sync
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === "jarvishub_chat_threads" ||
        e.key === "jarvishub_active_thread_id"
      ) {
        syncThreadsFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [syncThreadsFromStorage]);

  // Native Tauri v2 Drag-and-Drop listener (Finder / Windows Explorer -> JarvisHub)
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupDragDrop = async () => {
      try {
        const webview = getCurrentWebview();
        unlisten = await webview.onDragDropEvent((event) => {
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setIsDraggingOver(true);
          } else if (event.payload.type === "leave") {
            setIsDraggingOver(false);
          } else if (event.payload.type === "drop") {
            setIsDraggingOver(false);
            if (event.payload.paths.length > 0) {
              const pos = event.payload.position;
              let targetPeerId: number | null = null;
              if (pos && typeof document.elementsFromPoint === "function") {
                const els = document.elementsFromPoint(pos.x, pos.y);
                for (const el of els) {
                  const attr = el.getAttribute("data-drop-peer-id");
                  if (attr) {
                    const parsed = Number.parseInt(attr, 10);
                    if (Number.isFinite(parsed)) {
                      targetPeerId = parsed;
                      break;
                    }
                  }
                }
              }
              if (targetPeerId !== null) {
                void dropToPeer(targetPeerId, event.payload.paths);
              } else {
                void attachPaths(event.payload.paths);
              }
            }
          }
        });
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    void setupDragDrop();

    const preventDefaultDrag = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", preventDefaultDrag);
    window.addEventListener("drop", preventDefaultDrag);

    return () => {
      unlisten?.();
      window.removeEventListener("dragover", preventDefaultDrag);
      window.removeEventListener("drop", preventDefaultDrag);
    };
  }, [attachPaths, dropToPeer]);

  const startResizeLeftColumn = (e: React.MouseEvent) => {
    e.preventDefault();
    if (leftSidebarCollapsed) {
      toggleLeftSidebarCollapsed(false);
    }
    const onMouseMove = (ev: MouseEvent) => {
      setLeftSidebarWidth(ev.clientX);
    };
    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const startResizeRightColumn = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMouseMove = (ev: MouseEvent) => {
      setRightPanelWidth(window.innerWidth - ev.clientX);
    };
    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const nodeTitleMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const node of nodes) {
      map.set(node.id, node.title);
    }
    return map;
  }, [nodes]);

  const baseLocalItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      const cleanTagQuery = query.startsWith("#") ? query.slice(1) : query;
      return items.filter((item) => {
        const matchName = item.name.toLowerCase().includes(query);
        const matchPath = item.physical_path.toLowerCase().includes(query);
        const matchNotes = item.notes.toLowerCase().includes(query);
        const matchTag = item.tags.some((t) =>
          t.toLowerCase().includes(cleanTagQuery)
        );
        return matchName || matchPath || matchNotes || matchTag;
      });
    }

    if (selectedNodeId === null) return [];

    const childIds = nodes
      .filter((n) => n.parent_id === selectedNodeId)
      .map((n) => n.id);
    const scopeIds = new Set<number>([selectedNodeId, ...childIds]);

    return items.filter((item) => scopeIds.has(item.node_id));
  }, [items, nodes, searchQuery, selectedNodeId]);

  const baseRemoteItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      const cleanTagQuery = query.startsWith("#") ? query.slice(1) : query;
      return remoteItems.filter((item) => {
        const matchName = item.name.toLowerCase().includes(query);
        const matchPath = item.physical_path.toLowerCase().includes(query);
        const matchNotes = item.notes.toLowerCase().includes(query);
        const matchSection = item.node_path.toLowerCase().includes(query);
        const matchTag = item.tags.some((t) =>
          t.toLowerCase().includes(cleanTagQuery)
        );
        return (
          matchName || matchPath || matchNotes || matchSection || matchTag
        );
      });
    }

    if (sourceViewMode === "split" && selectedNodeId !== null) {
      const selectedTitle = nodeTitleMap.get(selectedNodeId)?.toLowerCase();
      if (selectedTitle) {
        const matching = remoteItems.filter((item) =>
          item.node_path.toLowerCase().includes(selectedTitle)
        );
        if (matching.length > 0) return matching;
      }
    }

    return remoteItems;
  }, [remoteItems, searchQuery, sourceViewMode, selectedNodeId, nodeTitleMap]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    if (sourceViewMode !== "remote") {
      for (const item of baseLocalItems) {
        for (const tag of item.tags) set.add(tag);
      }
    }
    if (sourceViewMode !== "local") {
      for (const item of baseRemoteItems) {
        for (const tag of item.tags) set.add(tag);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [baseLocalItems, baseRemoteItems, sourceViewMode]);

  const filteredLocalItems = useMemo(() => {
    if (!selectedTag) return baseLocalItems;
    return baseLocalItems.filter((item) => item.tags.includes(selectedTag));
  }, [baseLocalItems, selectedTag]);

  const filteredRemoteItems = useMemo(() => {
    if (!selectedTag) return baseRemoteItems;
    return baseRemoteItems.filter((item) => item.tags.includes(selectedTag));
  }, [baseRemoteItems, selectedTag]);

  const activeNodeTitle =
    selectedNodeId !== null ? nodeTitleMap.get(selectedNodeId) : undefined;

  const visibleCount =
    sourceViewMode === "local"
      ? filteredLocalItems.length
      : sourceViewMode === "remote"
      ? filteredRemoteItems.length
      : filteredLocalItems.length + filteredRemoteItems.length;

  const renderLocalSection = (compactGrid = false) => {
    if (filteredLocalItems.length === 0) {
      return (
        <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
          <div className="w-14 h-14 rounded-2xl bg-[#12151C] border border-[#1F2430] flex items-center justify-center text-sky-400/80 mb-3">
            <FolderOpen className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-slate-200">
            {searchQuery.trim()
              ? "Ничего не найдено"
              : selectedTag
              ? `Нет элементов с тегом #${selectedTag}`
              : "Раздел пока пуст"}
          </h2>
          <p className="mt-1 text-xs text-slate-500 max-w-sm leading-relaxed">
            {searchQuery.trim()
              ? "Попробуйте изменить запрос поиска или сбросить фильтры."
              : "Перетащите файлы и папки в это окно или нажмите «Добавить файл» / «Добавить папку»."}
          </p>
        </div>
      );
    }

    if (viewMode === "list") {
      return (
        <div className="space-y-2.5">
          {filteredLocalItems.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              inspection={inspections[item.physical_path]}
              viewMode="list"
              sectionLabel={
                searchQuery.trim() || item.node_id !== selectedNodeId
                  ? nodeTitleMap.get(item.node_id)
                  : undefined
              }
              onEdit={(it) => {
                selectItem(it.id);
                setEditingItem(it);
              }}
              onTransfer={
                activePeer
                  ? (it) => setTransferModal({ mode: "upload", localItem: it })
                  : undefined
              }
            />
          ))}
        </div>
      );
    }

    return (
      <div
        className={`grid gap-4 ${
          compactGrid
            ? "grid-cols-1"
            : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
        }`}
      >
        {filteredLocalItems.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            inspection={inspections[item.physical_path]}
            viewMode="grid"
            sectionLabel={
              searchQuery.trim() || item.node_id !== selectedNodeId
                ? nodeTitleMap.get(item.node_id)
                : undefined
            }
            onEdit={setEditingItem}
            onTransfer={
              activePeer
                ? (it) => setTransferModal({ mode: "upload", localItem: it })
                : undefined
            }
          />
        ))}
      </div>
    );
  };

  const renderRemoteSection = (compactGrid = false) => {
    if (!activePeer) {
      return (
        <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
          <div className="w-14 h-14 rounded-2xl bg-[#12151C] border border-[#1F2430] flex items-center justify-center text-sky-400/80 mb-3">
            <MonitorSmartphone className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-slate-200">
            Второй ПК не подключён
          </h2>
          <p className="mt-1 text-xs text-slate-500 max-w-sm leading-relaxed">
            Подключите второй компьютер по локальному IP или через автообнаружение, чтобы просматривать его файлы даже в Offline-кэше.
          </p>
          <button
            type="button"
            onClick={() => setActiveModal("p2p_settings")}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Настроить сеть устройств
          </button>
        </div>
      );
    }

    if (filteredRemoteItems.length === 0) {
      return (
        <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
          <div className="w-14 h-14 rounded-2xl bg-[#12151C] border border-[#1F2430] flex items-center justify-center text-slate-500 mb-3">
            <MonitorSmartphone className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-slate-200">
            В кэше {activePeer.device_name} пока пусто
          </h2>
          <p className="mt-1 text-xs text-slate-500 max-w-sm leading-relaxed">
            Добавьте файлы на втором устройстве или нажмите кнопку обновления для синхронизации.
          </p>
        </div>
      );
    }

    if (viewMode === "list") {
      return (
        <div className="space-y-2.5">
          {filteredRemoteItems.map((item) => (
            <RemoteItemCard
              key={item.id}
              item={item}
              peerOnline={activePeer.status === "online"}
              peerName={activePeer.device_name}
              viewMode="list"
              onDownload={(it) =>
                setTransferModal({ mode: "download", remoteItem: it })
              }
            />
          ))}
        </div>
      );
    }

    return (
      <div
        className={`grid gap-4 ${
          compactGrid
            ? "grid-cols-1"
            : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
        }`}
      >
        {filteredRemoteItems.map((item) => (
          <RemoteItemCard
            key={item.id}
            item={item}
            peerOnline={activePeer.status === "online"}
            peerName={activePeer.device_name}
            viewMode="grid"
            onDownload={(it) =>
              setTransferModal({ mode: "download", remoteItem: it })
            }
          />
        ))}
      </div>
    );
  };

  return (
    <div
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest("input, textarea")) {
          e.preventDefault();
        }
      }}
      className="flex h-screen w-screen bg-[#0B0D10] text-slate-100 overflow-hidden select-none"
    >
      {!focusModeActive && (
        <>
          <Sidebar
            onOpenNetworkModal={() => setActiveModal("p2p_settings")}
            onOpenMobileAccessModal={() => setActiveModal("mobile_access")}
          />

          {/* Interactive Left Column Resize Handle */}
          <div
            role="separator"
            aria-orientation="vertical"
            title="Потяните для изменения ширины левой панели (двойной клик — сброс)"
            onMouseDown={startResizeLeftColumn}
            onDoubleClick={() => {
              toggleLeftSidebarCollapsed(false);
              setLeftSidebarWidth(DEFAULT_LEFT_SIDEBAR_WIDTH);
            }}
            className="w-1 shrink-0 h-full cursor-col-resize bg-transparent hover:bg-sky-500/45 active:bg-sky-400/70 transition-colors"
          />

          <main className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {mainView === "projects" ? (
          <ProjectsBoard />
        ) : (
          <>
            <Toolbar availableTags={availableTags} visibleCount={visibleCount} />

            <div className="flex-1 overflow-y-auto p-6">
              {isLoading ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3">
                  <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
                  <p className="text-xs">Инициализация базы данных JarvisHub...</p>
                </div>
              ) : sourceViewMode === "drives" ? (
                <DrivesExplorer />
              ) : sourceViewMode === "local" ? (
                renderLocalSection(false)
              ) : sourceViewMode === "remote" ? (
                renderRemoteSection(false)
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-full">
                  <section className="flex flex-col rounded-xl bg-[#0E1116]/60 border border-[#1F2430] p-4 min-h-0">
                    <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#1F2430]">
                      <div className="flex items-center gap-2">
                        <Laptop className="w-4 h-4 text-sky-400" />
                        <span className="text-xs font-semibold text-slate-200">
                          {deviceInfo?.hostname ?? "Этот ПК"} (Local)
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {filteredLocalItems.length}
                      </span>
                    </div>
                    <div className="flex-1 overflow-y-auto pr-1">
                      {renderLocalSection(true)}
                    </div>
                  </section>

                  <section className="flex flex-col rounded-xl bg-[#0E1116]/60 border border-[#1F2430] p-4 min-h-0">
                    <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#1F2430]">
                      <div className="flex items-center gap-2">
                        <MonitorSmartphone className="w-4 h-4 text-cyan-400" />
                        <span className="text-xs font-semibold text-slate-200">
                          {activePeer
                            ? `${activePeer.device_name} (${
                                activePeer.status === "online" ? "Online" : "Кэш"
                              })`
                            : "Второй ПК"}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {filteredRemoteItems.length}
                      </span>
                    </div>
                    <div className="flex-1 overflow-y-auto pr-1">
                      {renderRemoteSection(true)}
                    </div>
                  </section>
                </div>
              )}
            </div>
          </>
        )}

        {/* Drag-and-Drop Overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-30 bg-[#0B0D10]/85 backdrop-blur-sm flex items-center justify-center p-8 pointer-events-none">
            <div className="w-full max-w-lg rounded-2xl border-2 border-dashed border-sky-400/70 bg-[#12151C]/90 p-10 text-center shadow-[0_0_50px_rgba(56,189,248,0.18)]">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center text-sky-400 mb-4">
                <FileUp className="w-7 h-7" />
              </div>
              <p className="text-base font-semibold text-slate-100">
                Отпустите файлы или папки
              </p>
              <p className="mt-1.5 text-xs text-slate-400">
                {activeNodeTitle
                  ? `Элементы будут привязаны к разделу «${activeNodeTitle}»`
                  : "Выберите раздел, чтобы привязать элементы"}
              </p>
            </div>
          </div>
        )}

        <HardwareStatusBar onOpenMobileQr={() => setActiveModal("mobile_access")} />
          </main>
        </>
      )}

      {editingItem && (
        <EditItemModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSave={async (tags, notes, isPinned) => {
            await updateItemDetails(editingItem.id, tags, notes, isPinned);
          }}
        />
      )}

      {activeModal === "p2p_settings" && (
        <PeerNetworkModal onClose={() => setActiveModal("none")} />
      )}

      {activeModal === "mobile_access" && (
        <MobileAccessModal onClose={() => setActiveModal("none")} />
      )}

      {transferModal && activePeer && (
        <TransferModal
          mode={transferModal.mode}
          peer={activePeer}
          localItem={transferModal.localItem}
          remoteItem={transferModal.remoteItem}
          onClose={() => setTransferModal(null)}
        />
      )}

      {activeNotepadPath && (
        <NotepadModal
          filePath={activeNotepadPath}
          onClose={closeNotepad}
        />
      )}

      <ToastContainer />

      {!focusModeActive && jarvisPanelMode === "dock" && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="Потяните для изменения ширины панели Джарвиса (двойной клик — сброс)"
          onMouseDown={startResizeRightColumn}
          onDoubleClick={() => setRightPanelWidth(DEFAULT_RIGHT_PANEL_WIDTH)}
          className="w-1 shrink-0 h-full cursor-col-resize bg-transparent hover:bg-sky-500/45 active:bg-sky-400/70 transition-colors"
        />
      )}

      <JarvisPanel />
    </div>
  );
}

export default App;
