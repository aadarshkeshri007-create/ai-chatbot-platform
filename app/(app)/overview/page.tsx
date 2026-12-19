"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import Button from "@/components/Button";
import { StatusBadge } from "@/components/Field";

type DailyBucket = {
  date: string;
  label: string;
  conversations: number;
  handoffs: number;
  leads: number;
};

type OverviewPayload = {
  assistantName: string;
  businessName: string;
  widgetVerified: boolean;
  conversations: { total: number; live: number; test: number };
  grounding: { totalAssistantReplies: number; citedAssistantReplies: number; citedRate: number | null };
  documents: { total: number; processed: number; pending: number; failed: number; chunks: number };
  handoffs: { total: number; open: number; inProgress: number; waiting: number; resolved: number; archived: number };
  leads: { available: boolean; total: number; acknowledged: number; pending: number; failed: number; uncertain: number };
  feedback: {
    helpful: number;
    notHelpful: number;
    reported: number;
    recentFlagged: {
      id: string;
      type: string;
      category: string | null;
      comment: string | null;
      conversationId: string;
      createdAt: string;
    }[];
  };
  dailyActivity: DailyBucket[];
};

const CATEGORY_LABELS: Record<string, string> = {
  missing_knowledge: "Missing knowledge",
  incorrect_answer: "Incorrect answer",
  irrelevant_sources: "Irrelevant sources",
  formatting_clarity: "Formatting",
  other: "Other",
};

function StatTile({
  label,
  value,
  meta,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  meta: string;
  tone?: "neutral" | "accent" | "brass" | "success" | "error";
}) {
  const dotClass =
    tone === "accent"
      ? "bg-[var(--accent)]"
      : tone === "brass"
        ? "bg-[var(--brass)]"
        : tone === "success"
          ? "bg-[var(--success)]"
          : tone === "error"
            ? "bg-[var(--error)]"
            : "bg-[var(--text-muted)]";

  return (
    <div className="workspace-surface flex flex-col justify-between gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
      </div>
      <p className="text-[2rem] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
        {value}
      </p>
      <p className="text-xs text-[var(--text-muted)]">{meta}</p>
    </div>
  );
}

export default function OverviewPage() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/overview", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as (OverviewPayload & { error?: string }) | null;
      if (!response.ok || !payload || typeof payload.conversations !== "object") {
        throw new Error(payload?.error || "Unable to load workspace metrics.");
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load workspace metrics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/overview", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as (OverviewPayload & { error?: string }) | null;
        if (!response.ok || !payload || typeof payload.conversations !== "object") {
          throw new Error(payload?.error || "Unable to load workspace metrics.");
        }
        if (active) setData(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load workspace metrics.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const maxDaily = data
    ? Math.max(1, ...data.dailyActivity.map((d) => d.conversations + d.handoffs + d.leads))
    : 1;

  const activeHandoffs = data ? data.handoffs.open + data.handoffs.inProgress + data.handoffs.waiting : 0;

  return (
    <PageFrame>
      <div className="mx-auto max-w-6xl">
        <PageHeader
          title="Overview"
          description="Live workspace activity, grounding quality, open handoffs, and lead sync health."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
                {loading ? "Refreshing…" : "Refresh"}
              </Button>
              <Link
                href="/upload"
                className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] bg-[var(--accent)] px-3.5 text-xs font-semibold text-white shadow-[var(--shadow-control)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
              >
                Add knowledge
              </Link>
            </div>
          }
        />

        {error && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-4 py-3 text-sm text-[var(--error)]">
            <p>{error}</p>
            <Button size="sm" variant="danger" onClick={() => void load()}>Retry</Button>
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-6" role="status" aria-label="Loading overview metrics">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton h-32 rounded-[var(--radius-panel)]" />
              ))}
            </div>
            <div className="skeleton h-64 rounded-[var(--radius-panel)]" />
          </div>
        ) : data ? (
          <div className="space-y-6">
            {/* First-run callout when knowledge base is empty */}
            {data.documents.processed === 0 && (
              <section className="flex flex-col items-start justify-between gap-4 rounded-[var(--radius-panel)] border border-[color-mix(in_srgb,var(--brass)_32%,var(--border))] bg-[var(--brass-soft)]/70 p-5 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    No indexed knowledge yet
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
                    Upload a PDF, TXT, or Markdown guide — or click <strong className="font-semibold text-[var(--text-primary)]">Load sample handbook</strong> on the Knowledge base page — so answers include real citations.
                  </p>
                </div>
                <Link
                  href="/upload"
                  className="inline-flex min-h-9 shrink-0 items-center rounded-[var(--radius-control)] bg-[var(--accent)] px-3.5 text-xs font-semibold text-white shadow-[var(--shadow-control)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  Open Knowledge base
                </Link>
              </section>
            )}

            {/* Primary KPI row */}
            <section aria-label="Key workspace metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile
                label="Total conversations"
                value={data.conversations.total}
                meta={`${data.conversations.live} live visitor · ${data.conversations.test} test`}
                tone="accent"
              />
              <StatTile
                label="Cited answer rate (14d)"
                value={data.grounding.citedRate === null ? "—" : `${data.grounding.citedRate}%`}
                meta={
                  data.grounding.totalAssistantReplies > 0
                    ? `${data.grounding.citedAssistantReplies} of ${data.grounding.totalAssistantReplies} replies cited`
                    : "No replies in the last 14 days"
                }
                tone={
                  data.grounding.citedRate === null
                    ? "neutral"
                    : data.grounding.citedRate >= 70
                      ? "success"
                      : "brass"
                }
              />
              <StatTile
                label="Open support handoffs"
                value={activeHandoffs}
                meta={`${data.handoffs.resolved} resolved · ${data.handoffs.archived} archived`}
                tone={activeHandoffs > 0 ? "brass" : "success"}
              />
              <StatTile
                label="Captured leads"
                value={data.leads.available ? data.leads.total : "—"}
                meta={
                  data.leads.available
                    ? data.leads.failed > 0
                      ? `${data.leads.failed} webhook failed · ${data.leads.acknowledged} synced`
                      : `${data.leads.acknowledged} synced to webhook`
                    : "Lead table unavailable"
                }
                tone={data.leads.failed > 0 ? "error" : "accent"}
              />
            </section>

            {/* 14-Day Activity Chart + Health Split */}
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.95fr)]">
              <section className="workspace-surface p-5 sm:p-6" aria-labelledby="activity-heading">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 id="activity-heading" className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      14-day activity
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Daily conversations, handoffs, and captured leads.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-[var(--accent)]" aria-hidden="true" />
                      Chats
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-[var(--brass)]" aria-hidden="true" />
                      Handoffs &amp; leads
                    </span>
                  </div>
                </div>

                <figure className="mt-6">
                  <div className="flex h-44 items-end gap-1.5 border-b border-[var(--border)] pb-2 sm:gap-2">
                    {data.dailyActivity.map((bucket) => {
                      const chatsPct = Math.round((bucket.conversations / maxDaily) * 100);
                      const followUps = bucket.handoffs + bucket.leads;
                      const followPct = Math.round((followUps / maxDaily) * 100);
                      const total = bucket.conversations + followUps;
                      return (
                        <div
                          key={bucket.date}
                          className="group relative flex h-full flex-1 flex-col items-center justify-end gap-0.5"
                          title={`${bucket.label}: ${bucket.conversations} chats, ${bucket.handoffs} handoffs, ${bucket.leads} leads`}
                        >
                          {total === 0 ? (
                            <span className="h-1 w-full rounded-full bg-[var(--surface-muted)]" />
                          ) : (
                            <div className="flex h-full w-full flex-col justify-end gap-0.5">
                              {followUps > 0 && (
                                <span
                                  className="w-full rounded-t-[3px] bg-[var(--brass)] transition-opacity group-hover:opacity-85"
                                  style={{ height: `${Math.max(followPct, 6)}%` }}
                                />
                              )}
                              {bucket.conversations > 0 && (
                                <span
                                  className="w-full rounded-t-[3px] bg-[var(--accent)] transition-opacity group-hover:opacity-85"
                                  style={{ height: `${Math.max(chatsPct, 6)}%` }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    <span>{data.dailyActivity[0]?.label}</span>
                    <span>{data.dailyActivity[6]?.label}</span>
                    <span>{data.dailyActivity[13]?.label}</span>
                  </div>
                </figure>
              </section>

              <section className="workspace-surface flex flex-col justify-between gap-5 p-5 sm:p-6" aria-labelledby="coverage-heading">
                <div>
                  <h2 id="coverage-heading" className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    System readiness
                  </h2>
                  <dl className="mt-4 divide-y divide-[var(--border)] text-sm">
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Indexed documents</dt>
                      <dd className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
                        {data.documents.processed} / {data.documents.total} ({data.documents.chunks} chunks)
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Widget verified</dt>
                      <dd>
                        <StatusBadge tone={data.widgetVerified ? "success" : "brass"} dot>
                          {data.widgetVerified ? "Verified" : "Pending"}
                        </StatusBadge>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Answer feedback</dt>
                      <dd className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
                        {data.feedback.helpful} helpful · {data.feedback.notHelpful + data.feedback.reported} flagged
                      </dd>
                    </div>
                    {data.leads.available && (
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[var(--text-secondary)]">Lead webhook sync</dt>
                        <dd className="flex items-center gap-1.5">
                          <StatusBadge tone={data.leads.failed > 0 ? "error" : data.leads.acknowledged > 0 ? "success" : "neutral"}>
                            {data.leads.failed > 0
                              ? `${data.leads.failed} failed`
                              : data.leads.acknowledged > 0
                                ? `${data.leads.acknowledged} synced`
                                : "No deliveries yet"}
                          </StatusBadge>
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/chat"
                    className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
                  >
                    Test chat
                  </Link>
                  <Link
                    href="/handoffs"
                    className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
                  >
                    Support inbox
                  </Link>
                  <Link
                    href="/install"
                    className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
                  >
                    Install widget
                  </Link>
                </div>
              </section>
            </div>

            {/* Flagged Answers Queue */}
            <section className="workspace-surface p-5 sm:p-6" aria-labelledby="flagged-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="flagged-heading" className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    Recent flagged answers
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Questions marked not helpful or reported during testing — useful signals for new docs.
                  </p>
                </div>
                <Link href="/chat" className="text-xs font-medium text-[var(--accent-link)] hover:underline">
                  Review in Test chat →
                </Link>
              </div>

              {data.feedback.recentFlagged.length === 0 ? (
                <p className="mt-4 rounded-[var(--radius-control)] border border-dashed border-[var(--border)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                  No flagged answers yet. Test your assistant in Chat and rate replies to surface gaps here.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-[var(--border)] border-t border-[var(--border)]">
                  {data.feedback.recentFlagged.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={item.type === "report_issue" ? "error" : "warning"}>
                            {item.type === "report_issue" ? "Reported" : "Not helpful"}
                          </StatusBadge>
                          {item.category && (
                            <span className="text-xs text-[var(--text-secondary)]">
                              {CATEGORY_LABELS[item.category] ?? item.category}
                            </span>
                          )}
                        </div>
                        {item.comment && (
                          <p className="mt-1 truncate text-xs text-[var(--text-primary)]">{item.comment}</p>
                        )}
                      </div>
                      <Link
                        href={`/chat?conversation=${encodeURIComponent(item.conversationId)}`}
                        className="shrink-0 text-xs font-medium text-[var(--accent-link)] hover:underline"
                      >
                        Open thread
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </PageFrame>
  );
}
