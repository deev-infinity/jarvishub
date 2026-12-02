import { useEffect, useState } from "react";
import { AlertTriangle, Pin, Plus, Tag, X } from "lucide-react";
import type { ItemRecord, NodeRecord } from "../types";
import { NodeIcon } from "./IconResolver";

const ICON_OPTIONS = [
  "folder",
  "cpu",
  "folder-git-2",
  "wrench",
  "book-open",
  "graduation-cap",
  "film",
  "music",
  "clapperboard",
  "image",
  "headphones",
  "video",
  "briefcase",
  "terminal",
  "layers",
];

interface NodeFormModalProps {
  mode: "create-root" | "create-child" | "rename";
  parentNode?: NodeRecord | null;
  targetNode?: NodeRecord | null;
  onClose: () => void;
  onSubmit: (title: string, icon: string) => Promise<void>;
}

export function NodeFormModal({
  mode,
  parentNode,
  targetNode,
  onClose,
  onSubmit,
}: NodeFormModalProps) {
  const [title, setTitle] = useState(
    mode === "rename" && targetNode ? targetNode.title : ""
  );
  const [icon, setIcon] = useState(
    mode === "rename" && targetNode ? targetNode.icon : "folder"
  );
  const [submitting, setSubmitting] = useState(false);

  const heading =
    mode === "create-root"
      ? "Новый раздел"
      : mode === "create-child"
      ? `Новый подраздел в «${parentNode?.title ?? ""}»`
      : `Переименовать «${targetNode?.title ?? ""}»`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(title.trim(), icon);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <h3 className="text-sm font-semibold text-slate-100">{heading}</h3>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Название
            </label>
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Архитектура или Дизайн"
              className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/70"
            />
          </div>

          {mode !== "rename" && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-2">
                Иконка
              </label>
              <div className="grid grid-cols-5 gap-2">
                {ICON_OPTIONS.map((opt) => {
                  const active = icon === opt;
                  return (
                    <button
                      type="button"
                      key={opt}
                      onClick={() => setIcon(opt)}
                      className={`flex items-center justify-center h-9 rounded-lg border transition-all ${
                        active
                          ? "bg-sky-500/15 border-sky-500/60 text-sky-400"
                          : "bg-[#0B0D10] border-[#1F2430] text-slate-400 hover:text-slate-200 hover:border-[#2E3648]"
                      }`}
                    >
                      <NodeIcon icon={opt} className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] transition-colors"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!title.trim() || submitting}
              className="px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {mode === "rename" ? "Сохранить" : "Создать"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ConfirmDeleteNodeModalProps {
  node: NodeRecord;
  childCount: number;
  itemCount: number;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDeleteNodeModal({
  node,
  childCount,
  itemCount,
  onClose,
  onConfirm,
}: ConfirmDeleteNodeModalProps) {
  const [deleting, setDeleting] = useState(false);

  const handleConfirm = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100">
              Удалить раздел «{node.title}»?
            </h3>
            <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              Будет удалён виртуальный раздел
              {childCount > 0 ? ` и подразделы (${childCount})` : ""}
              {itemCount > 0 ? `, а также откреплено элементов: ${itemCount}` : ""}.
              Реальные файлы и папки на диске останутся нетронутыми.
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] transition-colors"
          >
            Отмена
          </button>
          <button
            onClick={handleConfirm}
            disabled={deleting}
            className="px-4 py-1.5 rounded-lg text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-50 transition-colors"
          >
            Удалить раздел
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditItemModalProps {
  item: ItemRecord;
  onClose: () => void;
  onSave: (tags: string[], notes: string, isPinned: boolean) => Promise<void>;
}

export function EditItemModal({ item, onClose, onSave }: EditItemModalProps) {
  const [tags, setTags] = useState<string[]>(item.tags);
  const [tagInput, setTagInput] = useState("");
  const [notes, setNotes] = useState(item.notes);
  const [isPinned, setIsPinned] = useState(item.is_pinned);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTags(item.tags);
    setNotes(item.notes);
    setIsPinned(item.is_pinned);
  }, [item]);

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#/, "");
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    setTags((prev) => prev.filter((t) => t !== tag));
  };

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(tagInput);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const finalTags = tagInput.trim()
        ? Array.from(
            new Set([...tags, tagInput.trim().replace(/^#/, "")])
          )
        : tags;
      await onSave(finalTags, notes.trim(), isPinned);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#12151C] border border-[#1F2430] shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F2430]">
          <div className="min-w-0 pr-4">
            <h3 className="text-sm font-semibold text-slate-100 truncate">
              {item.name}
            </h3>
            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {item.physical_path}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1.5">
              <Tag className="w-3.5 h-3.5 text-sky-400" />
              Теги
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                placeholder="Введите тег и нажмите Enter..."
                className="flex-1 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/70"
              />
              <button
                type="button"
                onClick={() => addTag(tagInput)}
                className="px-3 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-xs text-slate-300 flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-300 border border-sky-500/20"
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="text-sky-400/70 hover:text-sky-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Заметка
            </label>
            <textarea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Контекст, команды запуска, ссылки, важные детали..."
              className="w-full rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500/70 resize-none"
            />
          </div>

          <label className="flex items-center justify-between rounded-lg bg-[#0B0D10] border border-[#1F2430] px-3 py-2.5 cursor-pointer">
            <span className="flex items-center gap-2 text-xs text-slate-300">
              <Pin className="w-3.5 h-3.5 text-sky-400" />
              Закрепить элемент вверху списка
            </span>
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="accent-sky-400 w-4 h-4 rounded"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] transition-colors"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-40 transition-colors"
            >
              Сохранить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
