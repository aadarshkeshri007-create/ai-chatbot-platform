import { BrandMark } from "@/components/Field";
import styles from "./conversation.module.css";

export default function TypingIndicator() {
  return (
    <div className={styles.typing} role="status">
      <span className={styles.assistantMark}><BrandMark size={17} /></span>
      <span>Working on a reply…</span>
    </div>
  );
}
