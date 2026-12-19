"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, StatusBadge } from "@/components/Field";
import { createClient } from "@/lib/supabase/client";
import { normalizeOrigin } from "@/lib/public-chat-origin";
import {
  getSafeInstallationStatusError,
  parseInstallationStatus,
  type InstallCheck,
} from "@/lib/installation-status";

const INSTALLATION_STATUS_ERROR = "Unable to load installation checks right now. Please retry.";

async function readJsonResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export default function InstallWidgetPage() {
  const [assistantId, setAssistantId] = useState("");
  const [websiteOrigin, setWebsiteOrigin] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [checks, setChecks] = useState<InstallCheck[]>([]);
  const [checksLoading, setChecksLoading] = useState(true);
  const [checksError, setChecksError] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewLoaded, setPreviewLoaded] = useState(false);

  const refreshChecks = useCallback(async () => {
    setChecksLoading(true);
    setChecksError("");
    try {
      const response = await fetch("/api/widget-installation/status", { cache: "no-store" });
      const redirectedToLogin = response.redirected &&
        new URL(response.url).pathname.replace(/\/$/, "") === "/login";
      if (redirectedToLogin) throw new Error("Your session has expired. Sign in again, then retry.");

      const contentType = response.headers.get("content-type") ?? "";
      const payload = await readJsonResponse(response);
      if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error(response.ok
          ? "The server returned an unexpected response. Please retry."
          : INSTALLATION_STATUS_ERROR);
      }
      if (!response.ok) {
        throw new Error(getSafeInstallationStatusError(payload) ?? INSTALLATION_STATUS_ERROR);
      }
      const result = parseInstallationStatus(payload);
      if (!result) throw new Error("The server returned an invalid installation status. Please retry.");

      setChecks(result.checks);
      return result.checks;
    } catch (cause) {
      setChecksError(cause instanceof Error ? cause.message : INSTALLATION_STATUS_ERROR);
      return null;
    } finally {
      setChecksLoading(false);
    }
  }, []);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setError("Sign in to load your assistant installation details.");
        setLoading(false);
        return;
      }
      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("assistant_id")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError || !data?.assistant_id) setError("Your Assistant ID is not available yet.");
      else setAssistantId(data.assistant_id);
      setLoading(false);
      await refreshChecks();
    };
    void load().catch(() => {
      setError("Unable to load your assistant installation details. Please retry.");
      setLoading(false);
    });
  }, [refreshChecks]);

  const verifiedOrigin = checks.find((check) => check.status === "verified" && check.verified_at)?.expected_origin;
  const snippet = useMemo(() => {
    if (!assistantId || typeof window === "undefined") return "";
    const tokenAttribute = challengeToken ? `\n  data-verification-token="${challengeToken}"` : "";
    return `<script\n  src="${window.location.origin}/widget.js"\n  data-assistant-id="${assistantId}"${tokenAttribute}\n  defer\n></script>`;
  }, [assistantId, challengeToken]);

  const startVerification = async () => {
    setError("");
    setMessage("");
    setCopied(false);
    const parsed = normalizeOrigin(websiteOrigin.trim());
    if (!parsed || parsed.origin !== websiteOrigin.trim()) {
      setError("Enter the website origin only, including https:// and any port. Do not include a path.");
      return;
    }
    setWorking(true);
    try {
      const response = await fetch("/api/widget-installation/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origin: parsed.origin }),
      });
      const payload = await readJsonResponse(response);
      const result = typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? payload as { id?: unknown; token?: unknown; error?: unknown }
        : {};
      if (!response.ok || typeof result.id !== "string" || !/^[0-9a-f-]{36}$/i.test(result.id) ||
        typeof result.token !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(result.token)) {
        throw new Error("Unable to start verification. Check the website origin and installation configuration, then retry.");
      }
      setWebsiteOrigin(parsed.origin);
      setChallengeId(result.id);
      setChallengeToken(result.token);
      setMessage("Temporary verification snippet ready. Add it to the expected website and load that site within 10 minutes.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start verification.");
    } finally {
      setWorking(false);
    }
  };

  const copySnippet = async () => {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setError("");
    } catch {
      setError("Clipboard access failed. Select and copy the snippet manually.");
    }
  };

  const checkVerification = async () => {
    setWorking(true);
    setError("");
    try {
      const latestChecks = await refreshChecks();
      if (!latestChecks) return;
      setMessage("Status refreshed. A check becomes verified only after the widget loads from the expected origin and its assistant configuration request succeeds.");
      const currentChallenge = latestChecks.find((check) => check.id === challengeId);
      if (!currentChallenge) {
        setError("The current verification check is not in the status list. Create a new check and use its temporary snippet.");
        return;
      }
      if (currentChallenge.status === "verified" && currentChallenge.verified_at) {
        setChallengeToken("");
        setMessage(`Widget load verified at ${new Date(currentChallenge.verified_at).toLocaleString()}. Remove the temporary data-verification-token attribute from your installed snippet.`);
      } else if (currentChallenge.status === "expired") {
        setMessage("This verification challenge expired. Create a new check and use its temporary snippet.");
      } else {
        setMessage("This check is still pending. Reload the website with the temporary snippet, then refresh status again.");
      }
    } catch (cause) {
      setChecksError(cause instanceof Error ? cause.message : INSTALLATION_STATUS_ERROR);
    } finally {
      setWorking(false);
    }
  };

  const previewUrl = assistantId ? `/widget-preview?assistant_id=${encodeURIComponent(assistantId)}` : null;

  return (
    <PageFrame>
      <div className="mx-auto w-full max-w-[1440px]">
        <PageHeader
          title="Install widget"
          description="Preview the chat widget, copy the embed code, and confirm it loads on your site."
        />
        {loading ? (
          <div className="grid items-start gap-9 xl:grid-cols-[minmax(0,1.25fr)_minmax(350px,0.75fr)]" role="status" aria-label="Loading installation details">
            <div className="space-y-6">
              <div className="skeleton h-40 w-full rounded-[var(--radius-panel)]" />
              <div className="skeleton h-36 w-full rounded-[var(--radius-panel)]" />
            </div>
            <div className="skeleton h-[560px] w-full rounded-[var(--radius-panel)]" />
          </div>
        ) : (
          <div className="grid items-start gap-9 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.75fr)]">
            <div className="min-w-0 space-y-6">
              <section id="embed" aria-labelledby="embed-heading" className={desk.settingsCard}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 id="embed-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Add the embed code</h2>
                  </div>
                  {verifiedOrigin && (
                    <StatusBadge tone="success" dot>Site verified</StatusBadge>
                  )}
                </div>
                <p className="mt-1.5 text-sm leading-6 text-[var(--text-secondary)]">
                  This snippet connects your website to your assistant. Choose the pages where visitors should see the widget.
                </p>

                <div className="mt-4 overflow-hidden rounded-[var(--radius-control)] border border-[var(--nav-border)]">
                  <div className="flex items-center justify-between border-b border-[var(--nav-border)] bg-[var(--nav-background)] px-4 py-2">
                    <span className="font-mono text-xs text-[var(--nav-text-secondary)]">HTML</span>
                    <button
                      type="button"
                      onClick={() => void copySnippet()}
                      disabled={!snippet}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-[var(--nav-accent)] transition-colors hover:bg-[var(--nav-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nav-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {copied ? (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                          Copied
                        </>
                      ) : (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="code-surface overflow-x-auto p-4 text-xs leading-6 scrollbar-thin">
                    <code>{snippet || "Assistant ID unavailable"}</code>
                  </pre>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    Paste right before the closing <code className="font-mono text-[var(--text-secondary)]">&lt;/body&gt;</code> tag on your site.
                  </p>
                  <Link
                    href="/settings"
                    className="inline-flex min-h-9 shrink-0 items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    Customize widget
                  </Link>
                </div>
                {verifiedOrigin && (
                  <p className="mt-2 break-all text-xs text-[var(--text-secondary)]">Most recently verified: {verifiedOrigin}</p>
                )}
                {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--error)]">{error}</p>}
                {message && <p role="status" aria-live="polite" className="mt-3 text-sm text-[var(--text-primary)]">{message}</p>}
              </section>

              <section id="verify" aria-labelledby="verify-heading" className={desk.settingsCard}>
                <h2 id="verify-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Verify on your website</h2>
                <p className="mt-1.5 max-w-[60ch] text-sm leading-6 text-[var(--text-secondary)]">
                  Enter your site’s origin and create a verification check. Add the temporary snippet and reload that page to confirm the widget loads.
                </p>

                <label htmlFor="install-origin" className="mt-4 block text-[13px] font-medium text-[var(--text-primary)]">
                  Website origin
                </label>
                <input
                  id="install-origin"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={websiteOrigin}
                  onChange={(event) => {
                    const nextOrigin = event.target.value;
                    if (nextOrigin !== websiteOrigin) {
                      setChallengeId("");
                      setChallengeToken("");
                    }
                    setWebsiteOrigin(nextOrigin);
                  }}
                  placeholder="https://support.example.com"
                  className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-11 font-mono`}
                />
                <div className="mt-3.5 flex flex-wrap gap-2.5">
                  <Button variant="primary" loading={working} disabled={!assistantId} onClick={() => void startVerification()}>
                    {working ? "Working…" : "Create verification check"}
                  </Button>
                  <Button variant="secondary" disabled={working} onClick={() => void checkVerification()}>
                    Refresh status
                  </Button>
                </div>

                {checksLoading && (
                  <p role="status" className="mt-4 text-sm text-[var(--text-secondary)]">Loading installation checks…</p>
                )}
                {checksError && (
                  <div role="alert" className="mt-4 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] p-3.5 text-sm text-[var(--error)]">
                    <p>{checksError}</p>
                    <Button size="sm" variant="danger" className="mt-2.5" disabled={checksLoading} onClick={() => void refreshChecks()}>
                      Retry
                    </Button>
                  </div>
                )}
                {!checksLoading && !checksError && checks.length === 0 && (
                  <p className="mt-4 text-sm text-[var(--text-muted)]">No installation checks recorded yet.</p>
                )}
                {!checksLoading && checks.length > 0 && (
                  <ul className="mt-4 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]" aria-label="Recent installation checks">
                    {checks.map((check) => (
                      <li key={check.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
                        <span className="break-all font-mono text-xs text-[var(--text-primary)]">{check.expected_origin}</span>
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={check.status === "verified" ? "success" : check.status === "expired" ? "error" : "brass"}>
                            {check.status}
                          </StatusBadge>
                          <time className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                            {new Date(check.created_at).toLocaleString()}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">
                  Verification confirms a successful configuration load at one point in time. One-use tokens expire after 10 minutes.
                </p>
              </section>

              <section aria-labelledby="publish-heading" className={desk.settingsCard}>
                <h2 id="publish-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Where to paste the code</h2>
                <ol className="mt-4 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] text-sm">
                  <li className="grid gap-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline sm:gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--accent-link)]">HTML</span>
                    <span className="leading-6 text-[var(--text-secondary)]">Paste the snippet before the closing <code className="font-mono text-xs text-[var(--text-primary)]">&lt;/body&gt;</code> tag on each page where support should appear.</span>
                  </li>
                  <li className="grid gap-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline sm:gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--accent-link)]">WordPress</span>
                    <span className="leading-6 text-[var(--text-secondary)]">Use a trusted site-wide footer-script facility or a Custom HTML block. Avoid rich-text paragraphs.</span>
                  </li>
                  <li className="grid gap-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline sm:gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--accent-link)]">Shopify</span>
                    <span className="leading-6 text-[var(--text-secondary)]">Add it through the theme&apos;s custom code area near the end of the body, then preview and publish.</span>
                  </li>
                  <li className="grid gap-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline sm:gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--accent-link)]">Wix</span>
                    <span className="leading-6 text-[var(--text-secondary)]">Add it through custom code with body-end placement on the intended pages, then publish.</span>
                  </li>
                  <li className="grid gap-1 px-4 py-3 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-baseline sm:gap-3">
                    <span className="font-mono text-xs font-medium text-[var(--accent-link)]">Webflow</span>
                    <span className="leading-6 text-[var(--text-secondary)]">Add it to footer custom code, publish, and inspect the live domain rather than Designer preview.</span>
                  </li>
                </ol>
                <h3 className="mt-6 text-sm font-semibold text-[var(--text-primary)]">Troubleshooting</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--text-secondary)]">
                  <li>For a 403, add the exact origin (scheme and port) to <code className="font-mono text-xs text-[var(--text-primary)]">PUBLIC_CHAT_ALLOWED_ORIGINS</code>, and add its hostname in Settings → Allowed Domains.</li>
                  <li>Check the browser Network tab for <code className="font-mono text-xs text-[var(--text-primary)]">/widget.js</code>, <code className="font-mono text-xs text-[var(--text-primary)]">/api/public/assistant-config</code>, and the verification request.</li>
                  <li>Cross-origin requests require valid CORS headers — avoid wildcard origins.</li>
                </ul>
              </section>
            </div>

            <section className={`${desk.settingsCard} h-fit xl:sticky xl:top-0`} aria-labelledby="widget-preview-heading">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="widget-preview-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Widget preview</h2>
                  <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">
                    Open the launcher to see what your visitors will see.
                  </p>
                </div>
                {previewUrl && (
                  <StatusBadge tone={previewLoaded ? "success" : "neutral"} dot>
                    {previewLoaded ? "Preview loaded" : "Loading preview…"}
                  </StatusBadge>
                )}
              </div>
              <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel-soft,var(--surface-muted))]">
                {previewUrl ? (
                  <iframe
                    title="Live SupportAI widget preview"
                    src={previewUrl}
                    onLoad={() => setPreviewLoaded(true)}
                    className="block h-[520px] w-full bg-[var(--background)]"
                  />
                ) : (
                  <div className="p-5">
                    <p className="text-sm leading-6 text-[var(--text-secondary)]">Your assistant ID is unavailable. Check your assistant settings, then return here to preview the widget.</p>
                    <Link href="/settings#settings-domains" className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-[var(--accent-link)] hover:underline">Open assistant settings</Link>
                  </div>
                )}
              </div>
              {previewUrl && <p className="mt-3 text-xs leading-5 text-[var(--text-secondary)]">The preview runs on this site. Your assistant’s domain rules may apply to test messages.</p>}
            </section>
          </div>
        )}
      </div>
    </PageFrame>
  );
}
