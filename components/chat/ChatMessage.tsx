import type { Message } from "@/types/message";
import MessageBubble from "@/components/chat/MessageBubble";
import TypingIndicator from "@/components/chat/TypingIndicator";
import EmptyState from "@/components/chat/EmptyState";
import styles from "./conversation.module.css";

type ChatMessagesProps = {
  messages: Message[];
  messagesContainerRef: React.RefObject<HTMLElement | null>;
  onScroll: () => void;
  loading: boolean;
  onSuggestionClick?: (text: string) => void;
  assistantName: string;
  welcomeMessage: string;
  suggestions: string[];
  assistantSettingsLoading: boolean;
  restoring: boolean;
  setup?: React.ReactNode;
  onFeedback?: (assistant: Message, question: Message, type: "helpful" | "not_helpful" | "report_issue", category?: string) => Promise<void>;
};

export default function ChatMessages({
  messages,
  messagesContainerRef,
  onScroll,
  loading,
  onSuggestionClick,
  assistantName,
  welcomeMessage,
  suggestions,
  assistantSettingsLoading,
  restoring,
  setup,
  onFeedback,
}: ChatMessagesProps) {
  // Determine if this is a "new chat" empty state:
  // single welcome message from assistant
  const isNewChat =
    messages.length === 1 &&
    messages[0].role === "assistant" &&
    messages[0].id === "new-chat";

  // Determine if the AI is currently streaming:
  // loading + last message is an empty assistant message
  const isStreaming =
    loading &&
    messages.length > 0 &&
    messages[messages.length - 1].role === "assistant" &&
    messages[messages.length - 1].content === "";

  let priorQuestion: Message | undefined;
  const questions: (Message | undefined)[] = [];
  for (const item of messages) {
    if (item.role === "user") priorQuestion = item;
    questions.push(priorQuestion);
  }

  return (
    <section
      ref={messagesContainerRef}
      onScroll={onScroll}
      className={styles.scroll}
      aria-label="Test conversation"
    >
      {setup}
      {restoring ? (
        <div className={styles.transcript} role="status" aria-label="Loading conversation">
          <div className="skeleton ml-auto h-12 w-2/5 rounded-xl" />
          <div className="skeleton h-24 w-3/4 rounded-xl" />
        </div>
      ) : isNewChat ? (
        <EmptyState
          assistantName={assistantName}
          welcomeMessage={welcomeMessage}
          suggestions={suggestions}
          loading={assistantSettingsLoading}
          onSuggestionClick={onSuggestionClick}
        />
      ) : messages.length === 0 ? (
        <div className={styles.welcome}>
          <h2>No messages yet</h2>
          <p className={styles.welcomeText}>Ask a question to continue this test conversation.</p>
        </div>
      ) : (
        <div className={styles.transcript} role="log" aria-label="Conversation messages" aria-live="polite" aria-busy={loading}>
          {messages.map((message, index) => {
            // Skip rendering the empty placeholder if we're showing the indicator
            if (
              isStreaming &&
              message === messages[messages.length - 1] &&
              message.content === ""
            ) {
              return null;
            }
            return <MessageBubble key={message.id} message={message} question={questions[index]} assistantName={assistantName} onFeedback={loading ? undefined : onFeedback} />;
          })}

          {isStreaming && <TypingIndicator />}
        </div>
      )}
    </section>
  );
}
