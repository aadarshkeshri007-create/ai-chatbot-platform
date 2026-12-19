"use client";

import { useEffect } from "react";
import Link from "next/link";
import Button from "@/components/Button";
import { BrandMark } from "@/components/Field";

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[app.error]", error.digest ?? error.name);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-6 py-16 text-center">
      <div className="workspace-surface flex w-full max-w-md flex-col items-center gap-5 p-8">
        <span
          className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-control)] bg-[var(--accent-soft)] text-[var(--accent-link)]"
          aria-hidden="true"
        >
          <BrandMark size={24} />
        </span>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
            Something went wrong
          </h1>
          <p className="text-sm leading-6 text-[var(--text-secondary)]">
            An unexpected error interrupted this page. Try loading it again, or return to your workspace.
          </p>
          {error.digest && (
            <p className="pt-1 font-mono text-xs text-[var(--text-muted)]">
              Reference: {error.digest}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button variant="primary" size="sm" onClick={() => unstable_retry()}>
            Try again
          </Button>
          <Link
            href="/overview"
            className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            Go to Overview
          </Link>
        </div>
      </div>
    </main>
  );
}
