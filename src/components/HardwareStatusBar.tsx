import {
  AlertTriangle,
  BatteryCharging,
  BatteryMedium,
  Cpu,
  HardDrive,
  MemoryStick,
  QrCode,
} from "lucide-react";
import { useJarvisStore } from "../store/useJarvisStore";

export function HardwareStatusBar({
  onOpenMobileQr,
}: {
  onOpenMobileQr: () => void;
}) {
  const { hardwareStats, networkSettings, deviceInfo } = useJarvisStore();

  return (
    <footer className="border-t border-[#1F2430] bg-[#0B0D10]/95 px-5 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
      <div className="flex items-center gap-4 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-mono">
          <Cpu className="w-3.5 h-3.5 text-sky-400" />
          CPU:{" "}
          <span className="text-slate-200">
            {hardwareStats ? `${hardwareStats.cpuPercent}%` : "—"}
          </span>
        </span>

        <span className="inline-flex items-center gap-1.5 font-mono">
          <MemoryStick className="w-3.5 h-3.5 text-cyan-400" />
          RAM:{" "}
          <span className="text-slate-200">
            {hardwareStats
              ? `${hardwareStats.ramUsedGb} / ${hardwareStats.ramTotalGb} ГБ`
              : "—"}
          </span>
        </span>

        <span className="inline-flex items-center gap-1.5 font-mono">
          <HardDrive className="w-3.5 h-3.5 text-slate-400" />
          Диск:{" "}
          <span className="text-slate-200">
            {hardwareStats ? `${hardwareStats.diskFreeGb} ГБ своб.` : "—"}
          </span>
        </span>

        {hardwareStats?.hasBattery && hardwareStats.batteryPercent !== null && (
          <span
            className={`inline-flex items-center gap-1.5 font-mono px-2 py-0.5 rounded-md ${
              hardwareStats.lowBatteryWarning
                ? "bg-rose-500/15 border border-rose-500/35 text-rose-300 animate-pulse"
                : "text-slate-300"
            }`}
          >
            {hardwareStats.lowBatteryWarning ? (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            ) : hardwareStats.isCharging ? (
              <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <BatteryMedium className="w-3.5 h-3.5 text-sky-400" />
            )}
            <span>
              {hardwareStats.batteryPercent}%
              {hardwareStats.lowBatteryWarning ? " (подключите питание!)" : ""}
            </span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="hidden sm:inline font-mono text-[10px] text-slate-500">
          HTTP :{networkSettings?.serverPort ?? 47821} •{" "}
          {deviceInfo?.localIp ?? "127.0.0.1"}
        </span>

        <button
          type="button"
          onClick={onOpenMobileQr}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 transition-colors"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>Мобильный пульт (QR)</span>
        </button>
      </div>
    </footer>
  );
}
