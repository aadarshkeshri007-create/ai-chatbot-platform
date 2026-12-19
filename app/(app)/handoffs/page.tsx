"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { mergeHandoffTranscript } from "@/lib/handoff-transcript";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, SELECT_CONTROL_CLASS, StatusBadge } from "@/components/Field";
import { isValidHandoffStatus } from "@/lib/handoff-resolution";
import LeadsPanel from "@/components/handoffs/LeadsPanel";

type Handoff = {
  id: string;
  conversation_id?: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone?: string | null;
  reason: string;
  latest_message: string | null;
  status: string;
  created_at: string;
  updated_at?: string;
  archived_at?: string | null;
  latest_human_message_at?: string | null;
};
type HandoffMessage = {
  id: string;
  role: "customer" | "human" | "assistant";
  content: string;
  created_at: string;
};
type PersistedHandoffMessage = {
  id: string;
  role: "customer" | "human";
  content: string;
  created_at: string;
};

const STATUS_LABELS: Record<string, string> = {
  open: "Open",
  in_progress: "In progress",
  waiting_for_customer: "Waiting for customer",
  resolved: "Resolved",
};
type InboxView = "active" | "resolved" | "archived" | "leads";
type InboxCounts = { open: number; in_progress: number; waiting_for_customer: number; resolved: number };
const EMPTY_COUNTS: InboxCounts = { open: 0, in_progress: 0, waiting_for_customer: 0, resolved: 0 };

export default function HandoffsPage() {
  const [handoffs, setHandoffs] = useState<Handoff[]>([]);
  const [selected, setSelected] = useState<Handoff | null>(null);
  const selectedConversationId = selected?.id;
  const [messages, setMessages] = useState<HandoffMessage[]>([]);
  const [reply, setReply] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<InboxView>("active");
  const [counts, setCounts] = useState<InboxCounts>(EMPTY_COUNTS);
  const [archivedCount, setArchivedCount] = useState(0);
  const [leadCount, setLeadCount] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [seenAt, setSeenAt] = useState<Record<string, string>>({});
  const listRequestPending = useRef(false);
  const queuedListRefresh = useRef(false);
  const latestLoad = useRef<(showLoading?: boolean, signal?: AbortSignal) => Promise<void>>(async () => {});
  const detailRequestPending = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  const detailPanelRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async (showLoading = false, signal?: AbortSignal) => {
    if (listRequestPending.current) {
      queuedListRefresh.current = true;
      return;
    }
    listRequestPending.current = true;
    if (showLoading) setLoading(true);
    try {
      if (view === "leads") {
        return;
      }
      const response = await fetch(`/api/handoffs?view=${view}&page=${page}`, { signal });
      if (signal?.aborted) return;
      if (!response.ok) {
        setError("Unable to load support requests.");
        return;
      }
      const payload = await response.json() as {
        handoffs?: Handoff[];
        counts?: InboxCounts;
        archivedCount?: number;
        hasMore?: boolean;
      };
      const nextHandoffs = payload.handoffs ?? [];
      setHandoffs(nextHandoffs);
      setCounts(payload.counts ?? EMPTY_COUNTS);
      setArchivedCount(payload.archivedCount ?? 0);
      setHasMore(payload.hasMore ?? false);
      const seenUpdates: Record<string, string> = {};
      for (const handoff of nextHandoffs) {
        const stored = localStorage.getItem(`supportai:handoff-seen:${handoff.id}`);
        if (stored) seenUpdates[handoff.id] = stored;
      }
      setSeenAt((current) => ({ ...current, ...seenUpdates }));
      setError("");
    } catch {
      if (!signal?.aborted) setError("Unable to load support requests.");
    } finally {
      listRequestPending.current = false;
      if (!signal?.aborted) setLoading(false);
      if (queuedListRefresh.current) {
        queuedListRefresh.current = false;
        window.setTimeout(() => void latestLoad.current(), 0);
      }
    }
  }, [page, view]);

  useEffect(() => { latestLoad.current = load; }, [load]);

  useEffect(() => {
    let active = true;
    fetch("/api/leads", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { summary?: { total?: number } } | null) => {
        if (active && typeof payload?.summary?.total === "number") setLeadCount(payload.summary.total);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const select = useCallback(async (handoff: Handoff) => {
    setSelected(handoff);
    selectedIdRef.current = handoff.id;
    try {
      const response = await fetch(`/api/handoffs/${handoff.id}`);
      if (!response.ok) throw new Error("Unable to load the support conversation.");
      const payload = await response.json() as {
        handoff?: { transcript?: Array<{ role: "user" | "assistant"; content: string; created_at?: string }> };
        messages?: PersistedHandoffMessage[];
      };
      if (selectedIdRef.current === handoff.id) {
        setMessages(mergeHandoffTranscript(payload.handoff?.transcript ?? [], payload.messages ?? []));
        const newestHuman = (payload.messages ?? []).filter((item) => item.role === "human")
          .reduce<string | null>((latest, item) => !latest || item.created_at > latest ? item.created_at : latest, null);
        if (newestHuman) {
          localStorage.setItem(`supportai:handoff-seen:${handoff.id}`, newestHuman);
          setSeenAt((current) => ({ ...current, [handoff.id]: newestHuman }));
        }
      }
    } catch {
      setError("Unable to load the support conversation.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const initial = window.setTimeout(() => void load(true, controller.signal), 0);
    const refresh = () => { if (document.visibilityState === "visible") void load(false, controller.signal); };
    const timer = window.setInterval(refresh, 7000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initial);
      queuedListRefresh.current = false;
      controller.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  useEffect(() => {
    const id = selected?.id;
    if (!id) return;
    let stopped = false;
    const refreshDetail = async () => {
      if (stopped || detailRequestPending.current || document.visibilityState !== "visible") return;
      detailRequestPending.current = true;
      try {
        const response = await fetch(`/api/handoffs/${id}`);
        if (!response.ok) return;
        const payload = await response.json() as {
          handoff?: { transcript?: Array<{ role: "user" | "assistant"; content: string; created_at?: string }> };
          messages?: PersistedHandoffMessage[];
        };
        if (!stopped && selectedIdRef.current === id) {
          setMessages(mergeHandoffTranscript(payload.handoff?.transcript ?? [], payload.messages ?? []));
          const newestHuman = (payload.messages ?? []).filter((item) => item.role === "human")
            .reduce<string | null>((latest, item) => !latest || item.created_at > latest ? item.created_at : latest, null);
          if (newestHuman) {
            localStorage.setItem(`supportai:handoff-seen:${id}`, newestHuman);
            setSeenAt((current) => ({ ...current, [id]: newestHuman }));
          }
        }
      } catch {
        if (!stopped) setError("Unable to refresh the selected support conversation.");
      } finally {
        detailRequestPending.current = false;
      }
    };
    const timer = window.setInterval(() => void refreshDetail(), 7000);
    const onVisibility = () => { if (document.visibilityState === "visible") void refreshDetail(); };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [selected?.id]);

  useEffect(() => {
    if (selectedConversationId && window.matchMedia("(max-width: 1023px)").matches) {
      detailPanelRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedConversationId]);

  const updateStatus = async (status: string) => {
    if (!selected || saving || !isValidHandoffStatus(status)) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/handoffs/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = await response.json().catch(() => null) as {
        error?: string;
        handoff?: { id: string; status: string; updated_at: string };
      } | null;
      if (!response.ok || !payload?.handoff || !isValidHandoffStatus(payload.handoff.status)) {
        setError(payload?.error || "Unable to update the support request.");
        return;
      }
      const savedStatus = payload.handoff.status;
      setSelected((current) => current?.id === selected.id ? { ...current, status: savedStatus } : current);
      setHandoffs((items) => items.map((item) => item.id === selected.id ? { ...item, status: savedStatus } : item));
      await load();
    } catch {
      setError("Unable to update the support request.");
    } finally {
      setSaving(false);
    }
  };

  const setArchived = async (handoff: Handoff, archived: boolean) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/handoffs/${handoff.id}/archive`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) {
        setError(payload?.error || "Unable to update the archive status.");
        return;
      }
      await load();
      setSelected((current) => current?.id === handoff.id
        ? { ...current, archived_at: archived ? new Date().toISOString() : null }
        : current);
    } catch {
      setError("Unable to update the archive status.");
    } finally {
      setSaving(false);
    }
  };

  const sendReply = async () => {
    if (!selected || !reply.trim() || saving) return;
    setSaving(true);
    const response = await fetch(`/api/handoffs/${selected.id}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: reply.trim() }),
    });
    setSaving(false);
    if (!response.ok) {
      setError("Unable to save the reply.");
      return;
    }
    const payload = await response.json() as { message?: HandoffMessage };
    if (payload.message) setMessages((items) => [...items, payload.message as HandoffMessage]);
    setReply("");
  };

  const getStatusTone = (status: string, archived?: string | null) => {
    if (archived) return "neutral" as const;
    if (status === "open") return "brass" as const;
    if (status === "in_progress") return "accent" as const;
    if (status === "waiting_for_customer") return "warning" as const;
    return "success" as const;
  };

  return (
    <PageFrame>
      <PageHeader
        title="Support inbox"
        description="Review customer requests, reply with the conversation in view, and track each handoff until it’s resolved."
      />
      <div className={desk.viewBar}>
        <div role="group" aria-label="Support inbox views" className={desk.viewGroup}>
        {(["active", "resolved", "archived", "leads"] as const).map((item) => {
          const count = item === "active"
            ? counts.open + counts.in_progress + counts.waiting_for_customer
            : item === "resolved"
              ? counts.resolved
              : item === "archived"
                ? archivedCount
                : (leadCount ?? 0);
          const active = view === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => { setPage(0); setView(item); }}
              aria-pressed={active}
            >
              <span className="capitalize">{item === "leads" ? "Leads" : item}</span>
              <span>{count}</span>
            </button>
          );
        })}
        </div>
        <span className="inline-flex items-center gap-2 px-1 text-xs text-[var(--text-secondary)]">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${view === "leads" ? "bg-[var(--accent)]" : "bg-[var(--success)]"}`}
          />
          {view === "leads" ? "Webhook delivery log" : "Refreshes automatically"}
        </span>
      </div>

      {view !== "leads" && error && (
        <p role="alert" className="mb-5 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-4 py-3 text-sm text-[var(--error)] animate-reveal">
          {error}
        </p>
      )}

      {view === "leads" ? (
        <LeadsPanel onCountChange={setLeadCount} />
      ) : loading ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]" role="status" aria-label="Loading support requests">
          <div className="space-y-2.5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="surface rounded-[var(--radius-control)] p-4 space-y-2.5">
                <div className="flex justify-between gap-3">
                  <div className="skeleton h-4 w-32 rounded" />
                  <div className="skeleton h-4 w-16 rounded-full" />
                </div>
                <div className="skeleton h-3.5 w-48 rounded" />
                <div className="skeleton h-3 w-full rounded" />
              </div>
            ))}
          </div>
          <div className="hidden surface rounded-[var(--radius-panel)] p-6 lg:block">
            <div className="skeleton h-5 w-40 rounded" />
            <div className="mt-4 skeleton h-24 w-full rounded-[var(--radius-control)]" />
          </div>
        </div>
      ) : (
        <div className={desk.reader}>
          <section aria-labelledby="inbox-requests" className={`${desk.readerList} ${selected ? "hidden lg:block" : ""}`}>
            <div className={desk.readerTitle}>
              <h2 id="inbox-requests">{view === "active" ? "Active requests" : view === "resolved" ? "Resolved requests" : "Archived requests"}</h2>
              {handoffs.length > 0 && <span>{handoffs.length} shown</span>}
            </div>
            {handoffs.length === 0 && error && (
              <button
                type="button"
                onClick={() => void load(true)}
                className="w-full cursor-pointer p-8 text-center text-sm font-medium text-[var(--accent-link)] underline underline-offset-4 hover:bg-[var(--surface-muted)]"
              >
                Could not load the inbox. Click to retry.
              </button>
            )}
            {handoffs.length === 0 && !error && (
              <div className="flex flex-col items-center px-5 py-11 text-center">
                <span className={desk.readerIcon} aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16v12H4z" />
                    <path d="m4 6 8 6 8-6" />
                    <path d="M8 20h8" />
                  </svg>
                </span>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {view === "active" ? "All caught up" : view === "resolved" ? "No resolved requests yet" : "No archived requests"}
                </p>
                <p className="mt-1.5 max-w-[34ch] text-sm leading-6 text-[var(--text-secondary)]">
                  {view === "active"
                    ? "New customer handoffs and lead inquiries from your embedded widget will land here automatically."
                    : "Switch views above to browse other support requests."}
                </p>
                {view === "active" && (
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <Link
                      href="/install"
                      className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] bg-[var(--accent)] px-3.5 text-xs font-semibold text-white shadow-[var(--shadow-control)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                    >
                      Install widget
                    </Link>
                    <Link
                      href="/chat"
                      className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                    >
                      Test assistant
                    </Link>
                  </div>
                )}
              </div>
            )}

            {handoffs.map((handoff) => {
              const isSelected = selected?.id === handoff.id;
              const hasNewReply = Boolean(handoff.latest_human_message_at && handoff.latest_human_message_at > (seenAt[handoff.id] ?? ""));
              return (
                <button
                  key={handoff.id}
                  type="button"
                  onClick={() => void select(handoff)}
                  aria-pressed={isSelected}
                  className={desk.readerRow}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <strong className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {handoff.customer_name || "Website visitor"}
                    </strong>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasNewReply && <StatusBadge tone="success">New reply</StatusBadge>}
                      <StatusBadge tone={getStatusTone(handoff.status, handoff.archived_at)}>
                        {handoff.archived_at ? "Archived" : STATUS_LABELS[handoff.status] || handoff.status}
                      </StatusBadge>
                    </div>
                  </div>
                  {handoff.customer_email && (
                    <p className="mt-0.5 truncate text-xs text-[var(--accent-link)]">{handoff.customer_email}</p>
                  )}
                  {handoff.customer_phone && (
                    <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[var(--text-muted)]">{handoff.customer_phone}</p>
                  )}
                  <p className="mt-1.5 line-clamp-1 text-sm text-[var(--text-secondary)]">{handoff.reason}</p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <time className="tabular-nums">{new Date(handoff.created_at).toLocaleString()}</time>
                    <span>{handoff.conversation_id ? "From chat" : "Direct inquiry"}</span>
                  </div>
                </button>
              );
            })}

            {(page > 0 || hasMore) && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Button size="sm" variant="secondary" disabled={page === 0 || loading} onClick={() => setPage((current) => Math.max(0, current - 1))}>
                  Previous
                </Button>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">Page {page + 1}</span>
                <Button size="sm" variant="secondary" disabled={!hasMore || loading} onClick={() => setPage((current) => current + 1)}>
                  Next
                </Button>
              </div>
            )}
          </section>

          <section
            ref={detailPanelRef}
            aria-label="Support conversation detail"
            className={`${desk.readerDetail} ${selected ? "p-4 sm:p-6" : "hidden lg:block"} scroll-mt-3`}
          >
            {!selected ? (
              <div className={desk.readerPlaceholder}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mb-3">
                  <path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
                  <path d="M7 9h10m-10 4h6" />
                </svg>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">Request details</h2>
                <p className="mt-1.5 text-sm leading-6">
                  {handoffs.length > 0
                    ? "Select a request to see the transcript, update its status, or send a reply."
                    : "The transcript and contact details will appear here when you open a request."}
                </p>
              </div>
            ) : (
              <div className="animate-reveal">
                <button
                  type="button"
                  onClick={() => { setSelected(null); selectedIdRef.current = null; }}
                  className="mb-4 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-sm font-medium text-[var(--accent-link)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] lg:hidden"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m12 19-7-7 7-7" />
                    <path d="M19 12H5" />
                  </svg>
                  Back to inbox
                </button>

                <div className="border-b border-[var(--border)] pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                      {selected.customer_name || "Website visitor"}
                    </h2>
                    <span className="text-xs text-[var(--text-muted)]">
                      {selected.conversation_id ? "Linked to AI chat session" : "Direct lead submission"}
                    </span>
                  </div>
                  {selected.customer_email ? (
                    <a
                      className="mt-1 inline-block text-sm font-medium text-[var(--accent-link)] hover:underline"
                      href={`mailto:${selected.customer_email}`}
                    >
                      {selected.customer_email}
                    </a>
                  ) : (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">No email provided</p>
                  )}
                  {selected.customer_phone && (
                    <p className="mt-0.5">
                      <a
                        className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-[var(--text-secondary)] hover:text-[var(--accent-link)] hover:underline"
                        href={`tel:${selected.customer_phone.replace(/[^\d+]/g, "")}`}
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                        </svg>
                        {selected.customer_phone}
                      </a>
                    </p>
                  )}

                  <div className="mt-4 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)]/75 p-3.5">
                    <span className="block text-[11px] font-medium text-[var(--text-muted)]">Inquiry</span>
                    <p className="mt-1 text-sm leading-6 text-[var(--text-primary)]">{selected.reason}</p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <label htmlFor="handoff-status-select" className="sr-only">Status</label>
                    <select
                      id="handoff-status-select"
                      value={selected.status}
                      disabled={saving || selected.status === "resolved"}
                      onChange={(event) => void updateStatus(event.target.value)}
                      className={SELECT_CONTROL_CLASS}
                    >
                      {Object.entries(STATUS_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                    <StatusBadge tone={getStatusTone(selected.status, selected.archived_at)} dot>
                      {selected.status === "open"
                        ? "Follow-up required"
                        : selected.status === "in_progress"
                          ? "Follow-up in progress"
                          : selected.status === "waiting_for_customer"
                            ? "Awaiting customer"
                            : "Resolved"}
                    </StatusBadge>
                    {selected.conversation_id && (
                      <Link
                        href={`/history?id=${encodeURIComponent(selected.conversation_id)}`}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--accent-link)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                      >
                        Open Chat Context
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </Link>
                    )}
                  </div>

                  {selected.status === "resolved" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <p className="w-full text-xs text-[var(--text-muted)]">
                        Resolved requests are final and cannot be reopened.
                      </p>
                      {!selected.archived_at && (
                        <Button size="sm" variant="secondary" disabled={saving} onClick={() => void setArchived(selected, true)}>
                          {saving ? "Saving…" : "Archive"}
                        </Button>
                      )}
                      {selected.archived_at && (
                        <Button size="sm" variant="secondary" disabled={saving} onClick={() => void setArchived(selected, false)}>
                          {saving ? "Saving…" : "Restore to resolved"}
                        </Button>
                      )}
                      <Link
                        href={`/history?type=handoff&id=${encodeURIComponent(selected.id)}${selected.archived_at ? "&archived=all" : ""}`}
                        className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--accent-link)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                      >
                        View in Chat History
                      </Link>
                    </div>
                  )}
                </div>

                <div className="max-h-[420px] space-y-3 overflow-y-auto py-5 scrollbar-thin">
                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`rounded-[var(--radius-control)] border p-3.5 text-sm leading-6 ${
                        message.role === "human"
                          ? "ml-6 border-[color-mix(in_srgb,var(--success)_25%,var(--border))] bg-[var(--success-soft)]/70 text-[var(--text-primary)]"
                          : "mr-6 border-[var(--border)] bg-[var(--background)] text-[var(--text-primary)]"
                      }`}
                    >
                      <strong className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                        {message.role === "human" ? "Human reply" : message.role === "assistant" ? "AI context" : "Customer context"}
                      </strong>
                      <p className="mt-1 whitespace-pre-wrap">{message.content}</p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-end">
                  <textarea
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                    maxLength={8000}
                    rows={3}
                    placeholder="Write a reply to the customer…"
                    className={`${FIELD_CONTROL_CLASS} min-w-0 flex-1 resize-y`}
                  />
                  <Button
                    variant="primary"
                    loading={saving}
                    disabled={!reply.trim()}
                    onClick={() => void sendReply()}
                    className="shrink-0 sm:self-end"
                  >
                    Send reply
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </PageFrame>
  );
}
