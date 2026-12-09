import { useEffect, useState } from "react";
import {
  AlertCircle,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Pencil,
  Pin,
  Send,
  Smartphone,
  Sparkles,
  Terminal,
  Unlink,
} from "lucide-react";
import { openInEditor, openInSystem, openInTerminal } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { EditorType, ItemRecord, PathInspection, ViewMode } from "../types";
import { ItemTypeIcon } from "./IconResolver";
import { isNotepadTextFile } from "./NotepadModal";

interface ItemCardProps {
  item: ItemRecord;
  inspection?: PathInspection;
  viewMode: ViewMode;
  sectionLabel?: string;
  onEdit: (item: ItemRecord) => void;
  onTransfer?: (item: ItemRecord) => void;
}

function formatBytes(bytes: number | null | undefined): string | null {
  if (bytes === null || bytes === undefined) return null;
  if (bytes < 1024) return `${bytes} Б`;
  const units = ["КБ", "МБ", "ГБ", "ТБ"];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIdx]}`;
}

export function ItemCard({
  item,
  inspection,
  viewMode,
  sectionLabel,
  onEdit,
  onTransfer,
}: ItemCardProps) {
  const {
    peers,
    activePeerId,
    selectedItemId,
    selectItem,
    openNotepad,
    pushFilesToMobile,
    pushToast,
    setSelectedTag,
    unlinkItemById,
  } = useJarvisStore();
  const isSelected = selectedItemId === item.id;
  const isMissing = inspection?.status === "missing";
  const canOpenNotepad =
    item.item_type === "file" &&
    !isMissing &&
    isNotepadTextFile(item.name, inspection?.extension);

  const activePeer =
    peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;
  const peerOnline = activePeer?.status === "online";
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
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
  }, [ctxMenu]);

  const contextMenuOverlay = ctxMenu && (
    <div
      style={{
        left: `${Math.min(ctxMenu.x, Math.max(12, window.innerWidth - 224))}px`,
        top: `${Math.min(ctxMenu.y, Math.max(12, window.innerHeight - 330))}px`,
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="fixed z-[80] w-52 rounded-xl bg-[#12151C]/95 backdrop-blur-md border border-[#283042] shadow-2xl py-1.5 text-xs text-slate-200 select-none"
    >
      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          void runAction(() => openInSystem(item.physical_path), "Ошибка открытия в системе");
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300"
      >
        <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
        Открыть в системе
      </button>

      {item.item_type === "file" && !isMissing && (
        <button
          type="button"
          onClick={() => {
            setCtxMenu(null);
            openNotepad(item.physical_path);
          }}
          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-emerald-500/15 hover:text-emerald-300"
        >
          <FileText className="w-3.5 h-3.5 text-emerald-400" />
          Открыть в Блокноте
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          handleEditor("code");
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300"
      >
        <Code2 className="w-3.5 h-3.5 text-sky-400" />
        Открыть в VS Code
      </button>

      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          handleEditor("cursor");
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-cyan-500/15 hover:text-cyan-300"
      >
        <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
        Открыть в Cursor
      </button>

      {item.item_type === "file" && !isMissing && (
        <button
          type="button"
          onClick={() => {
            setCtxMenu(null);
            void pushFilesToMobile([item.physical_path]);
          }}
          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300"
        >
          <Smartphone className="w-3.5 h-3.5 text-sky-400" />
          Отправить на телефон
        </button>
      )}

      {activePeer && onTransfer && !isMissing && (
        <button
          type="button"
          disabled={!peerOnline}
          onClick={() => {
            setCtxMenu(null);
            onTransfer(item);
          }}
          className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-sky-500/15 hover:text-sky-300 disabled:opacity-40"
        >
          <Send className="w-3.5 h-3.5 text-sky-400" />
          Перенести на {activePeer.device_name}
        </button>
      )}

      <div className="my-1 border-t border-[#1F2430]" />

      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          onEdit(item);
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#171B24] hover:text-sky-300"
      >
        <Pencil className="w-3.5 h-3.5 text-slate-400" />
        Переименовать / Теги
      </button>

      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          void handleCopyPath();
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#171B24]"
      >
        <Copy className="w-3.5 h-3.5 text-slate-400" />
        Копировать путь
      </button>

      <div className="my-1 border-t border-[#1F2430]" />

      <button
        type="button"
        onClick={() => {
          setCtxMenu(null);
          void unlinkItemById(item.id);
        }}
        className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-300 hover:bg-rose-500/15"
      >
        <Unlink className="w-3.5 h-3.5 text-rose-400" />
        Удалить из раздела
      </button>
    </div>
  );

  const formattedSize = formatBytes(inspection?.sizeBytes);

  const runAction = async (fn: () => Promise<void>, errorTitle: string) => {
    try {
      await fn();
    } catch (err) {
      pushToast({
        type: "error",
        title: errorTitle,
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(item.physical_path);
      pushToast({
        type: "success",
        title: "Путь скопирован",
        description: item.physical_path,
      });
    } catch {
      pushToast({
        type: "error",
        title: "Не удалось скопировать путь",
      });
    }
  };

  const handleEditor = (editor: EditorType) => {
    void runAction(
      () => openInEditor(item.physical_path, editor),
      `Не удалось открыть в ${editor === "code" ? "VS Code" : "Cursor"}`
    );
  };

  const actionButtons = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() =>
              void runAction(
                () => openInSystem(item.physical_path),
                "Ошибка открытия в системе"
              )
            }
            title="Открыть в системе"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#171B24] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span className={viewMode === "list" ? "hidden xl:inline" : ""}>
              Открыть
            </span>
          </button>

          {item.item_type === "file" && !isMissing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openNotepad(item.physical_path);
              }}
              title="Открыть и редактировать во встроенном Блокноте JarvisHub"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#171B24] hover:bg-emerald-500/15 border border-[#1F2430] hover:border-emerald-500/40 text-slate-300 hover:text-emerald-300 transition-colors"
            >
              <FileText className="w-3 h-3 text-emerald-400" />
              <span>Блокнот</span>
            </button>
          )}

          {item.item_type === "file" && !isMissing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void pushFilesToMobile([item.physical_path]);
              }}
              title="Отправить файл в мобильный PWA на iPhone / iPad"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#171B24] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
            >
              <Smartphone className="w-3 h-3 text-sky-400" />
              <span className={viewMode === "list" ? "hidden xl:inline" : ""}>
                На телефон
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleEditor("code")}
            title="Открыть в VS Code"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#171B24] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors"
          >
            <Code2 className="w-3 h-3 text-sky-400" />
            <span>VS Code</span>
          </button>

          <button
            type="button"
            onClick={() => handleEditor("cursor")}
            title="Открыть в Cursor"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#171B24] hover:bg-cyan-500/15 border border-[#1F2430] hover:border-cyan-500/40 text-slate-300 hover:text-cyan-300 transition-colors"
          >
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>Cursor</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              void runAction(
                () => openInTerminal(item.physical_path),
                "Не удалось открыть терминал"
              )
            }
            title="Открыть терминал здесь"
            className="p-1.5 rounded-md bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-100 transition-colors"
          >
            <Terminal className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCopyPath}
            title="Копировать путь"
            className="p-1.5 rounded-md bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-100 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onEdit(item)}
            title="Редактировать теги и заметку"
            className="p-1.5 rounded-md bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-sky-300 transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void unlinkItemById(item.id)}
            title="Открепить из раздела (файл на диске сохранится)"
            className="p-1.5 rounded-md bg-[#171B24] hover:bg-rose-500/15 border border-[#1F2430] hover:border-rose-500/30 text-slate-400 hover:text-rose-400 transition-colors"
          >
            <Unlink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {activePeer && onTransfer && (
        <button
          type="button"
          disabled={!peerOnline || isMissing}
          onClick={() => onTransfer(item)}
          title={
            !peerOnline
              ? `${activePeer.device_name} сейчас Offline`
              : isMissing
              ? "Файл отсутствует на диске"
              : `Перенести по локальной сети на ${activePeer.device_name}`
          }
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#0B0D10] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/40 text-slate-300 hover:text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-3 h-3 text-sky-400" />
          <span>Перенести на {activePeer.device_name}</span>
        </button>
      )}
    </div>
  );

  if (viewMode === "list") {
    return (
      <div
        draggable={!isMissing}
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-jarvishub-path", item.physical_path);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onClick={() => selectItem(item.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          selectItem(item.id);
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`group flex items-center justify-between gap-4 rounded-xl bg-[#12151C] border px-4 py-3 transition-all ${
          isSelected
            ? "border-sky-400/60 ring-1 ring-sky-400/35 shadow-[0_0_20px_rgba(56,189,248,0.1)]"
            : isMissing
            ? "border-rose-500/35 bg-rose-950/10"
            : "border-[#1F2430] hover:border-[#2E3648]"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-lg bg-[#0B0D10] border border-[#1F2430] flex items-center justify-center shrink-0">
            <ItemTypeIcon
              itemType={item.item_type}
              extension={inspection?.extension}
              name={item.name}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={(e) => {
                  if (canOpenNotepad) {
                    e.stopPropagation();
                    openNotepad(item.physical_path);
                  }
                }}
                className={`text-sm font-medium text-slate-100 truncate text-left ${
                  canOpenNotepad ? "hover:text-emerald-300 cursor-pointer" : ""
                }`}
                title={
                  canOpenNotepad
                    ? "Нажмите, чтобы открыть во встроенном Блокноте"
                    : item.name
                }
              >
                {item.name}
              </button>
              {item.is_pinned && (
                <Pin className="w-3 h-3 text-sky-400 shrink-0" />
              )}
              {sectionLabel && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#171B24] border border-[#1F2430] text-slate-400">
                  {sectionLabel}
                </span>
              )}
              {isMissing && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
                  <AlertCircle className="w-3 h-3" />
                  Не найден на диске
                </span>
              )}
              {!isMissing && formattedSize && (
                <span className="text-[11px] font-mono text-slate-500">
                  {formattedSize}
                </span>
              )}
            </div>

            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {item.physical_path}
            </p>

            {(item.tags.length > 0 || item.notes) && (
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                {item.tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(tag)}
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-500/10 text-sky-300 border border-sky-500/20 hover:bg-sky-500/20 transition-colors"
                  >
                    #{tag}
                  </button>
                ))}
                {item.notes && (
                  <span className="text-[11px] text-slate-400 truncate max-w-md">
                    {item.notes}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0">{actionButtons}</div>
        {contextMenuOverlay}
      </div>
    );
  }

  return (
    <div
      draggable={!isMissing}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-jarvishub-path", item.physical_path);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => selectItem(item.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        selectItem(item.id);
        setCtxMenu({ x: e.clientX, y: e.clientY });
      }}
      className={`group flex flex-col justify-between rounded-xl bg-[#12151C] border p-4 transition-all ${
        isSelected
          ? "border-sky-400/60 ring-1 ring-sky-400/35 shadow-[0_0_24px_rgba(56,189,248,0.12)]"
          : isMissing
          ? "border-rose-500/35 bg-rose-950/10"
          : "border-[#1F2430] hover:border-sky-500/35 hover:shadow-[0_0_24px_rgba(56,189,248,0.06)]"
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#0B0D10] border border-[#1F2430] flex items-center justify-center shrink-0">
              <ItemTypeIcon
                itemType={item.item_type}
                extension={inspection?.extension}
                name={item.name}
                className="w-5 h-5"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    if (canOpenNotepad) {
                      e.stopPropagation();
                      openNotepad(item.physical_path);
                    }
                  }}
                  className={`text-sm font-semibold text-slate-100 truncate text-left ${
                    canOpenNotepad ? "hover:text-emerald-300 cursor-pointer" : ""
                  }`}
                  title={
                    canOpenNotepad
                      ? "Нажмите, чтобы открыть во встроенном Блокноте"
                      : item.name
                  }
                >
                  {item.name}
                </button>
                {item.is_pinned && (
                  <Pin className="w-3 h-3 text-sky-400 shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                <span>
                  {item.item_type === "folder" ? "Папка" : "Файл"}
                </span>
                {formattedSize && (
                  <span className="font-mono">• {formattedSize}</span>
                )}
                {sectionLabel && (
                  <span className="truncate text-slate-400">
                    • {sectionLabel}
                  </span>
                )}
              </div>
            </div>
          </div>

          {isMissing && (
            <span
              title="Файл или папка не найдены по указанному пути"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0"
            >
              <AlertCircle className="w-3 h-3" />
              Missing
            </span>
          )}
        </div>

        <div className="mt-3 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5">
          <p
            className="text-[11px] font-mono text-slate-400 break-all line-clamp-2"
            title={item.physical_path}
          >
            {item.physical_path}
          </p>
        </div>

        {item.notes && (
          <p className="mt-2.5 text-xs text-slate-400 line-clamp-2 leading-relaxed">
            {item.notes}
          </p>
        )}

        {item.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {item.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag)}
                className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-sky-500/10 text-sky-300 border border-sky-500/20 hover:bg-sky-500/20 transition-colors"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-[#1F2430]">{actionButtons}</div>
      {contextMenuOverlay}
    </div>
  );
}
