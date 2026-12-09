import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  FolderOpen,
  FolderPlus,
  Laptop,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  QrCode,
  Radar,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  UserCheck,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { pickDropFiles } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { NodeRecord, NodeTree } from "../types";
import { NodeIcon } from "./IconResolver";
import { ConfirmDeleteNodeModal, NodeFormModal } from "./Modals";

function buildTree(nodes: NodeRecord[]): NodeTree[] {
  const map = new Map<number, NodeTree>();
  const roots: NodeTree[] = [];

  for (const node of nodes) {
    map.set(node.id, { ...node, children: [] });
  }

  for (const node of nodes) {
    const entry = map.get(node.id)!;
    if (node.parent_id !== null && map.has(node.parent_id)) {
      map.get(node.parent_id)!.children.push(entry);
    } else {
      roots.push(entry);
    }
  }

  return roots;
}

function collectSubtreeIds(node: NodeTree): number[] {
  return [node.id, ...node.children.flatMap(collectSubtreeIds)];
}

export function Sidebar({
  onOpenNetworkModal,
  onOpenMobileAccessModal,
}: {
  onOpenNetworkModal: () => void;
  onOpenMobileAccessModal: () => void;
}) {
  const {
    deviceInfo,
    nodes,
    items,
    projects,
    peers,
    discoveredPeers,
    networkSettings,
    activePeerId,
    remoteItems,
    selectedNodeId,
    expandedNodeIds,
    searchQuery,
    mainView,
    leftSidebarWidth,
    leftSidebarCollapsed,
    selectNode,
    selectPeer,
    setMainView,
    toggleExpandNode,
    setSearchQuery,
    addNode,
    renameNodeById,
    removeNodeById,
    syncActivePeer,
    sendClipboard,
    wakeActivePeer,
    runPeerSessionAction,
    dropToPeer,
    toggleLeftSidebarCollapsed,
  } = useJarvisStore();

  const [nodeModal, setNodeModal] = useState<{
    mode: "create-root" | "create-child" | "rename";
    node?: NodeRecord;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NodeTree | null>(null);
  const [syncingPeer, setSyncingPeer] = useState(false);
  const [dragOverPeerId, setDragOverPeerId] = useState<number | null>(null);
  const [nodeCtxMenu, setNodeCtxMenu] = useState<{
    node: NodeTree;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!nodeCtxMenu) return;
    const close = () => setNodeCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [nodeCtxMenu]);

  const tree = useMemo(() => buildTree(nodes), [nodes]);
  const activePeer = peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;
  const peerOnline = activePeer?.status === "online";

  const itemCountByNode = useMemo(() => {
    const counts = new Map<number, number>();
    for (const item of items) {
      counts.set(item.node_id, (counts.get(item.node_id) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const handleSyncPeer = async () => {
    if (!activePeer || syncingPeer) return;
    setSyncingPeer(true);
    try {
      await syncActivePeer(activePeer.id);
    } finally {
      setSyncingPeer(false);
    }
  };

  const renderNode = (node: NodeTree, depth = 0) => {
    const isExpanded = expandedNodeIds.includes(node.id);
    const isSelected = !searchQuery.trim() && selectedNodeId === node.id;
    const hasChildren = node.children.length > 0;
    const subtreeIds = collectSubtreeIds(node);
    const totalItems = subtreeIds.reduce(
      (sum, id) => sum + (itemCountByNode.get(id) ?? 0),
      0
    );

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => {
            if (mainView !== "explorer") setMainView("explorer");
            if (searchQuery.trim()) setSearchQuery("");
            selectNode(node.id);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (mainView !== "explorer") setMainView("explorer");
            selectNode(node.id);
            setNodeCtxMenu({ node, x: e.clientX, y: e.clientY });
          }}
          className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-lg cursor-pointer transition-all select-none ${
            isSelected
              ? "bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-[inset_0_0_12px_rgba(56,189,248,0.06)]"
              : "text-slate-300 hover:bg-[#171B24] border border-transparent"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpandNode(node.id);
            }}
            className={`w-4 h-4 flex items-center justify-center rounded transition-colors ${
              hasChildren
                ? "text-slate-500 hover:text-slate-200"
                : "text-transparent pointer-events-none"
            }`}
          >
            {hasChildren &&
              (isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              ))}
          </button>

          <span
            className={`shrink-0 ${
              isSelected
                ? "text-sky-400"
                : "text-slate-400 group-hover:text-slate-200"
            }`}
          >
            <NodeIcon icon={node.icon} className="w-4 h-4" />
          </span>

          <span className="flex-1 truncate text-[13px] font-medium">
            {node.title}
          </span>

          <div className="hidden group-hover:flex items-center gap-0.5">
            <button
              type="button"
              title="Добавить подраздел"
              onClick={(e) => {
                e.stopPropagation();
                setNodeModal({ mode: "create-child", node });
              }}
              className="p-1 rounded hover:bg-[#1F2430] text-slate-400 hover:text-sky-400 transition-colors"
            >
              <FolderPlus className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="Переименовать"
              onClick={(e) => {
                e.stopPropagation();
                setNodeModal({ mode: "rename", node });
              }}
              className="p-1 rounded hover:bg-[#1F2430] text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="Удалить раздел"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(node);
              }}
              className="p-1 rounded hover:bg-[#1F2430] text-slate-400 hover:text-rose-400 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          {totalItems > 0 && (
            <span
              className={`group-hover:hidden text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                isSelected
                  ? "bg-sky-500/20 text-sky-300"
                  : "bg-[#171B24] text-slate-500"
              }`}
            >
              {totalItems}
            </span>
          )}
        </div>

        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const selectedRootOrNode = nodes.find((n) => n.id === selectedNodeId);
  const parentForQuickSub =
    selectedRootOrNode?.parent_id === null
      ? selectedRootOrNode
      : nodes.find((n) => n.id === selectedRootOrNode?.parent_id) ??
        selectedRootOrNode ??
        null;

  const handleDropSendPicker = async (peerId: number) => {
    const picked = await pickDropFiles();
    if (picked.length > 0) {
      await dropToPeer(peerId, picked);
    }
  };

  if (leftSidebarCollapsed) {
    return (
      <aside className="w-12 shrink-0 h-full bg-[#0E1116] border-r border-[#1F2430] flex flex-col items-center py-3 gap-3">
        <button
          type="button"
          onClick={() => toggleLeftSidebarCollapsed(false)}
          title="Развернуть левую панель"
          className="p-2 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-sky-400 transition-colors"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setMainView("explorer")}
          title="Проводник"
          className={`p-2 rounded-lg border transition-colors ${
            mainView === "explorer"
              ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
              : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
          }`}
        >
          <FolderOpen className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setMainView("projects")}
          title={`Штаб (${projects.length})`}
          className={`p-2 rounded-lg border transition-colors ${
            mainView === "projects"
              ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
              : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
          }`}
        >
          <Radar className="w-4 h-4" />
        </button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onOpenNetworkModal}
          title="Устройства в сети"
          className="p-2 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
        >
          <Radio className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenMobileAccessModal}
          title="Мобильный пульт (QR)"
          className="p-2 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-sky-400 transition-colors"
        >
          <QrCode className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      style={{ width: `${leftSidebarWidth}px` }}
      className="shrink-0 h-full bg-[#0E1116] border-r border-[#1F2430] flex flex-col overflow-hidden"
    >
      {/* Brand + Device Online Status */}
      <div className="p-3.5 border-b border-[#1F2430]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400/20 to-cyan-500/10 border border-sky-400/30 flex items-center justify-center text-sky-400 shadow-[0_0_15px_rgba(56,189,248,0.15)] shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <span className="text-sm font-semibold tracking-tight text-slate-100 truncate">
                JarvisHub
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#12151C] border border-[#1F2430] text-slate-400">
                  {deviceInfo?.os ?? "os"}
                </span>
                <button
                  type="button"
                  onClick={() => toggleLeftSidebarCollapsed(true)}
                  title="Свернуть левую панель"
                  className="p-1 rounded bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-slate-200 transition-colors"
                >
                  <PanelLeftClose className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div
              className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-400"
              title={
                deviceInfo
                  ? `IP: ${deviceInfo.localIp}`
                  : "Определение устройства..."
              }
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
              <Laptop className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">
                {deviceInfo ? `${deviceInfo.hostname} • Online` : "Подключение..."}
              </span>
            </div>
          </div>
        </div>

        {/* Primary Section Navigation */}
        <div className="grid grid-cols-2 gap-1.5 mt-3">
          <button
            type="button"
            onClick={() => setMainView("explorer")}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
              mainView === "explorer"
                ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Проводник
          </button>
          <button
            type="button"
            onClick={() => setMainView("projects")}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
              mainView === "projects"
                ? "bg-sky-500/15 border-sky-500/35 text-sky-300"
                : "bg-[#12151C] border-[#1F2430] text-slate-400 hover:text-slate-200"
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            Штаб ({projects.length})
          </button>
        </div>

        {/* Network Devices (LAN Mesh & JarvisDrop) */}
        <div
          data-drop-peer-id={activePeer?.id ?? undefined}
          onDragOver={(e) => {
            if (!activePeer || !peerOnline) return;
            if (e.dataTransfer.types.includes("application/x-jarvishub-path")) {
              e.preventDefault();
              setDragOverPeerId(activePeer.id);
            }
          }}
          onDragLeave={() => setDragOverPeerId(null)}
          onDrop={(e) => {
            if (!activePeer || !peerOnline) return;
            const droppedPath = e.dataTransfer.getData("application/x-jarvishub-path");
            setDragOverPeerId(null);
            if (droppedPath) {
              e.preventDefault();
              void dropToPeer(activePeer.id, [droppedPath]);
            }
          }}
          className={`mt-3 rounded-lg border p-2.5 space-y-2 transition-colors ${
            dragOverPeerId === activePeer?.id && activePeer
              ? "bg-sky-500/15 border-sky-400/70"
              : "bg-[#12151C] border-[#1F2430]"
          }`}
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 truncate">
              <Radio className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate">Устройства в сети</span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {discoveredPeers.length > 0 && (
                <span
                  title={`Найдено по LAN: ${discoveredPeers.map((d) => d.hostname).join(", ")}`}
                  className="px-1 py-0.5 rounded text-[9px] font-mono bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                >
                  LAN:{discoveredPeers.length}
                </span>
              )}
              {activePeer && (
                <button
                  type="button"
                  onClick={handleSyncPeer}
                  title="Синхронизировать кэш"
                  className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-sky-400 transition-colors"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${syncingPeer ? "animate-spin text-sky-400" : ""}`}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNetworkModal}
                title="Настроить IP и Pairing-ключ"
                className="p-1 rounded hover:bg-[#171B24] text-slate-400 hover:text-sky-300 transition-colors"
              >
                <Settings2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {activePeer ? (
            <>
              <div className="flex items-center justify-between gap-2">
                {peers.length > 1 ? (
                  <select
                    value={activePeer.id}
                    onChange={(e) =>
                      void selectPeer(Number.parseInt(e.target.value, 10))
                    }
                    className="flex-1 min-w-0 bg-[#0B0D10] border border-[#1F2430] rounded px-1.5 py-1 text-[11px] text-slate-200 focus:outline-none"
                  >
                    {peers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.device_name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        peerOnline ? "bg-emerald-400" : "bg-slate-500"
                      }`}
                    />
                    <span className="text-[11px] font-medium text-slate-200 truncate">
                      {activePeer.device_name}
                    </span>
                  </div>
                )}

                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-medium shrink-0 ${
                    peerOnline ? "text-emerald-400" : "text-slate-500"
                  }`}
                >
                  {peerOnline ? (
                    <>
                      <Wifi className="w-2.5 h-2.5" />
                      Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-2.5 h-2.5" />
                      Offline (кэш: {remoteItems.length})
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  disabled={!peerOnline}
                  onClick={() => void sendClipboard(activePeer.id)}
                  title={
                    peerOnline
                      ? `Отправить текст из буфера обмена на ${activePeer.device_name}`
                      : "Устройство Offline"
                  }
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[10px] font-medium bg-[#0B0D10] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-w-0"
                >
                  <ClipboardPaste className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate">Буфер</span>
                </button>
                <button
                  type="button"
                  disabled={!peerOnline}
                  onClick={() => void handleDropSendPicker(activePeer.id)}
                  title={
                    peerOnline
                      ? `Передать файл в ~/Downloads/JarvisDrop на ${activePeer.device_name} (или перетащите файл прямо на этот блок)`
                      : "Устройство Offline"
                  }
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[10px] font-medium bg-[#0B0D10] hover:bg-emerald-500/15 border border-[#1F2430] hover:border-emerald-500/40 text-slate-300 hover:text-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-w-0"
                >
                  <Send className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="truncate">Drop файл</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => void wakeActivePeer(activePeer.id)}
                  title="Разбудить ПК (Wake-on-LAN)"
                  className="inline-flex items-center justify-center gap-1 py-1 rounded text-[10px] font-medium bg-[#0B0D10] hover:bg-emerald-500/15 border border-[#1F2430] hover:border-emerald-500/35 text-emerald-300 transition-colors"
                >
                  <Zap className="w-3 h-3" />
                  WoL
                </button>
                <button
                  type="button"
                  disabled={!peerOnline}
                  onClick={() =>
                    void runPeerSessionAction(activePeer.id, "unlock_kids", 60)
                  }
                  title="Открыть Kids на 60 минут"
                  className="inline-flex items-center justify-center gap-1 py-1 rounded text-[10px] font-medium bg-[#0B0D10] hover:bg-sky-500/15 border border-[#1F2430] text-sky-300 disabled:opacity-40 transition-colors"
                >
                  <UserCheck className="w-3 h-3" />
                  Kids
                </button>
                <button
                  type="button"
                  disabled={!peerOnline}
                  onClick={() =>
                    void runPeerSessionAction(activePeer.id, "lock")
                  }
                  title="Заблокировать экран ПК"
                  className="inline-flex items-center justify-center gap-1 py-1 rounded text-[10px] font-medium bg-[#0B0D10] hover:bg-rose-500/15 border border-[#1F2430] text-rose-300 disabled:opacity-40 transition-colors"
                >
                  <Lock className="w-3 h-3" />
                  Блок
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenNetworkModal}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-[#0B0D10] hover:bg-sky-500/15 border border-dashed border-[#2E3648] hover:border-sky-500/40 text-slate-400 hover:text-sky-300 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Подключить второй ПК
            </button>
          )}

          <button
            type="button"
            onClick={onOpenMobileAccessModal}
            title={`Открыть QR-код и PIN (${networkSettings?.mobilePin ?? "------"}) для iPhone / iPad`}
            className="w-full flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#0B0D10] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors min-w-0"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <QrCode className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate">Мобильный пульт</span>
            </span>
            <span className="text-[9px] font-mono text-amber-300/90 shrink-0">
              PIN:{networkSettings?.mobilePin ?? "••••••"}
            </span>
          </button>
        </div>

        {/* Global Search */}
        <div className="relative mt-3">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по всем файлам и #тегам..."
            className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/60 transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              aria-label="Очистить поиск"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Section Header & Structure Actions */}
      <div className="px-3 pt-3 pb-2 flex items-center justify-between gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1">
          Структура
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setNodeModal({ mode: "create-root" })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
          >
            <Plus className="w-3 h-3" />
            Раздел
          </button>
          {parentForQuickSub && (
            <button
              type="button"
              onClick={() =>
                setNodeModal({
                  mode: "create-child",
                  node: parentForQuickSub,
                })
              }
              title={`Добавить подраздел в «${parentForQuickSub.title}»`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
            >
              <Plus className="w-3 h-3" />
              Подраздел
            </button>
          )}
        </div>
      </div>

      {/* Interactive Tree */}
      <nav className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
        {tree.map((root) => renderNode(root, 0))}
      </nav>

      {/* Footer Info */}
      <div className="px-4 py-2.5 border-t border-[#1F2430] flex items-center justify-between text-[11px] text-slate-500">
        <span>Локально: {items.length}</span>
        {deviceInfo?.localIp && (
          <span className="font-mono text-[10px] text-slate-600">
            {deviceInfo.localIp}
          </span>
        )}
      </div>

      {nodeModal && (
        <NodeFormModal
          mode={nodeModal.mode}
          parentNode={
            nodeModal.mode === "create-child" ? nodeModal.node : undefined
          }
          targetNode={nodeModal.mode === "rename" ? nodeModal.node : undefined}
          onClose={() => setNodeModal(null)}
          onSubmit={async (title, icon) => {
            if (nodeModal.mode === "create-root") {
              await addNode(null, title, icon);
            } else if (nodeModal.mode === "create-child" && nodeModal.node) {
              await addNode(nodeModal.node.id, title, icon);
            } else if (nodeModal.mode === "rename" && nodeModal.node) {
              await renameNodeById(nodeModal.node.id, title);
            }
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDeleteNodeModal
          node={deleteTarget}
          childCount={deleteTarget.children.length}
          itemCount={collectSubtreeIds(deleteTarget).reduce(
            (sum, id) => sum + (itemCountByNode.get(id) ?? 0),
            0
          )}
          onClose={() => setDeleteTarget(null)}
          onConfirm={async () => {
            await removeNodeById(deleteTarget.id);
          }}
        />
      )}

      {nodeCtxMenu && (
        <div
          style={{
            left: `${Math.min(nodeCtxMenu.x, Math.max(12, window.innerWidth - 210))}px`,
            top: `${Math.min(nodeCtxMenu.y, Math.max(12, window.innerHeight - 190))}px`,
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed z-[80] w-48 rounded-xl bg-[#12151C]/95 backdrop-blur-md border border-[#283042] shadow-2xl py-1.5 text-xs text-slate-200 select-none"
        >
          <button
            type="button"
            onClick={() => {
              const target = nodeCtxMenu.node;
              setNodeCtxMenu(null);
              setNodeModal({ mode: "rename", node: target });
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300"
          >
            <Pencil className="w-3.5 h-3.5 text-sky-400" />
            Переименовать
          </button>

          <button
            type="button"
            onClick={() => {
              const target = nodeCtxMenu.node;
              setNodeCtxMenu(null);
              setNodeModal({ mode: "create-child", node: target });
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300"
          >
            <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
            Добавить подраздел
          </button>

          {nodeCtxMenu.node.children.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const target = nodeCtxMenu.node;
                setNodeCtxMenu(null);
                toggleExpandNode(target.id);
              }}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#171B24]"
            >
              {expandedNodeIds.includes(nodeCtxMenu.node.id) ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  Свернуть
                </>
              ) : (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  Развернуть
                </>
              )}
            </button>
          )}

          <div className="my-1 border-t border-[#1F2430]" />

          <button
            type="button"
            onClick={() => {
              const target = nodeCtxMenu.node;
              setNodeCtxMenu(null);
              setDeleteTarget(target);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-300 hover:bg-rose-500/15"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            Удалить раздел
          </button>
        </div>
      )}
    </aside>
  );
}
