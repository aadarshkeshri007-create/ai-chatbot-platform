"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import Input from "@/components/Input";
import { getProfileName, normalizeProfileName, PROFILE_NAME_MAX_LENGTH } from "@/lib/profile-name";

type UserInfo = {
    email: string;
    createdAt: string;
    fullName: string;
};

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
            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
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

export default function ProfilePage() {
    const router = useRouter();
    const [user, setUser] = useState<UserInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [loggingOut, setLoggingOut] = useState(false);
    const [logoutError, setLogoutError] = useState("");
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [passwordSaving, setPasswordSaving] = useState(false);
    const [passwordFeedback, setPasswordFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
    const [fullName, setFullName] = useState("");
    const [nameSaving, setNameSaving] = useState(false);
    const [nameFeedback, setNameFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);

    useEffect(() => {
        const loadUser = async () => {
            const supabase = createClient();

            const {
                data: { user },
            } = await supabase.auth.getUser();

            if (user) {
                setUser({
                    email: user.email ?? "",
                    createdAt: user.created_at,
                    fullName: getProfileName(user.user_metadata, user.email),
                });
                setFullName(getProfileName(user.user_metadata, user.email));
            }

            setLoading(false);
        };

        loadUser();
    }, []);

    const handleSaveProfileName = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setNameFeedback(null);
        const nextName = normalizeProfileName(fullName);
        if (!nextName) {
            setNameFeedback({ kind: "error", message: `Enter a name with 1–${PROFILE_NAME_MAX_LENGTH} characters.` });
            return;
        }

        setNameSaving(true);
        try {
            const supabase = createClient();
            const { data, error } = await supabase.auth.updateUser({ data: { full_name: nextName } });
            if (error || !data.user) {
                setNameFeedback({ kind: "error", message: "Unable to save your name. Please try again." });
                return;
            }

            const savedName = getProfileName(data.user.user_metadata, data.user.email);
            setFullName(savedName);
            setUser((current) => current ? { ...current, fullName: savedName } : current);
            setNameFeedback({ kind: "success", message: "Your name has been saved." });
        } catch {
            setNameFeedback({ kind: "error", message: "Unable to save your name. Please try again." });
        } finally {
            setNameSaving(false);
        }
    };

    const handleLogout = async () => {
        setLogoutError("");
        setLoggingOut(true);

        try {
            const supabase = createClient();
            const { error } = await supabase.auth.signOut();

            if (error) {
                console.error("Logout error:", error);
                setLogoutError("Failed to log out. Please try again.");
                setLoggingOut(false);
                return;
            }

            router.push("/");
        } catch (error) {
            console.error("Logout error:", error);
            setLogoutError("Failed to log out. Please try again.");
            setLoggingOut(false);
        }
    };

    const handleChangePassword = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setPasswordFeedback(null);

        if (newPassword.length < 8) {
            setPasswordFeedback({ kind: "error", message: "Use a new password with at least 8 characters." });
            return;
        }
        if (newPassword !== confirmPassword) {
            setPasswordFeedback({ kind: "error", message: "The new passwords do not match." });
            return;
        }
        if (newPassword === currentPassword) {
            setPasswordFeedback({ kind: "error", message: "Choose a new password different from your current one." });
            return;
        }

        setPasswordSaving(true);
        try {
            const supabase = createClient();
            const { data: userData, error: userError } = await supabase.auth.getUser();
            const email = userData.user?.email;
            if (userError || !email) {
                setPasswordFeedback({ kind: "error", message: "Your session could not be verified. Sign in again and retry." });
                return;
            }

            // Supabase JS 2.112.3 has no current-password argument on updateUser.
            // Reauthenticate this identity before updating the password.
            const { error: verificationError } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
            if (verificationError) {
                setPasswordFeedback({ kind: "error", message: "The current password could not be verified." });
                return;
            }

            const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
            if (updateError) {
                setPasswordFeedback({ kind: "error", message: "Unable to update the password. Check the new password and try again." });
                return;
            }

            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setShowCurrentPassword(false);
            setShowNewPassword(false);
            setShowConfirmPassword(false);
            setPasswordFeedback({ kind: "success", message: "Your password has been changed." });
        } catch {
            setPasswordFeedback({ kind: "error", message: "Unable to change your password right now. Please try again." });
        } finally {
            setPasswordSaving(false);
        }
    };

    /* ── Helpers ───────────────────────────────── */

    const getInitials = (email: string) => {
        return (user?.fullName || email || "U").charAt(0).toUpperCase();
    };

    const formatDate = (dateString: string) => {
        try {
            return new Date(dateString).toLocaleDateString("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
            });
        } catch {
            return "—";
        }
    };

    /* ── Skeleton ──────────────────────────────── */

    if (loading) {
        return (
            <PageFrame>
                <div className="mx-auto max-w-2xl space-y-6" role="status" aria-label="Loading profile">
                    <div className="skeleton h-12 w-52 rounded-md" />
                    <div className="flex items-center gap-4">
                        <div className="skeleton h-16 w-16 rounded-[var(--radius-panel)]" />
                        <div className="space-y-2">
                            <div className="skeleton h-5 w-36 rounded" />
                            <div className="skeleton h-4 w-52 rounded" />
                        </div>
                    </div>
                    <div className="skeleton h-28 w-full rounded-[var(--radius-panel)]" />
                </div>
            </PageFrame>
        );
    }

    return (
        <PageFrame>
            <div className="mx-auto max-w-6xl">
                <PageHeader
                    title="Profile"
                    description="Update your name, change your password, or sign out of this browser."
                />

                <div className="grid items-start gap-5 xl:grid-cols-[minmax(15rem,.75fr)_minmax(0,1.25fr)]">
                <section className={desk.identityPlate} aria-labelledby="profile-name">
                    <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-4">
                            <div
                                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-[var(--accent)] text-white"
                                aria-hidden="true"
                            >
                                <span className="text-xl font-semibold">
                                    {user ? getInitials(user.email) : "U"}
                                </span>
                            </div>
                            <div className="min-w-0 flex-1">
                                <h2 id="profile-name" className="break-words text-xl font-semibold tracking-[-0.024em] text-[var(--text-primary)]">
                                    {user?.fullName ?? "User"}
                                </h2>
                            </div>
                        </div>
                    </div>
                    <dl className="mt-5 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                        <div className="flex flex-col gap-0.5 py-3">
                            <dt className="text-xs font-medium text-[var(--text-secondary)]">Sign-in email</dt>
                            <dd className="break-words text-sm font-medium text-[var(--text-primary)]">
                                {user?.email ?? "Unavailable"}
                            </dd>
                        </div>
                        <div className="flex flex-col gap-0.5 py-3">
                            <dt className="text-xs font-medium text-[var(--text-secondary)]">Member since</dt>
                            <dd className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                {user?.createdAt ? formatDate(user.createdAt) : "Unavailable"}
                            </dd>
                        </div>
                    </dl>
                </section>

                <div className="min-w-0 space-y-5">
                <section className={desk.settingsCard} aria-labelledby="profile-details-heading">
                    <div className="mb-4">
                        <h2 id="profile-details-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Personal details</h2>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">Your name appears on your account. Email is read-only here.</p>
                    </div>
                    <form onSubmit={handleSaveProfileName} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1">
                            <Input
                                label="Full name"
                                id="profile-full-name"
                                value={fullName}
                                onChange={(event) => setFullName(event.target.value)}
                                maxLength={PROFILE_NAME_MAX_LENGTH}
                                autoComplete="name"
                                required
                            />
                        </div>
                        <Button type="submit" loading={nameSaving} className="shrink-0">
                            {nameSaving ? "Saving…" : "Save name"}
                        </Button>
                    </form>
                    {nameFeedback && (
                        <p role={nameFeedback.kind === "error" ? "alert" : "status"} className={`mt-2.5 text-sm animate-reveal ${nameFeedback.kind === "error" ? "text-[var(--error)]" : "text-[var(--success)]"}`}>
                            {nameFeedback.message}
                        </p>
                    )}
                </section>

                <section className={desk.settingsCard} aria-labelledby="change-password-heading">
                    <div className="mb-4">
                        <h2 id="change-password-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Change password</h2>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">Confirm your current password before choosing a new one.</p>
                    </div>
                    <form method="post" onSubmit={handleChangePassword} className="grid gap-4 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                            <Input
                                label="Current password"
                                id="current-password"
                                type={showCurrentPassword ? "text" : "password"}
                                autoComplete="current-password"
                                required
                                value={currentPassword}
                                onChange={(event) => setCurrentPassword(event.target.value)}
                                rightSlot={
                                    <PasswordVisibilityButton
                                        visible={showCurrentPassword}
                                        onToggle={() => setShowCurrentPassword((prev) => !prev)}
                                        fieldLabel="current password"
                                    />
                                }
                            />
                        </div>
                        <Input
                            label="New password"
                            id="profile-new-password"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={8}
                            required
                            value={newPassword}
                            onChange={(event) => setNewPassword(event.target.value)}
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
                            id="profile-confirm-password"
                            type={showConfirmPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={8}
                            required
                            value={confirmPassword}
                            onChange={(event) => setConfirmPassword(event.target.value)}
                            rightSlot={
                                <PasswordVisibilityButton
                                    visible={showConfirmPassword}
                                    onToggle={() => setShowConfirmPassword((prev) => !prev)}
                                    fieldLabel="confirm new password"
                                />
                            }
                        />
                        {passwordFeedback && (
                            <p role={passwordFeedback.kind === "error" ? "alert" : "status"} className={`text-sm sm:col-span-2 animate-reveal ${passwordFeedback.kind === "error" ? "text-[var(--error)]" : "text-[var(--success)]"}`}>
                                {passwordFeedback.message}
                            </p>
                        )}
                        <div className="sm:col-span-2">
                            <Button type="submit" loading={passwordSaving}>
                                {passwordSaving ? "Updating…" : "Update password"}
                            </Button>
                        </div>
                    </form>
                </section>

                <section className={desk.settingsCard} aria-labelledby="profile-session-heading">
                    <h2 id="profile-session-heading" className="mb-3 text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">Session</h2>
                    <div className="flex flex-col gap-4 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--text-primary)]">Sign out of this browser</p>
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                Ends your active session on this device. You can sign back in anytime.
                            </p>
                            {logoutError && (
                                <p role="alert" aria-live="assertive" className="mt-2 text-xs font-medium text-[var(--error)]">
                                    {logoutError}
                                </p>
                            )}
                        </div>
                        <Button
                            variant="danger"
                            size="sm"
                            loading={loggingOut}
                            onClick={() => void handleLogout()}
                            className="shrink-0 self-start sm:self-center"
                            aria-label="Log out of your account"
                        >
                            {!loggingOut && (
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                    <polyline points="16 17 21 12 16 7" />
                                    <line x1="21" y1="12" x2="9" y2="12" />
                                </svg>
                            )}
                            {loggingOut ? "Signing out…" : "Sign out"}
                        </Button>
                    </div>
                </section>
                </div>
                </div>
            </div>
        </PageFrame>
    );
}
