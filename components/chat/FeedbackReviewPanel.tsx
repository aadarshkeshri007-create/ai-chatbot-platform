"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, StatusBadge } from "@/components/Field";

type Draft = {
  id: string;
  draft_question: string;
  draft_answer: string;
  reason: string;
  source_refs: Array<{ label: string; chunk_index?: number }>;
  status: string;
  processing_error?: string | null;
  document_id?: string | null;
};

type Item = {
  id: string;
  feedback_type: string;
  category: string | null;
  comment: string | null;
  original_question: string;
  original_answer: string;
  source_refs: Array<{ label: string; chunk_index?: number }>;
  draft: Draft | null;
};

function DraftReview({ item, onChanged }: { item: Item; onChanged: () => void }) {
  const [question, setQuestion] = useState(item.draft?.draft_question ?? item.original_question);
  const [answer, setAnswer] = useState(item.draft?.draft_answer ?? item.original_answer);
  const [reason, setReason] = useState(item.draft?.reason ?? [item.category, item.comment].filter(Boolean).join(": "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const draft = item.draft;

  const save = async (action: "save" | "approve") => {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/chat/faq-drafts/${draft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, question, answer, reason }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        documentId?: string;
        status?: string;
      } | null;
      if (!response.ok) throw new Error(result?.error || "Unable to update this FAQ draft.");
      if (action === "approve" && result?.documentId) {
        setNotice("Approved. Processing the FAQ through the knowledge pipeline…");
        const processResponse = await fetch("/api/documents/process", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ documentId: result.documentId }),
        });
        const processResult = (await processResponse.json().catch(() => null)) as { error?: string } | null;
        if (!processResponse.ok) {
          throw new Error(processResult?.error || "Approved, but knowledge processing failed. Retry from Knowledge Base.");
        }
        setNotice("FAQ processed and added to searchable knowledge.");
      } else {
        setNotice("Draft saved for review. It is not active knowledge.");
      }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update this FAQ draft.");
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-2.5 border-t border-[var(--border)] pt-3">
      <div>
        <p className="text-[11px] font-medium text-[var(--text-muted)]">Original question</p>
        <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--text-primary)]">{item.original_question}</p>
      </div>
      <div>
        <p className="text-[11px] font-medium text-[var(--text-muted)]">Reported answer</p>
        <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{item.original_answer}</p>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        Issue: {item.category || "Not categorized"}
        {item.comment ? ` · ${item.comment}` : ""}
      </p>
      {item.source_refs?.length > 0 && (
        <p className="text-xs text-[var(--text-secondary)]">
          Sources:{" "}
          {item.source_refs
            .map((source) => `${source.label}${Number.isInteger(source.chunk_index) ? ` (section ${source.chunk_index! + 1})` : ""}`)
            .join(", ")}
        </p>
      )}

      {!draft && item.feedback_type !== "helpful" ? (
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const response = await fetch(`/api/chat/feedback/${item.id}/draft`, { method: "POST" });
              const result = (await response.json().catch(() => null)) as { error?: string } | null;
              if (!response.ok) throw new Error(result?.error || "Unable to create FAQ draft.");
              onChanged();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Unable to create FAQ draft.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Creating…" : "Create FAQ draft"}
        </Button>
      ) : draft ? (
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-primary)]">Editable FAQ draft</p>
            <StatusBadge tone={draft.status === "failed" ? "error" : draft.status === "approved" ? "success" : "brass"}>
              {draft.status.replaceAll("_", " ")}
            </StatusBadge>
          </div>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Question
            <input
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              disabled={!["pending_review", "failed"].includes(draft.status)}
              maxLength={8000}
              className={`${FIELD_CONTROL_CLASS} mt-1 min-h-10 py-2`}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Answer
            <textarea
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              disabled={!["pending_review", "failed"].includes(draft.status)}
              maxLength={8000}
              rows={3}
              className={`${FIELD_CONTROL_CLASS} mt-1 py-2`}
            />
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Review note
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={!["pending_review", "failed"].includes(draft.status)}
              maxLength={2000}
              rows={2}
              className={`${FIELD_CONTROL_CLASS} mt-1 py-2`}
            />
          </label>
          {draft.processing_error && (
            <p className="text-xs text-[var(--error)]">{draft.processing_error}</p>
          )}
          {item.feedback_type !== "helpful" &&
          (draft.status === "pending_review" || draft.status === "failed" || draft.status === "approved") ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {(draft.status === "pending_review" || draft.status === "failed") && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save("save")}>
                  Save draft
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                disabled={answer.trim().length < 10}
                onClick={() => void save("approve")}
              >
                {busy
                  ? "Processing…"
                  : draft.status === "approved"
                    ? "Retry approval"
                    : "Approve and process"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-[var(--text-muted)]">
          FAQ drafts are available for feedback that reports an issue.
        </p>
      )}

      {notice && (
        <p role="status" className="text-xs font-medium text-[var(--success)]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--error)]">
          {error}
        </p>
      )}
    </div>
  );
}

export default function FeedbackReviewPanel() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const containerRef = useRef<HTMLElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/chat/feedback");
      const result = (await response.json().catch(() => null)) as { items?: Item[]; error?: string } | null;
      if (!response.ok || !result?.items) throw new Error(result?.error || "Unable to load feedback.");
      setItems(result.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load feedback.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onOutside);
    };
  }, [open]);

  return (
    <section ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={open ? "Hide feedback and FAQ review" : "Open feedback and FAQ review"}
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void refresh();
        }}
        className="flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-control)] transition-[background-color,border-color,transform] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
      >
        <span className="hidden sm:inline">Feedback & FAQ review</span>
        <span className="sm:hidden">FAQ review</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`text-[var(--text-secondary)] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="surface-elevated animate-panel-pop absolute right-0 top-full z-20 mt-2 max-h-[70dvh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto p-4 scrollbar-thin">
          {loading && (
            <div role="status" className="space-y-2 py-2">
              <div className="skeleton h-4 w-2/3 rounded" />
              <div className="skeleton h-14 w-full rounded-[var(--radius-control)]" />
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs text-[var(--error)]">
              {error}{" "}
              <button type="button" onClick={() => void refresh()} className="cursor-pointer underline">
                Retry
              </button>
            </p>
          )}
          {!loading && !error && items.length === 0 && (
            <p className="py-2 text-xs leading-5 text-[var(--text-secondary)]">
              Feedback you submit on test answers will appear here for review and FAQ drafting.
            </p>
          )}
          <div className="space-y-3">
            {items.map((item) => (
              <article
                key={item.id}
                className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={item.feedback_type === "helpful" ? "success" : "brass"}>
                    {item.feedback_type.replaceAll("_", " ")}
                  </StatusBadge>
                  {item.category && (
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {item.category.replaceAll("_", " ")}
                    </span>
                  )}
                </div>
                <DraftReview item={item} onChanged={() => void refresh()} />
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
