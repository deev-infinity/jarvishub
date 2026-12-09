import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildCompactLiveUiSummary,
  buildHubStateSnapshot,
} from "../services/hubState";
import {
  buildSystemInstruction,
  executeTool,
  TOOL_DECLARATIONS,
} from "../services/jarvisAgent";
import { getGeminiApiKey, jarvisResolveLiveModel } from "../services/tauri";
import {
  acquireMicrophoneStreamWithRetry,
  detectDesktopPlatform,
  getVoiceAudioTimings,
} from "../services/platformAudio";
import {
  buildWakeActivationTurn,
  type WakeActivationTurn,
} from "../services/wakeWord";
import { useJarvisStore } from "../store/useJarvisStore";
import type { JarvisToolCallLog } from "../types";

export type GeminiLiveStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "reconnecting"
  | "error";

const SESSION_ROTATE_MS = 8 * 60_000 + 30_000; // 8m 30s — proactive handoff before ~10m Live API limit
const ROTATION_WAIT_FALLBACK_MS = 15_000;
const CONNECT_HANDSHAKE_TIMEOUT_MS = 12_000;
const MAX_RECONNECT_ATTEMPTS = 3;

interface BidiFunctionCall {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
  goAway?: { timeLeft?: string };
  toolCallCancellation?: { ids?: string[] };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    generationComplete?: boolean;
    inputTranscription?: { text?: string; finished?: boolean };
    outputTranscription?: { text?: string; finished?: boolean };
    modelTurn?: {
      parts?: Array<{
        text?: string;
        thought?: boolean;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  };
  toolCall?: {
    functionCalls?: BidiFunctionCall[];
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** Resamples mono Float32 audio from `sourceRate` to 16 kHz Int16 PCM little-endian. */
function downsampleFloat32To16kPcm(
  input: Float32Array,
  sourceRate: number
): Uint8Array {
  const targetRate = 16000;
  let samples: Float32Array;
  if (Math.abs(sourceRate - targetRate) < 1) {
    samples = input;
  } else {
    const ratio = sourceRate / targetRate;
    const outLength = Math.max(1, Math.floor(input.length / ratio));
    samples = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx] ?? 0;
      const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
      samples[i] = s0 + (s1 - s0) * frac;
    }
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

/** Decodes 24 kHz 16-bit little-endian PCM bytes into normalized Float32 samples. */
function decodePcm24kToFloat32(bytes: Uint8Array): Float32Array {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function buildLiveContextInstruction(): string {
  const base = buildSystemInstruction();
  const recentMessages = useJarvisStore
    .getState()
    .jarvisMessages.filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-10);

  const summaryBlock =
    recentMessages.length > 0
      ? "\n\nКраткий контекст последних реплик диалога (продолжай разговор естественно, без повторного приветствия):\n" +
        recentMessages
          .map((m) => {
            const speaker = m.role === "user" ? "Пользователь" : "Джарвис";
            const snippet = m.content.replace(/\s+/g, " ").trim().slice(0, 220);
            return `- ${speaker}: ${snippet}`;
          })
          .join("\n")
      : "";

  return (
    base +
    "\n\nСейчас активен живой голосовой режим Gemini Live. Отвечай живо, естественно и лаконично. Управляй интерфейсом, экраном строго по требованию (`capture_screen_on_demand` / `vision_capture_screen`), памятью UX (`memory_remember`, `memory_search`), навыками (`skill_propose_save`), распределёнными узлами (`distributed_node_capabilities`, `distributed_run_task`), фоновыми воркерами/пауком (`job_create`, `job_run_now`, `job_toggle`, `job_list`), браузером и вкладками Chrome/Opera (`open_url_or_search`, `browser_automate`, `browser_tabs_control`, `browser_dom_interact`), «Чёрным ящиком» (`blackbox_process_note`), разделами, Штабом и дисками." +
    summaryBlock
  );
}

export function useGeminiLive(options: {
  voiceName: string;
  idleAutoReturn?: boolean;
  idleTimeoutSec?: number;
  onIdleTimeout?: () => void;
  onCommitMessage: (
    role: "user" | "assistant",
    content: string,
    toolCalls?: JarvisToolCallLog[]
  ) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<GeminiLiveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveUserText, setLiveUserText] = useState("");
  const [liveModelText, setLiveModelText] = useState("");
  const [liveTools, setLiveTools] = useState<JarvisToolCallLog[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const setupReadyRef = useRef(false);
  const isActiveRef = useRef(false);
  const manualStopRef = useRef(false);

  const apiKeyRef = useRef("");
  const liveModelRef = useRef("");

  const rotateTimerRef = useRef<number | null>(null);
  const rotateWaitTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const idleReturnTimerRef = useRef<number | null>(null);
  const pendingRotationRef = useRef(false);
  const rotatingRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const executingToolsCountRef = useRef(0);
  const pendingActivationTurnRef = useRef<WakeActivationTurn | null>(null);
  const lastSpeechBumpRef = useRef(0);

  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const captureSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const captureProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const captureGainRef = useRef<GainNode | null>(null);

  const playCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);

  const pendingUserRef = useRef("");
  const pendingModelRef = useRef("");
  const pendingToolsRef = useRef<JarvisToolCallLog[]>([]);
  const cancelledToolIdsRef = useRef<Set<string>>(new Set());
  const lastUiSigRef = useRef("");
  const uiSyncTimerRef = useRef<number | null>(null);

  const commitRef = useRef(options.onCommitMessage);
  commitRef.current = options.onCommitMessage;
  const errorRef = useRef(options.onError);
  errorRef.current = options.onError;
  const voiceNameRef = useRef(options.voiceName);
  voiceNameRef.current = options.voiceName;
  const idleAutoReturnRef = useRef(Boolean(options.idleAutoReturn));
  idleAutoReturnRef.current = Boolean(options.idleAutoReturn);
  const idleTimeoutSecRef = useRef(options.idleTimeoutSec ?? 18);
  idleTimeoutSecRef.current = options.idleTimeoutSec ?? 18;
  const onIdleTimeoutRef = useRef(options.onIdleTimeout);
  onIdleTimeoutRef.current = options.onIdleTimeout;

  const clearIdleReturnTimer = useCallback(() => {
    if (idleReturnTimerRef.current !== null) {
      window.clearTimeout(idleReturnTimerRef.current);
      idleReturnTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
      rotateTimerRef.current = null;
    }
    if (rotateWaitTimerRef.current !== null) {
      window.clearTimeout(rotateWaitTimerRef.current);
      rotateWaitTimerRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (uiSyncTimerRef.current !== null) {
      window.clearTimeout(uiSyncTimerRef.current);
      uiSyncTimerRef.current = null;
    }
    clearIdleReturnTimer();
  }, [clearIdleReturnTimer]);

  const clearPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore stopped node errors
      }
    }
    activeSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
    if (isActiveRef.current && !rotatingRef.current) {
      setStatus("listening");
    }
  }, []);

  const flushUserTranscript = useCallback(() => {
    const text = pendingUserRef.current.trim();
    pendingUserRef.current = "";
    setLiveUserText("");
    if (text) {
      void commitRef.current("user", text);
    }
  }, []);

  const flushModelTranscript = useCallback(() => {
    const text = pendingModelRef.current.trim();
    const tools = [...pendingToolsRef.current];
    pendingModelRef.current = "";
    pendingToolsRef.current = [];
    setLiveModelText("");
    setLiveTools([]);
    if (text || tools.length > 0) {
      void commitRef.current("assistant", text || "Выполнено.", tools);
    }
  }, []);

  const isConversationBusy = useCallback(() => {
    return (
      activeSourcesRef.current.size > 0 ||
      executingToolsCountRef.current > 0 ||
      pendingUserRef.current.trim().length > 0 ||
      pendingModelRef.current.trim().length > 0
    );
  }, []);

  const closeSocketQuietly = useCallback((ws: WebSocket | null, reason: string) => {
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close(1000, reason);
      }
    } catch {
      // Ignore WebSocket close error
    }
  }, []);

  const teardownResources = useCallback(
    (finalStatus: "idle" | "error" = "idle", errText: string | null = null) => {
      isActiveRef.current = false;
      setupReadyRef.current = false;
      pendingRotationRef.current = false;
      rotatingRef.current = false;
      clearTimers();

      const ws = wsRef.current;
      wsRef.current = null;
      closeSocketQuietly(ws, "Session ended");

      if (captureProcessorRef.current) {
        captureProcessorRef.current.onaudioprocess = null;
        captureProcessorRef.current.disconnect();
        captureProcessorRef.current = null;
      }
      if (captureSourceRef.current) {
        captureSourceRef.current.disconnect();
        captureSourceRef.current = null;
      }
      if (captureGainRef.current) {
        captureGainRef.current.disconnect();
        captureGainRef.current = null;
      }
      if (captureStreamRef.current) {
        for (const track of captureStreamRef.current.getTracks()) {
          track.stop();
        }
        captureStreamRef.current = null;
      }
      if (captureCtxRef.current) {
        void captureCtxRef.current.close().catch(() => undefined);
        captureCtxRef.current = null;
      }

      clearPlaybackQueue();
      if (playCtxRef.current) {
        void playCtxRef.current.close().catch(() => undefined);
        playCtxRef.current = null;
      }

      flushUserTranscript();
      flushModelTranscript();
      cancelledToolIdsRef.current.clear();
      executingToolsCountRef.current = 0;
      pendingActivationTurnRef.current = null;
      setAudioLevel(0);
      setErrorMessage(errText);
      setStatus(finalStatus);
    },
    [
      clearPlaybackQueue,
      clearTimers,
      closeSocketQuietly,
      flushModelTranscript,
      flushUserTranscript,
    ]
  );

  const stopSession = useCallback(() => {
    manualStopRef.current = true;
    reconnectAttemptsRef.current = 0;
    teardownResources("idle", null);
  }, [teardownResources]);

  const refreshIdleReturnTimerRef = useRef<() => void>(() => undefined);
  refreshIdleReturnTimerRef.current = () => {
    clearIdleReturnTimer();
    if (
      !isActiveRef.current ||
      manualStopRef.current ||
      rotatingRef.current ||
      !setupReadyRef.current ||
      !idleAutoReturnRef.current ||
      isConversationBusy()
    ) {
      return;
    }
    const timeoutMs = Math.max(5, Math.min(120, idleTimeoutSecRef.current)) * 1000;
    idleReturnTimerRef.current = window.setTimeout(() => {
      idleReturnTimerRef.current = null;
      if (
        !isActiveRef.current ||
        manualStopRef.current ||
        rotatingRef.current ||
        !idleAutoReturnRef.current
      ) {
        return;
      }
      if (isConversationBusy()) {
        refreshIdleReturnTimerRef.current();
        return;
      }
      stopSession();
      onIdleTimeoutRef.current?.();
    }, timeoutMs);
  };

  const enqueuePcm24kAudio = useCallback((b64Data: string) => {
    const playCtx = playCtxRef.current;
    if (!playCtx || !isActiveRef.current) return;
    if (playCtx.state === "suspended") {
      void playCtx.resume().catch(() => undefined);
    }

    const bytes = base64ToBytes(b64Data);
    const samples = decodePcm24kToFloat32(bytes);
    if (samples.length === 0) return;

    const audioBuffer = playCtx.createBuffer(1, samples.length, 24000);
    audioBuffer.getChannelData(0).set(samples);

    const source = playCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(playCtx.destination);

    const now = playCtx.currentTime;
    const isFreshUtterance = nextPlayTimeRef.current <= now;
    const timings = getVoiceAudioTimings(
      detectDesktopPlatform(
        typeof navigator !== "undefined" ? navigator : null,
        useJarvisStore.getState().deviceInfo?.os
      )
    );
    const startAt = isFreshUtterance
      ? now + timings.firstChunkLeadInSec
      : nextPlayTimeRef.current;
    nextPlayTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    if (!rotatingRef.current) {
      setStatus("speaking");
    }

    let sum = 0;
    const step = Math.max(1, Math.floor(samples.length / 48));
    for (let i = 0; i < samples.length; i += step) {
      sum += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sum / Math.max(1, Math.ceil(samples.length / step)));
    setAudioLevel(Math.min(1, rms * 3.2));

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && isActiveRef.current) {
        nextPlayTimeRef.current = 0;
        if (!rotatingRef.current) {
          setStatus("listening");
        }
        checkPendingRotationRef.current();
        refreshIdleReturnTimerRef.current();
      }
    };

    clearIdleReturnTimer();
    source.start(startAt);
  }, [clearIdleReturnTimer]);

  const handleToolCalls = useCallback(
    async (targetWs: WebSocket, calls: BidiFunctionCall[]) => {
      executingToolsCountRef.current += 1;
      clearIdleReturnTimer();
      try {
        const responses: Array<{
          id?: string;
          name: string;
          response: Record<string, unknown>;
        }> = [];

        for (const fc of calls) {
          if (!fc.name) continue;
          if (fc.id && cancelledToolIdsRef.current.has(fc.id)) {
            cancelledToolIdsRef.current.delete(fc.id);
            continue;
          }
          try {
            const { output, log, capturedImage } = await executeTool(
              fc.name,
              fc.args ?? {}
            );
            if (fc.id && cancelledToolIdsRef.current.has(fc.id)) {
              cancelledToolIdsRef.current.delete(fc.id);
              continue;
            }
            if (capturedImage && targetWs.readyState === WebSocket.OPEN) {
              targetWs.send(
                JSON.stringify({
                  realtimeInput: {
                    mediaChunks: [
                      {
                        mimeType: capturedImage.mimeType,
                        data: capturedImage.data,
                      },
                    ],
                  },
                })
              );
            }
            pendingToolsRef.current.push(log);
            setLiveTools([...pendingToolsRef.current]);
            const liveSnapshot = buildCompactLiveUiSummary(
              buildHubStateSnapshot(useJarvisStore.getState())
            );
            responses.push({
              id: fc.id,
              name: fc.name,
              response: { ...output, currentScreenState: liveSnapshot },
            });
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            responses.push({
              id: fc.id,
              name: fc.name,
              response: { ok: false, error: errMsg },
            });
          }
        }

        if (responses.length > 0 && targetWs.readyState === WebSocket.OPEN) {
          targetWs.send(
            JSON.stringify({
              toolResponse: { functionResponses: responses },
            })
          );
        }
      } finally {
        executingToolsCountRef.current = Math.max(
          0,
          executingToolsCountRef.current - 1
        );
        refreshIdleReturnTimerRef.current();
      }
    },
    [clearIdleReturnTimer]
  );

  const rotateOrReconnectSocketRef = useRef<() => Promise<void>>(
    async () => undefined
  );
  const checkPendingRotationRef = useRef<() => void>(() => undefined);

  const scheduleRotationTimer = useCallback(() => {
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
    }
    rotateTimerRef.current = window.setTimeout(() => {
      rotateTimerRef.current = null;
      if (!isActiveRef.current || manualStopRef.current || rotatingRef.current) {
        return;
      }
      if (!isConversationBusy()) {
        void rotateOrReconnectSocketRef.current();
      } else {
        pendingRotationRef.current = true;
        if (rotateWaitTimerRef.current !== null) {
          window.clearTimeout(rotateWaitTimerRef.current);
        }
        rotateWaitTimerRef.current = window.setTimeout(() => {
          rotateWaitTimerRef.current = null;
          if (pendingRotationRef.current && isActiveRef.current && !rotatingRef.current) {
            pendingRotationRef.current = false;
            void rotateOrReconnectSocketRef.current();
          }
        }, ROTATION_WAIT_FALLBACK_MS);
      }
    }, SESSION_ROTATE_MS);
  }, [isConversationBusy]);

  checkPendingRotationRef.current = () => {
    if (
      pendingRotationRef.current &&
      isActiveRef.current &&
      !rotatingRef.current &&
      !isConversationBusy()
    ) {
      pendingRotationRef.current = false;
      if (rotateWaitTimerRef.current !== null) {
        window.clearTimeout(rotateWaitTimerRef.current);
        rotateWaitTimerRef.current = null;
      }
      void rotateOrReconnectSocketRef.current();
    }
  };

  const openWebSocketConnection = useCallback(
    async (isRotation: boolean): Promise<void> => {
      const apiKey = (await getGeminiApiKey().catch(() => "")).trim() || apiKeyRef.current;
      if (!apiKey) {
        throw new Error("Отсутствует Gemini API Key в macOS Keychain.");
      }
      apiKeyRef.current = apiKey;

      if (!liveModelRef.current) {
        liveModelRef.current = await jarvisResolveLiveModel(apiKey);
      }

      const liveModel = liveModelRef.current;
      const voiceName = voiceNameRef.current?.trim() || "Charon";
      const wsUrl =
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" +
        encodeURIComponent(apiKey);

      const ws = new WebSocket(wsUrl);
      if (!isRotation) {
        wsRef.current = ws;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const handshakeTimer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            closeSocketQuietly(ws, "Handshake timeout");
            reject(new Error("Таймаут подключения к Gemini Live WebSocket."));
          }
        }, CONNECT_HANDSHAKE_TIMEOUT_MS);

        const cleanupHandshake = () => {
          window.clearTimeout(handshakeTimer);
        };

        ws.onopen = () => {
          if (!isActiveRef.current || manualStopRef.current) {
            cleanupHandshake();
            closeSocketQuietly(ws, "Cancelled during connect");
            if (!settled) {
              settled = true;
              resolve();
            }
            return;
          }

          const modelPath = liveModel.startsWith("models/")
            ? liveModel
            : `models/${liveModel}`;

          ws.send(
            JSON.stringify({
              setup: {
                model: modelPath,
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName,
                      },
                    },
                  },
                },
                systemInstruction: {
                  parts: [{ text: buildLiveContextInstruction() }],
                },
                tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
                inputAudioTranscription: {},
                outputAudioTranscription: {},
              },
            })
          );
        };

        ws.onmessage = async (ev) => {
          const raw = ev.data as string | Blob | ArrayBuffer;
          let text: string;
          if (typeof raw === "string") {
            text = raw;
          } else if (raw instanceof Blob) {
            text = await raw.text();
          } else {
            text = new TextDecoder().decode(raw);
          }

          let msg: BidiServerMessage;
          try {
            msg = JSON.parse(text) as BidiServerMessage;
          } catch {
            return;
          }

          if (msg.setupComplete !== undefined) {
            if (isRotation) {
              const oldWs = wsRef.current;
              wsRef.current = ws;
              if (oldWs && oldWs !== ws) {
                closeSocketQuietly(oldWs, "Session rotated seamlessly");
              }
            }
            setupReadyRef.current = true;
            reconnectAttemptsRef.current = 0;
            setErrorMessage(null);
            if (isActiveRef.current) {
              setStatus(activeSourcesRef.current.size > 0 ? "speaking" : "listening");
              scheduleRotationTimer();
              if (!isRotation && pendingActivationTurnRef.current) {
                const activationTurn = pendingActivationTurnRef.current;
                pendingActivationTurnRef.current = null;
                try {
                  ws.send(
                    JSON.stringify({
                      clientContent: {
                        turns: [
                          {
                            role: "user",
                            parts: [{ text: activationTurn.text }],
                          },
                        ],
                        turnComplete: true,
                      },
                    })
                  );
                  if (activationTurn.shouldCommitUser) {
                    void commitRef.current("user", activationTurn.text);
                  }
                } catch {
                  // ignore transient send error
                }
              }
              refreshIdleReturnTimerRef.current();
            }
            if (!settled) {
              settled = true;
              cleanupHandshake();
              resolve();
            }
            return;
          }

          if (msg.goAway) {
            if (!isConversationBusy()) {
              if (!rotatingRef.current) {
                void rotateOrReconnectSocketRef.current();
              }
            } else {
              pendingRotationRef.current = true;
            }
          }

          if (msg.toolCallCancellation?.ids?.length) {
            for (const id of msg.toolCallCancellation.ids) {
              cancelledToolIdsRef.current.add(id);
            }
          }

          if (msg.toolCall?.functionCalls?.length) {
            void handleToolCalls(ws, msg.toolCall.functionCalls);
          }

          const sc = msg.serverContent;
          if (!sc) return;

          if (sc.interrupted) {
            clearPlaybackQueue();
            flushModelTranscript();
            checkPendingRotationRef.current();
            refreshIdleReturnTimerRef.current();
          }

          if (sc.inputTranscription?.text) {
            clearIdleReturnTimer();
            if (pendingModelRef.current.trim()) {
              flushModelTranscript();
            }
            if (activeSourcesRef.current.size > 0) {
              clearPlaybackQueue();
            }
            pendingUserRef.current += sc.inputTranscription.text;
            setLiveUserText(pendingUserRef.current);
          }

          if (sc.outputTranscription?.text) {
            clearIdleReturnTimer();
            if (pendingUserRef.current.trim()) {
              flushUserTranscript();
            }
            pendingModelRef.current += sc.outputTranscription.text;
            setLiveModelText(pendingModelRef.current);
          }

          if (sc.modelTurn?.parts?.length) {
            for (const part of sc.modelTurn.parts) {
              if (part.inlineData?.data) {
                if (pendingUserRef.current.trim()) {
                  flushUserTranscript();
                }
                enqueuePcm24kAudio(part.inlineData.data);
              } else if (
                part.text &&
                !part.thought &&
                !sc.outputTranscription?.text
              ) {
                clearIdleReturnTimer();
                if (pendingUserRef.current.trim()) {
                  flushUserTranscript();
                }
                pendingModelRef.current += part.text;
                setLiveModelText(pendingModelRef.current);
              }
            }
          }

          if (sc.turnComplete) {
            flushUserTranscript();
            flushModelTranscript();
            checkPendingRotationRef.current();
            refreshIdleReturnTimerRef.current();
          }
        };

        ws.onerror = () => {
          if (!settled) {
            settled = true;
            cleanupHandshake();
            reject(new Error("Ошибка WebSocket-соединения Gemini Live API."));
          }
        };

        ws.onclose = (ev) => {
          if (!settled) {
            settled = true;
            cleanupHandshake();
            reject(
              new Error(
                ev.reason
                  ? `Gemini Live закрыл соединение (${ev.code}): ${ev.reason}`
                  : `Соединение закрыто до завершения рукопожатия (${ev.code}).`
              )
            );
            return;
          }

          if (ws !== wsRef.current || manualStopRef.current || !isActiveRef.current) {
            return;
          }

          setupReadyRef.current = false;
          flushUserTranscript();
          flushModelTranscript();

          if (rotatingRef.current) {
            return;
          }

          if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
            reconnectAttemptsRef.current += 1;
            const delayMs = 1000 * reconnectAttemptsRef.current;
            setStatus("reconnecting");
            if (reconnectTimerRef.current !== null) {
              window.clearTimeout(reconnectTimerRef.current);
            }
            reconnectTimerRef.current = window.setTimeout(() => {
              reconnectTimerRef.current = null;
              if (isActiveRef.current && !manualStopRef.current) {
                void rotateOrReconnectSocketRef.current();
              }
            }, delayMs);
          } else {
            const msg = ev.reason
              ? `Gemini Live отключён (${ev.code}): ${ev.reason}`
              : "Соединение с Gemini Live потеряно.";
            errorRef.current(msg);
            teardownResources("error", msg);
          }
        };
      });
    },
    [
      clearIdleReturnTimer,
      clearPlaybackQueue,
      closeSocketQuietly,
      enqueuePcm24kAudio,
      flushModelTranscript,
      flushUserTranscript,
      handleToolCalls,
      isConversationBusy,
      scheduleRotationTimer,
      teardownResources,
    ]
  );

  rotateOrReconnectSocketRef.current = async () => {
    if (!isActiveRef.current || manualStopRef.current || rotatingRef.current) {
      return;
    }

    rotatingRef.current = true;
    setStatus("reconnecting");

    try {
      await openWebSocketConnection(true);
      rotatingRef.current = false;
    } catch (err) {
      rotatingRef.current = false;
      const errMsg = err instanceof Error ? err.message : String(err);

      if (
        isActiveRef.current &&
        !manualStopRef.current &&
        reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS
      ) {
        reconnectAttemptsRef.current += 1;
        const delayMs = 1200 * reconnectAttemptsRef.current;
        setStatus("reconnecting");
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          if (isActiveRef.current && !manualStopRef.current) {
            void rotateOrReconnectSocketRef.current();
          }
        }, delayMs);
      } else {
        errorRef.current(errMsg);
        teardownResources("error", errMsg);
      }
    }
  };

  const sendTextTurn = useCallback(
    (promptText: string): boolean => {
      const clean = promptText.trim();
      const ws = wsRef.current;
      if (
        !clean ||
        !isActiveRef.current ||
        !setupReadyRef.current ||
        !ws ||
        ws.readyState !== WebSocket.OPEN
      ) {
        return false;
      }
      try {
        clearIdleReturnTimer();
        ws.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text: clean }] }],
              turnComplete: true,
            },
          })
        );
        void commitRef.current("user", clean);
        refreshIdleReturnTimerRef.current();
        return true;
      } catch {
        return false;
      }
    },
    [clearIdleReturnTimer]
  );

  const startSession = useCallback(
    async (startOpts?: {
      initialPrompt?: string;
      triggeredByWakeWord?: boolean;
      matchedPhrase?: string;
      greetOnStart?: boolean;
      startupGreetingText?: string;
    }) => {
      if (isActiveRef.current) {
        const cleanTail = startOpts?.initialPrompt?.trim();
        if (cleanTail) {
          sendTextTurn(cleanTail);
          return;
        }
        stopSession();
        return;
      }

      const apiKey = (await getGeminiApiKey().catch(() => "")).trim();
      if (!apiKey) {
        const msg =
          "Укажите Gemini API Key в настройках Джарвиса (шестерёнка), чтобы запустить живой голосовой режим.";
        errorRef.current(msg);
        setErrorMessage(msg);
        setStatus("error");
        return;
      }

      const effectiveGreetingText =
        startOpts?.startupGreetingText ??
        useJarvisStore.getState().startupGreetingText;
      pendingActivationTurnRef.current = buildWakeActivationTurn({
        ...startOpts,
        startupGreetingText: effectiveGreetingText,
      });
      manualStopRef.current = false;
      isActiveRef.current = true;
      setupReadyRef.current = false;
      pendingRotationRef.current = false;
      rotatingRef.current = false;
      reconnectAttemptsRef.current = 0;
      apiKeyRef.current = apiKey;
      setErrorMessage(null);
      setStatus("connecting");

    try {
      const timings = getVoiceAudioTimings(
        detectDesktopPlatform(
          typeof navigator !== "undefined" ? navigator : null,
          useJarvisStore.getState().deviceInfo?.os
        )
      );
      const liveModelPromise = jarvisResolveLiveModel(apiKey);
      if (startOpts?.triggeredByWakeWord) {
        // Give macOS WebKit (80 ms) or Windows WebView2/WASAPI (190 ms) time to release audio capture after abort()
        await new Promise((r) =>
          window.setTimeout(r, timings.abortToGetUserMediaDelayMs)
        );
      }
      const [liveModel, stream] = await Promise.all([
        liveModelPromise,
        acquireMicrophoneStreamWithRetry(
          navigator.mediaDevices,
          {
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          },
          timings
        ),
      ]);

      liveModelRef.current = liveModel;

      if (!isActiveRef.current || manualStopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      captureStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      const playCtx = new AudioCtx();
      playCtxRef.current = playCtx;
      if (playCtx.state === "suspended") {
        await playCtx.resume().catch(() => undefined);
      }
      try {
        // Pre-warm audio output hardware so the first syllable of wake greeting is never clipped
        const warmBuf = playCtx.createBuffer(1, 128, playCtx.sampleRate);
        const warmSrc = playCtx.createBufferSource();
        warmSrc.buffer = warmBuf;
        warmSrc.connect(playCtx.destination);
        warmSrc.start();
      } catch {
        // ignore warmup errors
      }

      const captureCtx = new AudioCtx();
      captureCtxRef.current = captureCtx;
      if (captureCtx.state === "suspended") {
        await captureCtx.resume().catch(() => undefined);
      }

      const source = captureCtx.createMediaStreamSource(stream);
      captureSourceRef.current = source;

      const processor = captureCtx.createScriptProcessor(2048, 1, 1);
      captureProcessorRef.current = processor;

      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;
      captureGainRef.current = silentGain;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(captureCtx.destination);

      processor.onaudioprocess = (ev) => {
        if (!isActiveRef.current || manualStopRef.current) return;
        const inputData = ev.inputBuffer.getChannelData(0);

        let sum = 0;
        for (let i = 0; i < inputData.length; i += 4) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sum / Math.max(1, inputData.length / 4));
        if (activeSourcesRef.current.size === 0) {
          setAudioLevel(Math.min(1, rms * 4.5));
        }

        const ws = wsRef.current;
        if (!setupReadyRef.current || !ws || ws.readyState !== WebSocket.OPEN) {
          return;
        }

        if (rms > 0.045 && activeSourcesRef.current.size === 0) {
          const now = Date.now();
          if (now - lastSpeechBumpRef.current > 1200) {
            lastSpeechBumpRef.current = now;
            refreshIdleReturnTimerRef.current();
          }
        }

        const pcm16k = downsampleFloat32To16kPcm(inputData, captureCtx.sampleRate);
        const b64 = bytesToBase64(pcm16k);
        ws.send(
          JSON.stringify({
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: "audio/pcm;rate=16000",
                  data: b64,
                },
              ],
            },
          })
        );
      };

      await openWebSocketConnection(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errorRef.current(`Не удалось запустить Gemini Live: ${msg}`);
      teardownResources("error", msg);
    }
  }, [openWebSocketConnection, sendTextTurn, stopSession, teardownResources]);

  const reconnectSession = useCallback(() => {
    manualStopRef.current = true;
    teardownResources("idle", null);
    window.setTimeout(() => {
      void startSession();
    }, 60);
  }, [startSession, teardownResources]);

  const toggleSession = useCallback(() => {
    if (isActiveRef.current) {
      stopSession();
    } else {
      void startSession({ greetOnStart: true });
    }
  }, [startSession, stopSession]);

  useEffect(() => {
    if (!isActiveRef.current) return;
    if (options.idleAutoReturn) {
      refreshIdleReturnTimerRef.current();
    } else {
      clearIdleReturnTimer();
    }
  }, [options.idleAutoReturn, options.idleTimeoutSec, clearIdleReturnTimer]);

  useEffect(() => {
    const computeUiSig = () => {
      const s = useJarvisStore.getState();
      return JSON.stringify([
        s.assistantName,
        s.assistantMode,
        s.mainView,
        s.sourceViewMode,
        s.selectedNodeId,
        s.selectedItemId,
        s.activeModal,
        s.selectedTag,
        s.searchQuery,
        s.activePeerId,
        s.drivesDeviceId,
        s.drivesCurrentPath,
        s.drivesSelectedEntryPath,
        s.peers.map((p) => `${p.id}:${p.status}`),
        s.skills.filter((k) => k.enabled).map((k) => `${k.id}:${k.updatedAt}`),
        s.jobs.map((j) => `${j.id}:${j.enabled}:${j.lastStatus}`),
      ]);
    };

    lastUiSigRef.current = computeUiSig();
    const unsubscribe = useJarvisStore.subscribe(() => {
      if (!isActiveRef.current || !setupReadyRef.current || rotatingRef.current) {
        return;
      }
      const nextSig = computeUiSig();
      if (nextSig === lastUiSigRef.current) return;
      lastUiSigRef.current = nextSig;

      if (uiSyncTimerRef.current !== null) {
        window.clearTimeout(uiSyncTimerRef.current);
      }
      uiSyncTimerRef.current = window.setTimeout(() => {
        uiSyncTimerRef.current = null;
        const ws = wsRef.current;
        if (
          !isActiveRef.current ||
          !setupReadyRef.current ||
          rotatingRef.current ||
          !ws ||
          ws.readyState !== WebSocket.OPEN ||
          isConversationBusy()
        ) {
          return;
        }
        const summary = buildCompactLiveUiSummary(
          buildHubStateSnapshot(useJarvisStore.getState())
        );
        try {
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: `[Обновление состояния экрана JarvisHub]: ${summary}`,
                      },
                    ],
                  },
                ],
                turnComplete: false,
              },
            })
          );
        } catch {
          // Ignore transient send error
        }
      }, 700);
    });

    return () => {
      unsubscribe();
      if (uiSyncTimerRef.current !== null) {
        window.clearTimeout(uiSyncTimerRef.current);
        uiSyncTimerRef.current = null;
      }
    };
  }, [isConversationBusy]);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      teardownResources("idle", null);
    };
  }, [teardownResources]);

  return {
    status,
    errorMessage,
    isActive: status !== "idle" && status !== "error",
    isConnecting: status === "connecting",
    isReconnecting: status === "reconnecting",
    isListening: status === "listening",
    isSpeaking: status === "speaking",
    hasError: status === "error",
    audioLevel,
    liveUserText,
    liveModelText,
    liveTools,
    toggleSession,
    startSession,
    stopSession,
    reconnectSession,
    sendTextTurn,
    interruptPlayback: clearPlaybackQueue,
  };
}
