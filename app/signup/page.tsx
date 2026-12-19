"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import AuthLayout from "@/components/AuthLayout";
import Button from "@/components/Button";
import Input from "@/components/Input";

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

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const passwordStrength = (() => {
    if (password.length === 0) return { level: 0, label: "", bar: "", text: "" };
    if (password.length < 6) {
      return { level: 1, label: "Weak", bar: "bg-[var(--error)]", text: "text-[var(--error)]" };
    }
    if (password.length < 8) {
      return { level: 2, label: "Fair", bar: "bg-[var(--warning)]", text: "text-[var(--warning)]" };
    }
    const score = [/[A-Z]/.test(password), /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
    if (score >= 2 && password.length >= 8) {
      return { level: 4, label: "Strong", bar: "bg-[var(--success)]", text: "text-[var(--success)]" };
    }
    return { level: 3, label: "Good", bar: "bg-[var(--accent)]", text: "text-[var(--accent-link)]" };
  })();

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
          },
        },
      });

      if (error) {
        setError("Unable to create your account. Please check your details and try again.");
        setLoading(false);
        return;
      }

      if (data.session) {
        router.refresh();
        router.push("/chat");
        return;
      }

      setSuccess(true);
      setLoading(false);
    } catch {
      setError("An unexpected error occurred during signup. Please try again.");
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="flex w-full flex-col gap-6">
        <header className="flex flex-col gap-3 text-left">
          <h1>Create your workspace.</h1>
          <p className="text-base leading-6 text-[var(--text-secondary)]">
            Create an account to set up your support assistant.
          </p>
        </header>

        {success ? (
          <div className="flex flex-col items-start gap-4 rounded-[var(--radius-panel)] border border-[color-mix(in_srgb,var(--success)_28%,var(--border))] bg-[var(--success-soft)] p-5 animate-panel-pop">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--success)] shadow-[var(--shadow-control)]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Check your email</h2>
              <p className="mt-1.5 text-sm leading-6 text-[var(--text-secondary)]">
                We sent a confirmation link to{" "}
                <span className="font-medium text-[var(--text-primary)]">{email}</span>. Click it to activate your account.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--accent-link)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] rounded"
            >
              Go to sign in
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </Link>
          </div>
        ) : (
          <>
            <form className="flex flex-col gap-4" method="post" action="/signup" onSubmit={handleSignup}>
              <Input
                label="Full name"
                id="name"
                type="text"
                autoComplete="name"
                placeholder="Jane Smith"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />

              <Input
                label="Work email"
                id="signup-email"
                type="email"
                autoComplete="email"
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <div className="flex flex-col gap-2">
                <Input
                  label="Password"
                  id="signup-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  hint="Use at least 6 characters. 8 or more is better."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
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

                {password.length > 0 && (
                  <div className="flex items-center gap-2.5" aria-live="polite">
                    <div className="flex flex-1 gap-1">
                      {[1, 2, 3, 4].map((segment) => (
                        <div
                          key={segment}
                          className={`h-1 flex-1 rounded-full transition-colors duration-200 ${
                            segment <= passwordStrength.level
                              ? passwordStrength.bar
                              : "bg-[var(--surface-muted)]"
                          }`}
                        />
                      ))}
                    </div>
                    <span className={`text-xs font-medium ${passwordStrength.text}`}>
                      {passwordStrength.label}
                    </span>
                  </div>
                )}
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

              <p className="text-xs leading-5 text-[var(--text-secondary)]">
                By creating an account, you acknowledge that account and assistant data are handled by this application. Review your organization&apos;s policies before adding sensitive information.
              </p>

              <Button type="submit" loading={loading} className="w-full">
                {loading ? "Creating account…" : "Create account"}
              </Button>
            </form>

            <footer className="border-t border-[var(--border)] pt-5 text-center text-sm text-[var(--text-secondary)]">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-[var(--accent-link)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] rounded"
              >
                Sign in
              </Link>
            </footer>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
