export interface WakeWordMatchResult {
  matched: boolean;
  matchedPhrase: string;
  commandTail: string;
}

const DEFAULT_WAKE_PHRASE = "Привет Джарвис";
export const DEFAULT_STARTUP_GREETING_TEXT = "Здравствуйте, сэр. Чем могу помочь?";
export const WAKE_WORD_ENABLED_STORAGE_KEY = "jarvishub_wake_word_enabled";

export function readStoredWakeWordEnabled(fallback = true): boolean {
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(WAKE_WORD_ENABLED_STORAGE_KEY);
    if (raw === null) return fallback;
    return raw !== "false";
  } catch {
    return fallback;
  }
}

export function writeStoredWakeWordEnabled(enabled: boolean): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      WAKE_WORD_ENABLED_STORAGE_KEY,
      enabled ? "true" : "false"
    );
  } catch {
    // ignore storage write failures
  }
}
const DEFAULT_ASSISTANT_NAMES_RE =
  /^(?:джарвис(?:\s+ассистент)?|j\.?a\.?r\.?v\.?i\.?s\.?)$/i;

/**
 * Computes the default wake phrase synced with `assistantName`.
 * Keeps "Привет Джарвис" for default Jarvis identities and "Привет <Name>" otherwise.
 */
export function deriveDefaultWakePhrase(assistantName?: string | null): string {
  const clean = (assistantName ?? "").trim();
  if (!clean || DEFAULT_ASSISTANT_NAMES_RE.test(clean)) {
    return DEFAULT_WAKE_PHRASE;
  }
  return `Привет ${clean}`;
}

export function normalizeWakeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[«»"'`.,!?;:—–\-()[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeWakeIdleTimeoutSec(raw?: number | string | null): number {
  const parsed =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
      ? Number.parseInt(raw.trim(), 10)
      : Number.NaN;
  if (!Number.isFinite(parsed)) return 18;
  return Math.max(5, Math.min(120, Math.round(parsed)));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds deduplicated candidate wake phrases ordered from most specific to fallback.
 */
export function buildWakeWordCandidates(
  configuredPhrase?: string | null,
  assistantName?: string | null
): string[] {
  const candidates: string[] = [];
  const pushUnique = (phrase: string) => {
    const norm = normalizeWakeText(phrase);
    if (norm && !candidates.includes(norm)) {
      candidates.push(norm);
    }
  };

  if (configuredPhrase?.trim()) {
    pushUnique(configuredPhrase);
  }

  const derived = deriveDefaultWakePhrase(assistantName);
  pushUnique(derived);

  const cleanName = (assistantName ?? "").trim();
  if (cleanName) {
    pushUnique(`привет ${cleanName}`);
  }

  pushUnique(DEFAULT_WAKE_PHRASE);
  pushUnique("hey jarvis");

  return candidates;
}

/**
 * Matches wake-word phrases inside continuous SpeechRecognition transcripts
 * (ignoring case, punctuation, and `ё`/`е`), and extracts any trailing command.
 */
export function matchWakeWordTranscript(
  transcript: string,
  configuredPhrase?: string | null,
  assistantName?: string | null
): WakeWordMatchResult {
  const raw = transcript.trim();
  if (!raw) {
    return { matched: false, matchedPhrase: "", commandTail: "" };
  }

  // Fold ё -> е in a copy of raw of equal character length for boundary-safe regex matching
  const rawFolded = raw.replace(/ё/g, "е").replace(/Ё/g, "Е");
  const candidates = buildWakeWordCandidates(configuredPhrase, assistantName);

  for (const candidate of candidates) {
    const words = candidate.split(" ").filter(Boolean);
    if (words.length === 0) continue;

    // Allow arbitrary punctuation/spaces between wake phrase words (e.g. "Привет, Джарвис!")
    const pattern = words.map(escapeRegExp).join("[\\s,.;:!?«»\"'—–-]+");
    const regex = new RegExp(
      `(?:^|[\\s,.;:!?«»"'—–-])${pattern}(?=$|[\\s,.;:!?«»"'—–-])`,
      "i"
    );
    const hit = regex.exec(rawFolded);
    if (!hit || hit.index === undefined) continue;

    const matchEnd = hit.index + hit[0].length;
    const rawTail = raw
      .slice(matchEnd)
      .replace(/^[\s,.;:!?—–-]+/, "")
      .trim();

    return {
      matched: true,
      matchedPhrase: candidate,
      commandTail: rawTail,
    };
  }

  return { matched: false, matchedPhrase: "", commandTail: "" };
}

export interface WakeActivationTurn {
  text: string;
  shouldCommitUser: boolean;
}

/**
 * Builds the immediate `clientContent` turn (`turnComplete: true`) sent right after `setupComplete`
 * when Gemini Live is woken up via voice wake-word.
 */
export function buildWakeActivationTurn(options?: {
  initialPrompt?: string | null;
  triggeredByWakeWord?: boolean;
  matchedPhrase?: string | null;
  greetOnStart?: boolean;
  startupGreetingText?: string | null;
}): WakeActivationTurn | null {
  const cleanCommand = (options?.initialPrompt ?? "").trim();
  if (cleanCommand) {
    return {
      text: cleanCommand,
      shouldCommitUser: true,
    };
  }

  if (options?.triggeredByWakeWord) {
    const phraseLabel = (options?.matchedPhrase ?? "").trim() || DEFAULT_WAKE_PHRASE;
    const greetingHint =
      (options?.startupGreetingText ?? "").trim() || DEFAULT_STARTUP_GREETING_TEXT;
    return {
      text: `Пользователь активировал тебя голосовой фразой «${phraseLabel}». Немедленно, с первого слова поприветствуй его вслух коротким ответом (ориентир: «${greetingHint}») и жди следующую команду.`,
      shouldCommitUser: false,
    };
  }

  if (options?.greetOnStart) {
    const greetingText =
      (options?.startupGreetingText ?? "").trim() || DEFAULT_STARTUP_GREETING_TEXT;
    return {
      text: `Пользователь только что запустил живой голосовой режим JarvisHub. Немедленно, с первого слова произнеси вслух приветствие строго (или максимально близко) следующим текстом: «${greetingText}». После приветствия сразу жди следующую команду.`,
      shouldCommitUser: false,
    };
  }

  return null;
}
