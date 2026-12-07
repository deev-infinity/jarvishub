import { useCallback, useEffect, useRef, useState } from "react";
import {
  matchWakeWordTranscript,
  normalizeWakeText,
} from "../services/wakeWord";

export type WakeWordStatus =
  | "disabled"
  | "listening"
  | "paused_for_live"
  | "unsupported"
  | "error";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const TAIL_SETTLE_DELAY_MS = 380;
const TAIL_MAX_WAIT_MS = 1000;
const TRIGGER_COOLDOWN_MS = 2200;
const MAX_CONSECUTIVE_ERROR_RESTARTS = 5;

export function useWakeWord(options: {
  enabled: boolean;
  paused: boolean;
  phrase: string;
  assistantName: string;
  onDetected: (commandTail: string, matchedPhrase: string) => void;
}) {
  const ctor = getSpeechRecognitionCtor();
  const isSupported = Boolean(ctor);

  const [status, setStatus] = useState<WakeWordStatus>(() => {
    if (!isSupported) return "unsupported";
    if (!options.enabled) return "disabled";
    if (options.paused) return "paused_for_live";
    return "listening";
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastHeard, setLastHeard] = useState("");

  const enabledRef = useRef(options.enabled);
  enabledRef.current = options.enabled;
  const pausedRef = useRef(options.paused);
  pausedRef.current = options.paused;
  const phraseRef = useRef(options.phrase);
  phraseRef.current = options.phrase;
  const assistantNameRef = useRef(options.assistantName);
  assistantNameRef.current = options.assistantName;
  const onDetectedRef = useRef(options.onDetected);
  onDetectedRef.current = options.onDetected;

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startDelayTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const tailTimerRef = useRef<number | null>(null);
  const tailMaxTimerRef = useRef<number | null>(null);
  const pendingMatchRef = useRef<{
    commandTail: string;
    matchedPhrase: string;
  } | null>(null);
  const cooldownUntilRef = useRef(0);
  const retryDelayRef = useRef(350);
  const consecutiveErrorsRef = useRef(0);
  const unmountedRef = useRef(false);
  const permissionBlockedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (startDelayTimerRef.current !== null) {
      window.clearTimeout(startDelayTimerRef.current);
      startDelayTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (tailTimerRef.current !== null) {
      window.clearTimeout(tailTimerRef.current);
      tailTimerRef.current = null;
    }
    if (tailMaxTimerRef.current !== null) {
      window.clearTimeout(tailMaxTimerRef.current);
      tailMaxTimerRef.current = null;
    }
    pendingMatchRef.current = null;
  }, []);

  const stopRecognition = useCallback(() => {
    clearTimers();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    rec.onstart = null;
    rec.onend = null;
    rec.onerror = null;
    rec.onresult = null;
    try {
      rec.abort();
    } catch {
      try {
        rec.stop();
      } catch {
        // ignore cleanup error
      }
    }
  }, [clearTimers]);

  const firePendingTrigger = useCallback(() => {
    const pending = pendingMatchRef.current;
    pendingMatchRef.current = null;
    if (tailTimerRef.current !== null) {
      window.clearTimeout(tailTimerRef.current);
      tailTimerRef.current = null;
    }
    if (tailMaxTimerRef.current !== null) {
      window.clearTimeout(tailMaxTimerRef.current);
      tailMaxTimerRef.current = null;
    }
    if (!pending) return;

    const now = Date.now();
    if (now < cooldownUntilRef.current) return;
    cooldownUntilRef.current = now + TRIGGER_COOLDOWN_MS;

    stopRecognition();
    setStatus("paused_for_live");
    onDetectedRef.current(pending.commandTail, pending.matchedPhrase);
  }, [stopRecognition]);

  const startRecognition = useCallback(() => {
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      setStatus("unsupported");
      return;
    }
    if (
      unmountedRef.current ||
      !enabledRef.current ||
      pausedRef.current ||
      permissionBlockedRef.current
    ) {
      return;
    }
    if (recognitionRef.current) {
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = "ru-RU";
    recognitionRef.current = rec;

    rec.onstart = () => {
      if (recognitionRef.current !== rec) return;
      retryDelayRef.current = 350;
      consecutiveErrorsRef.current = 0;
      setErrorMessage(null);
      setStatus("listening");
    };

    rec.onresult = (ev) => {
      if (recognitionRef.current !== rec || !enabledRef.current || pausedRef.current) {
        return;
      }
      if (Date.now() < cooldownUntilRef.current) {
        return;
      }

      // Include up to 4 recent SpeechRecognition segments so split utterances like "Привет" + "Джарвис" still match on the first attempt
      let combinedTranscript = "";
      let allFinal = true;
      const startIdx = Math.max(0, ev.results.length - 4);
      for (let i = startIdx; i < ev.results.length; i++) {
        const res = ev.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (piece) {
          combinedTranscript = combinedTranscript
            ? `${combinedTranscript} ${piece}`
            : piece;
        }
        if (!res?.isFinal) {
          allFinal = false;
        }
      }

      const clean = combinedTranscript.trim();
      const normalized = normalizeWakeText(clean);
      if (!normalized) return;
      consecutiveErrorsRef.current = 0;
      setLastHeard(clean);

      const hit = matchWakeWordTranscript(
        clean,
        phraseRef.current,
        assistantNameRef.current
      );
      if (!hit.matched) return;

      pendingMatchRef.current = {
        commandTail: hit.commandTail,
        matchedPhrase: hit.matchedPhrase,
      };

      if (allFinal) {
        firePendingTrigger();
        return;
      }

      if (tailTimerRef.current !== null) {
        window.clearTimeout(tailTimerRef.current);
      }
      tailTimerRef.current = window.setTimeout(() => {
        firePendingTrigger();
      }, TAIL_SETTLE_DELAY_MS);

      if (tailMaxTimerRef.current === null) {
        tailMaxTimerRef.current = window.setTimeout(() => {
          firePendingTrigger();
        }, TAIL_MAX_WAIT_MS);
      }
    };

    rec.onerror = (ev) => {
      if (recognitionRef.current !== rec) return;
      const errCode = ev?.error ?? "unknown";
      if (
        errCode === "not-allowed" ||
        errCode === "service-not-allowed" ||
        errCode === "audio-capture"
      ) {
        permissionBlockedRef.current = true;
        setErrorMessage(
          errCode === "audio-capture"
            ? "Микрофон не найден или занят другим приложением."
            : "Нет доступа к микрофону или SpeechRecognition для ожидания фразы."
        );
        setStatus("error");
        stopRecognition();
        return;
      }
      if (errCode !== "no-speech" && errCode !== "aborted") {
        consecutiveErrorsRef.current += 1;
        retryDelayRef.current = Math.min(4000, retryDelayRef.current * 2);
        if (consecutiveErrorsRef.current >= MAX_CONSECUTIVE_ERROR_RESTARTS) {
          permissionBlockedRef.current = true;
          setErrorMessage(
            errCode === "network"
              ? "SpeechRecognition недоступен (ошибка сети). Нажмите «Повторить»."
              : `Фоновое распознавание остановлено (${errCode}). Нажмите «Повторить».`
          );
          setStatus("error");
          stopRecognition();
        }
      }
    };

    rec.onend = () => {
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      if (
        unmountedRef.current ||
        !enabledRef.current ||
        pausedRef.current ||
        permissionBlockedRef.current
      ) {
        return;
      }
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
      }
      const delay = retryDelayRef.current;
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        startRecognition();
      }, delay);
    };

    try {
      rec.start();
    } catch {
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      consecutiveErrorsRef.current += 1;
      if (consecutiveErrorsRef.current >= MAX_CONSECUTIVE_ERROR_RESTARTS) {
        permissionBlockedRef.current = true;
        setErrorMessage("Не удалось перезапустить фоновый слушатель. Нажмите «Повторить».");
        setStatus("error");
        stopRecognition();
        return;
      }
      const delay = retryDelayRef.current;
      retryDelayRef.current = Math.min(4000, delay * 2);
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        startRecognition();
      }, delay);
    }
  }, [firePendingTrigger, stopRecognition]);

  useEffect(() => {
    if (!isSupported) {
      setStatus("unsupported");
      return;
    }
    if (!options.enabled) {
      permissionBlockedRef.current = false;
      consecutiveErrorsRef.current = 0;
      setErrorMessage(null);
      setLastHeard("");
      stopRecognition();
      setStatus("disabled");
      return;
    }
    if (options.paused) {
      stopRecognition();
      setStatus("paused_for_live");
      return;
    }

    permissionBlockedRef.current = false;
    consecutiveErrorsRef.current = 0;
    // Brief cooldown when returning from Gemini Live so OS audio input tracks finish releasing
    const delay = recognitionRef.current ? 0 : 450;
    if (startDelayTimerRef.current !== null) {
      window.clearTimeout(startDelayTimerRef.current);
    }
    startDelayTimerRef.current = window.setTimeout(() => {
      startDelayTimerRef.current = null;
      startRecognition();
    }, delay);

    return () => {
      if (startDelayTimerRef.current !== null) {
        window.clearTimeout(startDelayTimerRef.current);
        startDelayTimerRef.current = null;
      }
    };
  }, [isSupported, options.enabled, options.paused, startRecognition, stopRecognition]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopRecognition();
    };
  }, [stopRecognition]);

  const retryWakeWord = useCallback(() => {
    permissionBlockedRef.current = false;
    consecutiveErrorsRef.current = 0;
    setErrorMessage(null);
    stopRecognition();
    if (enabledRef.current && !pausedRef.current) {
      startRecognition();
    }
  }, [startRecognition, stopRecognition]);

  return {
    isSupported,
    status,
    isListening: status === "listening",
    errorMessage,
    lastHeard,
    retryWakeWord,
  };
}
