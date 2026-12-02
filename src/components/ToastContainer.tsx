import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useJarvisStore } from "../store/useJarvisStore";
import type { ToastMessage } from "../types";

const STYLES: Record<
  ToastMessage["type"],
  { border: string; icon: JSX.Element }
> = {
  success: {
    border: "border-l-emerald-400",
    icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />,
  },
  error: {
    border: "border-l-rose-400",
    icon: <XCircle className="w-4 h-4 text-rose-400 shrink-0" />,
  },
  warning: {
    border: "border-l-amber-400",
    icon: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
  },
  info: {
    border: "border-l-sky-400",
    icon: <Info className="w-4 h-4 text-sky-400 shrink-0" />,
  },
};

export function ToastContainer() {
  const toasts = useJarvisStore((s) => s.toasts);
  const dismissToast = useJarvisStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((toast) => {
        const style = STYLES[toast.type];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg bg-[#12151C]/95 backdrop-blur-md border border-[#1F2430] border-l-2 ${style.border} p-3 shadow-xl shadow-black/50`}
          >
            <div className="mt-0.5">{style.icon}</div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-100 leading-tight">
                {toast.title}
              </p>
              {toast.description && (
                <p className="mt-1 text-[11px] text-slate-400 break-words leading-snug">
                  {toast.description}
                </p>
              )}
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action!.onClick();
                    dismissToast(toast.id);
                  }}
                  className="mt-2 inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 transition-colors"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
            <button
              onClick={() => dismissToast(toast.id)}
              className="text-slate-500 hover:text-slate-300 transition-colors p-0.5"
              aria-label="Закрыть уведомление"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
