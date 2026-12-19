import Link from "next/link";
import { PublicHomeLink } from "@/components/AuthLayout";
import ThemeToggle from "@/components/ThemeToggle";
import styles from "@/components/public-flow.module.css";

export default function NotFound() {
  return (
    <main className={styles.publicPage}>
      <header className={styles.topbar}>
        <PublicHomeLink />
        <ThemeToggle />
      </header>
      <div className={styles.centerContent}>
        <p className={styles.pageIndex}>Error 404</p>
        <h1 className={styles.pageDisplay}>This page is missing.</h1>
        <p className={styles.publicText}>The link may have changed, or the page may have moved. You can start again from the SupportAI homepage.</p>
        <Link href="/" className={styles.actionLink}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5m7-7-7 7 7 7" />
          </svg>
          Back to SupportAI
        </Link>
      </div>
    </main>
  );
}
