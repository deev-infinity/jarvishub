import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FileUp, FolderOpen, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ItemCard } from "./components/ItemCard";
import { EditItemModal } from "./components/Modals";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { Toolbar } from "./components/Toolbar";
import { useJarvisStore } from "./store/useJarvisStore";
import type { ItemRecord } from "./types";

export function App() {
  const {
    nodes,
    items,
    inspections,
    selectedNodeId,
    searchQuery,
    selectedTag,
    viewMode,
    isLoading,
    initialize,
    attachPaths,
    updateItemDetails,
  } = useJarvisStore();

  const [editingItem, setEditingItem] = useState<ItemRecord | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  useEffect(() => {
    void initialize();
  }, [initialize]);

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
              void attachPaths(event.payload.paths);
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
  }, [attachPaths]);

  const nodeTitleMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const node of nodes) {
      map.set(node.id, node.title);
    }
    return map;
  }, [nodes]);

  const baseItems = useMemo(() => {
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

    // Include items from selected node and any direct subsections when a root node is selected
    const childIds = nodes
      .filter((n) => n.parent_id === selectedNodeId)
      .map((n) => n.id);
    const scopeIds = new Set<number>([selectedNodeId, ...childIds]);

    return items.filter((item) => scopeIds.has(item.node_id));
  }, [items, nodes, searchQuery, selectedNodeId]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const item of baseItems) {
      for (const tag of item.tags) {
        set.add(tag);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [baseItems]);

  const filteredItems = useMemo(() => {
    if (!selectedTag) return baseItems;
    return baseItems.filter((item) => item.tags.includes(selectedTag));
  }, [baseItems, selectedTag]);

  const activeNodeTitle =
    selectedNodeId !== null ? nodeTitleMap.get(selectedNodeId) : undefined;

  return (
    <div className="flex h-screen w-screen bg-[#0B0D10] text-slate-100 overflow-hidden select-none">
      <Sidebar />

      <main className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Toolbar
          availableTags={availableTags}
          visibleCount={filteredItems.length}
        />

        <div className="flex-1 overflow-y-auto p-6">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3">
              <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
              <p className="text-xs">Инициализация базы данных JarvisHub...</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6">
              <div className="w-16 h-16 rounded-2xl bg-[#12151C] border border-[#1F2430] flex items-center justify-center text-sky-400/80 mb-4 shadow-[0_0_30px_rgba(56,189,248,0.06)]">
                <FolderOpen className="w-7 h-7" />
              </div>
              <h2 className="text-sm font-semibold text-slate-200">
                {searchQuery.trim()
                  ? "Ничего не найдено"
                  : selectedTag
                  ? `Нет элементов с тегом #${selectedTag}`
                  : "Раздел пока пуст"}
              </h2>
              <p className="mt-1.5 text-xs text-slate-500 max-w-sm leading-relaxed">
                {searchQuery.trim()
                  ? "Попробуйте изменить запрос поиска или сбросить фильтры."
                  : "Перетащите файлы и папки прямо из Finder / Проводника в это окно или нажмите «Добавить файл» / «Добавить папку»."}
              </p>
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredItems.map((item) => (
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
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredItems.map((item) => (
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
                  onEdit={setEditingItem}
                />
              ))}
            </div>
          )}
        </div>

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
      </main>

      {editingItem && (
        <EditItemModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSave={async (tags, notes, isPinned) => {
            await updateItemDetails(editingItem.id, tags, notes, isPinned);
          }}
        />
      )}

      <ToastContainer />
    </div>
  );
}

export default App;
