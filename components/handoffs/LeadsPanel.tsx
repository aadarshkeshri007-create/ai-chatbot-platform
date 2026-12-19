"use client";

import { useCallback, useEffect, useState } from "react";
import Button from "@/components/Button";
import { SELECT_CONTROL_CLASS, StatusBadge } from "@/components/Field";
import { buildLeadsCsv, type LeadExportRow } from "@/lib/csv";

type LeadSummary = {
  total: number;
  acknowledged: number;
  failed: number;
  pending: number;
  uncertain: number;
};

type LeadStatusFilter = "all" | "acknowledged" | "failed" | "pending" | "uncertain";

const EMPTY_SUMMARY: LeadSummary = {
  total: 0,
  acknowledged: 0,
  failed: 0,
  pending: 0,
  uncertain: 0,
};

const ERROR_CODE_LABELS: Record<string, string> = {
  N8N_WEBHOOK_NOT_CONFIGURED: "Webhook not configured",
  N8N_WEBHOOK_CONFIGURATION_INVALID: "Invalid webhook URL",
  N8N_REQUEST_TIMEOUT: "Timed out (verify n8n)",
  N8N_NETWORK_FAILURE: "Network unreachable",
  N8N_WEBHOOK_NOT_FOUND: "Webhook endpoint 404",
  N8N_WEBHOOK_AUTH_REJECTED: "Auth header rejected",
  N8N_SERVER_ERROR: "n8n server error",
  N8N_HTTP_REJECTED: "Rejected by n8n",
};

function getDeliveryTone(status: string) {
  if (status === "acknowledged") return "success" as const;
  if (status === "failed") return "error" as const;
  if (status === "pending") return "accent" as const;
  return "warning" as const;
}

function getDeliveryLabel(status: string) {
  if (status === "acknowledged") return "Delivered";
  if (status === "failed") return "Failed";
  if (status === "pending") return "Pending";
  return "Uncertain";
}

type LeadsPanelProps = {
  onCountChange?: (total: number) => void;
};

export default function LeadsPanel({ onCountChange }: LeadsPanelProps) {
  const [leads, setLeads] = useState<LeadExportRow[]>([]);
  const [summary, setSummary] = useState<LeadSummary>(EMPTY_SUMMARY);
  const [trackingAvailable, setTrackingAvailable] = useState(true);
  const [filter, setFilter] = useState<LeadStatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(
    async (nextFilter: LeadStatusFilter = filter) => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/leads?status=${encodeURIComponent(nextFilter)}`, {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => null)) as {
          leads?: LeadExportRow[];
          summary?: LeadSummary;
          trackingAvailable?: boolean;
          error?: string;
        } | null;

        if (!response.ok || !payload) {
          throw new Error(payload?.error || "Unable to load captured leads.");
        }

        const rows = payload.leads ?? [];
        const nextSummary = payload.summary ?? EMPTY_SUMMARY;
        setLeads(rows);
        setSummary(nextSummary);
        setTrackingAvailable(payload.trackingAvailable !== false);
        onCountChange?.(nextSummary.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load captured leads.");
      } finally {
        setLoading(false);
      }
    },
    [filter, onCountChange],
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/leads?status=${encodeURIComponent(filter)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          leads?: LeadExportRow[];
          summary?: LeadSummary;
          trackingAvailable?: boolean;
          error?: string;
        } | null;
        if (!response.ok || !payload) {
          throw new Error(payload?.error || "Unable to load captured leads.");
        }
        if (!active) return;
        const nextSummary = payload.summary ?? EMPTY_SUMMARY;
        setLeads(payload.leads ?? []);
        setSummary(nextSummary);
        setTrackingAvailable(payload.trackingAvailable !== false);
        onCountChange?.(nextSummary.total);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load captured leads.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filter, onCountChange]);

  const handleRetry = async (lead: LeadExportRow) => {
    if (retryingId) return;
    setRetryingId(lead.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/leads/${encodeURIComponent(lead.id)}/retry`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        lead?: LeadExportRow;
      } | null;

      if (payload?.lead) {
        setLeads((current) =>
          current.map((item) => (item.id === lead.id ? payload.lead! : item)),
        );
      }

      if (!response.ok || !payload?.ok) {
        setError(payload?.error || "Webhook retry failed. Verify your n8n workflow and secret header.");
      } else {
        setNotice(`Delivered lead from ${lead.name} to your webhook.`);
      }

      await load(filter);
    } catch {
      setError("Unable to reach the retry endpoint right now.");
    } finally {
      setRetryingId(null);
    }
  };

  const handleExportCsv = () => {
    if (leads.length === 0) return;
    const csv = buildLeadsCsv(leads);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `supportai-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-labelledby="leads-delivery-heading" className="space-y-4">
      <div className="workspace-surface flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2 id="leads-delivery-heading" className="text-base font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Lead webhook delivery log
          </h2>
          <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
            Track leads captured by your widget, retry failed n8n webhook deliveries, and export a spreadsheet-safe CSV.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap">
          <label htmlFor="leads-status-filter" className="sr-only">
            Filter leads by delivery status
          </label>
          <select
            id="leads-status-filter"
            aria-label="Filter leads by delivery status"
            value={filter}
            onChange={(event) => {
              setLoading(true);
              setFilter(event.target.value as LeadStatusFilter);
            }}
            className={SELECT_CONTROL_CLASS}
          >
            <option value="all">All ({summary.total})</option>
            <option value="acknowledged">Delivered ({summary.acknowledged})</option>
            <option value="failed">Failed ({summary.failed})</option>
            <option value="pending">Pending ({summary.pending})</option>
            <option value="uncertain">Uncertain ({summary.uncertain})</option>
          </select>
          <Button
            size="sm"
            variant="secondary"
            disabled={leads.length === 0 || loading}
            onClick={handleExportCsv}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={loading}
            onClick={() => void load(filter)}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
      </div>

      {!trackingAvailable && (
        <p className="rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--warning)_28%,var(--border))] bg-[var(--warning-soft)] px-4 py-3 text-xs text-[var(--warning)]">
          Webhook delivery tracking columns are not active on your database yet. Apply the latest leads migration to persist attempt counts and delivery statuses.
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-4 py-3 text-sm text-[var(--error)] animate-reveal">
          {error}
        </p>
      )}

      {notice && (
        <p role="status" aria-live="polite" className="rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--success)_28%,var(--border))] bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)] animate-reveal">
          {notice}
        </p>
      )}

      {loading ? (
        <div role="status" aria-label="Loading leads" className="surface divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-panel)]">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div className="space-y-2">
                <div className="skeleton h-4 w-44 rounded" />
                <div className="skeleton h-3 w-64 rounded" />
              </div>
              <div className="skeleton h-8 w-24 rounded-[var(--radius-control)]" />
            </div>
          ))}
        </div>
      ) : leads.length === 0 ? (
        <div className="surface rounded-[var(--radius-panel)] px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {filter === "all" ? "No leads captured yet" : `No ${filter === "acknowledged" ? "delivered" : filter} leads`}
          </p>
          <p className="mx-auto mt-1.5 max-w-[46ch] text-sm leading-6 text-[var(--text-secondary)]">
            {filter === "all"
              ? "When a visitor submits the contact form in your embedded widget, it will appear here with live n8n delivery status."
              : "Switch the filter above to inspect other lead delivery states."}
          </p>
        </div>
      ) : (
        <div className="surface overflow-hidden rounded-[var(--radius-panel)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--background)]/75 text-xs font-medium text-[var(--text-secondary)]">
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">Message</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Attempts</th>
                  <th className="px-4 py-3">Captured</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {leads.map((lead) => {
                  const canRetry = lead.webhook_delivery_status !== "acknowledged";
                  const errorLabel = lead.webhook_last_error
                    ? (ERROR_CODE_LABELS[lead.webhook_last_error] ?? lead.webhook_last_error)
                    : null;
                  return (
                    <tr key={lead.id} className="align-top transition-colors hover:bg-[var(--background)]/45">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[var(--text-primary)]">{lead.name}</p>
                        <a
                          href={`mailto:${lead.email}`}
                          className="block text-xs text-[var(--accent-link)] hover:underline"
                        >
                          {lead.email}
                        </a>
                        {lead.phone && (
                          <a
                            href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}
                            className="mt-0.5 block font-mono text-[11px] tabular-nums text-[var(--text-muted)] hover:text-[var(--accent-link)] hover:underline"
                          >
                            {lead.phone}
                          </a>
                        )}
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <p className="line-clamp-2 text-xs leading-5 text-[var(--text-secondary)]">
                          {lead.question}
                        </p>
                        {errorLabel && (
                          <p className="mt-1 font-mono text-[11px] text-[var(--error)]">
                            {errorLabel}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge tone={getDeliveryTone(lead.webhook_delivery_status)} dot>
                          {getDeliveryLabel(lead.webhook_delivery_status)}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {lead.webhook_attempts}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {new Date(lead.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {canRetry ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={retryingId === lead.id}
                            disabled={retryingId !== null}
                            onClick={() => void handleRetry(lead)}
                          >
                            {retryingId === lead.id ? "Retrying…" : "Retry"}
                          </Button>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Synced</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
