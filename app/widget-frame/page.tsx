"use client";

import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import MessageContent from "@/components/chat/MessageContent";
import {
  formatRateLimitMessage,
  classifyWidgetSender,
  isWidgetChatResponse,
  isTrustedWidgetMessage,
  WIDGET_MAX_MESSAGE_LENGTH,
  WIDGET_REQUEST_TIMEOUT_MS,
  resolveWidgetParentOrigin,
} from "@/lib/widget-protocol";
import {
  DEFAULT_BRAND_COLOR,
  getBrandLinkColor,
  getBrandTextColor,
  normalizeBrandColor,
} from "@/lib/brand-color";
import { canSubmitWidgetMessage } from "@/lib/widget-send-state";
import {
  clearHandoffAccess,
  readHandoffAccess,
  saveHandoffAccess,
} from "@/lib/handoff-session";
import {
  clearDismissedEscalations,
  dismissEscalationTurn,
  isEscalationTurnDismissed,
} from "@/lib/handoff";
import {
  isKnownAbstentionMessage,
  type EscalationReason,
} from "@/lib/assistant-behavior";
import { getHandoffPollOutcome } from "@/lib/handoff-resolution";
import {
  classifyPendingQuestion,
  clearPendingQuestion,
  readPendingQuestion,
  savePendingQuestion,
} from "@/lib/widget-pending";
import {
  extractRecognitionTranscript,
  getSpeechRecognitionConstructor,
  mapSpeechErrorToMessage,
  mergeSpeechTranscript,
  type SpeechRecognitionInstance,
} from "@/lib/speech-to-text";

type Source = { label: string; document_id?: string; chunk_id?: string; chunk_index?: number };
type ChatMessage = {
  role: "user" | "assistant" | "human" | "system";
  content: string;
  sources?: Source[];
  timestamp?: string;
  requestId?: string;
};
type HandoffMessage = { id: string; role: "human"; content: string; created_at?: string };

const FALLBACK_WELCOME = "Hello! How can I help you today?";
type HandoffAccess = { id: string; token: string };

function readSavedHandoffAccess(assistantId: string): HandoffAccess | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("reset") === "1" || params.get("reset") === "true") {
    clearHandoffAccess(localStorage);
    return null;
  }
  return readHandoffAccess(assistantId, localStorage);
}

function subscribeToHandoffStorage(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function parseHandoffAccessSnapshot(snapshot: string): HandoffAccess | null {
  if (!snapshot) return null;
  try {
    const value = JSON.parse(snapshot) as { id?: unknown; token?: unknown };
    return typeof value.id === "string" && typeof value.token === "string"
      ? { id: value.id, token: value.token }
      : null;
  } catch {
    return null;
  }
}

export default function WidgetFrame() {
  const [assistantId] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("assistant_id") ?? "",
  );
  const [assistantName, setAssistantName] = useState("Support");
  const [brandColor, setBrandColor] = useState(() =>
    typeof window === "undefined"
      ? DEFAULT_BRAND_COLOR
      : normalizeBrandColor(new URLSearchParams(window.location.search).get("brand_color")) ?? DEFAULT_BRAND_COLOR,
  );
  const [welcomeMessage, setWelcomeMessage] = useState(FALLBACK_WELCOME);
  const [conversationId, setConversationId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: FALLBACK_WELCOME },
  ]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [streamingStarted, setStreamingStarted] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechBaseTextRef = useRef("");
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("supportai:widget-theme");
      if (saved === "light" || saved === "dark") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTheme(saved);
      } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
      }
    } catch {
      // localStorage not accessible
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => {
      try {
        const saved = localStorage.getItem("supportai:widget-theme");
        if (!saved) {
          setTheme(e.matches ? "dark" : "light");
        }
      } catch {
        setTheme(e.matches ? "dark" : "light");
      }
    };
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("supportai:widget-theme", next);
      } catch {
        // localStorage not available
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("light", "dark");
      document.documentElement.classList.add(theme);
    }
  }, [theme]);

  const [showContactForm, setShowContactForm] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactMessage, setContactMessage] = useState("");
  const [contactNotice, setContactNotice] = useState("");
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [escalatedTurnId, setEscalatedTurnId] = useState<string | null>(null);
  const [escalationReason, setEscalationReason] = useState<EscalationReason | null>(null);
  const contactSubmittingRef = useRef(false);
  const contactRequestIdRef = useRef<string | null>(null);

  const [handoffEnabled, setHandoffEnabled] = useState(true);
  const [handoffIntro, setHandoffIntro] = useState("You can send a request to the support team. A reply may not be immediate.");
  const [leadNotice, setLeadNotice] = useState("");
  const [handoffPollUnavailable, setHandoffPollUnavailable] = useState(false);
  const getHandoffAccessSnapshot = useCallback(() => {
    const saved = readSavedHandoffAccess(assistantId);
    return saved ? JSON.stringify(saved) : "";
  }, [assistantId]);
  const savedHandoffSnapshot = useSyncExternalStore(
    subscribeToHandoffStorage,
    getHandoffAccessSnapshot,
    () => "",
  );
  const [localHandoffAccess, setLocalHandoffAccess] = useState<HandoffAccess | null | undefined>(undefined);
  const handoffAccess = localHandoffAccess === undefined
    ? parseHandoffAccessSnapshot(savedHandoffSnapshot)
    : localHandoffAccess;
  const [handoffNotice, setHandoffNotice] = useState("");
  const visibleHandoffNotice = handoffNotice ||
    (handoffAccess ? "Your support request is active. A team member may respond later." : "");
  const [seenHumanMessages, setSeenHumanMessages] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const retryRef = useRef<{ requestId: string; message: string } | null>(null);
  const completedHandoffsRef = useRef(new Set<string>());
  const restoreRequestedRef = useRef(false);
  const parentOrigin = typeof window === "undefined"
    ? ""
    : resolveWidgetParentOrigin(window.location.search, document.referrer);

  const postToParent = useCallback((data: unknown) => {
    if (typeof window === "undefined" || !parentOrigin || window.parent === window) return;
    try {
      window.parent.postMessage(data, parentOrigin);
    } catch {
      // Ignored if target origin is not reachable
    }
  }, [parentOrigin]);

  const RESTORE_TIMEOUT_MS = 15_000;
  const [restoreState, setRestoreState] = useState<"loading" | "ready" | "failed">("loading");
  const [restoreNotice, setRestoreNotice] = useState("");
  const restoreRequestIdRef = useRef("");
  const restoreTimerRef = useRef<number | undefined>(undefined);

  /**
   * Ask the host-page loader to restore this visitor's conversation. The loader
   * owns the opaque resume credential; this frame never sees it. Without a
   * parent (standalone preview) there is nothing to restore, so we do not
   * leave the widget in a loading state.
   */
  const requestRestore = useCallback(() => {
    window.clearTimeout(restoreTimerRef.current);
    if (!parentOrigin || window.parent === window) {
      setRestoreState("ready");
      return;
    }
    setRestoreState("loading");
    setRestoreNotice("");
    restoreRequestIdRef.current = crypto.randomUUID();
    postToParent({ type: "supportai:restore-request", requestId: restoreRequestIdRef.current, assistantId });
    restoreTimerRef.current = window.setTimeout(() => {
      setRestoreState((current) => (current === "loading" ? "failed" : current));
    }, RESTORE_TIMEOUT_MS);
  }, [assistantId, parentOrigin, postToParent]);

  /**
   * Clear the visitor's local handoff session without modifying any
   * server-side record. The handoff_requests row remains open in the
   * database and is still accessible through the owner's dashboard.
   * This is the correct action when the visitor wants to start a fresh
   * AI conversation (e.g. during local demo testing) or when the server
   * already marked the handoff as resolved but the browser didn't catch it.
   */
  const clearLocalSession = useCallback(() => {
    clearHandoffAccess(localStorage);
    clearPendingQuestion(assistantId, localStorage);
    clearDismissedEscalations(assistantId, localStorage);
    retryRef.current = null;
    contactRequestIdRef.current = null;
    contactSubmittingRef.current = false;
    window.clearTimeout(restoreTimerRef.current);
    setRestoreState("ready");
    setRestoreNotice("");
    setLocalHandoffAccess(null);
    setHandoffPollUnavailable(false);
    setHandoffNotice("");
    setContactNotice("");
    setLeadNotice("");
    setShowContactForm(false);
    setEscalatedTurnId(null);
    setEscalationReason(null);
    setSeenHumanMessages([]);
    setConversationId("");
    setMessages([{ role: "assistant", content: welcomeMessage }]);
  }, [assistantId, welcomeMessage]);
  const stopVoiceInput = useCallback((abort = false) => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    if (active) {
      active.onresult = null;
      active.onerror = null;
      active.onend = null;
      try {
        if (abort && typeof active.abort === "function") {
          active.abort();
        } else {
          active.stop();
        }
      } catch {
        // Ignore already-stopped recognition instances
      }
    }
    setListening(false);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setSpeechSupported(Boolean(getSpeechRecognitionConstructor()));
    });
    return () => {
      active = false;
      stopVoiceInput(true);
    };
  }, [stopVoiceInput]);

  const toggleVoiceInput = useCallback(() => {
    if (listening) {
      stopVoiceInput(false);
      inputRef.current?.focus();
      return;
    }
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setSpeechSupported(false);
      setError("Voice input isn’t supported in this browser. Please type your question.");
      return;
    }

    stopVoiceInput(true);
    setError("");
    speechBaseTextRef.current = message;

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang =
        typeof navigator !== "undefined" && navigator.language
          ? navigator.language
          : "en-US";

      recognition.onresult = (event) => {
        const { combined } = extractRecognitionTranscript(event);
        if (!combined) return;
        setMessage(
          mergeSpeechTranscript(
            speechBaseTextRef.current,
            combined,
            WIDGET_MAX_MESSAGE_LENGTH,
          ),
        );
      };

      recognition.onerror = (event) => {
        const friendly = mapSpeechErrorToMessage(event.error);
        recognitionRef.current = null;
        setListening(false);
        if (friendly) setError(friendly);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setListening(false);
        inputRef.current?.focus();
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError("Voice input couldn’t start right now. Please type your question instead.");
    }
  }, [listening, message, stopVoiceInput]);

  const resetLocalSession = useCallback(() => {
    stopVoiceInput(true);
    postToParent({ type: "supportai:rotate-visitor-session" });
    clearLocalSession();
  }, [clearLocalSession, postToParent, stopVoiceInput]);

  useEffect(() => {
    const receiveMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== parentOrigin) return;
      if (event.data?.type === "supportai:restore-response") {
        if (event.data.requestId !== restoreRequestIdRef.current) return;
        window.clearTimeout(restoreTimerRef.current);
        if (event.data.ok !== true || !event.data.payload || typeof event.data.payload !== "object") {
          // Never fall back to an empty chat on failure: the stored conversation reference is untouched
          // and the visitor can retry or explicitly start a new conversation.
          if (event.data.status === 503) {
            setRestoreNotice("Support is temporarily unavailable. Please try again shortly to continue your conversation.");
          } else if (event.data.status === 403) {
            setRestoreNotice("This assistant isn’t available from this website.");
          } else if (event.data.status === 429) {
            setRestoreNotice("Too many requests. Please wait a moment before trying again.");
          }
          setRestoreState("failed");
          return;
        }
        const payload = event.data.payload as {
          conversation_id?: unknown;
          messages?: unknown;
          expired?: unknown;
          escalation_request_id?: unknown;
          escalation_reason?: unknown;
        };
        const restored = Array.isArray(payload.messages) ? payload.messages.flatMap((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return [];
          const row = item as Record<string, unknown>;
          if ((row.role !== "user" && row.role !== "assistant") || typeof row.content !== "string") return [];
          const sources = Array.isArray(row.sources) ? row.sources.flatMap((source) =>
            source && typeof source === "object" && !Array.isArray(source) && typeof (source as { label?: unknown }).label === "string"
              ? [{ label: (source as { label: string }).label }]
              : [],
          ) : [];
          return [{
            role: row.role,
            content: row.content,
            sources,
            ...(typeof row.request_id === "string" ? { requestId: row.request_id } : {}),
          } as ChatMessage];
        }) : [];
        const pending = readPendingQuestion(assistantId, localStorage);
        if (payload.expired === true) {
          clearPendingQuestion(assistantId, localStorage);
          setRestoreNotice("Your previous conversation has expired. Ask a question to start a new one.");
        } else if (restored.length && typeof payload.conversation_id === "string") {
          setConversationId(payload.conversation_id);
          setMessages([{ role: "assistant", content: welcomeMessage }, ...restored]);
          if (
            typeof payload.escalation_request_id === "string" &&
            !isEscalationTurnDismissed(assistantId, payload.escalation_request_id, localStorage) &&
            !readSavedHandoffAccess(assistantId)
          ) {
            setEscalatedTurnId(payload.escalation_request_id);
            const rawReason = payload.escalation_reason;
            setEscalationReason(
              rawReason === "explicit_request" ||
                rawReason === "repeated_failures" ||
                rawReason === "insufficient_evidence"
                ? rawReason
                : "insufficient_evidence",
            );
          } else {
            setEscalatedTurnId(null);
            setEscalationReason(null);
          }
        }
        if (pending && payload.expired !== true) {
          if (classifyPendingQuestion(pending, restored.map((item) => ({ role: item.role, request_id: item.requestId }))) === "answered") {
            clearPendingQuestion(assistantId, localStorage);
          } else {
            // The turn was never saved. Offer it back for an idempotent resend (same request id)
            // instead of submitting it automatically.
            retryRef.current = { requestId: pending.requestId, message: pending.message };
            setMessage((current) => current || pending.message);
            setRestoreNotice("Your last message may not have been sent. It's back in the box so you can send it again.");
          }
        }
        setRestoreState("ready");
      } else if (event.data?.type === "supportai:brand-config") {
        const nextColor = normalizeBrandColor(event.data.brand_color);
        if (nextColor) setBrandColor(nextColor);
      } else if (event.data?.type === "supportai:handoff-config") {
        if (typeof event.data.handoff_enabled === "boolean") {
          setHandoffEnabled(event.data.handoff_enabled);
          if (!event.data.handoff_enabled) {
            setEscalatedTurnId(null);
            setEscalationReason(null);
            setShowContactForm(false);
          }
        }
        if (typeof event.data.handoff_intro === "string" && event.data.handoff_intro.trim()) setHandoffIntro(event.data.handoff_intro.slice(0, 500));
      } else if (event.data?.type === "supportai:reset-session") {
        stopVoiceInput(true);
        clearLocalSession();
      } else if (event.data?.type === "supportai:widget-closed") {
        stopVoiceInput(true);
      }
    };
    window.addEventListener("message", receiveMessage);
    postToParent({ type: "supportai:ready" });
    if (!restoreRequestedRef.current) {
      restoreRequestedRef.current = true;
      requestRestore();
    }
    return () => window.removeEventListener("message", receiveMessage);
  }, [assistantId, clearLocalSession, parentOrigin, postToParent, requestRestore, stopVoiceInput, welcomeMessage]);
  const debugWidget = (stage: string, details: Record<string, string | number>) => {
    if (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
      console.debug(`[SupportAI widget] ${stage}`, details);
    }
  };

  useEffect(() => {
    messagesRef.current?.scrollTo(0, messagesRef.current.scrollHeight);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (listening) {
          stopVoiceInput(false);
        } else if (showContactForm) {
          setShowContactForm(false);
        } else {
          postToParent({ type: "supportai:close" });
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [listening, postToParent, showContactForm, stopVoiceInput]);

  useEffect(() => {
    messagesRef.current?.scrollTo(0, messagesRef.current.scrollHeight);
  }, [messages, loading, error]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (listening) stopVoiceInput(true);
    const cleanMessage = message.trim();
    if (!canSubmitWidgetMessage(cleanMessage, {
      loading,
      handoffActive: Boolean(handoffAccess),
      assistantReady: Boolean(assistantId),
      submissionPending: sendingRef.current,
    })) return;

    sendingRef.current = true;
    const requestId = retryRef.current?.message === cleanMessage ? retryRef.current.requestId : crypto.randomUUID();
    if (retryRef.current?.message !== cleanMessage) retryRef.current = null;
    setMessages((current) => [...current, { role: "user", content: cleanMessage, requestId }]);
    savePendingQuestion(assistantId, { requestId, message: cleanMessage }, localStorage);
    setMessage("");
    setError("");
    setLoading(true);
    setStreamingStarted(false);

    try {
      debugWidget("chat-send", { requestId, hasParentOrigin: parentOrigin ? 1 : 0 });
      const payload = await new Promise<{
        assistant_name?: string;
        welcome_message?: string;
        response?: string;
        conversation_id?: string;
        handoff_available?: boolean;
        escalation_reason?: EscalationReason;
        sources?: Source[];
      }>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          window.removeEventListener("message", onMessage);
          reject(new Error("The SupportAI request timed out."));
        }, WIDGET_REQUEST_TIMEOUT_MS + 1000);

        function onMessage(event: MessageEvent) {
          if (!isTrustedWidgetMessage(event.source, window.parent, event.origin, parentOrigin) ||
            event.data?.requestId !== requestId) return;
          if (event.data?.type === "supportai:chat-stream") {
            if (event.data.event === "delta" && typeof event.data.payload?.text === "string") {
              setStreamingStarted(true);
              setMessages((current) => {
                const existing = current.findIndex((item) => item.role === "assistant" && item.requestId === requestId);
                if (existing < 0) return [...current, { role: "assistant", content: event.data.payload.text, requestId }];
                return current.map((item, index) => index === existing
                  ? { ...item, content: item.content + event.data.payload.text }
                  : item);
              });
              return;
            }
            if (event.data.event === "complete" && event.data.payload && typeof event.data.payload === "object") {
              window.clearTimeout(timeout);
              window.removeEventListener("message", onMessage);
              resolve(event.data.payload as {
                assistant_name?: string; welcome_message?: string; response?: string;
                conversation_id?: string; handoff_available?: boolean;
                escalation_reason?: EscalationReason; sources?: Source[];
              });
              return;
            }
            if (event.data.event === "error") {
              window.clearTimeout(timeout);
              window.removeEventListener("message", onMessage);
              reject(new Error(typeof event.data.payload?.message === "string"
                ? event.data.payload.message
                : "The assistant response could not be completed."));
            }
            return;
          }
          if (!isWidgetChatResponse(event.data)) return;

          debugWidget("chat-response-received", { requestId, ok: event.data.ok ? 1 : 0 });
          window.clearTimeout(timeout);
          window.removeEventListener("message", onMessage);
          if (!event.data.ok) {
            reject(new Error(
              event.data.status === 429
                ? formatRateLimitMessage(event.data.retryAfterSeconds ?? null)
                : event.data.error,
            ));
            return;
          }
          resolve(event.data.payload as {
            assistant_name?: string;
            welcome_message?: string;
            response?: string;
            conversation_id?: string;
            handoff_available?: boolean;
            escalation_reason?: EscalationReason;
            sources?: Source[];
          });
        }

        window.addEventListener("message", onMessage);
        postToParent({
          type: "supportai:chat-request",
          requestId,
          assistantId,
          message: cleanMessage,
        });
      });

      const nextWelcome = typeof payload.welcome_message === "string"
        ? payload.welcome_message
        : welcomeMessage;
      if (payload.assistant_name) setAssistantName(payload.assistant_name);
      if (nextWelcome !== welcomeMessage) {
        setWelcomeMessage(nextWelcome);
        setMessages((current) =>
          current.map((item, index) =>
            index === 0 && item.role === "assistant"
              ? { ...item, content: nextWelcome }
              : item,
          ),
        );
      }
      setMessages((current) => {
        const assistant = {
          role: "assistant" as const,
          content: payload.response || "I’m sorry, I couldn’t generate a response.",
          requestId,
          sources: Array.isArray(payload.sources)
            ? payload.sources.filter((source): source is Source => Boolean(source && typeof source.label === "string"))
            : [],
        };
        const existing = current.findIndex((item) => item.role === "assistant" && item.requestId === requestId);
        return existing < 0 ? [...current, assistant] : current.map((item, index) => index === existing ? assistant : item);
      });
      if (typeof payload.conversation_id === "string") setConversationId(payload.conversation_id);
      retryRef.current = null;
      clearPendingQuestion(assistantId, localStorage);
      const shouldOfferHandoff =
        handoffEnabled &&
        (payload.handoff_available === true ||
          (payload.handoff_available === undefined &&
            isKnownAbstentionMessage(payload.response ?? "")));
      if (shouldOfferHandoff && !isEscalationTurnDismissed(assistantId, requestId, localStorage)) {
        setEscalatedTurnId(requestId);
        const rawReason = payload.escalation_reason;
        setEscalationReason(
          rawReason === "explicit_request" ||
            rawReason === "repeated_failures" ||
            rawReason === "insufficient_evidence"
            ? rawReason
            : "insufficient_evidence",
        );
        if (!contactMessage) setContactMessage(cleanMessage);
      } else {
        setEscalatedTurnId(null);
        setEscalationReason(null);
      }
    } catch (requestError) {
      retryRef.current = { requestId, message: cleanMessage };
      setMessages((current) => current.filter((item) => item.requestId !== requestId));
      setMessage(cleanMessage);
      setError(requestError instanceof Error ? requestError.message : "Unable to send your message.");
    } finally {
      sendingRef.current = false;
      setLoading(false);
      setStreamingStarted(false);
      inputRef.current?.focus();
    }
  };

  const submitContactSupport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (contactSubmitting || contactSubmittingRef.current) return;
    if (!handoffEnabled) {
      setContactNotice("Support requests are disabled for this assistant.");
      return;
    }
    const cleanEmail = contactEmail.trim();
    const cleanPhone = contactPhone.trim();
    const cleanMsg = contactMessage.trim();
    const cleanNm = contactName.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setContactNotice("Please enter a valid email address so our team can follow up.");
      return;
    }
    if (cleanPhone) {
      const digits = cleanPhone.replace(/\D/g, "");
      if (cleanPhone.length > 32 || !/^[+]?[0-9()\s.-]+$/.test(cleanPhone) || digits.length < 7 || digits.length > 15) {
        setContactNotice("Please enter a valid phone number or leave it blank.");
        return;
      }
    }
    if (!cleanMsg) {
      setContactNotice("Please enter your message or question.");
      return;
    }

    contactSubmittingRef.current = true;
    setContactSubmitting(true);
    setContactNotice("");

    try {
      const requestId = contactRequestIdRef.current ?? crypto.randomUUID();
      contactRequestIdRef.current = requestId;
      const latestUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content ?? cleanMsg;
      const transcriptPayload = messages
        .filter((m): m is ChatMessage & { role: "user" | "assistant" } => m.role === "user" || m.role === "assistant")
        .slice(-50)
        .map(({ role, content }) => ({ role, content }));

      // Submit handoff request for live support inbox (and best-effort lead sync on server)
      const payload = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          window.removeEventListener("message", onMessage);
          reject(new Error("The support request timed out. Please try again."));
        }, WIDGET_REQUEST_TIMEOUT_MS + 1000);

        function onMessage(e: MessageEvent) {
          if (!isTrustedWidgetMessage(e.source, window.parent, e.origin, parentOrigin) ||
            e.data?.type !== "supportai:handoff-response" ||
            e.data.requestId !== requestId) return;
          window.clearTimeout(timeout);
          window.removeEventListener("message", onMessage);
          if (!e.data.ok) {
            reject(
              new Error(
                typeof e.data.error === "string" && e.data.error.trim()
                  ? e.data.error
                  : "Unable to submit your support request right now.",
              ),
            );
          } else {
            resolve(e.data.payload as Record<string, unknown>);
          }
        }
        window.addEventListener("message", onMessage);
        postToParent({
          type: "supportai:handoff-request",
          requestId,
          assistantId,
          customerName: cleanNm || undefined,
          customerEmail: cleanEmail,
          ...(cleanPhone ? { customerPhone: cleanPhone } : {}),
          reason: cleanMsg,
          latestMessage: latestUserMessage.slice(0, WIDGET_MAX_MESSAGE_LENGTH),
          ...(conversationId ? { conversationId } : {}),
          transcript: transcriptPayload,
        });
      });

      if (typeof payload.handoff_id === "string" && typeof payload.access_token === "string") {
        const access = { id: payload.handoff_id, token: payload.access_token };
        setLocalHandoffAccess(access);
        saveHandoffAccess(assistantId, access, localStorage);
        setHandoffPollUnavailable(false);
        setHandoffNotice("Thanks! Your request has been sent to our support team.");
      }

      contactRequestIdRef.current = null;
      setContactPhone("");
      setEscalatedTurnId(null);
      setEscalationReason(null);
      setShowContactForm(false);
    } catch (err) {
      setContactNotice(err instanceof Error ? err.message : "Unable to send your message right now.");
    } finally {
      contactSubmittingRef.current = false;
      setContactSubmitting(false);
    }
  };

  useEffect(() => {
    if (!handoffAccess || handoffPollUnavailable) return;
    const poll = () => {
      const requestId = crypto.randomUUID();
      postToParent({
        type: "supportai:handoff-poll",
        requestId,
        handoffId: handoffAccess.id,
        accessToken: handoffAccess.token,
      });
    };
    const listener = (event: MessageEvent) => {
      if (!isTrustedWidgetMessage(event.source, window.parent, event.origin, parentOrigin) ||
        event.data?.type !== "supportai:handoff-response" ||
        completedHandoffsRef.current.has(handoffAccess.id)) return;

      const outcome = getHandoffPollOutcome({
        ok: event.data.ok === true,
        status: event.data.payload?.status,
        httpStatus: event.data.status,
      });

      if (outcome === "resolved") {
        completedHandoffsRef.current.add(handoffAccess.id);
        clearHandoffAccess(localStorage);
        setLocalHandoffAccess(null);
        setHandoffPollUnavailable(false);
        setHandoffNotice("");
        setMessages((current) => [...current, {
          role: "system",
          content: "Your support request has been resolved. You can continue chatting with our AI assistant. Human-support replies are not included in AI chat context.",
        }]);
        return;
      }

      if (outcome === "unavailable") {
        setHandoffPollUnavailable(true);
        setHandoffNotice("We couldn't verify this support request. Start a new conversation to chat with the AI assistant.");
        return;
      }

      if (outcome !== "active" || !Array.isArray(event.data.payload?.messages)) return;

      const newMessages = (event.data.payload.messages as HandoffMessage[]).filter(
        (item) => item &&
          classifyWidgetSender(item.role) === "human" &&
          typeof item.id === "string" &&
          !seenHumanMessages.includes(item.id),
      );
      if (newMessages.length) {
        setMessages((current) => [...current, ...newMessages.map((item) => ({
          role: "human" as const,
          content: item.content,
          timestamp: item.created_at,
        }))]);
        setSeenHumanMessages((current) => [...current, ...newMessages.map((item) => item.id)]);
      }
    };
    window.addEventListener("message", listener);
    poll();
    const interval = window.setInterval(poll, 15000);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("message", listener);
    };
  }, [handoffAccess, handoffPollUnavailable, parentOrigin, postToParent, seenHumanMessages]);

  const isFreshConversation =
    restoreState === "ready" &&
    !handoffAccess &&
    messages.length === 1 &&
    messages[0].role === "assistant";

  const starterPrompts = [
    "Can I return an item I already tried?",
    "How do I contact support?",
    "What does your warranty cover?",
  ];

  const handleStarterClick = (promptText: string) => {
    setMessage(promptText);
    setError("");
    inputRef.current?.focus();
  };

  return (
    <main
      className={`widget ${theme === "dark" ? "dark" : "light"}`}
      style={{
        "--widget-brand": brandColor,
        "--widget-brand-text": getBrandTextColor(brandColor),
        "--widget-brand-link": getBrandLinkColor(brandColor),
      } as React.CSSProperties}
    >
      <style>{`
        html:has(.widget), body:has(.widget) {
          height: 100%;
          margin: 0;
          overflow: hidden;
          overscroll-behavior: none;
          background: transparent;
        }
        .widget, .widget * { box-sizing: border-box; }
        .widget {
          color-scheme: light;
          --widget-bg: #f6f7f9;
          --widget-panel: #ffffff;
          --widget-elevated: #fcfcfd;
          --widget-line: #d4dae4;
          --widget-paper-line: #e4e8ef;
          --widget-ink: #12151c;
          --widget-secondary: #4c5566;
          --widget-muted: #646f82;
          --widget-tint: #eff2f7;
          --widget-tint-hover: #e5eaf3;
          --widget-human-bg: #eaf6f0;
          --widget-human-ink: #155c3c;
          --widget-interactive: var(--widget-brand-link);
          --widget-focus: var(--widget-brand-link);
          --widget-error-bg: #fdf1f0;
          --widget-error-border: rgba(180, 35, 24, .22);
          --widget-error-text: #a5241b;
          --widget-note-bg: #eef3fd;
          --widget-note-border: rgba(36, 81, 184, .18);
          --widget-note-text: #1c4299;
          --widget-wait-bg: #fbf3e7;
          --widget-wait-text: #8c5210;
          --widget-scrollbar: #c2cad8;
          --widget-card-shadow: 0 1px 2px rgba(18, 21, 28, .05), 0 4px 12px -4px rgba(18, 21, 28, .06);
          --widget-sheet-shadow: 0 -16px 40px -12px rgba(18, 21, 28, .18);
          display: flex;
          flex-direction: column;
          height: 100svh;
          height: 100dvh;
          min-height: 0;
          overflow: hidden;
          background: var(--widget-bg);
          color: var(--widget-ink);
          font: 400 .875rem/1.52 var(--font-inter, var(--font-sans-ui, ui-sans-serif, system-ui, -apple-system, sans-serif));
          letter-spacing: -0.006em;
          -webkit-font-smoothing: antialiased;
        }
        .widget.dark {
          color-scheme: dark;
          --widget-bg: #0c0e13;
          --widget-panel: #141820;
          --widget-elevated: #1b202b;
          --widget-line: #2d3444;
          --widget-paper-line: #222835;
          --widget-ink: #f1f4f9;
          --widget-secondary: #a7b1c4;
          --widget-muted: #8490a6;
          --widget-tint: #1d2330;
          --widget-tint-hover: #252c3c;
          --widget-human-bg: #152b22;
          --widget-human-ink: #9be0be;
          --widget-interactive: color-mix(in srgb, var(--widget-brand) 38%, #c7daff);
          --widget-focus: #8cb2ff;
          --widget-error-bg: #2e1918;
          --widget-error-border: rgba(255, 138, 128, .25);
          --widget-error-text: #ffaba3;
          --widget-note-bg: #16223a;
          --widget-note-border: rgba(140, 178, 255, .24);
          --widget-note-text: #b6d0ff;
          --widget-wait-bg: #2d2214;
          --widget-wait-text: #f0be7a;
          --widget-scrollbar: #363e50;
          --widget-card-shadow: 0 1px 2px rgba(0, 0, 0, .28), 0 6px 16px -6px rgba(0, 0, 0, .35);
          --widget-sheet-shadow: 0 -18px 44px -10px rgba(0, 0, 0, .55);
        }
        .widget ::selection { background: color-mix(in srgb, var(--widget-brand) 22%, transparent); color: var(--widget-ink); }
        .widget :focus-visible { outline: 2px solid var(--widget-focus); outline-offset: 2px; }

        /* Header */
        .widget .header {
          position: relative;
          display: flex;
          align-items: center;
          gap: .7rem;
          padding: .85rem .75rem .85rem .95rem;
          padding-top: calc(.85rem + env(safe-area-inset-top, 0px));
          background:
            linear-gradient(155deg, color-mix(in srgb, var(--widget-brand) 88%, #ffffff 12%) 0%, var(--widget-brand) 58%, color-mix(in srgb, var(--widget-brand) 84%, #090d16 16%) 100%);
          color: var(--widget-brand-text);
          border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
          box-shadow: 0 4px 18px -6px color-mix(in srgb, var(--widget-brand) 38%, rgba(12, 14, 19, .24));
          flex: none;
          z-index: 2;
        }
        .widget .chat-mark {
          width: 2.25rem;
          height: 2.25rem;
          display: grid;
          place-items: center;
          flex: none;
          border-radius: .68rem;
          background: color-mix(in srgb, currentColor 16%, transparent);
          border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
          box-shadow: inset 0 1px 0 color-mix(in srgb, currentColor 18%, transparent);
        }
        .widget .header-text { flex: 1; min-width: 0; }
        .widget .name {
          margin: 0;
          font-size: .95rem;
          font-weight: 660;
          letter-spacing: -0.022em;
          line-height: 1.2;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .widget .status {
          display: flex;
          align-items: center;
          gap: .38rem;
          margin: .18rem 0 0;
          font-size: .72rem;
          font-weight: 500;
          opacity: .88;
        }
        .widget .status-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #6ee7b7;
          box-shadow: 0 0 0 2px rgba(110, 231, 183, .28);
          flex: none;
        }
        .widget .header-actions { display: flex; align-items: center; gap: .18rem; }
        .widget :is(.header-btn, .close-btn) {
          display: grid;
          place-items: center;
          flex: none;
          width: 2.15rem;
          height: 2.15rem;
          border: 0;
          border-radius: .55rem;
          background: transparent;
          color: inherit;
          opacity: .9;
          cursor: pointer;
          transition: background-color 150ms ease, transform 120ms ease, opacity 150ms ease;
        }
        .widget :is(.header-btn, .close-btn):hover {
          background: color-mix(in srgb, currentColor 16%, transparent);
          opacity: 1;
        }
        .widget :is(.header-btn, .close-btn):active { transform: scale(0.92); }
        .widget :is(.header-btn, .close-btn):focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }

        /* Scrollable message region */
        .widget .messages {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          overscroll-behavior: contain;
          padding: 1rem .95rem 1.15rem;
          scrollbar-width: thin;
          scrollbar-color: var(--widget-scrollbar) transparent;
        }
        .widget .messages > * { width: min(100%, 34rem); margin-inline: auto; }

        /* Welcome card (fresh conversation) */
        .widget .welcome-card {
          background: var(--widget-panel);
          border: 1px solid var(--widget-paper-line);
          border-radius: 1rem;
          padding: 1.1rem 1.05rem;
          box-shadow: var(--widget-card-shadow);
          margin-bottom: .9rem;
          animation: widgetMsgIn 260ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .widget .welcome-badge {
          display: inline-flex;
          align-items: center;
          gap: .35rem;
          font-size: .7rem;
          font-weight: 600;
          color: var(--widget-interactive);
          background: color-mix(in srgb, var(--widget-brand) 10%, var(--widget-panel));
          border: 1px solid color-mix(in srgb, var(--widget-brand) 18%, transparent);
          padding: .22rem .55rem;
          border-radius: 999px;
          margin-bottom: .65rem;
        }
        .widget.dark .welcome-badge {
          background: color-mix(in srgb, var(--widget-brand) 22%, var(--widget-elevated));
          border-color: rgba(140, 178, 255, .24);
        }
        .widget .welcome-heading {
          margin: 0;
          font-size: 1.05rem;
          font-weight: 650;
          letter-spacing: -0.025em;
          color: var(--widget-ink);
        }
        .widget .welcome-copy {
          margin: .3rem 0 0;
          font-size: .83rem;
          line-height: 1.5;
          color: var(--widget-secondary);
        }
        .widget .starter-list {
          display: flex;
          flex-direction: column;
          gap: .4rem;
          margin-top: .85rem;
        }
        .widget .starter-chip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: .5rem;
          width: 100%;
          text-align: left;
          padding: .58rem .75rem;
          border-radius: .65rem;
          border: 1px solid var(--widget-paper-line);
          background: var(--widget-elevated);
          color: var(--widget-ink);
          font: inherit;
          font-size: .8rem;
          font-weight: 520;
          cursor: pointer;
          transition:
            background-color 150ms ease,
            border-color 150ms ease,
            color 150ms ease,
            transform 120ms ease;
        }
        .widget .starter-chip:hover {
          background: var(--widget-tint);
          border-color: color-mix(in srgb, var(--widget-brand) 35%, var(--widget-line));
          color: var(--widget-interactive);
        }
        .widget .starter-chip:active { transform: scale(0.99); }
        .widget .starter-chip svg { flex: none; color: var(--widget-interactive); opacity: .8; }

        /* Turns & Bubbles */
        .widget .turn-wrap {
          animation: widgetMsgIn 220ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .widget .message {
          width: fit-content;
          max-width: min(92%, 29rem);
          margin: 0 0 .85rem;
          padding: .68rem .9rem;
          border-radius: .95rem;
          overflow-wrap: anywhere;
          font-size: .855rem;
          line-height: 1.56;
        }
        .widget .assistant {
          border: 1px solid var(--widget-paper-line);
          border-top-left-radius: .32rem;
          background: var(--widget-panel);
          box-shadow: var(--widget-card-shadow);
        }
        .widget .human {
          border-top-left-radius: .32rem;
          border: 1px solid color-mix(in srgb, var(--widget-human-ink) 16%, transparent);
          background: var(--widget-human-bg);
          color: var(--widget-human-ink);
        }
        .widget .system {
          margin-inline: auto;
          text-align: center;
          border: 1px solid var(--widget-paper-line);
          background: var(--widget-tint);
          color: var(--widget-secondary);
          font-size: .78rem;
          padding: .5rem .78rem;
        }
        .widget .user {
          margin-left: auto;
          border-top-right-radius: .32rem;
          white-space: pre-wrap;
          background: var(--widget-brand);
          color: var(--widget-brand-text);
          box-shadow: 0 3px 10px -4px color-mix(in srgb, var(--widget-brand) 48%, rgba(12, 14, 19, .2));
        }
        .widget .sender-label {
          display: flex;
          align-items: center;
          gap: .42rem;
          margin: .15rem 0 .32rem;
          color: var(--widget-secondary);
          font-size: .74rem;
          font-weight: 620;
        }
        .widget .human-sender { color: var(--widget-human-ink); }
        .widget .sender-avatar {
          width: 1.35rem;
          height: 1.35rem;
          display: grid;
          place-items: center;
          border-radius: .42rem;
          background: var(--widget-tint);
          border: 1px solid var(--widget-paper-line);
          color: var(--widget-interactive);
          flex: none;
        }
        .widget .human-sender .sender-avatar {
          color: var(--widget-human-ink);
          background: var(--widget-human-bg);
          border-color: color-mix(in srgb, var(--widget-human-ink) 18%, transparent);
        }

        /* Markdown */
        .widget .widget-markdown { min-width: 0; overflow-wrap: anywhere; color: var(--widget-ink); }
        .widget .widget-markdown > :first-child { margin-top: 0; }
        .widget .widget-markdown > :last-child { margin-bottom: 0; }
        .widget .widget-markdown p { margin-block: .5em; color: var(--widget-ink); }
        .widget .widget-markdown :is(h1, h2, h3) { margin: .7em 0 .3em; line-height: 1.25; color: var(--widget-ink); }
        .widget .widget-markdown h1 { font-size: 1.12em; }
        .widget .widget-markdown h2 { font-size: 1.04em; }
        .widget .widget-markdown h3 { font-size: .98em; }
        .widget .widget-markdown strong { color: var(--widget-ink); font-weight: 650; }
        .widget .widget-markdown :is(ul, ol) { margin-block: .45em; padding-left: 1.3em; color: var(--widget-ink); }
        .widget .widget-markdown ul { list-style: disc; }
        .widget .widget-markdown ol { list-style: decimal; }
        .widget .widget-markdown li > p { margin: 0; }
        .widget .widget-markdown blockquote { margin-block: .55em; padding-inline-start: .7rem; border-inline-start: 2px solid var(--widget-line); color: var(--widget-secondary); }
        .widget .widget-markdown a { color: var(--widget-interactive); text-decoration: underline; text-underline-offset: .18em; }
        .widget .widget-markdown code { padding: .12em .3em; border-radius: .3rem; background: var(--widget-tint); color: var(--widget-ink); font-size: .85em; }
        .widget .widget-markdown pre { max-width: 100%; overflow-x: auto; margin-block: .6em; padding: .7rem .8rem; border-radius: .65rem; background: var(--widget-tint); border: 1px solid var(--widget-paper-line); }
        .widget .widget-markdown pre code { padding: 0; background: transparent; border: 0; }

        /* Sources */
        .widget .sources {
          margin: -.45rem 0 .95rem;
          padding: 0 .1rem;
          color: var(--widget-muted);
          font-size: .72rem;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: .3rem .35rem;
          line-height: 1.35;
        }
        .widget .sources strong { flex: none; font-weight: 620; color: var(--widget-secondary); }
        .widget .source {
          display: inline-flex;
          align-items: center;
          gap: .3rem;
          padding: .22rem .5rem;
          border-radius: .42rem;
          border: 1px solid var(--widget-paper-line);
          background: var(--widget-panel);
          color: var(--widget-ink);
          overflow-wrap: anywhere;
          max-width: 100%;
          font-weight: 500;
        }
        .widget .source svg { flex: none; color: var(--widget-interactive); }

        /* Notices & Restore */
        .widget :is(.error, .status-banner, .restore-error) {
          flex: none;
          padding: .6rem .95rem;
          font-size: .79rem;
          line-height: 1.45;
          border-top: 1px solid transparent;
        }
        .widget :is(.error, .restore-error, .contact-error) {
          background: var(--widget-error-bg);
          border-color: var(--widget-error-border);
          color: var(--widget-error-text);
        }
        .widget .status-banner {
          background: var(--widget-note-bg);
          border-color: var(--widget-note-border);
          color: var(--widget-note-text);
        }
        .widget .pending-status { background: var(--widget-wait-bg); color: var(--widget-wait-text); }
        .widget .restore-status {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: .4rem;
          padding: 2.25rem 0;
          color: var(--widget-secondary);
          font-size: .82rem;
        }
        .widget .restore-status > span:last-child { margin-left: .2rem; }
        .widget .restore-error {
          display: flex;
          flex-direction: column;
          gap: .65rem;
          margin-block: 1rem;
          padding: 1rem;
          border: 1px solid var(--widget-error-border);
          border-radius: .85rem;
        }
        .widget .restore-actions { display: flex; flex-wrap: wrap; gap: .45rem; }
        .widget .restore-actions button {
          min-height: 2.35rem;
          padding: .35rem .75rem;
          border-radius: .55rem;
          border: 1px solid currentColor;
          background: transparent;
          color: inherit;
          cursor: pointer;
          font-size: .79rem;
          font-weight: 600;
        }
        .widget .restore-actions button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }

        /* Escalation Card */
        .widget .escalation-prompt {
          margin: -.2rem 0 .95rem;
          padding: .85rem .9rem;
          border-radius: .8rem;
          border: 1px solid var(--widget-paper-line);
          border-left: 3px solid var(--widget-brand);
          background: var(--widget-panel);
          box-shadow: var(--widget-card-shadow);
          color: var(--widget-ink);
          font-size: .81rem;
          animation: widgetMsgIn 220ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .widget .escalation-prompt-text { display: block; font-weight: 500; line-height: 1.48; color: var(--widget-secondary); }
        .widget :is(.escalation-prompt-actions, .unified-contact-actions) {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: .45rem;
          margin-top: .7rem;
        }
        .widget .escalation-prompt-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: .35rem;
          min-height: 2.35rem;
          padding: .45rem .85rem;
          border: 0;
          border-radius: .6rem;
          background: var(--widget-brand);
          color: var(--widget-brand-text);
          font: inherit;
          font-size: .8rem;
          font-weight: 620;
          cursor: pointer;
          transition: opacity 150ms ease, transform 120ms ease;
        }
        .widget .escalation-prompt-btn:hover { opacity: .92; }
        .widget .escalation-prompt-btn:active { transform: scale(0.98); }
        .widget :is(.escalation-dismiss-btn, .unified-contact-actions button[type="button"]) {
          min-height: 2.35rem;
          padding: .45rem .75rem;
          border: 1px solid transparent;
          border-radius: .6rem;
          background: transparent;
          color: var(--widget-secondary);
          font: inherit;
          font-size: .8rem;
          font-weight: 560;
          cursor: pointer;
          transition: background-color 150ms ease, color 150ms ease;
        }
        .widget :is(.escalation-dismiss-btn, .unified-contact-actions button[type="button"]):hover {
          background: var(--widget-tint);
          color: var(--widget-ink);
        }

        /* Composer Dock */
        .widget .handoff-compose-note {
          flex: none;
          margin: 0;
          padding: .55rem .95rem 0;
          color: var(--widget-secondary);
          background: var(--widget-panel);
          border-top: 1px solid var(--widget-paper-line);
          font-size: .78rem;
          line-height: 1.45;
        }
        .widget .compose-region {
          flex: none;
          background: var(--widget-panel);
          border-top: 1px solid var(--widget-paper-line);
          padding: .55rem .75rem calc(.65rem + env(safe-area-inset-bottom, 0px));
        }
        .widget .contact-trigger-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: .45rem;
        }
        .widget .handoff-btn, .widget .contact-trigger-btn {
          display: inline-flex;
          align-items: center;
          gap: .4rem;
          width: fit-content;
          min-height: 1.95rem;
          padding: .28rem .58rem;
          border: 1px solid var(--widget-paper-line);
          border-radius: 999px;
          background: var(--widget-elevated);
          color: var(--widget-interactive);
          font: inherit;
          font-size: .75rem;
          font-weight: 590;
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease;
        }
        .widget .handoff-btn:hover, .widget .contact-trigger-btn:hover {
          background: var(--widget-tint);
          border-color: color-mix(in srgb, var(--widget-brand) 30%, var(--widget-line));
        }
        .widget .handoff-btn { margin: .45rem .95rem 0; }
        .widget .composer {
          display: flex;
          align-items: center;
          gap: .45rem;
          padding: .32rem .32rem .32rem .8rem;
          border: 1px solid var(--widget-line);
          border-radius: .9rem;
          background: var(--widget-bg);
          transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
        }
        .widget .composer:focus-within {
          background: var(--widget-panel);
          border-color: var(--widget-brand);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--widget-brand) 16%, transparent);
        }
        .widget .composer[data-listening="true"] {
          background: var(--widget-panel);
          border-color: var(--widget-error-text);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--widget-error-text) 16%, transparent);
        }
        .widget.dark .composer:focus-within {
          border-color: #8cb2ff;
          box-shadow: 0 0 0 3px rgba(140, 178, 255, .18);
        }
        .widget.dark .composer[data-listening="true"] {
          border-color: #ff8f86;
          box-shadow: 0 0 0 3px rgba(255, 143, 134, .2);
        }
        .widget .mic-btn {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: none;
          width: 2.2rem;
          height: 2.2rem;
          border: 0;
          border-radius: .65rem;
          background: transparent;
          color: var(--widget-secondary);
          cursor: pointer;
          transition: background-color 150ms ease, color 150ms ease, transform 120ms ease;
        }
        .widget .mic-btn:hover:not(:disabled) {
          background: var(--widget-tint);
          color: var(--widget-ink);
        }
        .widget .mic-btn:active:not(:disabled) { transform: scale(0.92); }
        .widget .mic-btn:disabled { opacity: .45; cursor: not-allowed; }
        .widget .mic-btn[data-listening="true"] {
          background: var(--widget-error-bg);
          color: var(--widget-error-text);
          animation: supportai-mic-pulse 1.5s ease-in-out infinite;
        }
        @keyframes supportai-mic-pulse {
          0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--widget-error-text) 32%, transparent); }
          50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--widget-error-text) 0%, transparent); }
        }
        .widget .composer input {
          flex: 1;
          min-width: 0;
          min-height: 2.3rem;
          border: 0;
          padding: .35rem 0;
          background: transparent;
          color: var(--widget-ink);
          font: inherit;
          font-size: .875rem;
          caret-color: var(--widget-interactive);
          outline: none;
          -webkit-appearance: none;
        }
        .widget .composer input:focus { outline: none; border: 0; box-shadow: none; }
        .widget .composer input::placeholder { color: var(--widget-muted); opacity: 1; }
        .widget .composer input:disabled { opacity: .6; cursor: not-allowed; }
        .widget .send-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: none;
          width: 2.3rem;
          height: 2.3rem;
          border: 0;
          border-radius: .68rem;
          background: var(--widget-brand);
          color: var(--widget-brand-text);
          cursor: pointer;
          transition: background-color 150ms ease, transform 120ms ease, opacity 150ms ease;
        }
        .widget .send-btn:hover:not(:disabled) {
          background: color-mix(in srgb, var(--widget-brand) 88%, #000000 12%);
        }
        .widget .send-btn:active:not(:disabled) { transform: scale(0.93); }
        .widget .send-btn:disabled {
          cursor: not-allowed;
          background: var(--widget-tint);
          color: var(--widget-muted);
        }
        .widget .compose-footnote {
          margin: .45rem 0 0;
          text-align: center;
          font-size: .68rem;
          color: var(--widget-muted);
          letter-spacing: 0.005em;
        }

        /* Contact / Handoff Form Sheet */
        .widget .unified-contact-form {
          display: flex;
          flex-direction: column;
          gap: .7rem;
          padding: .95rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px));
          border-top: 1px solid var(--widget-paper-line);
          border-top-left-radius: 1.1rem;
          border-top-right-radius: 1.1rem;
          background: var(--widget-panel);
          box-shadow: var(--widget-sheet-shadow);
          color: var(--widget-ink);
          flex: none;
          max-height: 74vh;
          max-height: 74dvh;
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-width: thin;
          scrollbar-color: var(--widget-scrollbar) transparent;
          animation: widgetSheetIn 260ms cubic-bezier(0.16, 1, 0.3, 1);
          z-index: 3;
        }
        .widget .contact-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: .5rem;
        }
        .widget .contact-heading strong {
          font-size: .98rem;
          font-weight: 660;
          letter-spacing: -0.02em;
        }
        .widget .unified-contact-form p {
          margin: 0;
          color: var(--widget-secondary);
          line-height: 1.48;
          font-size: .8rem;
        }
        .widget .unified-contact-form label {
          display: flex;
          flex-direction: column;
          gap: .3rem;
          font-weight: 590;
          font-size: .77rem;
          color: var(--widget-ink);
        }
        .widget .unified-contact-form :is(input, textarea) {
          width: 100%;
          min-width: 0;
          min-height: 2.55rem;
          padding: .55rem .72rem;
          border: 1px solid var(--widget-line);
          border-radius: .65rem;
          color: var(--widget-ink);
          background: var(--widget-bg);
          font: inherit;
          font-size: .875rem;
          font-weight: 400;
          caret-color: var(--widget-interactive);
          transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
          -webkit-appearance: none;
        }
        .widget .unified-contact-form textarea { min-height: 4.5rem; resize: vertical; line-height: 1.48; }
        .widget .unified-contact-form :is(input, textarea)::placeholder { color: var(--widget-muted); opacity: 1; }
        .widget .unified-contact-form :is(input, textarea):focus {
          outline: none;
          background: var(--widget-panel);
          border-color: var(--widget-brand);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--widget-brand) 16%, transparent);
        }
        .widget.dark .unified-contact-form :is(input, textarea):focus {
          border-color: #8cb2ff;
          box-shadow: 0 0 0 3px rgba(140, 178, 255, .18);
        }
        .widget .unified-contact-close {
          display: grid;
          place-items: center;
          width: 2rem;
          height: 2rem;
          border: 0;
          border-radius: .5rem;
          background: transparent;
          color: var(--widget-secondary);
          cursor: pointer;
          flex: none;
          transition: background-color 150ms ease, color 150ms ease;
        }
        .widget .unified-contact-close:hover { background: var(--widget-tint); color: var(--widget-ink); }
        .widget .unified-contact-actions button[type="submit"] {
          flex: 1;
          min-height: 2.6rem;
          padding: .55rem 1rem;
          border: 0;
          border-radius: .68rem;
          background: var(--widget-brand);
          color: var(--widget-brand-text);
          font: inherit;
          font-size: .84rem;
          font-weight: 630;
          cursor: pointer;
          transition: opacity 150ms ease, transform 120ms ease;
        }
        .widget .unified-contact-actions button[type="submit"]:hover:not(:disabled) { opacity: .92; }
        .widget .unified-contact-actions button[type="submit"]:active:not(:disabled) { transform: scale(0.985); }
        .widget .unified-contact-actions button[type="submit"]:disabled { opacity: .65; cursor: not-allowed; }
        .widget .contact-error {
          padding: .55rem .72rem;
          border: 1px solid var(--widget-error-border);
          border-radius: .6rem;
          font-size: .78rem;
          line-height: 1.4;
        }

        /* Typing indicator */
        .widget .typing {
          display: inline-flex;
          align-items: center;
          gap: .45rem;
          padding: .58rem .85rem;
          min-height: 2.15rem;
          color: var(--widget-secondary);
          font-size: .78rem;
        }
        .widget .typing-dots { display: inline-flex; align-items: center; gap: .26rem; }
        .widget .typing-dot {
          width: .34rem;
          height: .34rem;
          border-radius: 50%;
          background: var(--widget-interactive);
          animation: supportai-dot 1.2s ease-in-out infinite;
        }
        .widget .typing-dot:nth-child(2) { animation-delay: .16s; }
        .widget .typing-dot:nth-child(3) { animation-delay: .32s; }

        @keyframes supportai-dot {
          0%, 60%, 100% { opacity: .35; transform: translateY(0); }
          30% { opacity: 1; transform: translateY(-2.5px); }
        }
        @keyframes widgetMsgIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes widgetSheetIn {
          from { opacity: 0; transform: translateY(16px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .widget .typing-dot { animation: none; opacity: .75; }
          .widget .mic-btn[data-listening="true"] { animation: none; }
          .widget .turn-wrap,
          .widget .welcome-card,
          .widget .escalation-prompt,
          .widget .unified-contact-form { animation: none; }
          .widget * { transition-duration: 0.01ms !important; }
        }
        @media (max-width: 480px) {
          .widget .composer input,
          .widget .unified-contact-form :is(input, textarea) { font-size: 1rem; }
        }
        @media (max-width: 360px) {
          .widget .header { gap: .5rem; padding-inline: .7rem .5rem; }
          .widget .chat-mark { width: 1.95rem; height: 1.95rem; }
          .widget .messages { padding-inline: .75rem; }
        }
      `}</style>

      <header className="header">
        <span className="chat-mark" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            <path d="M9.5 11.5h5" />
          </svg>
        </span>
        <div className="header-text">
          <p className="name">{assistantName}</p>
          <p className="status">
            <span className="status-dot" aria-hidden="true" />
            {handoffAccess ? "Connected to our team" : "Replies instantly"}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="header-btn"
            title="Start new conversation"
            aria-label="Start new conversation"
            onClick={resetLocalSession}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
          <button
            type="button"
            className="header-btn theme-btn"
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="close-btn"
            aria-label="Close chat"
            onClick={() => postToParent({ type: "supportai:close" })}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </header>

      <div className="messages" ref={messagesRef} aria-live="polite">
        {restoreState === "loading" ? (
          <div className="restore-status" role="status" aria-live="polite">
            <span className="typing-dots" aria-hidden="true">
              <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
            </span>
            <span>Restoring your conversation…</span>
          </div>
        ) : restoreState === "failed" ? (
          <div className="restore-error" role="alert">
            <span>{restoreNotice || "We couldn’t load your previous conversation."}</span>
            <div className="restore-actions">
              <button type="button" onClick={requestRestore}>Try again</button>
              <button type="button" onClick={resetLocalSession}>Start a new conversation</button>
            </div>
          </div>
        ) : isFreshConversation ? (
          <div className="welcome-card">
            <span className="welcome-badge">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4z" />
              </svg>
              AI Assistant
            </span>
            <h2 className="welcome-heading">How can we help?</h2>
            <p className="welcome-copy">{messages[0].content}</p>
            <div className="starter-list" role="group" aria-label="Suggested questions">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="starter-chip"
                  onClick={() => handleStarterClick(prompt)}
                >
                  <span>{prompt}</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </button>
              ))}
            </div>
          </div>
        ) : messages.map((item, index) => (
          <div key={`${item.role}-${index}`} className="turn-wrap">
            {item.role !== "user" && (
              <div className={`sender-label ${item.role === "human" ? "human-sender" : "ai-sender"}`}>
                <span className="sender-avatar" aria-hidden="true">
                  {item.role === "human" ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                  ) : item.role === "system" ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z" /><path d="M8 12h8M8 15h5" /></svg>
                  )}
                </span>
                {item.role === "human" ? "Human Support" : item.role === "system" ? "SupportAI update" : "AI Assistant"}
              </div>
            )}
            <div className={`message ${item.role}`}>
              {item.role === "assistant" || item.role === "human" || item.role === "system" ? (
                <div className="widget-markdown">
                  <MessageContent content={item.content} />
                </div>
              ) : item.content}
            </div>
            {item.role === "assistant" && item.sources && item.sources.length > 0 && (
              <div className="sources">
                <strong>Sources</strong>
                {item.sources.map((source, sourceIndex) => (
                  <span className="source" key={`${source.label}-${sourceIndex}`}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                    </svg>
                    {source.label}
                  </span>
                ))}
              </div>
            )}
            {handoffEnabled && !handoffAccess && item.role === "assistant" && item.requestId && escalatedTurnId === item.requestId && !showContactForm && (
              <div className="escalation-prompt" role="region" aria-label="Support team recommendation">
                <span className="escalation-prompt-text">
                  {escalationReason === "explicit_request"
                    ? "Send a request to our support team below, or keep chatting with the AI assistant here."
                    : escalationReason === "repeated_failures"
                      ? "Still not finding what you need? You can send a request to our support team, or keep asking questions below."
                      : "Need more help? You can send a request to our support team, or keep chatting here."}
                </span>
                <div className="escalation-prompt-actions">
                  <button
                    type="button"
                    className="escalation-prompt-btn"
                    onClick={() => {
                      stopVoiceInput(true);
                      const lastUser = [...messages].reverse().find((m) => m.role === "user");
                      if (lastUser && !contactMessage) {
                        setContactMessage(lastUser.content.slice(0, 2000));
                      }
                      setContactNotice("");
                      setShowContactForm(true);
                    }}
                  >
                    Talk to our team
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12h14m-6-6 6 6-6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="escalation-dismiss-btn"
                    onClick={() => {
                      if (item.requestId) {
                        dismissEscalationTurn(assistantId, item.requestId, localStorage);
                      }
                      setEscalatedTurnId(null);
                      setEscalationReason(null);
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {loading && !streamingStarted && (
          <div className="message assistant typing" role="status" aria-label="Assistant is thinking" aria-live="polite">
            <span className="typing-dots" aria-hidden="true">
              <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
            </span>
            <span>Finding an answer…</span>
          </div>
        )}
      </div>

      {error && <div className="error" role="alert">{error}</div>}
      {restoreNotice && restoreState === "ready" && <div className="status-banner" role="status">{restoreNotice}</div>}
      {visibleHandoffNotice && <div className="status-banner" role="status">{visibleHandoffNotice}</div>}
      {leadNotice && <div className="status-banner" role={leadNotice.startsWith("Thanks!") ? "status" : "alert"}>{leadNotice}</div>}
      {handoffAccess && !handoffPollUnavailable && (
        <p className="handoff-compose-note" role="note">
          Messaging is paused while this human support request is active. You can continue chatting after the request is resolved.
        </p>
      )}
      {handoffAccess && (
        <button
          type="button"
          id="supportai-reset-session"
          className="handoff-btn"
          onClick={resetLocalSession}
        >
          Start new conversation
        </button>
      )}

      {handoffEnabled && showContactForm && !handoffAccess && (
        <form className="unified-contact-form" onSubmit={submitContactSupport}>
          <div className="contact-heading">
            <strong>Talk to our team</strong>
            <button
              type="button"
              onClick={() => setShowContactForm(false)}
              className="unified-contact-close"
              aria-label="Back to chat"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
          <p>{handoffIntro || "Leave a note and your email. Our team will review your question and get back to you."}</p>
          <label>
            Your name
            <input
              value={contactName}
              onChange={(e) => {
                setContactName(e.target.value);
                if (contactNotice) setContactNotice("");
              }}
              maxLength={120}
              placeholder="Jane Doe (optional)"
              autoComplete="name"
            />
          </label>
          <label>
            <span>Your email <span style={{ color: "var(--widget-error-text)" }}>*</span></span>
            <input
              value={contactEmail}
              onChange={(e) => {
                setContactEmail(e.target.value);
                if (contactNotice) setContactNotice("");
              }}
              maxLength={254}
              type="email"
              placeholder="jane@example.com"
              autoComplete="email"
              required
            />
          </label>
          <label>
            <span>Phone / WhatsApp <span style={{ color: "var(--widget-muted)", fontWeight: 400 }}>(optional)</span></span>
            <input
              value={contactPhone}
              onChange={(e) => {
                setContactPhone(e.target.value);
                if (contactNotice) setContactNotice("");
              }}
              maxLength={32}
              type="tel"
              inputMode="tel"
              placeholder="+91 98765 43210"
              autoComplete="tel"
            />
          </label>
          <label>
            <span>Message <span style={{ color: "var(--widget-error-text)" }}>*</span></span>
            <textarea
              value={contactMessage}
              onChange={(e) => {
                setContactMessage(e.target.value);
                if (contactNotice) setContactNotice("");
              }}
              maxLength={2000}
              rows={3}
              placeholder="How can our team help?"
              required
            />
          </label>
          {contactNotice && (
            <div className="contact-error" role="alert">
              {contactNotice}
            </div>
          )}
          <div className="unified-contact-actions">
            <button type="submit" disabled={contactSubmitting}>
              {contactSubmitting ? "Sending…" : "Send message"}
            </button>
            <button type="button" disabled={contactSubmitting} onClick={() => setShowContactForm(false)}>
              Back to chat
            </button>
          </div>
        </form>
      )}

      {!showContactForm && (
        <div className="compose-region">
          {handoffEnabled && !handoffAccess && !showContactForm && (
            <div className="contact-trigger-row">
              <button
                type="button"
                className="contact-trigger-btn"
                onClick={() => {
                  stopVoiceInput(true);
                  const lastUser = [...messages].reverse().find((item) => item.role === "user");
                  if (lastUser && !contactMessage) {
                    setContactMessage(lastUser.content.slice(0, 2000));
                  }
                  setContactNotice("");
                  setShowContactForm(true);
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                Talk to our team
              </button>
            </div>
          )}
          <form className="composer" data-listening={listening} onSubmit={submit}>
            <input
              ref={inputRef}
              value={message}
              onChange={(event) => {
                if (listening) stopVoiceInput(false);
                setMessage(event.target.value);
              }}
              aria-label="Message"
              autoComplete="off"
              maxLength={WIDGET_MAX_MESSAGE_LENGTH}
              placeholder={listening ? "Listening…" : "Ask a question…"}
              disabled={loading || Boolean(handoffAccess) || restoreState !== "ready"}
            />
            {speechSupported && (
              <button
                type="button"
                className="mic-btn"
                data-listening={listening}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                aria-pressed={listening}
                title={listening ? "Stop listening" : "Speak your question"}
                disabled={loading || Boolean(handoffAccess) || restoreState !== "ready"}
                onClick={toggleVoiceInput}
              >
                {listening ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <rect x="6" y="6" width="12" height="12" rx="2.5" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0" />
                    <line x1="12" y1="18" x2="12" y2="21" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                  </svg>
                )}
              </button>
            )}
            <button
              type="submit"
              className="send-btn"
              aria-label="Send message"
              disabled={!canSubmitWidgetMessage(message, {
                loading,
                handoffActive: Boolean(handoffAccess),
                assistantReady: Boolean(assistantId),
                submissionPending: restoreState !== "ready",
              })}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5m-6 6 6-6 6 6" />
              </svg>
            </button>
          </form>
          <p className="compose-footnote" role={listening ? "status" : undefined} aria-live={listening ? "polite" : undefined}>
            {listening ? "Listening… tap stop when you’re done" : "Answers from our help center"}
          </p>
        </div>
      )}
    </main>
  );
}
