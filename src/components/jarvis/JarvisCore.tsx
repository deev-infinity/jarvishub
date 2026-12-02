import { useEffect, useRef } from "react";
import type { JarvisCoreState } from "../../types";

interface JarvisCoreProps {
  state: JarvisCoreState;
  audioLevel: number;
  size?: number;
  onClick?: () => void;
}

const STATE_LABELS: Record<JarvisCoreState, { label: string; color: string }> = {
  idle: { label: "J.A.R.V.I.S. • Ожидание", color: "text-sky-400" },
  listening: { label: "Слушаю голос...", color: "text-cyan-300" },
  thinking: { label: "Обработка запроса...", color: "text-indigo-300" },
  speaking: { label: "Отвечаю...", color: "text-emerald-300" },
};

export function JarvisCore({
  state,
  audioLevel,
  size = 180,
  onClick,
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
          ? Math.min(1, Math.max(0.08, audioRef.current))
          : currentState === "speaking"
          ? 0.38 + 0.28 * Math.abs(Math.sin(phase * 4.5)) * Math.cos(phase * 2.1)
          : currentState === "thinking"
          ? 0.25 + 0.15 * Math.sin(phase * 6.0)
          : 0.05;

      smoothedLevel += (targetAudio - smoothedLevel) * 0.22;

      const speed =
        currentState === "thinking"
          ? 0.055
          : currentState === "speaking"
          ? 0.036
          : currentState === "listening"
          ? 0.028
          : 0.012;
      phase += speed;

      const breathe = Math.sin(phase * 1.4) * (baseR * 0.045);
      const dynamicR = baseR + breathe + smoothedLevel * (baseR * 0.22);

      // Ambient holographic radial glow
      const glow = ctx.createRadialGradient(
        cx,
        cy,
        dynamicR * 0.1,
        cx,
        cy,
        dynamicR * 1.45
      );
      const primaryAlpha =
        currentState === "listening"
          ? 0.36
          : currentState === "thinking"
          ? 0.34
          : currentState === "speaking"
          ? 0.38
          : 0.2;
      glow.addColorStop(0, `rgba(56, 189, 248, ${primaryAlpha})`);
      glow.addColorStop(0.55, "rgba(6, 182, 212, 0.08)");
      glow.addColorStop(1, "rgba(11, 13, 16, 0)");

      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, dynamicR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Outer segmented arc ring
      const outerR = dynamicR * 1.08;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle =
        currentState === "speaking"
          ? "rgba(52, 211, 153, 0.72)"
          : "rgba(56, 189, 248, 0.68)";
      for (let i = 0; i < 4; i++) {
        const start = phase + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, start, start + Math.PI * 0.34);
        ctx.stroke();
      }

      // Audio-reactive radial spectrum bars (active during listening / speaking)
      const bars = 48;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 + phase * 0.5;
        const harmonic =
          Math.sin(i * 0.6 + phase * 5) * 0.5 +
          Math.cos(i * 1.3 - phase * 3.2) * 0.5;
        const barLen =
          currentState === "idle"
            ? 2.5 + Math.max(0, harmonic) * 2
            : 3 + smoothedLevel * (baseR * 0.36) * (0.45 + 0.55 * Math.abs(harmonic));

        const r1 = dynamicR * 0.88;
        const r2 = r1 + barLen;
        ctx.strokeStyle =
          currentState === "thinking"
            ? "rgba(129, 140, 248, 0.75)"
            : currentState === "speaking"
            ? "rgba(34, 211, 238, 0.82)"
            : "rgba(56, 189, 248, 0.75)";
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
      ctx.strokeStyle = "rgba(34, 211, 238, 0.65)";
      ctx.beginPath();
      ctx.arc(0, 0, dynamicR * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Thinking orbital pulses
      if (currentState === "thinking") {
        for (let k = 0; k < 3; k++) {
          const orbAngle = phase * 2.4 + (k * Math.PI * 2) / 3;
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
      coreGrad.addColorStop(0, "rgba(224, 242, 254, 0.95)");
      coreGrad.addColorStop(0.45, "rgba(56, 189, 248, 0.75)");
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

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <button
        type="button"
        onClick={onClick}
        title={
          state === "listening"
            ? "Нажмите, чтобы остановить прослушивание"
            : "Нажмите, чтобы активировать голосовой ввод"
        }
        style={{ width: size, height: size }}
        className="relative flex items-center justify-center rounded-full focus:outline-none group cursor-pointer"
      >
        <svg
          viewBox="0 0 200 200"
          className="absolute inset-0 w-full h-full pointer-events-none opacity-45 group-hover:opacity-70 transition-opacity"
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

      <div className="mt-1 flex items-center gap-1.5">
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            state === "idle"
              ? "bg-sky-400"
              : state === "listening"
              ? "bg-cyan-300 animate-ping"
              : state === "thinking"
              ? "bg-indigo-400 animate-pulse"
              : "bg-emerald-400 animate-pulse"
          }`}
        />
        <span className={`text-[11px] font-medium tracking-wide ${meta.color}`}>
          {meta.label}
        </span>
      </div>
    </div>
  );
}
