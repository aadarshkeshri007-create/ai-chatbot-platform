"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import Input from "@/components/Input";
import { createClient } from "@/lib/supabase/client";

function PasswordVisibilityButton({
  visible,
  onToggle,
  fieldLabel,
}: {
  visible: boolean;
  onToggle: () => void;
  fieldLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      aria-label={visible ? `Hide ${fieldLabel}` : `Show ${fieldLabel}`}
      aria-pressed={visible}
      className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
    >
      {visible ? (
        <svg className="pointer-events-none h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      ) : (
        <svg className="pointer-events-none h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
    </button>
  );
}

export default function ResetPasswordPage() {
  const [checking, setChecking] = useState(true);
  const [recoveryAvailable, setRecoveryAvailable] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && (event === "PASSWORD_RECOVERY" || session)) {
        setRecoveryAvailable(true);
        setChecking(false);
      }
    });

    void supabase.auth
      .getUser()
      .then(({ data, error }) => {
        if (!active) return;
        setRecoveryAvailable(!error && !!data.user);
        setChecking(false);
        if (new URLSearchParams(window.location.search).has("error")) {
          setFeedback({
            kind: "error",
            message: "That recovery link is invalid or expired. Request a new one.",
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setRecoveryAvailable(false);
        setChecking(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ kind: "error", message: "Use a password with at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ kind: "error", message: "The passwords do not match." });
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
        error: sessionError,
      } = await supabase.auth.getUser();
      if (sessionError || !user) {
        setRecoveryAvailable(false);
        setFeedback({
          kind: "error",
          message: "Your recovery session is no longer valid. Request a new link.",
        });
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setFeedback({
          kind: "error",
          message: "Unable to update your password. Check the password requirements and try again.",
        });
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setFeedback({
        kind: "success",
        message: "Your password has been updated. You can continue to your workspace.",
      });
    } catch {
      setFeedback({
        kind: "error",
        message: "Unable to update your password right now. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout recovery>
      <div className="flex w-full flex-col gap-7">
        <header className="flex flex-col gap-3 text-left">
          <h1>Choose a new password.</h1>
          <p className="text-base leading-6 text-[var(--text-secondary)]">
            Enter your new password to regain access to your workspace.
          </p>
        </header>

        {checking ? (
          <div className="flex items-center gap-3 py-6" role="status">
            <div className="h-4 w-4 animate-spin-slow rounded-full border-2 border-[var(--border)] border-t-[var(--accent)]" />
            <p className="text-sm text-[var(--text-secondary)]">Checking your recovery session…</p>
          </div>
        ) : recoveryAvailable ? (
          <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Input
              label="New password"
              id="new-password"
              type={showNewPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="Min. 8 characters"
              rightSlot={
                <PasswordVisibilityButton
                  visible={showNewPassword}
                  onToggle={() => setShowNewPassword((prev) => !prev)}
                  fieldLabel="new password"
                />
              }
            />
            <Input
              label="Confirm new password"
              id="confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Min. 8 characters"
              rightSlot={
                <PasswordVisibilityButton
                  visible={showConfirmPassword}
                  onToggle={() => setShowConfirmPassword((prev) => !prev)}
                  fieldLabel="confirm new password"
                />
              }
            />
            <Button type="submit" loading={loading} className="w-full">
              {loading ? "Updating…" : "Update password"}
            </Button>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-6 text-[var(--text-secondary)]">
              This password recovery session is invalid or has expired.
            </p>
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
            >
              Request a new recovery link
            </Link>
          </div>
        )}

        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`rounded-[var(--radius-control)] border p-3.5 text-sm leading-5 animate-reveal ${
              feedback.kind === "error"
                ? "border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] text-[var(--error)]"
                : "border-[color-mix(in_srgb,var(--success)_28%,var(--border))] bg-[var(--success-soft)] text-[var(--success)]"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {feedback?.kind === "success" && (
          <Link
            href="/chat"
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white shadow-[var(--shadow-control)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            Continue to workspace
          </Link>
        )}

        <div className="text-center">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded text-sm font-medium text-[var(--accent-link)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
