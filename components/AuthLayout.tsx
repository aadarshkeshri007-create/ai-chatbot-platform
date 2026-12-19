import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { BrandMark } from "@/components/Field";
import styles from "./public-flow.module.css";

export function PublicHomeLink() {
  return (
    <Link href="/" className={styles.wordmark} aria-label="SupportAI home">
      <span aria-hidden="true"><BrandMark size={19} /></span>
      SupportAI
    </Link>
  );
}

export default function AuthLayout({
  children,
  recovery = false,
}: {
  children: React.ReactNode;
  recovery?: boolean;
}) {
  return (
    <main className={styles.auth}>
      <header className={styles.topbar}>
        <PublicHomeLink />
        <ThemeToggle />
      </header>

      <div className={styles.authGrid}>
        <section className={styles.formPane}>
          <div className={styles.formBody}>{children}</div>
        </section>

        <aside className={styles.fieldNote} aria-label={recovery ? "Account recovery tips" : "A SupportAI example"}>
          <div className={styles.noteContent}>
            <p className={styles.noteTitle}>
              {recovery ? "Get back to the conversation." : "Keep the answer close to its source."}
            </p>
            {recovery ? (
              <div className={styles.recoveryTip}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m4 7 8 6 8-6" />
                </svg>
                <div>
                  <strong>Looking for a recovery email?</strong>
                  <p>Use the address you signed up with. If the email doesn’t arrive, check your spam or junk folder.</p>
                </div>
              </div>
            ) : (
              <figure className={styles.evidence}>
                <div className={styles.evidenceBody}>
                  <p className={styles.question}>“Can I return a purifier I’ve already tried?”</p>
                  <blockquote>Yes. You can test it indoors and return it clean, with its original accessories.</blockquote>
                </div>
                <figcaption className={styles.evidenceSource}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
                    <path d="M14 3v6h6M8 13h8m-8 4h8" />
                  </svg>
                  <span><strong>Returns and refunds</strong><small>Alderwake sample handbook · page 5</small></span>
                </figcaption>
              </figure>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
