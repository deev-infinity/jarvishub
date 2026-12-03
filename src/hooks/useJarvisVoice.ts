import { useCallback, useEffect, useRef, useState } from "react";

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
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/[`*_#>\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const TEST_SPEECH_PHRASE =
  "Привет! Я Джарвис. Голосовой синтезатор настроен и готов к работе.";

export function selectJarvisVoice(
  voices: SpeechSynthesisVoice[],
  targetLang: "ru" | "en",
  preferredVoiceUri?: string | null
): SpeechSynthesisVoice | undefined {
  const cleanUri = preferredVoiceUri?.trim();
  if (cleanUri) {
    const manual = voices.find(
      (v) => v.voiceURI === cleanUri || v.name === cleanUri
    );
    if (manual) return manual;
  }

  const langVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith(targetLang)
  );

  if (targetLang === "ru") {
    const malePriority = [
      /юрий|yuri/i,
      /dmitry|дмитрий/i,
      /pavel|павел/i,
      /арт[её]м|artem|maxim|sergey|alexander|male/i,
    ];
    for (const pattern of malePriority) {
      const match = langVoices.find((v) => pattern.test(v.name));
      if (match) return match;
    }
    const nonFemale = langVoices.find(
      (v) =>
        !/milena|милена|irina|ирина|katya|катя|svetlana|светлана|elena|елена|female/i.test(
          v.name
        )
    );
    return nonFemale ?? langVoices[0];
  }

  return (
    langVoices.find((v) => /daniel|alex|arthur|oliver|fred|male/i.test(v.name)) ??
    langVoices[0]
  );
}

export function useJarvisVoice(options: {
  lang: "ru-RU" | "en-US";
  voiceEnabled: boolean;
  preferredVoiceUri?: string | null;
  onTranscriptFinal: (text: string) => void;
  onSpeechError?: (msg: string) => void;
}) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const meterRafRef = useRef<number>(0);
  const speakTimeoutRef = useRef<number | null>(null);

  const stopAudioMeter = useCallback(() => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = 0;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startAudioMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          sum += data[i];
        }
        const avg = sum / (data.length * 255);
        setAudioLevel(Math.min(1, avg * 2.4));
        meterRafRef.current = requestAnimationFrame(tick);
      };
      meterRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Microphone audio meter unavailable; speech recognition or text fallback still works
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
    setIsListening(false);
    setInterimTranscript("");
  }, [stopAudioMeter]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.onSpeechError?.(
        "Голосовой ввод Web Speech API недоступен в этом WebView — используйте текстовый ввод."
      );
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    try {
      if (window.speechSynthesis?.speaking) {
        window.speechSynthesis.cancel();
        setIsSpeaking(false);
      }

      const recognition = new Ctor();
      recognition.lang = options.lang;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (ev) => {
        let interim = "";
        let finalText = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res[0]?.transcript ?? "";
          if (res.isFinal) {
            finalText += text;
          } else {
            interim += text;
          }
        }
        setInterimTranscript(interim.trim());
        if (finalText.trim()) {
          setInterimTranscript("");
          options.onTranscriptFinal(finalText.trim());
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error !== "aborted" && ev.error !== "no-speech") {
          options.onSpeechError?.(
            `Ошибка распознавания речи (${ev.error}). Используйте текстовое поле.`
          );
        }
        stopListening();
      };

      recognition.onend = () => {
        stopAudioMeter();
        setIsListening(false);
        setInterimTranscript("");
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      void startAudioMeter();
    } catch (err) {
      options.onSpeechError?.(
        err instanceof Error
          ? err.message
          : "Не удалось запустить микрофон."
      );
      stopListening();
    }
  }, [isListening, options, startAudioMeter, stopAudioMeter, stopListening]);

  const stopSpeaking = useCallback(() => {
    if (speakTimeoutRef.current !== null) {
      window.clearTimeout(speakTimeoutRef.current);
      speakTimeoutRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const speak = useCallback(
    (rawText: string) => {
      if (!options.voiceEnabled) return;
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

      const text = stripMarkdownForSpeech(rawText);
      if (!text) return;

      stopSpeaking();

      const utterance = new SpeechSynthesisUtterance(text);
      const isCyrillic = /[а-яА-ЯёЁ]/.test(text);
      const targetLang = isCyrillic ? "ru" : "en";
      utterance.lang = isCyrillic ? "ru-RU" : "en-US";
      utterance.rate = 1.04;
      utterance.pitch = isCyrillic ? 0.92 : 0.94;

      const voices = window.speechSynthesis.getVoices();
      const preferred = selectJarvisVoice(
        voices,
        targetLang,
        options.preferredVoiceUri
      );

      if (preferred) {
        utterance.voice = preferred;
        if (preferred.lang) {
          utterance.lang = preferred.lang;
        }
      }

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => {
        if (speakTimeoutRef.current !== null) {
          window.clearTimeout(speakTimeoutRef.current);
          speakTimeoutRef.current = null;
        }
        setIsSpeaking(false);
      };
      utterance.onerror = () => setIsSpeaking(false);

      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);

      // Safety fallback in case WebView misses onend
      speakTimeoutRef.current = window.setTimeout(() => {
        setIsSpeaking(false);
      }, Math.min(30000, Math.max(4000, text.length * 85)));
    },
    [options.preferredVoiceUri, options.voiceEnabled, stopSpeaking]
  );

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    isListening,
    isSpeaking,
    interimTranscript,
    audioLevel,
    speechSupported: getSpeechRecognitionCtor() !== null,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
