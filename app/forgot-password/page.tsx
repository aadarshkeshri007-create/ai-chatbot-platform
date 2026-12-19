"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import Input from "@/components/Input";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    try {
      const supabase = createClient();
      await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL("/auth/callback", window.location.origin).toString(),
      });
    } catch {
      // Keep the response identical for registered and unregistered emails.
    } finally {
      setSubmitted(true);
      setLoading(false);
    }
  };

  return (
    <AuthLayout recovery>
      <div className="flex w-full flex-col gap-7">
        <header className="flex flex-col gap-3 text-left">
          <h1>Forgot your password?</h1>
          <p className="text-base leading-6 text-[var(--text-secondary)]">
            Enter your account email and we&apos;ll send recovery instructions if an account matches.
          </p>
        </header>

        {submitted ? (
          <div className="flex flex-col gap-4 animate-panel-pop">
            <div
              role="status"
              className="rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--success)_28%,var(--border))] bg-[var(--success-soft)] p-4 text-sm leading-6 text-[var(--success)]"
            >
              If an account matches that email, recovery instructions will be sent shortly.
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] shadow-[var(--shadow-control)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
            <Input
              label="Email"
              id="recovery-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
            />
            <Button type="submit" loading={loading} className="w-full">
              {loading ? "Sending…" : "Send recovery email"}
            </Button>
            <div className="text-center">
              <Link
                href="/login"
                className="inline-flex min-h-11 items-center rounded text-sm font-medium text-[var(--accent-link)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
              >
                Back to sign in
              </Link>
            </div>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
