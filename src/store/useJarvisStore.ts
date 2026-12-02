import { create } from "zustand";
import {
  createNode,
  deleteItem,
  deleteNode,
  fetchAllItems,
  fetchAllNodes,
  initDatabase,
  insertItem,
  renameNode,
  updateItemMeta,
} from "../services/database";
import { getDeviceInfo, inspectPath } from "../services/tauri";
import type {
  DeviceInfo,
  ItemRecord,
  ItemType,
  NodeRecord,
  PathInspection,
  ToastMessage,
  ViewMode,
} from "../types";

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
  toasts: ToastMessage[];
  isLoading: boolean;
  isInitialized: boolean;

  initialize: () => Promise<void>;
  selectNode: (nodeId: number | null) => void;
  toggleExpandNode: (nodeId: number) => void;
  setSearchQuery: (query: string) => void;
  setSelectedTag: (tag: string | null) => void;
  setViewMode: (mode: ViewMode) => void;

  addNode: (
    parentId: number | null,
    title: string,
    icon?: string
  ) => Promise<void>;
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
  refreshPathInspections: (paths?: string[]) => Promise<void>;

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
    }, 4500);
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

      const [nodes, items] = await Promise.all([
        fetchAllNodes(),
        fetchAllItems(),
      ]);

      const rootIds = nodes
        .filter((n) => n.parent_id === null)
        .map((n) => n.id);

      const firstSubsection = nodes.find((n) => n.parent_id !== null);
      const initialSelected = firstSubsection?.id ?? nodes[0]?.id ?? null;

      set({
        deviceInfo,
        nodes,
        items,
        expandedNodeIds: rootIds,
        selectedNodeId: initialSelected,
        isInitialized: true,
        isLoading: false,
      });

      const uniquePaths = Array.from(new Set(items.map((i) => i.physical_path)));
      if (uniquePaths.length > 0) {
        void get().refreshPathInspections(uniquePaths);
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

  addNode: async (parentId, title, icon = "folder") => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      get().pushToast({
        type: "warning",
        title: "Пустое название",
        description: "Введите название раздела.",
      });
      return;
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
      get().pushToast({
        type: "success",
        title: parentId === null ? "Раздел создан" : "Подраздел создан",
        description: cleanTitle,
      });
    } catch (err) {
      get().pushToast({
        type: "error",
        title: "Не удалось создать раздел",
        description: extractErrorMessage(err),
      });
    }
  },

  renameNodeById: async (id, title) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    try {
      await renameNode(id, cleanTitle);
      const nodes = await fetchAllNodes();
      set({ nodes });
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
}));
