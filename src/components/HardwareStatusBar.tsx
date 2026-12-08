import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  BatteryMedium,
  Clock,
  Cpu,
  HardDrive,
  MemoryStick,
  QrCode,
  Radio,
  RefreshCw,
  Server,
  Settings2,
  Skull,
  X,
  Zap,
} from "lucide-react";
import { useJarvisStore } from "../store/useJarvisStore";

type InspectorPopoverKind = "cpu" | "disk" | "network" | null;

function Sparkline({
  values,
  colorClass,
  width = 36,
  height = 14,
}: {
  values: number[];
  colorClass: string;
  width?: number;
  height?: number;
}) {
  const safe = values.length > 0 ? values : [0];
  const points =
    safe.length === 1
      ? `0,${height - Math.max(1, (Math.min(100, Math.max(0, safe[0])) / 100) * (height - 2))} ${width},${height - Math.max(1, (Math.min(100, Math.max(0, safe[0])) / 100) * (height - 2))}`
      : safe
          .map((val, idx) => {
            const x = (idx / (safe.length - 1)) * width;
            const pct = Math.min(100, Math.max(0, val));
            const y = height - 1 - (pct / 100) * (height - 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible shrink-0 ${colorClass}`}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function formatUptime(seconds?: number): string {
  if (!seconds || seconds <= 0) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч ${m}м`;
  return `${Math.max(1, m)}м`;
}

export function HardwareStatusBar({
  onOpenMobileQr,
}: {
  onOpenMobileQr: () => void;
}) {
  const {
    hardwareStats,
    localTelemetryHistory,
    peerTelemetry,
    peerTelemetryHistory,
    networkSettings,
    deviceInfo,
    peers,
    activePeerId,
    wakeActivePeer,
    syncActivePeer,
    killProcessByPid,
    setActiveModal,
  } = useJarvisStore();

  const [openPopover, setOpenPopover] = useState<InspectorPopoverKind>(null);
  const [killingPid, setKillingPid] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activePeer =
    peers.find((p) => p.id === activePeerId) ?? peers[0] ?? null;

  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPopover(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openPopover]);

  const togglePopover = (kind: Exclude<InspectorPopoverKind, null>) => {
    setOpenPopover((prev) => (prev === kind ? null : kind));
  };

  const remoteStatus =
    peerTelemetry?.status ??
    (activePeer?.status === "online"
      ? "online"
      : activePeer?.mac_address
      ? "sleep"
      : "offline");

  const remoteName =
    peerTelemetry?.deviceName ?? activePeer?.device_name ?? "Devinfinity RTX";
  const remoteStats = peerTelemetry?.stats ?? null;

  const disksList = hardwareStats?.disks ?? [];
  const topProcesses = hardwareStats?.topProcesses ?? [];

  return (
    <footer
      ref={containerRef}
      className="relative z-30 border-t border-[#1F2430] bg-[#0B0D10]/95 px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400"
    >
      {/* Left Board: Local Machine (Этот ПК) */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#12151C] border border-[#1F2430] text-[10px] font-medium text-slate-300">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span className="truncate max-w-[110px]">
            {deviceInfo?.hostname ?? "Этот ПК"}
          </span>
        </span>

        {/* Interactive Capsule: CPU / RAM / GPU -> Top-5 Processes Popover */}
        <button
          type="button"
          onClick={() => togglePopover("cpu")}
          title="Нажмите для инспектора топ-5 процессов"
          className={`inline-flex items-center gap-2.5 px-2.5 py-1 rounded-lg border font-mono transition-colors ${
            openPopover === "cpu"
              ? "bg-sky-500/15 border-sky-500/45 text-slate-100"
              : "bg-[#12151C]/80 hover:bg-[#171B24] border-[#1F2430] text-slate-300"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            <span>
              CPU{" "}
              <strong className="text-slate-100 font-semibold">
                {hardwareStats ? `${Math.round(hardwareStats.cpuPercent)}%` : "—"}
              </strong>
            </span>
            <Sparkline
              values={localTelemetryHistory.cpu}
              colorClass="text-sky-400"
            />
          </span>

          <span className="text-slate-700">|</span>

          <span className="inline-flex items-center gap-1.5">
            <MemoryStick className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              RAM{" "}
              <strong className="text-slate-100 font-semibold">
                {hardwareStats
                  ? `${hardwareStats.ramUsedGb}/${hardwareStats.ramTotalGb}Г`
                  : "—"}
              </strong>
            </span>
            <Sparkline
              values={localTelemetryHistory.ram}
              colorClass="text-cyan-400"
            />
          </span>

          {hardwareStats?.gpuPercent != null && (
            <>
              <span className="text-slate-700">|</span>
              <span
                className="inline-flex items-center gap-1.5"
                title={hardwareStats.gpuName ?? "GPU"}
              >
                <Activity className="w-3.5 h-3.5 text-violet-400" />
                <span>
                  GPU{" "}
                  <strong className="text-slate-100 font-semibold">
                    {Math.round(hardwareStats.gpuPercent)}%
                  </strong>
                </span>
                <Sparkline
                  values={localTelemetryHistory.gpu}
                  colorClass="text-violet-400"
                />
              </span>
            </>
          )}
        </button>

        {/* Interactive Capsule: Disk -> All Mounted Volumes & SSDs Popover */}
        <button
          type="button"
          onClick={() => togglePopover("disk")}
          title="Нажмите для сводки по всем томам и SSD"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono transition-colors ${
            openPopover === "disk"
              ? "bg-amber-500/15 border-amber-500/45 text-slate-100"
              : "bg-[#12151C]/80 hover:bg-[#171B24] border-[#1F2430] text-slate-300"
          }`}
        >
          <HardDrive className="w-3.5 h-3.5 text-amber-300" />
          <span>
            {hardwareStats
              ? `${hardwareStats.diskFreeGb}/${hardwareStats.diskTotalGb} ГБ`
              : "—"}
          </span>
          {disksList.length > 1 && (
            <span className="px-1 rounded bg-[#1B202C] text-[9px] text-slate-400">
              {disksList.length}
            </span>
          )}
        </button>

        {/* Power / Battery & System Uptime */}
        {hardwareStats?.hasBattery && hardwareStats.batteryPercent !== null && (
          <span
            className={`inline-flex items-center gap-1 font-mono px-2 py-0.5 rounded-md border ${
              hardwareStats.lowBatteryWarning
                ? "bg-rose-500/15 border-rose-500/35 text-rose-300 animate-pulse"
                : "bg-[#12151C]/60 border-[#1F2430] text-slate-300"
            }`}
          >
            {hardwareStats.lowBatteryWarning ? (
              <AlertTriangle className="w-3 h-3 text-rose-400" />
            ) : hardwareStats.isCharging ? (
              <BatteryCharging className="w-3 h-3 text-emerald-400" />
            ) : (
              <BatteryMedium className="w-3 h-3 text-sky-400" />
            )}
            <span>{Math.round(hardwareStats.batteryPercent)}%</span>
          </span>
        )}

        <span
          className="hidden xl:inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 px-1.5"
          title="Аптайм системы"
        >
          <Clock className="w-3 h-3 text-slate-500" />
          {formatUptime(hardwareStats?.uptimeSeconds)}
        </span>
      </div>

      {/* Center/Right Board 2: Remote Peer Pulse (Devinfinity / Active Peer) */}
      <div className="flex items-center gap-2 flex-wrap">
        {activePeer ? (
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#11151E] border border-[#1F2430] font-mono">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                remoteStatus === "online"
                  ? "bg-emerald-400"
                  : remoteStatus === "sleep"
                  ? "bg-amber-400"
                  : "bg-slate-600"
              }`}
            />
            <Server className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-slate-200 font-medium truncate max-w-[115px]">
              {remoteName}
            </span>

            {remoteStatus === "online" && remoteStats ? (
              <>
                <span className="text-emerald-300 text-[10px]">
                  {peerTelemetry?.latencyMs != null
                    ? `${peerTelemetry.latencyMs}мс`
                    : "Online"}
                </span>
                <span className="text-slate-700">•</span>
                <span className="inline-flex items-center gap-1 text-slate-200">
                  CPU {Math.round(remoteStats.cpuPercent)}%
                  <Sparkline
                    values={peerTelemetryHistory.cpu}
                    colorClass="text-emerald-400"
                    width={28}
                    height={12}
                  />
                </span>
                <span className="hidden md:inline-flex items-center gap-1 text-slate-300">
                  RAM {remoteStats.ramUsedGb}/{remoteStats.ramTotalGb}Г
                </span>
                {remoteStats.gpuPercent != null && (
                  <span
                    className="inline-flex items-center gap-1 text-violet-300"
                    title={remoteStats.gpuName ?? "Удалённый GPU"}
                  >
                    GPU {Math.round(remoteStats.gpuPercent)}%
                    <Sparkline
                      values={peerTelemetryHistory.gpu}
                      colorClass="text-violet-400"
                      width={26}
                      height={12}
                    />
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="text-[10px] text-amber-300/90">
                  {remoteStatus === "sleep" ? "Sleep" : "Offline"}
                </span>
                <button
                  type="button"
                  onClick={() => void wakeActivePeer(activePeer.id)}
                  title={`Разбудить ${remoteName} по Wake-on-LAN`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 text-[10px] font-semibold transition-colors"
                >
                  <Zap className="w-2.5 h-2.5" />
                  WoL
                </button>
              </>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setActiveModal("p2p_settings")}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-[10px] text-slate-400 hover:text-slate-200"
          >
            <Server className="w-3 h-3 text-slate-500" />
            <span>Подключить 2-й ПК</span>
          </button>
        )}

        {/* Interactive Capsule: Network / Peers Popover */}
        <button
          type="button"
          onClick={() => togglePopover("network")}
          title="Сеть P2P, Tailscale и Мобильный пульт"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[10px] transition-colors ${
            openPopover === "network"
              ? "bg-cyan-500/15 border-cyan-500/45 text-cyan-200"
              : "bg-[#12151C]/80 hover:bg-[#171B24] border-[#1F2430] text-slate-300"
          }`}
        >
          <Radio className="w-3 h-3 text-cyan-400" />
          <span className="hidden sm:inline">
            {deviceInfo?.localIp ?? "127.0.0.1"}:
            {networkSettings?.serverPort ?? 47821}
          </span>
          {hardwareStats?.tailscaleIp && (
            <span className="px-1 rounded bg-emerald-500/15 text-emerald-300">
              TS
            </span>
          )}
        </button>

        {/* Direct 1-click QR Trigger */}
        <button
          type="button"
          onClick={onOpenMobileQr}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 transition-colors"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span className="hidden md:inline">QR пульт</span>
        </button>
      </div>

      {/* Popover 1: CPU / RAM Top-5 Processes */}
      {openPopover === "cpu" && (
        <div className="absolute bottom-full left-3.5 mb-2 w-[360px] max-w-[92vw] rounded-xl bg-[#12151C] border border-[#283042] shadow-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Cpu className="w-3.5 h-3.5 text-sky-400" />
              <span>Топ-5 процессов по нагрузке</span>
            </div>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="text-slate-500 hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            {topProcesses.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-2">
                Данные о процессах обновляются...
              </p>
            ) : (
              topProcesses.map((proc) => (
                <div
                  key={proc.pid}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 font-medium truncate">
                      {proc.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      PID {proc.pid} • {proc.ramMb} МБ • {proc.cpuPercent}% CPU
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={killingPid === proc.pid}
                    onClick={async () => {
                      setKillingPid(proc.pid);
                      try {
                        await killProcessByPid(proc.pid);
                      } finally {
                        setKillingPid(null);
                      }
                    }}
                    title={`Завершить процесс ${proc.name} (PID ${proc.pid})`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/35 text-rose-300 text-[10px] shrink-0"
                  >
                    <Skull className="w-3 h-3" />
                    Завершить
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Popover 2: Mounted Volumes & SSDs */}
      {openPopover === "disk" && (
        <div className="absolute bottom-full left-40 mb-2 w-[340px] max-w-[92vw] rounded-xl bg-[#12151C] border border-[#283042] shadow-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <HardDrive className="w-3.5 h-3.5 text-amber-300" />
              <span>Тома и подключённые SSD ({disksList.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="text-slate-500 hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
            {disksList.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Основной том: {hardwareStats?.diskFreeGb ?? 0} ГБ свободно из{" "}
                {hardwareStats?.diskTotalGb ?? 0} ГБ
              </p>
            ) : (
              disksList.map((disk) => (
                <div
                  key={disk.mountPoint}
                  className="rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-2 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-200 truncate">
                      {disk.name}{" "}
                      <span className="text-[10px] font-mono text-slate-500">
                        ({disk.mountPoint})
                      </span>
                    </span>
                    <span className="font-mono text-amber-200 shrink-0">
                      {disk.freeGb} / {disk.totalGb} ГБ
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#171B24] overflow-hidden">
                    <div
                      className="h-full bg-amber-400/80 rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(2, disk.usedPercent))}%`,
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Popover 3: P2P Network, Tailscale & Mobile Remote */}
      {openPopover === "network" && (
        <div className="absolute bottom-full right-3.5 mb-2 w-[350px] max-w-[92vw] rounded-xl bg-[#12151C] border border-[#283042] shadow-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Radio className="w-3.5 h-3.5 text-cyan-400" />
              <span>Сеть P2P, Tailscale и пиры</span>
            </div>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="text-slate-500 hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-lg bg-[#0B0D10] border border-[#1F2430] p-2.5 space-y-1 text-[11px] font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">LAN / Порт:</span>
              <span className="text-slate-200">
                {deviceInfo?.localIp ?? "127.0.0.1"}:
                {networkSettings?.serverPort ?? 47821}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Tailscale:</span>
              <span
                className={
                  hardwareStats?.tailscaleIp
                    ? "text-emerald-300"
                    : "text-slate-500"
                }
              >
                {hardwareStats?.tailscaleIp ?? "не обнаружен (100.x)"}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            {peers.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Удалённые узлы ещё не добавлены.
              </p>
            ) : (
              peers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0D10] border border-[#1F2430] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-slate-200 font-medium">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          p.status === "online"
                            ? "bg-emerald-400"
                            : "bg-slate-500"
                        }`}
                      />
                      <span className="truncate">{p.device_name}</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {p.last_ip}:{p.port} • {p.os}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void syncActivePeer(p.id)}
                      title="Синхронизировать"
                      className="p-1 rounded bg-[#171B24] hover:bg-[#1F2430] text-sky-300"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                    {p.status !== "online" && (
                      <button
                        type="button"
                        onClick={() => void wakeActivePeer(p.id)}
                        title="Wake-on-LAN"
                        className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px]"
                      >
                        WoL
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                onOpenMobileQr();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200"
            >
              <QrCode className="w-3.5 h-3.5" />
              Мобильный пульт (QR)
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenPopover(null);
                setActiveModal("p2p_settings");
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1F2430] border border-[#1F2430] text-slate-300"
              title="Настройки P2P"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </footer>
  );
}
