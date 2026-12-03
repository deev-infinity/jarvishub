import { create } from "zustand";
import {
  clearJarvisMessages,
  createNode,
  deleteItem,
  deleteNode,
  deletePeer,
  fetchAllItems,
  fetchAllNodes,
  fetchAllPeers,
  fetchJarvisMessages,
  fetchRemoteCachedItems,
  getSetting,
  initDatabase,
  insertItem,
  insertJarvisMessage,
  renameNode,
  updateItemMeta,
} from "../services/database";
import { runJarvisAgentTurn } from "../services/jarvisAgent";
import {
  connectPeerManual,
  controlPeerSession,
  deleteProject,
  getDeviceInfo,
  getHardwareStats,
  getNetworkSettings,
  inspectPath,
  listAccessProfiles,
  listDiscoveredPeers,
  listProjects,
  notifyPeersTreeChanged,
  sendClipboardToPeer,
  syncPeer,
  toggleProjectTask,
  updateNetworkSettings,
  updatePeerMac,
  upsertProject,
  wakePeer,
} from "../services/tauri";
import type {
  AccessProfile,
  DeviceInfo,
  DiscoveredPeer,
  HardwareStats,
  ItemRecord,
  ItemType,
  JarvisMessageRecord,
  JarvisToolCallLog,
  MainSectionView,
  NetworkSettings,
  NodeRecord,
  PathInspection,
  PeerRecord,
  PendingFileEditRequest,
  ProjectRecord,
  RemoteCachedItem,
  SourceViewMode,
  ToastMessage,
  TransferProgressEvent,
  UpsertProjectInput,
  ViewMode,
} from "../types";

export type JarvisPanelMode = "dock" | "collapsed" | "fullscreen";

interface JarvisState {
  deviceInfo: DeviceInfo | null;
  nodes: NodeRecord[];
  items: ItemRecord[];
  inspections: Record<string, PathInspection>;
  selectedNodeId: number | null;
  expandedNodeIds: number[];
  searchQuery: string;
  selectedTag: string | null;
  viewMode: ViewMode;
  sourceViewMode: SourceViewMode;

  peers: PeerRecord[];
  activePeerId: number | null;
  remoteItems: RemoteCachedItem[];
  discoveredPeers: DiscoveredPeer[];
  networkSettings: NetworkSettings | null;
  activeTransfer: TransferProgressEvent | null;

  jarvisMessages: JarvisMessageRecord[];
  jarvisPanelMode: JarvisPanelMode;
  jarvisThinking: boolean;
  jarvisLiveVoice: string;

  hardwareStats: HardwareStats | null;
  accessProfiles: AccessProfile[];
  pendingFileEdit: PendingFileEditRequest | null;
  pendingFileEditResolver: ((confirmed: boolean) => void) | null;
  mainView: MainSectionView;
  projects: ProjectRecord[];

  toasts: ToastMessage[];
  isLoading: boolean;
  isInitialized: boolean;

  initialize: () => Promise<void>;
  selectNode: (nodeId: number | null) => void;
  toggleExpandNode: (nodeId: number) => void;
  setSearchQuery: (query: string) => void;
  setSelectedTag: (tag: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setSourceViewMode: (mode: SourceViewMode) => void;

  addNode: (
    parentId: number | null,
    title: string,
    icon?: string
  ) => Promise<number | null>;
  renameNodeById: (id: number, title: string) => Promise<void>;
  removeNodeById: (id: number) => Promise<void>;

  attachPaths: (paths: string[], targetNodeId?: number) => Promise<void>;
  updateItemDetails: (
    id: number,
    tags: string[],
    notes: string,
    isPinned: boolean
  ) => Promise<void>;
  unlinkItemById: (id: number) => Promise<void>;
  refreshLocalItems: () => Promise<void>;
  refreshPathInspections: (paths?: string[]) => Promise<void>;

  selectPeer: (peerId: number | null) => Promise<void>;
  refreshPeersAndCache: () => Promise<void>;
  refreshDiscoveredPeers: () => Promise<void>;
  upsertDiscoveredPeer: (peer: DiscoveredPeer) => void;
  connectPeer: (
    ip: string,
    port: number | null,
    pairingSecret: string,
    macAddress?: string
  ) => Promise<PeerRecord | null>;
  syncActivePeer: (peerId?: number) => Promise<void>;
  removePeerById: (peerId: number) => Promise<void>;
  savePeerMac: (peerId: number, macAddress: string) => Promise<void>;
  wakeActivePeer: (peerId?: number) => Promise<void>;
  runPeerSessionAction: (
    peerId: number,
    action: "lock" | "sleep" | "shutdown" | "unlock_kids",
    durationMinutes?: number | null
  ) => Promise<void>;
  refreshHardwareStats: () => Promise<void>;
  refreshAccessProfiles: () => Promise<void>;
  saveNetworkSettings: (
    pairingSecret: string,
    defaultTransferDir: string
  ) => Promise<void>;
  sendClipboard: (peerId: number) => Promise<void>;
  setActiveTransfer: (evt: TransferProgressEvent | null) => void;

  setJarvisPanelMode: (mode: JarvisPanelMode) => void;
  toggleJarvisFullscreen: () => void;
  setJarvisLiveVoice: (voice: string) => void;
  appendJarvisExchange: (
    role: "user" | "assistant",
    content: string,
    toolCalls?: JarvisToolCallLog[]
  ) => Promise<void>;
  sendJarvisPrompt: (text: string) => Promise<string | null>;
  clearJarvisHistory: () => Promise<void>;
  requestFileEditConfirmation: (
    req: PendingFileEditRequest
  ) => Promise<boolean>;
  resolveFileEditConfirmation: (confirmed: boolean) => void;

  setMainView: (view: MainSectionView) => void;
  refreshProjects: () => Promise<void>;
  saveProject: (input: UpsertProjectInput) => Promise<ProjectRecord | null>;
  removeProject: (id: number) => Promise<void>;
  toggleTaskInProject: (projectId: number, taskId: string) => Promise<void>;

  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

function extractBaseName(fullPath: string): string {
  const trimmed = fullPath.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || fullPath;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "Произошла неизвестная ошибка";
}

export const useJarvisStore = create<JarvisState>((set, get) => ({
  deviceInfo: null,
  nodes: [],
  items: [],
  inspections: {},
  selectedNodeId: null,
  expandedNodeIds: [],
  searchQuery: "",
  selectedTag: null,
  viewMode: "grid",
  sourceViewMode: "local",

  peers: [],
  activePeerId: null,
  remoteItems: [],
  discoveredPeers: [],
  networkSettings: null,
  activeTransfer: null,

  jarvisMessages: [],
  jarvisPanelMode: "dock",
  jarvisThinking: false,
  jarvisLiveVoice: "Charon",

  hardwareStats: null,
  accessProfiles: [],
  pendingFileEdit: null,
  pendingFileEditResolver: null,
  mainView: "explorer",
  projects: [],

  toasts: [],
  isLoading: false,
  isInitialized: false,

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 5500);
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  initialize: async () => {
    if (get().isInitialized || get().isLoading) return;
    set({ isLoading: true });
    try {
      const [deviceInfo] = await Promise.all([
        getDeviceInfo(),
        initDatabase(),
      ]);

      const [
        nodes,
        items,
        peers,
        networkSettings,
        discoveredPeers,
        jarvisMessages,
        hardwareStats,
        accessProfiles,
        projects,
        savedLiveVoice,
      ] = await Promise.all([
        fetchAllNodes(),
        fetchAllItems(),
        fetchAllPeers(),
        getNetworkSettings(),
        listDiscoveredPeers(),
        fetchJarvisMessages(),
        getHardwareStats().catch(() => null),
        listAccessProfiles().catch(() => []),
        listProjects().catch(() => []),
        getSetting("gemini_live_voice").catch(() => null),
      ]);

      const rootIds = nodes
        .filter((n) => n.parent_id === null)
        .map((n) => n.id);

      const firstSubsection = nodes.find((n) => n.parent_id !== null);
      const initialSelected = firstSubsection?.id ?? nodes[0]?.id ?? null;

      const initialPeerId = peers[0]?.id ?? null;
      const remoteItems =
        initialPeerId !== null
          ? await fetchRemoteCachedItems(initialPeerId)
          : [];

      set({
        deviceInfo,
        nodes,
        items,
        peers,
        activePeerId: initialPeerId,
        remoteItems,
        discoveredPeers,
        networkSettings,
        jarvisMessages,
        hardwareStats,
        accessProfiles,
        projects,
        jarvisLiveVoice: savedLiveVoice?.trim() || "Charon",
        expandedNodeIds: rootIds,
        selectedNodeId: initialSelected,
        isInitialized: true,
        isLoading: false,
      });

      const uniquePaths = Array.from(new Set(items.map((i) => i.physical_path)));
      if (uniquePaths.length > 0) {
        void get().refreshPathInspections(uniquePaths);
      }

      if (initialPeerId !== null) {
        void syncPeer(initialPeerId)
          .then(() => get().refreshPeersAndCache())
          .catch(() => get().refreshPeersAndCache());
      }
    } catch (err) {
      set({ isLoading: false });
      get().pushToast({
        type: "error",
        title: "Ошибка инициализации",
        description: extractErrorMessage(err),
      });
    }
  },

  selectNode: (nodeId) => {
    set({ selectedNodeId: nodeId, selectedTag: null });
  },

  toggleExpandNode: (nodeId) => {
    set((state) => {
      const exists = state.expandedNodeIds.includes(nodeId);
      return {
        expandedNodeIds: exists
          ? state.expandedNodeIds.filter((id) => id !== nodeId)
          : [...state.expandedNodeIds, nodeId],
      };
    });
  },

  setSearchQuery: (query) => set({ searchQuery: query }),
  setSelectedTag: (tag) => set({ selectedTag: tag }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setSourceViewMode: (mode) => set({ sourceViewMode: mode }),

  addNode: async (parentId, title, icon = "folder") => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      get().pushToast({
        type: "warning",
        title: "Пустое название",
        description: "Введите название раздела.",
      });
      return null;
    }

    try {
      const newId = await createNode(parentId, cleanTitle, icon);
      const nodes = await fetchAllNodes();
      set((state) => ({
        nodes,
        selectedNodeId: newId,
        expandedNodeIds:
          parentId !== null && !state.expandedNodeIds.includes(parentId)
            ? [...state.expandedNodeIds, parentId]
            : state.expandedNodeIds,
      }));
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: parentId === null ? "Раздел создан" : "Подраздел создан",
        description: cleanTitle,
      });
      return newId;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось создать раздел",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  renameNodeById: async (id, title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    try {
      await renameNode(id, cleanTitle);
      const nodes = await fetchAllNodes();
      set({ nodes });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: "Раздел переименован",
        description: cleanTitle,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка переименования",
        description: extractErrorMessage(err),
      });
    }
  },

  removeNodeById: async (id) => {
    try {
      await deleteNode(id);
      const [nodes, items] = await Promise.all([
        fetchAllNodes(),
        fetchAllItems(),
      ]);
      set((state) => {
        const stillExists = nodes.some((n) => n.id === state.selectedNodeId);
        return {
          nodes,
          items,
          selectedNodeId: stillExists
            ? state.selectedNodeId
            : nodes[0]?.id ?? null,
        };
      });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "info",
        title: "Раздел удалён",
        description: "Привязанные файлы на диске не затронуты.",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления раздела",
        description: extractErrorMessage(err),
      });
    }
  },

  attachPaths: async (paths, targetNodeId) => {
    const nodeId = targetNodeId ?? get().selectedNodeId;
    if (nodeId === null) {
      get().pushToast({
        type: "warning",
        title: "Выберите раздел",
        description: "Сначала выберите раздел или подраздел в дереве слева.",
      });
      return;
    }

    const deviceName = get().deviceInfo?.hostname ?? "Local-Device";
    let addedCount = 0;
    let skippedCount = 0;

    for (const rawPath of paths) {
      const physicalPath = rawPath.trim();
      if (!physicalPath) continue;

      try {
        const inspection = await inspectPath(physicalPath);
        const itemType: ItemType =
          inspection.itemType === "folder" ? "folder" : "file";
        const name = extractBaseName(physicalPath);

        await insertItem({
          node_id: nodeId,
          name,
          physical_path: physicalPath,
          item_type: itemType,
          device_name: deviceName,
        });

        set((state) => ({
          inspections: {
            ...state.inspections,
            [physicalPath]: inspection,
          },
        }));
        addedCount++;
      } catch (err) {
        const msg = extractErrorMessage(err);
        if (msg.includes("уже привязан")) {
          skippedCount++;
        } else {
          get().pushToast({
            type: "error",
            title: "Ошибка привязки пути",
            description: msg,
          });
        }
      }
    }

    const items = await fetchAllItems();
    set({ items });
    if (addedCount > 0) {
      void notifyPeersTreeChanged();
    }

    if (addedCount > 0) {
      get().pushToast({
        type: "success",
        title:
          addedCount === 1
            ? "Элемент добавлен"
            : `Добавлено элементов: ${addedCount}`,
        description:
          skippedCount > 0 ? `Пропущено дубликатов: ${skippedCount}` : undefined,
      });
    } else if (skippedCount > 0) {
      get().pushToast({
        type: "warning",
        title: "Уже в разделе",
        description: "Выбранные элементы уже привязаны к текущему разделу.",
      });
    }
  },

  updateItemDetails: async (id, tags, notes, isPinned) => {
    try {
      await updateItemMeta(id, tags, notes, isPinned);
      const items = await fetchAllItems();
      set({ items });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "success",
        title: "Изменения сохранены",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось обновить элемент",
        description: extractErrorMessage(err),
      });
    }
  },

  unlinkItemById: async (id) => {
    try {
      await deleteItem(id);
      const items = await fetchAllItems();
      set({ items });
      void notifyPeersTreeChanged();
      get().pushToast({
        type: "info",
        title: "Элемент откреплён",
        description: "Файл или папка на диске сохранены.",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось открепить элемент",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshLocalItems: async () => {
    try {
      const items = await fetchAllItems();
      set({ items });
      const uniquePaths = Array.from(new Set(items.map((i) => i.physical_path)));
      if (uniquePaths.length > 0) {
        void get().refreshPathInspections(uniquePaths);
      }
    } catch {
      // ignore background refresh error
    }
  },

  refreshPathInspections: async (paths) => {
    const targetPaths =
      paths ?? Array.from(new Set(get().items.map((item) => item.physical_path)));
    if (targetPaths.length === 0) return;

    const results = await Promise.allSettled(
      targetPaths.map((p) => inspectPath(p))
    );

    const nextInspections: Record<string, PathInspection> = {
      ...get().inspections,
    };

    for (const res of results) {
      if (res.status === "fulfilled") {
        nextInspections[res.value.path] = res.value;
      }
    }

    set({ inspections: nextInspections });
  },

  selectPeer: async (peerId) => {
    set({ activePeerId: peerId });
    if (peerId === null) {
      set({ remoteItems: [] });
      return;
    }
    const remoteItems = await fetchRemoteCachedItems(peerId);
    set({ remoteItems });
  },

  refreshPeersAndCache: async () => {
    try {
      const peers = await fetchAllPeers();
      const currentActive = get().activePeerId;
      const nextActive =
        currentActive !== null && peers.some((p) => p.id === currentActive)
          ? currentActive
          : peers[0]?.id ?? null;

      const remoteItems =
        nextActive !== null ? await fetchRemoteCachedItems(nextActive) : [];

      set({
        peers,
        activePeerId: nextActive,
        remoteItems,
      });
    } catch {
      // ignore
    }
  },

  refreshDiscoveredPeers: async () => {
    try {
      const discoveredPeers = await listDiscoveredPeers();
      set({ discoveredPeers });
    } catch {
      // ignore
    }
  },

  upsertDiscoveredPeer: (peer) => {
    set((state) => {
      const filtered = state.discoveredPeers.filter(
        (p) => !(p.ip === peer.ip && p.port === peer.port)
      );
      return { discoveredPeers: [peer, ...filtered] };
    });
  },

  connectPeer: async (ip, port, pairingSecret, macAddress) => {
    try {
      const peer = await connectPeerManual(ip, port, pairingSecret, macAddress);
      const peers = await fetchAllPeers();
      const remoteItems = await fetchRemoteCachedItems(peer.id);
      set({
        peers,
        activePeerId: peer.id,
        remoteItems,
      });
      get().pushToast({
        type: "success",
        title: `Подключено: ${peer.device_name}`,
        description: `${peer.last_ip}:${peer.port} • Кэш синхронизирован`,
      });
      return peer;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось подключиться к устройству",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  syncActivePeer: async (peerId) => {
    const targetId = peerId ?? get().activePeerId;
    if (targetId === null) return;
    try {
      const updated = await syncPeer(targetId);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "success",
        title: `Синхронизировано: ${updated.device_name}`,
        description: "Кэш структуры удалённого ПК обновлён.",
      });
    } catch (err) {
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "warning",
        title: "Устройство Offline",
        description: extractErrorMessage(err),
      });
    }
  },

  removePeerById: async (peerId) => {
    try {
      await deletePeer(peerId);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "info",
        title: "Устройство удалено из сети",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления устройства",
        description: extractErrorMessage(err),
      });
    }
  },

  savePeerMac: async (peerId, macAddress) => {
    try {
      await updatePeerMac(peerId, macAddress);
      await get().refreshPeersAndCache();
      get().pushToast({
        type: "success",
        title: "MAC-адрес обновлён",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Некорректный MAC-адрес",
        description: extractErrorMessage(err),
      });
    }
  },

  wakeActivePeer: async (peerId) => {
    const targetId = peerId ?? get().activePeerId;
    if (targetId === null) return;
    try {
      const msg = await wakePeer(targetId);
      get().pushToast({
        type: "success",
        title: "Wake-on-LAN",
        description: msg,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка Wake-on-LAN",
        description: extractErrorMessage(err),
      });
    }
  },

  runPeerSessionAction: async (peerId, action, durationMinutes = null) => {
    try {
      const res = await controlPeerSession(peerId, action, durationMinutes, "Kids");
      get().pushToast({
        type: "success",
        title: "Команда сессии выполнена",
        description: res.message,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка управления сессией",
        description: extractErrorMessage(err),
      });
    }
  },

  refreshHardwareStats: async () => {
    try {
      const hardwareStats = await getHardwareStats();
      set({ hardwareStats });
    } catch {
      // ignore outside Tauri
    }
  },

  refreshAccessProfiles: async () => {
    try {
      const accessProfiles = await listAccessProfiles();
      set({ accessProfiles });
    } catch {
      // ignore
    }
  },

  saveNetworkSettings: async (pairingSecret, defaultTransferDir) => {
    try {
      const updated = await updateNetworkSettings(
        pairingSecret,
        defaultTransferDir
      );
      set({ networkSettings: updated });
      get().pushToast({
        type: "success",
        title: "Настройки сети сохранены",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка сохранения настроек",
        description: extractErrorMessage(err),
      });
    }
  },

  sendClipboard: async (peerId) => {
    try {
      const chars = await sendClipboardToPeer(peerId);
      const target = get().peers.find((p) => p.id === peerId);
      get().pushToast({
        type: "success",
        title: "Буфер обмена отправлен",
        description: `${target?.device_name ?? "Второй ПК"} (${chars} симв.)`,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось отправить буфер обмена",
        description: extractErrorMessage(err),
      });
    }
  },

  setActiveTransfer: (evt) => set({ activeTransfer: evt }),

  setJarvisPanelMode: (mode) => set({ jarvisPanelMode: mode }),

  toggleJarvisFullscreen: () =>
    set((state) => ({
      jarvisPanelMode:
        state.jarvisPanelMode === "fullscreen" ? "dock" : "fullscreen",
    })),

  sendJarvisPrompt: async (text) => {
    const clean = text.trim();
    if (!clean || get().jarvisThinking) return null;

    set({ jarvisThinking: true });
    try {
      const historyBefore = get().jarvisMessages;
      await insertJarvisMessage("user", clean);
      const afterUser = await fetchJarvisMessages();
      set({ jarvisMessages: afterUser });

      const result = await runJarvisAgentTurn(clean, historyBefore);
      await insertJarvisMessage("assistant", result.replyText, result.toolCalls);
      const afterAssistant = await fetchJarvisMessages();
      set({ jarvisMessages: afterAssistant, jarvisThinking: false });
      return result.replyText;
    } catch (err) {
      set({ jarvisThinking: false });
      get().pushToast({
        type: "error",
        title: "Ошибка Джарвиса",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  setJarvisLiveVoice: (voice) => {
    set({ jarvisLiveVoice: voice.trim() || "Charon" });
  },

  appendJarvisExchange: async (role, content, toolCalls = []) => {
    const clean = content.trim();
    if (!clean) return;
    try {
      await insertJarvisMessage(role, clean, toolCalls);
      const updated = await fetchJarvisMessages();
      set({ jarvisMessages: updated });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось сохранить реплику",
        description: extractErrorMessage(err),
      });
    }
  },

  clearJarvisHistory: async () => {
    try {
      await clearJarvisMessages();
      set({ jarvisMessages: [] });
      get().pushToast({
        type: "info",
        title: "История диалога с Джарвисом очищена",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось очистить историю",
        description: extractErrorMessage(err),
      });
    }
  },

  requestFileEditConfirmation: (req) => {
    const prev = get().pendingFileEditResolver;
    if (prev) prev(false);

    return new Promise<boolean>((resolve) => {
      set({
        pendingFileEdit: req,
        pendingFileEditResolver: resolve,
      });
    });
  },

  resolveFileEditConfirmation: (confirmed) => {
    const resolver = get().pendingFileEditResolver;
    set({
      pendingFileEdit: null,
      pendingFileEditResolver: null,
    });
    if (resolver) {
      resolver(confirmed);
    }
  },

  setMainView: (view) => set({ mainView: view }),

  refreshProjects: async () => {
    try {
      const projects = await listProjects();
      set({ projects });
    } catch {
      // ignore
    }
  },

  saveProject: async (input) => {
    try {
      const saved = await upsertProject(input);
      await get().refreshProjects();
      get().pushToast({
        type: "success",
        title: input.id ? "Проект обновлён" : "Проект создан",
        description: saved.title,
      });
      return saved;
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось сохранить проект",
        description: extractErrorMessage(err),
      });
      return null;
    }
  },

  removeProject: async (id) => {
    try {
      await deleteProject(id);
      await get().refreshProjects();
      get().pushToast({
        type: "info",
        title: "Проект удалён из CRM",
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка удаления проекта",
        description: extractErrorMessage(err),
      });
    }
  },

  toggleTaskInProject: async (projectId, taskId) => {
    try {
      await toggleProjectTask(projectId, taskId);
      await get().refreshProjects();
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Ошибка обновления задачи",
        description: extractErrorMessage(err),
      });
    }
  },
}));
