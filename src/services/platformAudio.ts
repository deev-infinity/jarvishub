export type DesktopPlatform = "macos" | "windows" | "other";

export interface VoiceAudioTimings {
  platform: DesktopPlatform;
  abortToGetUserMediaDelayMs: number;
  firstChunkLeadInSec: number;
  getUserMediaRetryAttempts: number;
  getUserMediaRetryDelayMs: number;
}

/**
 * Detects current desktop OS from store metadata or browser navigator hints.
 */
export function detectDesktopPlatform(
  nav?: { userAgent?: string; platform?: string } | null,
  storeOs?: string | null
): DesktopPlatform {
  const osHint = (storeOs ?? "").trim().toLowerCase();
  if (osHint.includes("win")) return "windows";
  if (osHint.includes("mac") || osHint.includes("darwin")) return "macos";

  const navigatorLike =
    nav ?? (typeof navigator !== "undefined" ? navigator : null);
  const combined = `${navigatorLike?.platform ?? ""} ${
    navigatorLike?.userAgent ?? ""
  }`.toLowerCase();

  if (combined.includes("win")) return "windows";
  if (combined.includes("mac") || combined.includes("darwin")) return "macos";
  return "other";
}

/**
 * Returns OS-specific audio handoff and playback lead-in timings.
 * Preserves macOS timings (80 ms abort handoff / 80 ms lead-in) untouched
 * while tuning Windows 11 (WebView2 + WASAPI) for reliable device release and capture.
 */
export function getVoiceAudioTimings(platform: DesktopPlatform): VoiceAudioTimings {
  if (platform === "windows") {
    return {
      platform: "windows",
      abortToGetUserMediaDelayMs: 190,
      firstChunkLeadInSec: 0.1,
      getUserMediaRetryAttempts: 3,
      getUserMediaRetryDelayMs: 90,
    };
  }
  if (platform === "macos") {
    return {
      platform: "macos",
      abortToGetUserMediaDelayMs: 80,
      firstChunkLeadInSec: 0.08,
      getUserMediaRetryAttempts: 1,
      getUserMediaRetryDelayMs: 80,
    };
  }
  return {
    platform: "other",
    abortToGetUserMediaDelayMs: 120,
    firstChunkLeadInSec: 0.08,
    getUserMediaRetryAttempts: 2,
    getUserMediaRetryDelayMs: 90,
  };
}

function isNonRetryableMicError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = String((err as { name?: unknown }).name ?? "");
  return (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError"
  );
}

/**
 * Acquires microphone stream with short retries on Windows WASAPI transient lock/busy errors.
 */
export async function acquireMicrophoneStreamWithRetry(
  mediaDevices: Pick<MediaDevices, "getUserMedia">,
  constraints: MediaStreamConstraints,
  timings: Pick<
    VoiceAudioTimings,
    "getUserMediaRetryAttempts" | "getUserMediaRetryDelayMs"
  >
): Promise<MediaStream> {
  const maxAttempts = Math.max(1, timings.getUserMediaRetryAttempts);
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      if (isNonRetryableMicError(err) || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, timings.getUserMediaRetryDelayMs)
      );
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error("Не удалось получить доступ к микрофону.");
}
