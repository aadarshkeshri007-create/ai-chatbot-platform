export type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

export type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
};

export type SpeechRecognitionResultListLike = {
  length: number;
  [index: number]: SpeechRecognitionResultLike | undefined;
};

export type SpeechRecognitionEventLike = {
  resultIndex?: number;
  results: SpeechRecognitionResultListLike;
};

export type SpeechRecognitionErrorEventLike = {
  error?: string;
};

export type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type SpeechWindowLike = {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
  isSecureContext?: boolean;
};

export function getSpeechRecognitionConstructor(
  win: SpeechWindowLike | undefined = typeof window === "undefined"
    ? undefined
    : (window as unknown as SpeechWindowLike),
): SpeechRecognitionConstructor | null {
  if (!win) return null;
  if (win.isSecureContext === false) return null;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function extractRecognitionTranscript(event: SpeechRecognitionEventLike): {
  finalText: string;
  interimText: string;
  combined: string;
} {
  let finalText = "";
  let interimText = "";
  const results = event.results;

  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    const transcript = result?.[0]?.transcript ?? "";
    if (!transcript) continue;
    if (result?.isFinal) {
      finalText += transcript;
    } else {
      interimText += transcript;
    }
  }

  const normalizedFinal = finalText.replace(/\s+/g, " ").trim();
  const normalizedInterim = interimText.replace(/\s+/g, " ").trim();
  const combined = [normalizedFinal, normalizedInterim].filter(Boolean).join(" ");
  return {
    finalText: normalizedFinal,
    interimText: normalizedInterim,
    combined,
  };
}

export function mergeSpeechTranscript(
  baseText: string,
  spokenText: string,
  maxLength: number,
): string {
  const cleanBase = baseText.trimEnd();
  const cleanSpoken = spokenText.replace(/\s+/g, " ").trim();
  const merged = cleanSpoken
    ? cleanBase
      ? `${cleanBase} ${cleanSpoken}`
      : cleanSpoken
    : baseText;
  return merged.slice(0, maxLength);
}

export function mapSpeechErrorToMessage(errorCode: string | undefined): string | null {
  switch (errorCode) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was blocked. Allow microphone permission in your browser to use voice input.";
    case "audio-capture":
      return "No microphone was found. Check your audio device or type your question instead.";
    case "no-speech":
      return "No speech was detected. Tap the microphone and try again.";
    case "network":
      return "Voice input couldn’t connect right now. Check your connection or type your question.";
    default:
      return "Voice input couldn’t start right now. Please type your question instead.";
  }
}
