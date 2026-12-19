"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  getOnboardingProgress,
  getOnboardingSteps,
  isOnboardingDismissed,
  persistOnboardingDismissal,
  type OnboardingState,
} from "@/lib/onboarding";

const emptyState: OnboardingState = {
  hasProcessedKnowledge: false,
  hasSuccessfulAssistantTest: false,
  hasVerifiedWidgetInstall: false,
};

function getLocalStorageSafely(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export default function OnboardingChecklist() {
  const [state, setState] = useState(emptyState);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        if (!cancelled) setReady(true);
        return;
      }
      if (!cancelled) {
        setAccountId(user.id);
        const storage = getLocalStorageSafely();
        setDismissed(storage ? isOnboardingDismissed(user.id, storage) : false);
      }

      const [{ count: processedCount }, { data: conversations }] = await Promise.all([
        supabase.from("documents").select("id", { count: "exact", head: true }).eq("status", "processed"),
        supabase.from("conversations").select("id").eq("is_test", true).order("updated_at", { ascending: false }).limit(100),
      ]);

      const conversationIds = (conversations ?? []).map((conversation) => conversation.id);
      let hasSuccessfulAssistantTest = false;
      if (conversationIds.length > 0) {
        const { data: assistantMessages } = await supabase
          .from("messages")
          .select("id")
          .in("conversation_id", conversationIds)
          .eq("role", "assistant")
          .limit(1);
        hasSuccessfulAssistantTest = Boolean(assistantMessages?.length);
      }

      const installationResponse = await fetch("/api/widget-installation/status", { cache: "no-store" });
      const installation = installationResponse.ok
        ? ((await installationResponse.json()) as { verified?: boolean })
        : null;
      if (!cancelled) {
        setState({
          hasProcessedKnowledge: (processedCount ?? 0) > 0,
          hasSuccessfulAssistantTest,
          hasVerifiedWidgetInstall: installation?.verified === true,
        });
        setReady(true);
      }
    };
    void load().catch(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) return null;
  const steps = getOnboardingSteps(state);
  const progress = getOnboardingProgress(state);
  if (dismissed && progress === 100) return null;

  const dismissCompletedChecklist = () => {
    const storage = getLocalStorageSafely();
    if (accountId && progress === 100 && storage && persistOnboardingDismissal(accountId, storage)) {
      setDismissed(true);
    }
  };

  if (!expanded) {
    return (
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)]/70 px-3 py-1 sm:gap-3 sm:px-6 sm:py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${progress === 100 ? "bg-[var(--success)]" : "bg-[var(--brass)]"}`}
          />
          <span className="text-xs font-medium text-[var(--text-primary)] tabular-nums">
            {progress === 100 ? "Workspace ready" : `Setup · ${progress}%`}<span className="hidden sm:inline">{progress === 100 ? " · 100%" : " complete"}</span>
          </span>
          <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-[var(--surface-muted)] sm:block" aria-hidden="true">
            <div
              className="h-full origin-left rounded-full bg-[var(--accent)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={{ transform: `scaleX(${Math.max(progress, 4) / 100})` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-expanded={false}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--accent-link)] transition-colors hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] sm:min-h-8"
        >
          <span>{progress === 100 ? "View steps" : "Review steps"}</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="onboarding-heading"
      className="workspace-surface animate-panel-pop mx-4 mt-3 p-4 sm:mx-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="onboarding-heading" className="text-sm font-semibold text-[var(--text-primary)]">
            Get your assistant ready
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
            {progress}% complete · based on processed knowledge, saved test replies, and a verified widget load.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Hide setup checklist"
            onClick={() => setExpanded(false)}
            className="cursor-pointer rounded-[var(--radius-control)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            Hide
          </button>
          {progress === 100 && accountId && (
            <button
              type="button"
              aria-label="Dismiss completed setup checklist"
              title="Dismiss completed setup checklist"
              onClick={dismissCompletedChecklist}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left"
          style={{ transform: `scaleX(${progress / 100})` }}
        />
      </div>

      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map((step) => (
          <li key={step.id}>
            <Link
              href={step.href}
              className="flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)]/55 px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-[border-color,background-color] duration-150 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
            >
              {step.complete ? (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]" aria-hidden="true">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
              ) : (
                <span className="h-5 w-5 shrink-0 rounded-full border border-[var(--border-strong)]" aria-hidden="true" />
              )}
              <span className="min-w-0 truncate">{step.label}</span>
              {step.complete && <span className="ml-auto text-[11px] font-medium text-[var(--success)]">Done</span>}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
