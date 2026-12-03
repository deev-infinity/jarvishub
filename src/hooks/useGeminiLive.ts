import { useCallback, useEffect, useRef, useState } from "react";
import { getSetting } from "../services/database";
import {
  buildSystemInstruction,
  executeTool,
  TOOL_DECLARATIONS,
} from "../services/jarvisAgent";
import { jarvisResolveLiveModel } from "../services/tauri";
import type { JarvisToolCallLog } from "../types";

export type GeminiLiveStatus = "idle" | "connecting" | "listening" | "speaking";

interface BidiFunctionCall {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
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

export function useGeminiLive(options: {
  voiceName: string;
  onCommitMessage: (
    role: "user" | "assistant",
    content: string,
    toolCalls?: JarvisToolCallLog[]
  ) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<GeminiLiveStatus>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveUserText, setLiveUserText] = useState("");
  const [liveModelText, setLiveModelText] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const setupReadyRef = useRef(false);
  const isActiveRef = useRef(false);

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

  const commitRef = useRef(options.onCommitMessage);
  commitRef.current = options.onCommitMessage;
  const errorRef = useRef(options.onError);
  errorRef.current = options.onError;
  const voiceNameRef = useRef(options.voiceName);
  voiceNameRef.current = options.voiceName;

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
    if (isActiveRef.current) {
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
    if (text || tools.length > 0) {
      void commitRef.current(
        "assistant",
        text || "Выполнено.",
        tools
      );
    }
  }, []);

  const teardownResources = useCallback(() => {
    isActiveRef.current = false;
    setupReadyRef.current = false;

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (
          ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING
        ) {
          ws.close(1000, "Session ended by user");
        }
      } catch {
        // Ignore WebSocket close error
      }
    }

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
    setAudioLevel(0);
    setStatus("idle");
  }, [clearPlaybackQueue, flushModelTranscript, flushUserTranscript]);

  const stopSession = useCallback(() => {
    teardownResources();
  }, [teardownResources]);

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
    const startAt = Math.max(now + 0.015, nextPlayTimeRef.current);
    nextPlayTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    setStatus("speaking");

    // Approximate playback level while model speaks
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
        setStatus("listening");
      }
    };

    source.start(startAt);
  }, []);

  const handleServerMessage = useCallback(
    async (raw: string | Blob | ArrayBuffer) => {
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
        setupReadyRef.current = true;
        if (isActiveRef.current) {
          setStatus("listening");
        }
        return;
      }

      if (msg.toolCall?.functionCalls?.length) {
        const ws = wsRef.current;
        const responses: Array<{
          id?: string;
          name: string;
          response: Record<string, unknown>;
        }> = [];
        for (const fc of msg.toolCall.functionCalls) {
          const { output, log } = await executeTool(fc.name, fc.args ?? {});
          pendingToolsRef.current.push(log);
          responses.push({
            id: fc.id,
            name: fc.name,
            response: output,
          });
        }
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              toolResponse: { functionResponses: responses },
            })
          );
        }
      }

      const sc = msg.serverContent;
      if (!sc) return;

      // Barge-in: user interrupted while model was speaking
      if (sc.interrupted) {
        clearPlaybackQueue();
        flushModelTranscript();
      }

      if (sc.inputTranscription?.text) {
        if (pendingModelRef.current.trim()) {
          flushModelTranscript();
        }
        // If user starts speaking while residual model audio is playing, stop playback cleanly
        if (activeSourcesRef.current.size > 0) {
          clearPlaybackQueue();
        }
        pendingUserRef.current += sc.inputTranscription.text;
        setLiveUserText(pendingUserRef.current);
      }

      if (sc.outputTranscription?.text) {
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
          } else if (part.text && !part.thought && !sc.outputTranscription?.text) {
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
      }
    },
    [
      clearPlaybackQueue,
      enqueuePcm24kAudio,
      flushModelTranscript,
      flushUserTranscript,
    ]
  );

  const startSession = useCallback(async () => {
    if (isActiveRef.current) {
      stopSession();
      return;
    }

    const apiKey = (await getSetting("gemini_api_key"))?.trim() ?? "";
    if (!apiKey) {
      errorRef.current(
        "Укажите Gemini API Key в настройках Джарвиса (шестерёнка), чтобы запустить живой голосовой режим."
      );
      return;
    }

    isActiveRef.current = true;
    setupReadyRef.current = false;
    setStatus("connecting");

    try {
      const [liveModel, stream] = await Promise.all([
        jarvisResolveLiveModel(apiKey),
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        }),
      ]);

      if (!isActiveRef.current) {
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

      const captureCtx = new AudioCtx();
      captureCtxRef.current = captureCtx;
      if (captureCtx.state === "suspended") {
        await captureCtx.resume().catch(() => undefined);
      }

      const source = captureCtx.createMediaStreamSource(stream);
      captureSourceRef.current = source;

      const processor = captureCtx.createScriptProcessor(2048, 1, 1);
      captureProcessorRef.current = processor;

      // Silent gain node keeps ScriptProcessorNode active in WebKit without loopback echo
      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;
      captureGainRef.current = silentGain;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(captureCtx.destination);

      const wsUrl =
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" +
        encodeURIComponent(apiKey);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      processor.onaudioprocess = (ev) => {
        if (!isActiveRef.current) return;
        const inputData = ev.inputBuffer.getChannelData(0);

        // Drive local visualizer RMS when user speaks
        let sum = 0;
        for (let i = 0; i < inputData.length; i += 4) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sum / Math.max(1, inputData.length / 4));
        if (activeSourcesRef.current.size === 0) {
          setAudioLevel(Math.min(1, rms * 4.5));
        }

        if (!setupReadyRef.current || ws.readyState !== WebSocket.OPEN) {
          return;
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

      ws.onopen = () => {
        if (!isActiveRef.current) return;
        const voiceName = voiceNameRef.current?.trim() || "Charon";
        const setupPayload = {
          setup: {
            model: liveModel.startsWith("models/")
              ? liveModel
              : `models/${liveModel}`,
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
              parts: [
                {
                  text:
                    buildSystemInstruction() +
                    "\n\nСейчас активен живой голосовой режим Gemini Live. Отвечай живо, естественно и лаконично.",
                },
              ],
            },
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        };
        ws.send(JSON.stringify(setupPayload));
      };

      ws.onmessage = (ev) => {
        void handleServerMessage(ev.data as string | Blob | ArrayBuffer);
      };

      ws.onerror = () => {
        errorRef.current("Ошибка WebSocket-соединения Gemini Live API.");
        teardownResources();
      };

      ws.onclose = (ev) => {
        if (isActiveRef.current) {
          if (ev.code !== 1000 && ev.reason) {
            errorRef.current(`Gemini Live отключён (${ev.code}): ${ev.reason}`);
          }
          teardownResources();
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errorRef.current(`Не удалось запустить Gemini Live: ${msg}`);
      teardownResources();
    }
  }, [handleServerMessage, stopSession, teardownResources]);

  const toggleSession = useCallback(() => {
    if (isActiveRef.current) {
      stopSession();
    } else {
      void startSession();
    }
  }, [startSession, stopSession]);

  useEffect(() => {
    return () => {
      teardownResources();
    };
  }, [teardownResources]);

  return {
    status,
    isActive: status !== "idle",
    isConnecting: status === "connecting",
    isListening: status === "listening",
    isSpeaking: status === "speaking",
    audioLevel,
    liveUserText,
    liveModelText,
    toggleSession,
    stopSession,
    interruptPlayback: clearPlaybackQueue,
  };
}
