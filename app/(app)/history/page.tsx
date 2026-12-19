"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import MessageContent from "@/components/chat/MessageContent";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, SELECT_CONTROL_CLASS, StatusBadge } from "@/components/Field";
import { shouldRenderAsMarkdown } from "@/lib/markdown-content";

type HistoryItem = {
  id: string; kind: "ai" | "handoff" | "mixed"; handoffId?: string; title: string; customer: string;
  status: string; firstActivityAt: string; lastActivityAt: string; preview: string; archived: boolean;
};
type HistoryMessage = { id: string; role: string; content: string; created_at: string; sources?: Array<{ label: string; chunk_index?: number }> };
type Detail = { conversation?: { title?: string }; handoff?: Record<string, unknown> | null; messages: HistoryMessage[] };

const STATUS_LABELS: Record<string, string> = {
  open: "Open", in_progress: "In progress", waiting_for_customer: "Waiting for customer", resolved: "Resolved", all: "AI chat",
};

function dateLabel(value: string) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
}

export default function HistoryPage() {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const selectedConversationId = selected?.id;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("all");
  const [kind, setKind] = useState("all");
  const [archived, setArchived] = useState("active");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const openedQueryId = useRef("");
  const detailRequestVersion = useRef(0);
  const detailPanelRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search, from, to, status, kind, archived, page: String(page), pageSize: "25" });
      const response = await fetch(`/api/history?${params}`, { signal });
      const payload = await response.json().catch(() => null) as { error?: string; items?: HistoryItem[]; total?: number } | null;
      if (!response.ok || !payload?.items) throw new Error(payload?.error || "Unable to load conversation history.");
      setItems(payload.items);
      setTotal(payload.total ?? 0);
      setError("");
    } catch (loadError) {
      if (loadError instanceof Error && loadError.name === "AbortError") return;
      setError(loadError instanceof Error ? loadError.message : "Unable to load conversation history.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [archived, from, kind, page, search, status, to]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), search ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load, search]);

  const openDetail = useCallback(async (item: HistoryItem, initialHandoffId?: string) => {
    const requestVersion = ++detailRequestVersion.current;
    setSelected(item);
    setDetail(null);
    setDetailLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ kind: item.kind, id: item.id });
      const handoffId = initialHandoffId || item.handoffId;
      if (handoffId) params.set("handoffId", handoffId);
      let response = await fetch(`/api/history/detail?${params}`);
      let payload = await response.json().catch(() => null) as (Detail & { error?: string; redirectKind?: string; id?: string; handoffId?: string }) | null;
      if (response.ok && payload?.redirectKind === "mixed" && payload.id && payload.handoffId) {
        const redirected = new URLSearchParams({ kind: "mixed", id: payload.id, handoffId: payload.handoffId });
        response = await fetch(`/api/history/detail?${redirected}`);
        payload = await response.json().catch(() => null) as (Detail & { error?: string }) | null;
      }
      if (!response.ok || !payload || !Array.isArray(payload.messages)) throw new Error(payload?.error || "Unable to load this history item.");
      if (requestVersion === detailRequestVersion.current) setDetail(payload);
    } catch (loadError) {
      if (requestVersion === detailRequestVersion.current) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load this history item.");
      }
    } finally {
      if (requestVersion === detailRequestVersion.current) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const handoffId = params.get("id");
    if (!handoffId) return;
    const includeArchived = params.get("archived") === "all";
    if (includeArchived && archived !== "all") {
      window.setTimeout(() => setArchived("all"), 0);
      return;
    }
    if (openedQueryId.current === handoffId) return;
    const item = items.find((entry) => entry.id === handoffId || entry.handoffId === handoffId);
    if (item) {
      openedQueryId.current = handoffId;
      window.setTimeout(() => void openDetail(item, handoffId), 0);
    }
    else if (!loading && !error) window.setTimeout(() => setError("That support request is not in the current history filter. Clear filters to open it."), 0);
  }, [archived, error, items, loading, openDetail]);

  const setHandoffArchived = async (archive: boolean) => {
    const handoffId = selected?.handoffId || (selected?.kind === "handoff" ? selected.id : null);
    if (!handoffId || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/handoffs/${handoffId}/archive`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: archive }),
      });
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error || "Unable to update the archive status.");
      await load();
      setSelected((current) => current ? { ...current, archived: archive } : current);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update the archive status.");
    } finally {
      setSaving(false);
    }
  };

  const clearFilters = () => {
    setSearch(""); setFrom(""); setTo(""); setStatus("all"); setKind("all"); setArchived("all"); setPage(0);
  };
  const activeFilterCount = [Boolean(from), Boolean(to), status !== "all", kind !== "all", archived !== "active"].filter(Boolean).length;

  useEffect(() => {
    if (selectedConversationId && window.matchMedia("(max-width: 1023px)").matches) {
      detailPanelRef.current?.scrollIntoView({ block: "start" });
    }
  }, [selectedConversationId]);

  return (
    <PageFrame>
      <PageHeader
        title="Conversation history"
        description="Find past assistant chats and human handoffs, then review messages and cited sources."
      />
      <section className={`${desk.filterPanel} ${selected ? "hidden lg:block" : ""} p-4 sm:p-5`} aria-label="History filters" data-expanded={filtersExpanded}>
        <div className={desk.filterGrid}>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            Search messages or customer
            <input
              value={search}
              onChange={(event) => { setPage(0); setSearch(event.target.value); }}
              placeholder="Name, email, or message"
              className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-10 py-2`}
            />
          </label>
          <button type="button" className={desk.filterToggle} aria-expanded={filtersExpanded} onClick={() => setFiltersExpanded((open) => !open)}>
            <span>{filtersExpanded ? "Hide filters" : "Show filters"}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={filtersExpanded ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
            </svg>
          </button>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            From
            <input
              type="date"
              value={from}
              onChange={(event) => { setPage(0); setFrom(event.target.value); }}
              className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-10 pl-3 pr-8 py-2 tabular-nums`}
            />
          </label>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            To
            <input
              type="date"
              value={to}
              onChange={(event) => { setPage(0); setTo(event.target.value); }}
              className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-10 pl-3 pr-8 py-2 tabular-nums`}
            />
          </label>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            Status
            <select
              value={status}
              onChange={(event) => { setPage(0); setStatus(event.target.value); }}
              className={`${SELECT_CONTROL_CLASS} mt-1.5 block w-full`}
            >
              <option value="all">Any status</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="waiting_for_customer">Waiting for customer</option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
          <label className="text-sm font-medium text-[var(--text-secondary)]">
            Type
            <select
              value={kind}
              onChange={(event) => { setPage(0); setKind(event.target.value); }}
              className={`${SELECT_CONTROL_CLASS} mt-1.5 block w-full`}
            >
              <option value="all">Any type</option>
              <option value="ai">AI chat</option>
              <option value="handoff">Human handoff</option>
              <option value="mixed">AI + human</option>
            </select>
          </label>
        </div>

        <div className={`${desk.filterActions} mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border)] pt-3`}>
          <label className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium text-[var(--text-secondary)]">
            Archive view
            <select
              value={archived}
              onChange={(event) => { setPage(0); setArchived(event.target.value); }}
              className={`${SELECT_CONTROL_CLASS} min-h-9 py-1 text-xs`}
            >
              <option value="active">Hide archived</option>
              <option value="archived">Archived only</option>
              <option value="all">All records</option>
            </select>
          </label>
          <Button size="sm" variant="tertiary" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      </section>

      {error && (
        <div role="alert" className="mb-4 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-4 py-3 text-sm text-[var(--error)] animate-reveal">
          {error}
          {items.length === 0 && (
            <button type="button" onClick={() => void load()} className="ml-2 cursor-pointer font-semibold underline">
              Retry
            </button>
          )}
        </div>
      )}

      <div className={desk.reader}>
        <section aria-labelledby="history-results" className={`${desk.readerList} ${selected ? "hidden lg:block" : ""}`}>
          <div className={desk.readerTitle}>
            <h2 id="history-results">Conversations</h2>
            {!loading && !error && <span role="status">{total} result{total === 1 ? "" : "s"}</span>}
          </div>
          {loading && items.length === 0 && (
            <div className="space-y-2 p-3" role="status" aria-label="Loading history">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="surface rounded-[var(--radius-control)] p-3.5 space-y-2">
                  <div className="flex justify-between">
                    <div className="skeleton h-4 w-36 rounded" />
                    <div className="skeleton h-4 w-14 rounded-full" />
                  </div>
                  <div className="skeleton h-3 w-44 rounded" />
                  <div className="skeleton h-3 w-full rounded" />
                </div>
              ))}
            </div>
          )}

          {!loading && items.length === 0 && !error && (
            <div className="flex flex-col items-center px-5 py-11 text-center">
              <span className={desk.readerIcon} aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </span>
              <p className="text-sm font-semibold text-[var(--text-primary)]">No matching conversations</p>
              <p className="mt-1 max-w-[32ch] text-sm leading-6 text-[var(--text-secondary)]">
                Try adjusting your search query, expanding the date range, or clearing active filters.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
                <Link
                  href="/chat"
                  className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-[var(--shadow-control)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                >
                  Start a test chat
                </Link>
              </div>
            </div>
          )}

          {items.map((item) => {
            const isSelected = selected?.id === item.id;
            const tone = item.archived
              ? "neutral"
              : item.status === "resolved"
                ? "success"
                : item.status === "open"
                  ? "brass"
                  : "accent";
            return (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                onClick={() => void openDetail(item)}
                aria-pressed={isSelected}
                className={desk.readerRow}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="truncate text-sm font-semibold text-[var(--text-primary)]">{item.title}</strong>
                  <StatusBadge tone={tone}>
                    {item.archived ? "Archived" : STATUS_LABELS[item.status] || item.status}
                  </StatusBadge>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate">
                    {item.customer} · {item.kind === "mixed" ? "AI + human" : item.kind === "handoff" ? "Human handoff" : "AI chat"}
                  </span>
                  <time className="tabular-nums">{dateLabel(item.lastActivityAt)}</time>
                </div>
                <p className="mt-1.5 line-clamp-1 text-sm text-[var(--text-secondary)]">{item.preview}</p>
              </button>
            );
          })}

          {(page > 0 || total > 25) && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <Button size="sm" variant="secondary" disabled={page === 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}>
                Previous
              </Button>
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">Page {page + 1}</span>
              <Button size="sm" variant="secondary" disabled={(page + 1) * 25 >= total || loading} onClick={() => setPage((value) => value + 1)}>
                Next
              </Button>
            </div>
          )}
        </section>

        <section
          ref={detailPanelRef}
          className={`${desk.readerDetail} ${selected ? "p-4 sm:p-6" : "hidden lg:block"} scroll-mt-3`}
          aria-label="Conversation detail"
        >
          {!selected && (
            <div className={desk.readerPlaceholder}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mb-3">
                <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7" />
              </svg>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Conversation transcript</h2>
              <p className="mt-1.5 text-sm leading-6">
                {items.length > 0
                  ? "Select a conversation to read the messages and see which sources the assistant cited."
                  : "Saved assistant chats and support handoffs will appear in the conversation list."}
              </p>
            </div>
          )}

          {selected && (
            <div className="animate-reveal">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="mb-4 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-sm font-medium text-[var(--accent-link)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] lg:hidden"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m12 19-7-7 7-7" />
                  <path d="M19 12H5" />
                </svg>
                Back to history
              </button>

              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">{selected.title}</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {selected.customer} · {selected.kind === "mixed" ? "AI + human handoff" : selected.kind === "handoff" ? "Human handoff" : "AI chat"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selected.kind !== "ai" && selected.status === "resolved" && (
                    <Button size="sm" variant="secondary" disabled={saving} onClick={() => void setHandoffArchived(!selected.archived)}>
                      {saving ? "Saving…" : selected.archived ? "Restore" : "Archive"}
                    </Button>
                  )}
                  {selected.kind !== "ai" && (
                    <Link
                      href={`/handoffs?view=${selected.archived ? "archived" : selected.status === "resolved" ? "resolved" : "active"}`}
                      className="inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--accent-link)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                    >
                      Open in Support Inbox
                    </Link>
                  )}
                </div>
              </div>

              {detailLoading && (
                <div className="space-y-3 py-5" role="status">
                  <div className="skeleton h-16 w-4/5 rounded-[var(--radius-control)]" />
                  <div className="skeleton ml-auto h-16 w-4/5 rounded-[var(--radius-control)]" />
                </div>
              )}

              {!detailLoading && detail?.messages.length === 0 && (
                <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
                  No messages were persisted for this record.
                </p>
              )}

              {!detailLoading && detail && (
                <ol className="mt-4 max-h-[65vh] space-y-3 overflow-y-auto pr-1 scrollbar-thin">
                  {detail.messages.map((message) => (
                    <li
                      key={message.id}
                      className={`rounded-[var(--radius-control)] border border-[var(--border)] p-3.5 ${
                        message.role === "human"
                          ? "ml-6 bg-[var(--accent-soft)]/55"
                          : "mr-6 bg-[var(--background)]/75"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <strong className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          {message.role === "user" || message.role === "customer"
                            ? "Visitor"
                            : message.role === "human"
                              ? "Human support"
                              : "AI assistant"}
                        </strong>
                        <time className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          {dateLabel(message.created_at)}
                        </time>
                      </div>
                      {shouldRenderAsMarkdown(message.role) ? (
                        <div className="mt-2 text-sm text-[var(--text-primary)]">
                          <MessageContent content={message.content} />
                        </div>
                      ) : (
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--text-primary)] break-words [overflow-wrap:anywhere]">
                          {message.content}
                        </p>
                      )}
                      {message.sources && message.sources.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2.5">
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">Sources:</span>
                          {message.sources.map((source, index) => (
                            <span
                              key={`${source.label}-${index}`}
                              className="rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                            >
                              {source.label}
                              {Number.isInteger(source.chunk_index) ? ` · section ${source.chunk_index! + 1}` : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </section>
      </div>
    </PageFrame>
  );
}
