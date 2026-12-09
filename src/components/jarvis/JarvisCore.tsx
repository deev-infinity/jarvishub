import { useEffect, useRef } from "react";
import {
  Activity,
  Layers,
  Loader2,
  Mic,
  Settings2,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import type { JarvisCoreState } from "../../types";

interface JarvisCoreProps {
  state: JarvisCoreState;
  audioLevel: number;
  size?: number;
  assistantName?: string;
  wakeWordPhrase?: string;
  wakeWordEnabled?: boolean;
  activeToolName?: string | null;
  isLiveActive?: boolean;
  isCapturingScreen?: boolean;
  focusActive?: boolean;
  onClick?: () => void;
  onFocusSwitch?: () => void;
  onUniversalAction?: () => void;
  onOpenUniversalConfig?: () => void;
  universalLabel?: string;
  universalDescription?: string;
  onBriefing?: () => void;
  onToggleWakeWord?: () => void;
}

const STATE_LABELS: Record<JarvisCoreState, { label: string; color: string }> = {
  idle: { label: "Ожидание", color: "text-slate-400" },
  wake_waiting: { label: "Скажите «Привет Джарвис»...", color: "text-cyan-300" },
  listening: { label: "Слушаю", color: "text-cyan-300" },
  thinking: { label: "Думаю / Выполняю", color: "text-indigo-300" },
  speaking: { label: "Говорю", color: "text-emerald-300" },
};

export function JarvisCore({
  state,
  audioLevel,
  size = 148,
  assistantName = "J.A.R.V.I.S.",
  wakeWordPhrase = "Привет Джарвис",
  wakeWordEnabled = true,
  activeToolName = null,
  isLiveActive = false,
  isCapturingScreen = false,
  focusActive = false,
  onClick,
  onFocusSwitch,
  onUniversalAction,
  onOpenUniversalConfig,
  universalLabel = "Универс.",
  universalDescription = "Настраиваемое действие (выберите в настройках или правым кликом)",
  onBriefing,
  onToggleWakeWord,
}: JarvisCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisCoreState>(state);
  const audioRef = useRef<number>(audioLevel);

  stateRef.current = state;
  audioRef.current = audioLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let phase = 0;
    let smoothedLevel = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.34;
      const currentState = stateRef.current;
      const targetAudio =
        currentState === "listening"
          ? Math.min(1, Math.max(0.1, audioRef.current))
          : currentState === "speaking"
          ? 0.4 + 0.3 * Math.abs(Math.sin(phase * 4.5)) * Math.cos(phase * 2.1)
          : currentState === "thinking"
          ? 0.28 + 0.16 * Math.sin(phase * 6.5)
          : 0.05;

      smoothedLevel += (targetAudio - smoothedLevel) * 0.22;

      const speed =
        currentState === "thinking"
          ? 0.062
          : currentState === "speaking"
          ? 0.04
          : currentState === "listening"
          ? 0.03
          : 0.012;
      phase += speed;

      const breathe = Math.sin(phase * 1.4) * (baseR * 0.045);
      const dynamicR = baseR + breathe + smoothedLevel * (baseR * 0.24);

      // Ambient holographic radial glow
      const glow = ctx.createRadialGradient(
        cx,
        cy,
        dynamicR * 0.1,
        cx,
        cy,
        dynamicR * 1.48
      );
      if (currentState === "thinking") {
        glow.addColorStop(0, "rgba(129, 140, 248, 0.38)");
        glow.addColorStop(0.55, "rgba(56, 189, 248, 0.12)");
      } else if (currentState === "speaking") {
        glow.addColorStop(0, "rgba(52, 211, 153, 0.40)");
        glow.addColorStop(0.55, "rgba(34, 211, 238, 0.12)");
      } else if (currentState === "listening") {
        glow.addColorStop(0, "rgba(34, 211, 238, 0.42)");
        glow.addColorStop(0.55, "rgba(14, 165, 233, 0.12)");
      } else {
        glow.addColorStop(0, "rgba(56, 189, 248, 0.20)");
        glow.addColorStop(0.55, "rgba(6, 182, 212, 0.07)");
      }
      glow.addColorStop(1, "rgba(11, 13, 16, 0)");

      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, dynamicR * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // Expanding pulse ring when wake_waiting / listening / speaking
      if (
        currentState === "wake_waiting" ||
        currentState === "listening" ||
        currentState === "speaking"
      ) {
        const pulseRate = currentState === "wake_waiting" ? 0.35 : 0.6;
        const pulseProg = (phase * pulseRate) % 1;
        const pulseR = dynamicR * (0.95 + pulseProg * 0.45);
        ctx.strokeStyle =
          currentState === "speaking"
            ? `rgba(52, 211, 153, ${(1 - pulseProg) * 0.5})`
            : currentState === "wake_waiting"
            ? `rgba(56, 189, 248, ${(1 - pulseProg) * 0.36})`
            : `rgba(34, 211, 238, ${(1 - pulseProg) * 0.5})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Outer segmented arc ring
      const outerR = dynamicR * 1.08;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle =
        currentState === "speaking"
          ? "rgba(52, 211, 153, 0.78)"
          : currentState === "thinking"
          ? "rgba(165, 180, 252, 0.78)"
          : currentState === "listening"
          ? "rgba(34, 211, 238, 0.84)"
          : currentState === "wake_waiting"
          ? "rgba(34, 211, 238, 0.72)"
          : "rgba(56, 189, 248, 0.64)";
      for (let i = 0; i < 4; i++) {
        const start = phase + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, start, start + Math.PI * 0.34);
        ctx.stroke();
      }

      // Audio-reactive radial spectrum bars
      const bars = 48;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 + phase * 0.5;
        const harmonic =
          Math.sin(i * 0.6 + phase * 5) * 0.5 +
          Math.cos(i * 1.3 - phase * 3.2) * 0.5;
        const barLen =
          currentState === "idle"
            ? 2.4 + Math.max(0, harmonic) * 2
            : 3 + smoothedLevel * (baseR * 0.38) * (0.45 + 0.55 * Math.abs(harmonic));

        const r1 = dynamicR * 0.88;
        const r2 = r1 + barLen;
        ctx.strokeStyle =
          currentState === "thinking"
            ? "rgba(129, 140, 248, 0.8)"
            : currentState === "speaking"
            ? "rgba(52, 211, 153, 0.84)"
            : currentState === "listening"
            ? "rgba(34, 211, 238, 0.88)"
            : "rgba(56, 189, 248, 0.72)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        ctx.stroke();
      }

      // Counter-rotating dashed inner ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 1.35);
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle =
        currentState === "thinking"
          ? "rgba(165, 180, 252, 0.7)"
          : "rgba(34, 211, 238, 0.65)";
      ctx.beginPath();
      ctx.arc(0, 0, dynamicR * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Thinking orbital nodes
      if (currentState === "thinking") {
        for (let k = 0; k < 3; k++) {
          const orbAngle = phase * 2.6 + (k * Math.PI * 2) / 3;
          const ox = cx + Math.cos(orbAngle) * (dynamicR * 0.85);
          const oy = cy + Math.sin(orbAngle) * (dynamicR * 0.85);
          ctx.fillStyle = "#A5B4FC";
          ctx.beginPath();
          ctx.arc(ox, oy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Inner neural nucleus
      const coreR = dynamicR * 0.34;
      const coreGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR);
      coreGrad.addColorStop(0, "rgba(224, 242, 254, 0.96)");
      coreGrad.addColorStop(
        0.45,
        currentState === "speaking"
          ? "rgba(52, 211, 153, 0.8)"
          : currentState === "thinking"
          ? "rgba(129, 140, 248, 0.82)"
          : "rgba(56, 189, 248, 0.78)"
      );
      coreGrad.addColorStop(1, "rgba(2, 132, 199, 0.12)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [size]);

  const meta = STATE_LABELS[state];
  const hasFlanks = Boolean(onFocusSwitch || onBriefing || onUniversalAction);

  return (
    <div className="flex flex-col items-center justify-center select-none w-full">
      <div className="flex items-center justify-center gap-2 w-full">
        {/* Left Orbital Triggers */}
        {hasFlanks && (
          <div className="flex flex-col gap-1.5 w-[86px] shrink-0 items-end">
            {onFocusSwitch && (
              <button
                type="button"
                onClick={onFocusSwitch}
                title={
                  focusActive
                    ? "Выйти из режима «Фокус» и вернуть полный интерфейс JarvisHub"
                    : "Включить режим «Фокус»: компактный HUD поверх всех окон"
                }
                className={`w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium border transition-all ${
                  focusActive
                    ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.28)]"
                    : "bg-[#12151C] hover:bg-sky-500/15 border-[#1F2430] hover:border-sky-500/45 text-slate-300 hover:text-sky-300"
                }`}
              >
                <Layers className="w-3 h-3 text-sky-400 shrink-0" />
                <span className="truncate">{focusActive ? "Фокус ●" : "Фокус"}</span>
              </button>
            )}
            {onBriefing && (
              <button
                type="button"
                onClick={onBriefing}
                title="Быстрый системный брифинг (устройства, пиры, Штаб)"
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium bg-[#12151C] hover:bg-cyan-500/15 border border-[#1F2430] hover:border-cyan-500/45 text-slate-300 hover:text-cyan-300 transition-all"
              >
                <Activity className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="truncate">Брифинг</span>
              </button>
            )}
          </div>
        )}

        {/* Central Interactive Neural Core */}
        <button
          type="button"
          onClick={onClick}
          title={
            isLiveActive
              ? "Нажмите, чтобы завершить голосовой режим Gemini Live"
              : "Нажмите, чтобы переключить в голосовой режим Gemini Live"
          }
          style={{ width: size, height: size }}
          className="relative flex items-center justify-center rounded-full focus:outline-none group cursor-pointer shrink-0"
        >
          <svg
            viewBox="0 0 200 200"
            className="absolute inset-0 w-full h-full pointer-events-none opacity-45 group-hover:opacity-75 transition-opacity"
          >
            <circle
              cx="100"
              cy="100"
              r="94"
              fill="none"
              stroke="#1F2430"
              strokeWidth="1"
            />
            <circle
              cx="100"
              cy="100"
              r="86"
              fill="none"
              stroke="#0EA5E9"
              strokeWidth="0.6"
              strokeDasharray="2 6"
            />
            <line x1="100" y1="2" x2="100" y2="12" stroke="#38BDF8" strokeWidth="1.2" />
            <line x1="100" y1="188" x2="100" y2="198" stroke="#38BDF8" strokeWidth="1.2" />
            <line x1="2" y1="100" x2="12" y2="100" stroke="#38BDF8" strokeWidth="1.2" />
            <line x1="188" y1="100" x2="198" y2="100" stroke="#38BDF8" strokeWidth="1.2" />
          </svg>

          <canvas
            ref={canvasRef}
            style={{ width: size, height: size }}
            className="block"
          />
        </button>

        {/* Right Orbital Triggers */}
        {hasFlanks && (
          <div className="flex flex-col gap-1.5 w-[86px] shrink-0 items-start">
            <button
              type="button"
              onClick={onClick}
              title={
                isLiveActive
                  ? "Выключить голосовой режим"
                  : "Включить живой голос Gemini Live"
              }
              className={`w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium border transition-all ${
                isLiveActive
                  ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.28)]"
                  : "bg-[#12151C] hover:bg-cyan-500/15 border-[#1F2430] hover:border-cyan-500/45 text-slate-300 hover:text-cyan-300"
              }`}
            >
              {isLiveActive ? (
                <Square className="w-3 h-3 text-cyan-300 shrink-0" />
              ) : (
                <Mic className="w-3 h-3 text-cyan-400 shrink-0" />
              )}
              <span className="truncate">{isLiveActive ? "Стоп" : "Голос"}</span>
            </button>
            {onUniversalAction && (
              <div className="w-full flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={onUniversalAction}
                  onContextMenu={(e) => {
                    if (onOpenUniversalConfig) {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenUniversalConfig();
                    }
                  }}
                  disabled={isCapturingScreen}
                  title={universalDescription}
                  className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 py-1 rounded-lg text-[10px] font-medium bg-[#12151C] hover:bg-sky-500/15 border border-[#1F2430] hover:border-sky-500/45 text-slate-300 hover:text-sky-300 disabled:opacity-45 transition-all"
                >
                  {isCapturingScreen ? (
                    <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-sky-400 shrink-0" />
                  )}
                  <span className="truncate">{universalLabel}</span>
                </button>
                {onOpenUniversalConfig && (
                  <button
                    type="button"
                    onClick={onOpenUniversalConfig}
                    title="Настроить действие универсальной кнопки"
                    className="p-1 rounded-lg bg-[#12151C] hover:bg-[#171B24] border border-[#1F2430] text-slate-400 hover:text-sky-300 shrink-0"
                  >
                    <Settings2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-1.5 flex flex-col items-center gap-1">
        {onToggleWakeWord && !isLiveActive && (state === "wake_waiting" || state === "idle") ? (
          <button
            type="button"
            onClick={onToggleWakeWord}
            title={
              wakeWordEnabled
                ? "Нажмите или ⌘⇧J / Ctrl+Shift+J, чтобы полностью выключить микрофон"
                : "Нажмите или ⌘⇧J / Ctrl+Shift+J, чтобы включить фоновое ожидание"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
              wakeWordEnabled && state === "wake_waiting"
                ? "bg-cyan-500/10 border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/20"
                : "bg-[#12151C] border-[#1F2430] text-slate-300 hover:border-sky-500/40 hover:text-sky-200"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                wakeWordEnabled && state === "wake_waiting"
                  ? "bg-cyan-400 animate-pulse"
                  : wakeWordEnabled
                  ? "bg-sky-400"
                  : "bg-slate-500"
              }`}
            />
            <span>
              {wakeWordEnabled
                ? "Слушать: ВКЛ (Cmd+Shift+J)"
                : "Микрофон выкл — включить"}
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                state === "idle"
                  ? wakeWordEnabled
                    ? "bg-sky-400"
                    : "bg-slate-500"
                  : state === "wake_waiting"
                  ? "bg-cyan-400 animate-pulse"
                  : state === "listening"
                  ? "bg-cyan-300 animate-ping"
                  : state === "thinking"
                  ? "bg-indigo-400 animate-pulse"
                  : "bg-emerald-400 animate-pulse"
              }`}
            />
            <span className={`text-[11px] font-medium tracking-wide ${meta.color}`}>
              {state === "wake_waiting"
                ? `Скажите «${wakeWordPhrase}»...`
                : state === "idle" && !wakeWordEnabled
                ? "Микрофон выкл"
                : `${assistantName} • ${meta.label}`}
            </span>
          </div>
        )}

        {activeToolName && (
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-400/40 text-[10px] font-mono text-indigo-200 max-w-[260px] truncate">
            <Wrench className="w-2.5 h-2.5 text-indigo-300 shrink-0 animate-spin" />
            <span className="truncate">Выполняю: {activeToolName}</span>
          </div>
        )}
      </div>
    </div>
  );
}
