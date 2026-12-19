"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PublicHomeLink } from "@/components/AuthLayout";
import ThemeToggle from "@/components/ThemeToggle";
import styles from "./public-flow.module.css";

export default function WidgetPreviewHost({ assistantId }: { assistantId: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const validAssistantId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assistantId);

  useEffect(() => {
    if (!validAssistantId) return;
    const script = document.createElement("script");
    script.src = `${window.location.origin}/widget.js`;
    script.dataset.assistantId = assistantId;
    script.defer = true;
    script.onload = () => setStatus("ready");
    script.onerror = () => setStatus("failed");
    document.body.appendChild(script);
    return () => {
      script.remove();
      document.querySelector('[data-supportai-widget]')?.remove();
    };
  }, [assistantId, validAssistantId]);

  return (
    <main className={`${styles.publicPage} ${styles.previewPage}`}>
      <header className={styles.topbar}>
        <PublicHomeLink />
        <ThemeToggle />
      </header>
      <div className={styles.previewLayout}>
        <section className={styles.previewSurface} aria-labelledby="preview-heading">
          <Link href="/install" className={styles.previewBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5m7-7-7 7 7 7" />
            </svg>
            Back to installation
          </Link>
          <h1 className={styles.contentTitle} id="preview-heading">Widget preview</h1>
          {validAssistantId ? (
            <>
              <p className={styles.publicText}>Open the chat button at the bottom right to try the same widget your customers will see.</p>
              {status === "failed" ? (
                <p className={styles.previewError} role="alert">The widget couldn’t load. Refresh this page to try again.</p>
              ) : (
                <p className={styles.previewStatus} role="status" data-loading={status === "loading"}>
                  <span aria-hidden="true" />
                  {status === "loading" ? "Loading the widget…" : "Widget loaded"}
                </p>
              )}
            </>
          ) : (
            <p className={styles.publicText}>Open the preview from your installation page to load your assistant.</p>
          )}
        </section>
      </div>
    </main>
  );
}
