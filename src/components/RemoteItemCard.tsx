import { CloudOff, Copy, Download } from "lucide-react";
import { copyToClipboard } from "../services/tauri";
import { useJarvisStore } from "../store/useJarvisStore";
import type { RemoteCachedItem, ViewMode } from "../types";
import { ItemTypeIcon } from "./IconResolver";

interface RemoteItemCardProps {
  item: RemoteCachedItem;
  peerOnline: boolean;
  peerName: string;
  viewMode: ViewMode;
  onDownload: (item: RemoteCachedItem) => void;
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

export function RemoteItemCard({
  item,
  peerOnline,
  peerName,
  viewMode,
  onDownload,
}: RemoteItemCardProps) {
  const { pushToast, setSelectedTag } = useJarvisStore();
  const formattedSize = formatBytes(item.size_bytes);

  const handleCopyPath = async () => {
    try {
      await copyToClipboard(item.physical_path);
      pushToast({
        type: "success",
        title: "Удалённый путь скопирован",
        description: item.physical_path,
      });
    } catch {
      pushToast({
        type: "error",
        title: "Не удалось скопировать путь",
      });
    }
  };

  const actions = (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        disabled={!peerOnline}
        onClick={() => onDownload(item)}
        title={
          peerOnline
            ? `Скачать с ${peerName} на этот ПК`
            : `${peerName} сейчас Offline — передача недоступна`
        }
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Скачать на этот ПК</span>
      </button>

      <button
        type="button"
        onClick={handleCopyPath}
        title="Копировать путь на удалённом ПК"
        className="p-1.5 rounded-md bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-400 hover:text-slate-100 transition-colors"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  if (viewMode === "list") {
    return (
      <div className="group flex items-center justify-between gap-4 rounded-xl bg-[#12151C] border border-[#1F2430] hover:border-[#2E3648] px-4 py-3 transition-all">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-lg bg-[#0B0D10] border border-[#1F2430] flex items-center justify-center shrink-0">
            <ItemTypeIcon
              itemType={item.item_type}
              name={item.name}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-slate-100 truncate">
                {item.name}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#171B24] border border-[#1F2430] text-slate-400">
                {item.node_path}
              </span>
              {!peerOnline && (
                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-800/70 border border-slate-700 text-slate-400">
                  <CloudOff className="w-2.5 h-2.5" />
                  Кэш
                </span>
              )}
              {formattedSize && (
                <span className="text-[11px] font-mono text-slate-500">
                  {formattedSize}
                </span>
              )}
            </div>

            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {item.physical_path}
            </p>
          </div>
        </div>

        <div className="shrink-0">{actions}</div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col justify-between rounded-xl bg-[#12151C] border border-[#1F2430] hover:border-sky-500/35 p-4 transition-all">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#0B0D10] border border-[#1F2430] flex items-center justify-center shrink-0">
              <ItemTypeIcon
                itemType={item.item_type}
                name={item.name}
                className="w-5 h-5"
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                {item.name}
              </h3>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                <span className="truncate text-slate-400">{item.node_path}</span>
                {formattedSize && (
                  <span className="font-mono">• {formattedSize}</span>
                )}
              </div>
            </div>
          </div>

          {!peerOnline && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-800/70 text-slate-400 border border-slate-700 shrink-0">
              <CloudOff className="w-3 h-3" />
              Кэш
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

      <div className="mt-4 pt-3 border-t border-[#1F2430]">{actions}</div>
    </div>
  );
}
