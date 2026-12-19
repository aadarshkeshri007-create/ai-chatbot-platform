"use client";

import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import styles from "./conversation.module.css";

type ChatInputProps = {
  message: string;
  setMessage: Dispatch<SetStateAction<string>>;
  onSend: () => void;
  loading: boolean;
  disabled?: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

const MIN_HEIGHT = 48;
const MAX_HEIGHT = 160;

export default function ChatInput({
  message,
  setMessage,
  onSend,
  loading,
  disabled = false,
  inputRef,
}: ChatInputProps) {
  const adjustHeight = useCallback(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const contentHeight = textarea.scrollHeight;
    textarea.style.height = `${Math.min(Math.max(contentHeight, MIN_HEIGHT), MAX_HEIGHT)}px`;
    textarea.style.overflowY = contentHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [inputRef]);

  useEffect(() => {
    adjustHeight();
  }, [message, adjustHeight]);

  useEffect(() => {
    window.addEventListener("resize", adjustHeight);
    return () => window.removeEventListener("resize", adjustHeight);
  }, [adjustHeight]);

  const waiting = useRef(loading);
  useEffect(() => {
    if (waiting.current && !loading && !disabled && document.activeElement === document.body) {
      inputRef.current?.focus({ preventScroll: true });
    }
    waiting.current = loading;
  }, [disabled, inputRef, loading]);

  const canSend = Boolean(message.trim()) && !loading && !disabled;

  return (
    <footer className={styles.composerDock}>
      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) onSend();
        }}
      >
        <div className={styles.editor}>
          <label className="sr-only" htmlFor="chat-message-input">Ask a question</label>
          <textarea
            ref={inputRef}
            id="chat-message-input"
            placeholder="Ask a question…"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (canSend) onSend();
            }}
            disabled={disabled || loading}
            rows={1}
            aria-describedby="chat-composer-help"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label={loading && !disabled ? "Waiting for reply" : "Send message"}
          >
            {loading && !disabled ? (
              <svg className={styles.spinner} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" opacity="0.28" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5m-6 6 6-6 6 6" />
              </svg>
            )}
            <span>{loading && !disabled ? "Waiting" : "Send"}</span>
          </button>
        </div>
        <div id="chat-composer-help" className={styles.composerHelp}>
          <span>Test messages stay separate from visitor conversations.</span>
          <span className={styles.shortcuts}><kbd>Enter</kbd> to send <span aria-hidden="true">·</span> <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line</span>
        </div>
      </form>
    </footer>
  );
}
