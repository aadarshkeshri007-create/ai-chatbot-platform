"use client";

import Button from "@/components/Button";
import Input from "@/components/Input";
import AuthLayout from "@/components/AuthLayout";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createLoginRequest } from "@/lib/auth/login-request";

function PasswordToggleIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg className="h-4 w-4 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg className="h-4 w-4 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const request = createLoginRequest(email.trim(), password);
      const response = await fetch(request.url, request.init);
      const result = (await response.json()) as { ok?: boolean; error?: string };

      if (!response.ok || !result.ok) {
        setError(result.error ?? "Unable to sign in. Check your email and password and try again.");
        return;
      }

      router.refresh();
      router.push("/chat");
    } catch {
      setError("An unexpected error occurred during sign-in. Please try again.");
    } finally {
      setPassword("");
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="flex w-full flex-col gap-7">
        <header className="flex flex-col gap-3 text-left">
          <h1>Welcome back.</h1>
          <p className="text-base leading-6 text-[var(--text-secondary)]">
            Sign in to continue to your support workspace.
          </p>
        </header>

        <form className="flex flex-col gap-4" method="post" action="/api/auth/login" onSubmit={handleSubmit}>
          <Input
            label="Email"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <Input
            label="Password"
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                <PasswordToggleIcon visible={showPassword} />
              </button>
            }
          />

          <div className="-mt-2 flex justify-end">
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center rounded text-sm font-medium text-[var(--accent-link)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
            >
              Forgot password?
            </Link>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-3.5 py-2.5 animate-[revealSoft_160ms_cubic-bezier(0.16,1,0.3,1)]"
            >
              <svg className="mt-0.5 h-4 w-4 shrink-0 text-[var(--error)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <p className="text-sm leading-5 text-[var(--error)]">{error}</p>
            </div>
          )}

          <Button type="submit" loading={loading} className="mt-1 w-full">
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <footer className="border-t border-[var(--border)] pt-5 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            Don&apos;t have an account?{" "}
            <Link
              href="/signup"
              className="font-semibold text-[var(--accent-link)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] rounded"
            >
              Create an account
            </Link>
          </p>
        </footer>
      </div>
    </AuthLayout>
  );
}
