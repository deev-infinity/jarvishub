import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Eye,
  FileText,
  Loader2,
  PencilLine,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { assistantEditFile, readTextFileFull } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";

const NOTEPAD_TEXT_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "json",
  "jsonc",
  "py",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "rs",
  "yml",
  "yaml",
  "toml",
  "env",
  "log",
  "css",
  "scss",
  "html",
  "htm",
  "xml",
  "svg",
  "sql",
  "sh",
  "zsh",
  "bash",
  "ps1",
  "csv",
  "ini",
  "conf",
  "cfg",
  "gitignore",
  "gitattributes",
  "editorconfig",
]);

const NOTEPAD_BASENAME_ALLOWLIST = new Set([
  "readme",
  "license",
  "dockerfile",
  "makefile",
  ".env",
  ".gitignore",
  ".gitattributes",
  ".npmrc",
]);

export function isNotepadTextFile(
  name: string,
  extension?: string | null
): boolean {
  const lowerName = name.trim().toLowerCase();
  const normExt = (
    extension?.replace(/^\./, "") ||
    (lowerName.includes(".") ? lowerName.split(".").pop() ?? "" : "")
  )
    .trim()
    .toLowerCase();

  if (normExt && NOTEPAD_TEXT_EXTENSIONS.has(normExt)) return true;
  if (NOTEPAD_BASENAME_ALLOWLIST.has(lowerName)) return true;
  if (lowerName.startsWith(".env.")) return true;
  return false;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function NotepadModal({
  filePath,
  onClose,
}: {
  filePath: string;
  onClose: () => void;
}) {
  const { refreshPathInspections, pushToast } = useJarvisStore();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState(
    filePath.split(/[\\/]/).pop() || "Файл"
  );
  const [originalContent, setOriginalContent] = useState("");
  const [draft, setDraft] = useState("");
  const [totalBytes, setTotalBytes] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const isMarkdown = useMemo(
    () => /\.(?:md|markdown)$/i.test(fileName),
    [fileName]
  );
  const isDirty = draft !== originalContent;
  const lineCount = useMemo(() => draft.split(/\r?\n/).length, [draft]);

  const loadFile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await readTextFileFull(filePath);
      setFileName(res.name);
      setOriginalContent(res.content);
      setDraft(res.content);
      setTotalBytes(res.totalBytes);
      setTruncated(res.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [filePath]);

  useEffect(() => {
    void loadFile();
  }, [loadFile]);

  const handleSave = useCallback(async () => {
    if (saving || loading || truncated || !isDirty) return;
    setSaving(true);
    try {
      const res = await assistantEditFile(filePath, draft, "replace");
      setOriginalContent(draft);
      setTotalBytes(res.sizeBytes);
      void refreshPathInspections([filePath]);
      pushToast({
        type: "success",
        title: `Сохранено: ${fileName}`,
        description: `${formatSize(res.sizeBytes)} записано на диск`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Не удалось сохранить файл",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  }, [
    draft,
    fileName,
    filePath,
    isDirty,
    loading,
    pushToast,
    refreshPathInspections,
    saving,
    truncated,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      } else if (e.key === "Escape") {
        if (!isDirty) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, isDirty, onClose]);

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${draft.slice(0, start)}  ${draft.slice(end)}`;
      setDraft(next);
      window.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl h-[85vh] flex flex-col rounded-2xl bg-[#12151C] border border-[#1F2430] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3 border-b border-[#1F2430] bg-[#0B0D10]/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100 truncate">
                  Блокнот • {fileName}
                </h3>
                {isDirty && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 border border-amber-500/40 text-amber-300 shrink-0">
                    Изменён
                  </span>
                )}
              </div>
              <p
                className="text-[11px] font-mono text-slate-500 truncate"
                title={filePath}
              >
                {filePath}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isMarkdown && !loading && !error && (
              <button
                type="button"
                onClick={() => setPreviewMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  previewMode
                    ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-200"
                    : "bg-[#171B24] border-[#1F2430] text-slate-300 hover:text-slate-100"
                }`}
              >
                {previewMode ? (
                  <>
                    <PencilLine className="w-3.5 h-3.5" />
                    Редактор
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Просмотр
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadFile()}
              disabled={loading || saving}
              title="Перечитать файл с диска"
              className="p-2 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-200 disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={loading || saving || truncated || !isDirty}
              title="Сохранить изменения на диск (Cmd/Ctrl+S)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{saving ? "Сохраняю..." : "Сохранить"}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Закрыть Блокнот"
              className="p-2 rounded-lg bg-[#171B24] hover:bg-rose-500/15 border border-[#1F2430] text-slate-400 hover:text-rose-300 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Truncation warning */}
        {truncated && (
          <div className="px-5 py-2 bg-amber-500/10 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Файл превышает 512 КБ ({formatSize(totalBytes)}): открыт в режиме
              просмотра первых 512 КБ, сохранение заблокировано во избежание обрезки.
            </span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col bg-[#0B0D10]">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
              <span>Открываю файл в Блокноте...</span>
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertTriangle className="w-8 h-8 text-rose-400" />
              <p className="text-sm font-medium text-rose-200 max-w-md">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg text-xs bg-[#171B24] border border-[#1F2430] text-slate-200"
              >
                Закрыть
              </button>
            </div>
          ) : previewMode ? (
            <div className="flex-1 overflow-y-auto p-6 text-sm text-slate-200 leading-relaxed whitespace-pre-wrap font-sans max-w-none">
              {draft}
            </div>
          ) : (
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              readOnly={truncated}
              spellCheck={false}
              className="flex-1 w-full h-full resize-none bg-[#0B0D10] p-5 text-[12.5px] leading-6 font-mono text-slate-100 focus:outline-none selection:bg-sky-500/30"
              placeholder="Файл пуст..."
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2 border-t border-[#1F2430] bg-[#0E1116] flex items-center justify-between text-[11px] font-mono text-slate-500">
          <div className="flex items-center gap-3">
            <span>Строк: {lineCount}</span>
            <span>Символов: {draft.length}</span>
            <span>Размер: {formatSize(totalBytes)}</span>
          </div>
          <span>Tab — отступ • Cmd/Ctrl+S — сохранить на диск</span>
        </div>
      </div>
    </div>
  );
}
