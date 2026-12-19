import type { Message } from "@/types/message";
import MessageContent from "./MessageContent";
import { useRef, useState } from "react";
import type { FeedbackType } from "@/lib/testing-playground";
import { submitFeedbackOnce } from "@/lib/answer-feedback";
import { getMessageCitationChips } from "@/lib/message-citations";
import { BrandMark } from "@/components/Field";
import CitationDrawer, { type CitationDrawerTarget } from "./CitationDrawer";
import styles from "./conversation.module.css";

type MessageBubbleProps = {
  message: Message;
  question?: Message;
  assistantName: string;
  onFeedback?: (assistant: Message, question: Message, type: FeedbackType, category?: string) => Promise<void>;
};

const feedbackCategories = [
  ["missing_knowledge", "Missing knowledge"],
  ["incorrect_answer", "Incorrect answer"],
  ["irrelevant_sources", "Irrelevant sources"],
  ["formatting_clarity", "Formatting or clarity"],
  ["other", "Other"],
];

const feedbackChoices = [
  ["helpful", "Helpful"],
  ["not_helpful", "Not helpful"],
  ["report_issue", "Report issue"],
] as const;

export default function MessageBubble({ message, question, assistantName, onFeedback }: MessageBubbleProps) {
  const [category, setCategory] = useState("missing_knowledge");
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [activeCitation, setActiveCitation] = useState<CitationDrawerTarget | null>(null);
  const submittingRef = useRef(false);
  const isUser = message.role === "user";
  const citations = getMessageCitationChips(message);

  const sendFeedback = async (type: FeedbackType) => {
    if (!question || !onFeedback || submittingRef.current || saved) return;
    setSubmitting(true);
    setError("");
    const result = await submitFeedbackOnce(submittingRef, () =>
      onFeedback(message, question, type, type === "helpful" ? undefined : category),
    );
    if (result.status === "saved") {
      setSaved(true);
    } else if (result.status === "failed") {
      setError(result.error instanceof Error ? result.error.message : "Unable to save feedback.");
    }
    setSubmitting(false);
  };

  return (
    <article
      className={`${styles.turn} ${isUser ? styles.userTurn : styles.assistantTurn}`}
      aria-label={isUser ? "Your question" : "Assistant response"}
    >
      <div className={styles.turnLabel}>
        {!isUser && <span className={styles.assistantMark}><BrandMark size={17} /></span>}
        {isUser ? "You" : assistantName}
      </div>
      <div className={styles.turnContent}>
        <MessageContent content={message.content} normalize={!isUser} />

        {!isUser && message.id !== "new-chat" && message.content && (message.retrievalState || citations.length > 0) && (
          <div className={styles.answerDetails}>
            {citations.length > 0 ? (
              <div className={styles.sources}>
                <p>Sources</p>
                <ul aria-label="Answer sources">
                  {citations.map((citation) => (
                    <li key={citation.key}>
                      {citation.chunkId ? (
                        <button
                          type="button"
                          className={`${styles.citation} ${styles.citationButton}`}
                          aria-haspopup="dialog"
                          onClick={() =>
                            setActiveCitation({
                              chunkId: citation.chunkId!,
                              label: citation.label,
                              fileName: citation.fileName,
                              chunkIndex: citation.chunkIndex,
                            })
                          }
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6" />
                          </svg>
                          <span>{citation.label}</span>
                        </button>
                      ) : (
                        <span className={styles.citation}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6" />
                          </svg>
                          <span>{citation.label}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className={styles.noSource}>No supporting source was cited for this answer.</p>
            )}

            {question && onFeedback && (
              <div className={styles.rate}>
                {!saved ? <>
                  <select
                    aria-label="Feedback category"
                    value={category}
                    disabled={submitting}
                    onChange={(event) => setCategory(event.target.value)}
                    className="harbor-select"
                  >
                    {feedbackCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  {feedbackChoices.map(([type, label]) => (
                    <button type="button" key={type} disabled={submitting} onClick={() => void sendFeedback(type)}>
                      {label}
                    </button>
                  ))}
                </> : (
                  <span role="status" className="inline-flex items-center gap-1.5 font-medium text-[var(--success)]">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    Feedback recorded
                  </span>
                )}
                {submitting && <span role="status">Saving feedback…</span>}
              </div>
            )}

            {error && <p role="alert" className={styles.rateError}>{error}</p>}
          </div>
        )}
      </div>
      <CitationDrawer target={activeCitation} onClose={() => setActiveCitation(null)} />
    </article>
  );
}
