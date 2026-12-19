"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/Button";

export type CitationDrawerTarget = {
  chunkId: string;
  label: string;
  fileName: string;
  chunkIndex?: number;
};

type ChunkPayload = {
  id: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  fileName: string;
  fileType: string | null;
  processedAt: string | null;
  totalChunks: number | null;
};

type CitationDrawerProps = {
  target: CitationDrawerTarget | null;
  onClose: () => void;
};

export default function CitationDrawer({ target, onClose }: CitationDrawerProps) {
  const [chunk, setChunk] = useState<ChunkPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!target) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = originalOverflow;
      previousFocusRef.current?.focus();
    };
  }, [target, onClose]);

  useEffect(() => {
    if (!target) return;
    let active = true;
    const controller = new AbortController();

    Promise.resolve().then(() => {
      if (!active) return;
      setChunk(null);
      setError("");
      setCopied(false);
      setLoading(true);
    });

    fetch(`/api/documents/chunks/${encodeURIComponent(target.chunkId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          chunk?: ChunkPayload;
          error?: string;
        } | null;
        if (!response.ok || !payload?.chunk) {
          throw new Error(payload?.error || "Unable to load this source excerpt.");
        }
        if (active) setChunk(payload.chunk);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load this source excerpt.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [target, attempt]);

  if (!target) return null;

  const handleCopy = async () => {
    if (!chunk?.content) return;
    try {
      await navigator.clipboard.writeText(chunk.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0f1116]/45 backdrop-blur-[2px] animate-reveal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="citation-drawer-title"
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-6 py-5">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--accent-link)]">Source passage</p>
            <h2
              id="citation-drawer-title"
              className="mt-1 truncate text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {chunk?.fileName ?? target.fileName}
            </h2>
            <p className="mt-1 font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {chunk
                ? `Section ${chunk.chunkIndex + 1}${chunk.totalChunks ? ` of ${chunk.totalChunks}` : ""}${chunk.processedAt ? ` · Indexed ${new Date(chunk.processedAt).toLocaleDateString()}` : ""}`
                : Number.isInteger(target.chunkIndex)
                  ? `Section ${target.chunkIndex! + 1}`
                  : "Indexed chunk"}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close source passage drawer"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-[var(--border)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
          {loading ? (
            <div className="space-y-3" role="status" aria-label="Loading source excerpt">
              <div className="skeleton h-4 w-3/4 rounded" />
              <div className="skeleton h-4 w-full rounded" />
              <div className="skeleton h-4 w-11/12 rounded" />
              <div className="skeleton h-4 w-2/3 rounded" />
              <div className="skeleton h-4 w-5/6 rounded" />
            </div>
          ) : error ? (
            <div role="alert" className="rounded-[var(--radius-panel)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] p-5 text-sm text-[var(--error)]">
              <p>{error}</p>
              <Button
                size="sm"
                variant="danger"
                className="mt-3"
                onClick={() => setAttempt((current) => current + 1)}
              >
                Retry
              </Button>
            </div>
          ) : chunk ? (
            <div className="space-y-4">
              <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--background)] p-5">
                <p className="whitespace-pre-wrap text-sm leading-7 text-[var(--text-primary)]">
                  {chunk.content}
                </p>
              </div>
              <p className="text-xs leading-5 text-[var(--text-muted)]">
                This is the exact indexed passage retrieved from your knowledge base when grounding the assistant reply.
              </p>
            </div>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--background)]/60 px-6 py-4">
          <Link
            href="/upload"
            onClick={onClose}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] text-xs font-semibold text-[var(--accent-link)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            Manage knowledge base
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </Link>
          <div className="flex items-center gap-2">
            {chunk && (
              <Button size="sm" variant="secondary" onClick={() => void handleCopy()}>
                {copied ? "Copied" : "Copy excerpt"}
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
