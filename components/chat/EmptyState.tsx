import Link from "next/link";
import { BrandMark } from "@/components/Field";
import styles from "./conversation.module.css";

type EmptyStateProps = {
  onSuggestionClick?: (text: string) => void;
  assistantName: string;
  welcomeMessage: string;
  suggestions: string[];
  loading: boolean;
};

export default function EmptyState({
  onSuggestionClick,
  assistantName,
  welcomeMessage,
  suggestions,
  loading,
}: EmptyStateProps) {
  return (
    <div className={styles.welcome}>
      <div className={styles.welcomeMark} aria-hidden="true">
        <BrandMark size={29} />
      </div>
      {loading ? (
        <div className={styles.welcomeSkeleton} role="status" aria-label="Loading assistant details">
          <div className="skeleton h-9 w-56 max-w-full rounded-md" />
          <div className="skeleton h-4 w-48 max-w-full rounded-md" />
        </div>
      ) : (
        <>
          <h2>Ask {assistantName}</h2>
          <p className={styles.welcomeText}>{welcomeMessage}</p>
          {onSuggestionClick && suggestions.length > 0 && (
            <div className={styles.starters}>
              <h3>Try a prompt</h3>
              <ul>
                {suggestions.map((suggestion, index) => (
                  <li key={`${index}-${suggestion}`}>
                    <button type="button" onClick={() => onSuggestionClick(suggestion)}>
                      <span>{suggestion}</span>
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12h14m-6-6 6 6-6 6" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Link href="/upload" className={styles.knowledgeLink}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6m-4 5H8m8 4H8" />
            </svg>
            Manage source documents
          </Link>
        </>
      )}
    </div>
  );
}
