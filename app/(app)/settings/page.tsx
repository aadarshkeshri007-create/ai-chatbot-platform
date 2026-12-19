"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useTheme, Theme } from "@/components/ThemeProvider";
import { createClient } from "@/lib/supabase/client";
import { isMissingSchemaFieldError, logSupabaseError } from "@/lib/supabase/error";
import {
    ASSISTANT_SETTINGS_LIMITS,
    DEFAULT_ASSISTANT_NAME,
    DEFAULT_BUSINESS_NAME,
    DEFAULT_RESPONSE_LENGTH,
    DEFAULT_WELCOME_MESSAGE,
    MAX_SUGGESTED_QUESTIONS,
    getAssistantSettings,
    parseSuggestedQuestions,
} from "@/lib/assistant-settings";
import type { ResponseLength } from "@/lib/assistant-settings";
import {
    DEFAULT_HANDOFF_INTRO,
    DEFAULT_RESPONSE_LANGUAGE,
    DEFAULT_RESPONSE_TONE,
    DEFAULT_UNKNOWN_ANSWER_BEHAVIOR,
    DEFAULT_UNKNOWN_ANSWER_MESSAGE,
} from "@/lib/assistant-behavior";
import type { ResponseLanguage, ResponseTone, UnknownAnswerBehavior } from "@/lib/assistant-behavior";
import { normalizeAllowedDomainInput } from "@/lib/public-chat-origin";
import { DEFAULT_BRAND_COLOR, getBrandTextColor, normalizeBrandColor } from "@/lib/brand-color";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, SELECT_CONTROL_CLASS } from "@/components/Field";

/* ── Types ─────────────────────────────────────── */

function RadioGroup<T extends string>({
    name,
    options,
    value,
    onChange,
    disabled = false,
}: {
    name: string;
    options: { value: T; label: string }[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
}) {
    return (
        <div role="radiogroup" aria-label={name.replaceAll("-", " ")} className="inline-flex max-w-full flex-wrap gap-1 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] p-1">
            {options.map((option) => {
                const selected = value === option.value;
                return (
                    <label
                        key={option.value}
                        className={`relative inline-flex min-h-10 cursor-pointer items-center rounded-[0.45rem] px-3 py-1.5 text-xs font-medium transition-[background-color,color] duration-150 ease-out focus-within:ring-2 focus-within:ring-[var(--focus)] focus-within:ring-offset-1 ${disabled ? "cursor-not-allowed opacity-60" : ""} ${
                            selected
                                ? "bg-[var(--accent-soft)] text-[var(--accent-link)]"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                    >
                        <input
                            type="radio"
                            name={name}
                            value={option.value}
                            checked={selected}
                            disabled={disabled}
                            onChange={() => onChange(option.value)}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                        />
                        {option.label}
                    </label>
                );
            })}
        </div>
    );
}

export default function SettingsPage() {
    /* ── Connected Theme State ─────────────────── */
    const { theme, setTheme } = useTheme();

    /* ── Local-only state ──────────────────────── */

    const [responseLength, setResponseLength] = useState<ResponseLength>(DEFAULT_RESPONSE_LENGTH);
    const [responsePreferencesAvailable, setResponsePreferencesAvailable] = useState(true);
    const [responseTone, setResponseTone] = useState<ResponseTone>(DEFAULT_RESPONSE_TONE);
    const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>(DEFAULT_RESPONSE_LANGUAGE);
    const [unknownAnswerBehavior, setUnknownAnswerBehavior] = useState<UnknownAnswerBehavior>(DEFAULT_UNKNOWN_ANSWER_BEHAVIOR);
    const [unknownAnswerMessage, setUnknownAnswerMessage] = useState(DEFAULT_UNKNOWN_ANSWER_MESSAGE);
    const [handoffEnabled, setHandoffEnabled] = useState(true);
    const [handoffIntro, setHandoffIntro] = useState(DEFAULT_HANDOFF_INTRO);
    const [behaviorSettingsAvailable, setBehaviorSettingsAvailable] = useState(true);
    const [businessName, setBusinessName] = useState(DEFAULT_BUSINESS_NAME);
    const [assistantName, setAssistantName] = useState(DEFAULT_ASSISTANT_NAME);
    const [welcomeMessage, setWelcomeMessage] = useState(DEFAULT_WELCOME_MESSAGE);
    const [customInstructions, setCustomInstructions] = useState("");
    const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);
    const [suggestedQuestionsAvailable, setSuggestedQuestionsAvailable] = useState(true);
    const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
    const [newAllowedDomain, setNewAllowedDomain] = useState("");
    const [allowedDomainsAvailable, setAllowedDomainsAvailable] = useState(true);
    const [allowedDomainsError, setAllowedDomainsError] = useState("");
    const [assistantId, setAssistantId] = useState<string | null>(null);
    const [brandColor, setBrandColor] = useState(DEFAULT_BRAND_COLOR);
    const [brandColorAvailable, setBrandColorAvailable] = useState(true);
    const [assistantIdError, setAssistantIdError] = useState("");
    const [assistantIdCopyStatus, setAssistantIdCopyStatus] = useState("");
    const [identityLoading, setIdentityLoading] = useState(true);
    const [identitySaving, setIdentitySaving] = useState(false);
    const [identityError, setIdentityError] = useState("");
    const [identitySuccess, setIdentitySuccess] = useState("");

    useEffect(() => {
        const loadAssistantSettings = async () => {
            const supabase = createClient();
            const { data: { user }, error: userError } = await supabase.auth.getUser();

            if (userError || !user) {
                setIdentityError("Unable to load your assistant settings.");
                setAssistantIdError("Unable to load your Assistant ID.");
                setIdentityLoading(false);
                return;
            }

            let { data, error } = await supabase
                .from("profiles")
                .select("business_name, assistant_name, welcome_message, custom_instructions, suggested_questions, allowed_domains")
                .eq("id", user.id)
                .maybeSingle();

            if (isMissingSchemaFieldError(error)) {
                // suggested_questions ships in its own migration. Until that
                // migration is applied, keep the rest of the settings working.
                console.warn(
                    "Assistant settings: suggested_questions is not available, hiding suggested questions.",
                    { code: error?.code, message: error?.message },
                );
                setSuggestedQuestionsAvailable(false);
                ({ data, error } = await supabase
                    .from("profiles")
                    .select("business_name, assistant_name, welcome_message, custom_instructions, allowed_domains")
                    .eq("id", user.id)
                    .maybeSingle());
            }

            if (isMissingSchemaFieldError(error)) {
            setAllowedDomainsAvailable(false);
            ({ data, error } = await supabase
                .from("profiles")
                .select("business_name, assistant_name, welcome_message, custom_instructions")
                .eq("id", user.id)
                .maybeSingle());
            }

            if (error) {
                logSupabaseError("Assistant settings load error:", error);
                setIdentityError("Unable to load your assistant settings.");
            } else {
                const settings = getAssistantSettings(data);
                setBusinessName(settings.businessName);
                setAssistantName(settings.assistantName);
                setWelcomeMessage(settings.welcomeMessage);
                setCustomInstructions(settings.customInstructions);
                setSuggestedQuestions(parseSuggestedQuestions(data?.suggested_questions));
                setAllowedDomains(
                    Array.isArray(data?.allowed_domains)
                        ? data.allowed_domains.filter(
                            (domain): domain is string => typeof domain === "string",
                        )
                        : [],
                );
            }

            const { data: profile, error: assistantIdLoadError } = await supabase
                .from("profiles")
                .select("assistant_id")
                .eq("id", user.id)
                .maybeSingle();

            if (assistantIdLoadError) {
                if (isMissingSchemaFieldError(assistantIdLoadError)) {
                    console.warn(
                        "Assistant ID is unavailable until its database migration is applied.",
                        { code: assistantIdLoadError.code, message: assistantIdLoadError.message },
                    );
                    setAssistantIdError(
                        "Your Assistant ID will appear after the database migration is applied.",
                    );
                } else {
                    logSupabaseError("Assistant ID load error:", assistantIdLoadError);
                    setAssistantIdError("Unable to load your Assistant ID.");
                }
            } else if (!profile?.assistant_id) {
                setAssistantIdError("No Assistant ID is available for your profile yet.");
            } else {
                setAssistantId(profile.assistant_id);
            }

            const { data: appearance, error: appearanceError } = await supabase
                .from("profiles")
                .select("brand_color")
                .eq("id", user.id)
                .maybeSingle();
            if (isMissingSchemaFieldError(appearanceError)) {
                setBrandColorAvailable(false);
            } else if (appearanceError) {
                logSupabaseError("Assistant brand color load error:", appearanceError);
            } else {
                setBrandColor(normalizeBrandColor(appearance?.brand_color) ?? DEFAULT_BRAND_COLOR);
            }

            const { data: responsePreferences, error: preferencesError } = await supabase
                .from("profiles")
                .select("response_style, response_length")
                .eq("id", user.id)
                .maybeSingle();
            if (isMissingSchemaFieldError(preferencesError)) {
                setResponsePreferencesAvailable(false);
            } else if (preferencesError) {
                logSupabaseError("Assistant response preferences load error:", preferencesError);
            } else {
                const preferences = getAssistantSettings(responsePreferences);
                setResponseLength(preferences.responseLength);
            }

            const { data: behaviorSettings, error: behaviorError } = await supabase
                .from("profiles")
                .select("response_tone, response_language, unknown_answer_behavior, unknown_answer_message, handoff_enabled, handoff_intro")
                .eq("id", user.id)
                .maybeSingle();
            if (isMissingSchemaFieldError(behaviorError)) {
                setBehaviorSettingsAvailable(false);
            } else if (behaviorError) {
                logSupabaseError("Assistant behavior settings load error:", behaviorError);
                setIdentityError("Unable to load assistant behavior settings.");
            } else {
                const behavior = getAssistantSettings(behaviorSettings);
                setResponseTone(behavior.responseTone);
                setResponseLanguage(behavior.responseLanguage);
                setUnknownAnswerBehavior(behavior.unknownAnswerBehavior);
                setUnknownAnswerMessage(behavior.unknownAnswerMessage);
                setHandoffEnabled(behavior.handoffEnabled);
                setHandoffIntro(behavior.handoffIntro);
            }

            setIdentityLoading(false);
        };

        loadAssistantSettings();
    }, []);

    const handleCopyAssistantId = async () => {
        if (!assistantId) return;

        try {
            await navigator.clipboard.writeText(assistantId);
            setAssistantIdCopyStatus("Assistant ID copied.");
        } catch {
            setAssistantIdCopyStatus(
                "Unable to copy the Assistant ID. Please copy it manually.",
            );
        }
    };

    const handleSuggestedQuestionChange = (index: number, value: string) => {
        setSuggestedQuestions((current) =>
            current.map((question, position) => (position === index ? value : question)),
        );
    };

    const handleAddSuggestedQuestion = () => {
        setSuggestedQuestions((current) =>
            current.length >= MAX_SUGGESTED_QUESTIONS ? current : [...current, ""],
        );
    };

    const handleRemoveSuggestedQuestion = (index: number) => {
        setSuggestedQuestions((current) =>
            current.filter((_, position) => position !== index),
        );
    };

    const handleAddAllowedDomain = () => {
        setAllowedDomainsError("");
        const normalized = normalizeAllowedDomainInput(newAllowedDomain);

        if (!normalized) {
            setAllowedDomainsError(
                "Enter a hostname only, such as support.example.com. Schemes, paths, ports, credentials, and wildcards are not allowed.",
            );
            return;
        }

        if (allowedDomains.includes(normalized)) {
            setAllowedDomainsError("That hostname has already been added.");
            return;
        }

        setAllowedDomains((current) => [...current, normalized]);
        setNewAllowedDomain("");
    };

    const handleAssistantSettingsSave = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setIdentityError("");
        setIdentitySuccess("");
        setAllowedDomainsError("");

        const nextBusinessName = businessName.trim();
        const nextAssistantName = assistantName.trim();
        const nextWelcomeMessage = welcomeMessage.trim();
        const nextCustomInstructions = customInstructions.trim();
        const nextSuggestedQuestions = suggestedQuestions
            .map((question) => question.trim())
            .filter((question) => question.length > 0);
        const nextAllowedDomains = allowedDomains.map(normalizeAllowedDomainInput);

        if (nextAllowedDomains.some((domain): domain is null => domain === null)) {
            setAllowedDomainsError("Remove or correct invalid allowed domains before saving.");
            return;
        }

        const normalizedAllowedDomains = [...new Set(nextAllowedDomains)] as string[];
        const nextBrandColor = normalizeBrandColor(brandColor);
        if (!nextBrandColor) {
            setIdentityError("Choose a valid brand color.");
            return;
        }

        if (!nextBusinessName || !nextAssistantName || !nextWelcomeMessage) {
            setIdentityError("All assistant identity fields are required.");
            return;
        }

        if (unknownAnswerBehavior === "custom_message" && !unknownAnswerMessage.trim()) {
            setIdentityError("Add the message the assistant should use when it cannot answer.");
            return;
        }
        if (handoffEnabled && !handoffIntro.trim()) {
            setIdentityError("Add a short introduction for support requests.");
            return;
        }
        if (unknownAnswerMessage.trim().length > 500 || handoffIntro.trim().length > 500) {
            setIdentityError("Fallback and handoff messages must be 500 characters or fewer.");
            return;
        }

        if (nextSuggestedQuestions.length > MAX_SUGGESTED_QUESTIONS) {
            setIdentityError(
                `You can save up to ${MAX_SUGGESTED_QUESTIONS} suggested questions.`,
            );
            return;
        }

        if (
            nextSuggestedQuestions.some(
                (question) =>
                    question.length > ASSISTANT_SETTINGS_LIMITS.suggestedQuestion,
            )
        ) {
            setIdentityError(
                `Each suggested question must be ${ASSISTANT_SETTINGS_LIMITS.suggestedQuestion} characters or fewer.`,
            );
            return;
        }

        setIdentitySaving(true);

        const supabase = createClient();
        const { data: { user }, error: userError } = await supabase.auth.getUser();

        if (userError || !user) {
            setIdentityError("Your session has expired. Please sign in again.");
            setIdentitySaving(false);
            return;
        }

        const { data, error } = await supabase
            .from("profiles")
            .update({
                business_name: nextBusinessName,
                assistant_name: nextAssistantName,
                welcome_message: nextWelcomeMessage,
                custom_instructions: nextCustomInstructions,
                ...(brandColorAvailable ? { brand_color: nextBrandColor } : {}),
                ...(responsePreferencesAvailable ? {
                    response_style: responseTone === "friendly" || responseTone === "empathetic"
                        ? "friendly"
                        : responseTone === "concise" ? "balanced" : "formal",
                    response_length: responseLength,
                } : {}),
                ...(behaviorSettingsAvailable ? {
                    response_tone: responseTone,
                    response_language: responseLanguage,
                    unknown_answer_behavior: unknownAnswerBehavior,
                    unknown_answer_message: unknownAnswerMessage.trim(),
                    handoff_enabled: handoffEnabled,
                    handoff_intro: handoffIntro.trim(),
                } : {}),
                ...(suggestedQuestionsAvailable
                    ? { suggested_questions: nextSuggestedQuestions }
                    : {}),
                ...(allowedDomainsAvailable
                    ? { allowed_domains: normalizedAllowedDomains }
                    : {}),
            })
            .eq("id", user.id)
            .select(
                suggestedQuestionsAvailable && allowedDomainsAvailable
                    ? "business_name, assistant_name, welcome_message, custom_instructions, suggested_questions, allowed_domains"
                    : suggestedQuestionsAvailable
                        ? "business_name, assistant_name, welcome_message, custom_instructions, suggested_questions"
                        : allowedDomainsAvailable
                            ? "business_name, assistant_name, welcome_message, custom_instructions, allowed_domains"
                            : "business_name, assistant_name, welcome_message, custom_instructions",
            )
            .maybeSingle();

        if (error) {
            logSupabaseError("Assistant settings save error:", error);
            setIdentityError("Unable to save your assistant settings. Please try again.");
        } else if (!data) {
            console.error("Assistant settings save error: profile row not found", {
                userId: user.id,
            });
            setIdentityError("Your profile could not be found. Please try again after the database migration is applied.");
        } else {
            setBusinessName(nextBusinessName);
            setAssistantName(nextAssistantName);
            setWelcomeMessage(nextWelcomeMessage);
            setCustomInstructions(nextCustomInstructions);
            setSuggestedQuestions(nextSuggestedQuestions);
            setAllowedDomains(normalizedAllowedDomains);
            setBrandColor(nextBrandColor);
            setIdentitySuccess(
                !brandColorAvailable || !responsePreferencesAvailable || !behaviorSettingsAvailable
                    ? "Available assistant settings saved. Apply the assistant behavior migration to save the new behavior controls."
                    : "Assistant settings saved.",
            );
        }

        setIdentitySaving(false);
    };

    return (
        <PageFrame>
            <div className="mx-auto w-full max-w-6xl">
                <PageHeader
                    title="Settings"
                    description="Manage your assistant’s identity, widget, reply preferences, and workspace appearance."
                />

                <div className={desk.settingsLayout}>
                <nav aria-label="Settings sections" className={desk.settingsNav}>
                    {[["settings-assistant", "Assistant identity"], ["settings-domains", "Assistant ID"], ["settings-general", "Appearance"], ["settings-ai", "Response behavior"], ["settings-account", "Account"]].map(([id, label]) => (
                        <a
                            key={id}
                            href={`#${id}`}
                        >
                            {label}
                        </a>
                    ))}
                </nav>

                <div className="min-w-0 space-y-5">
                <form id="settings-assistant" onSubmit={handleAssistantSettingsSave} className={desk.settingsCard}>
                    <div className="border-b border-[var(--border)] pb-4">
                        <h2 className="text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                            Assistant identity
                        </h2>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                            These details appear in your widget and guide how your AI assistant answers visitors.
                        </p>
                    </div>

                    <fieldset disabled={identityLoading || identitySaving} className="grid min-w-0 gap-x-6 gap-y-5 pt-5 sm:grid-cols-2">
                        <div>
                            <label htmlFor="business-name" className="text-[13px] font-medium text-[var(--text-primary)]">Business name</label>
                            <input id="business-name" value={businessName} onChange={(event) => setBusinessName(event.target.value)} maxLength={ASSISTANT_SETTINGS_LIMITS.businessName} required className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-11`} />
                        </div>
                        <div>
                            <label htmlFor="assistant-name" className="text-[13px] font-medium text-[var(--text-primary)]">Assistant name</label>
                            <input id="assistant-name" value={assistantName} onChange={(event) => setAssistantName(event.target.value)} maxLength={ASSISTANT_SETTINGS_LIMITS.assistantName} required className={`${FIELD_CONTROL_CLASS} mt-1.5 min-h-11`} />
                        </div>
                        <div className="sm:col-span-2">
                            <label htmlFor="welcome-message" className="text-[13px] font-medium text-[var(--text-primary)]">Welcome message</label>
                            <textarea id="welcome-message" value={welcomeMessage} onChange={(event) => setWelcomeMessage(event.target.value)} maxLength={ASSISTANT_SETTINGS_LIMITS.welcomeMessage} required rows={2} className={`${FIELD_CONTROL_CLASS} mt-1.5 resize-y`} />
                        </div>
                        <div className="sm:col-span-2">
                            <label htmlFor="custom-instructions" className="text-[13px] font-medium text-[var(--text-primary)]">Custom instructions</label>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">Business guidance may shape tone and focus, while grounding and safety rules always take precedence.</p>
                            <textarea id="custom-instructions" value={customInstructions} onChange={(event) => setCustomInstructions(event.target.value)} maxLength={ASSISTANT_SETTINGS_LIMITS.customInstructions} rows={4} className={`${FIELD_CONTROL_CLASS} mt-1.5 resize-y`} />
                            <p className="mt-1 text-right font-mono text-[11px] tabular-nums text-[var(--text-muted)]">{customInstructions.length}/{ASSISTANT_SETTINGS_LIMITS.customInstructions}</p>
                        </div>

                        {/* Brand Color */}
                        <div className="sm:col-span-2 border-t border-[var(--border)] pt-5">
                            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                                <div>
                                    <label htmlFor="assistant-brand-color" className="text-[13px] font-semibold text-[var(--text-primary)]">Widget brand color</label>
                                    <p className="mt-1 text-xs text-[var(--text-secondary)]">Sets the launcher, widget header, customer bubbles, and primary actions.</p>
                                    {!brandColorAvailable && <p role="status" className="mt-1 text-xs text-[var(--warning)]">Apply the brand color migration to save this setting. The default color remains active until then.</p>}
                                </div>
                                <div className="flex items-center gap-2.5">
                                    {identityLoading ? (
                                        <>
                                            <div className="skeleton h-10 w-12 rounded-[var(--radius-control)]" />
                                            <div className="skeleton h-7 w-20 rounded-md" />
                                        </>
                                    ) : (
                                        <>
                                            <input
                                                id="assistant-brand-color"
                                                type="color"
                                                value={brandColor}
                                                onChange={(event) => setBrandColor(event.target.value)}
                                                disabled={!brandColorAvailable}
                                                aria-label="Widget brand color"
                                                className="h-10 w-12 cursor-pointer rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-control)] disabled:cursor-not-allowed disabled:opacity-60"
                                            />
                                            <code className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 font-mono text-xs font-medium text-[var(--text-primary)]">{brandColor}</code>
                                        </>
                                    )}
                                </div>
                            </div>

                            {identityLoading ? (
                                <div className="skeleton mt-4 h-32 max-w-sm rounded-[var(--radius-panel)]" aria-hidden="true" />
                            ) : (
                                <div className="mt-4 max-w-sm overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]" aria-label="Widget brand preview">
                                    <div className="flex items-center justify-between px-4 py-2.5 text-xs font-semibold" style={{ backgroundColor: brandColor, color: getBrandTextColor(brandColor) }}>
                                        <span>{assistantName || "Your Assistant"}</span>
                                        <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" aria-hidden="true" />
                                    </div>
                                    <div className="space-y-2.5 bg-[var(--background)] p-3.5">
                                        <div className="w-fit max-w-[85%] rounded-[var(--radius-control)] rounded-tl-sm border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-primary)]">
                                            How can I help today?
                                        </div>
                                        <div className="ml-auto w-fit max-w-[85%] rounded-[var(--radius-control)] rounded-br-sm px-3 py-2 text-xs font-medium" style={{ backgroundColor: brandColor, color: getBrandTextColor(brandColor) }}>
                                            Track my order
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Suggested Questions */}
                        <div className="sm:col-span-2 border-t border-[var(--border)] pt-5">
                            <div className="flex items-baseline justify-between gap-3">
                                <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">Suggested questions</h3>
                                {suggestedQuestionsAvailable && (
                                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">{suggestedQuestions.length}/{MAX_SUGGESTED_QUESTIONS}</span>
                                )}
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                Show up to {MAX_SUGGESTED_QUESTIONS} starter prompts before a visitor types. Defaults appear when none are saved.
                            </p>
                            {!suggestedQuestionsAvailable && (
                                <p role="status" className="mt-2 text-xs text-[var(--warning)]">
                                    Not available yet — apply the suggested questions migration first.
                                </p>
                            )}
                            {suggestedQuestionsAvailable && (
                                <div className="mt-3 flex flex-col gap-2">
                                    {suggestedQuestions.map((question, index) => (
                                        <div key={index} className="flex items-center gap-2">
                                            <input
                                                value={question}
                                                onChange={(event) => handleSuggestedQuestionChange(index, event.target.value)}
                                                maxLength={ASSISTANT_SETTINGS_LIMITS.suggestedQuestion}
                                                placeholder="e.g. What is your return policy?"
                                                aria-label={`Suggested question ${index + 1}`}
                                                className={`${FIELD_CONTROL_CLASS} min-w-0 flex-1 min-h-10 py-2`}
                                            />
                                            <Button
                                                size="sm"
                                                variant="danger"
                                                onClick={() => handleRemoveSuggestedQuestion(index)}
                                                aria-label={`Remove suggested question ${index + 1}`}
                                                className="shrink-0"
                                            >
                                                Remove
                                            </Button>
                                        </div>
                                    ))}
                                    <div className="pt-1">
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={handleAddSuggestedQuestion}
                                            disabled={suggestedQuestions.length >= MAX_SUGGESTED_QUESTIONS}
                                        >
                                            + Add question
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Allowed Domains */}
                        <div className="sm:col-span-2 border-t border-[var(--border)] pt-5">
                            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">Allowed domains</h3>
                            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
                                Restrict this assistant to exact hostnames such as <code className="font-mono text-[var(--text-primary)]">support.example.com</code>. Leave empty to disable assistant-specific restrictions.
                            </p>
                            {!allowedDomainsAvailable ? (
                                <p role="status" className="mt-2 text-xs text-[var(--warning)]">
                                    Not available yet — apply the allowed domains migration first.
                                </p>
                            ) : (
                                <>
                                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                        <input
                                            id="new-allowed-domain"
                                            value={newAllowedDomain}
                                            onChange={(event) => {
                                                setNewAllowedDomain(event.target.value);
                                                setAllowedDomainsError("");
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter") {
                                                    event.preventDefault();
                                                    handleAddAllowedDomain();
                                                }
                                            }}
                                            placeholder="support.example.com"
                                            aria-describedby="allowed-domains-help"
                                            className={`${FIELD_CONTROL_CLASS} min-w-0 flex-1 min-h-10 py-2 font-mono`}
                                        />
                                        <Button size="sm" variant="secondary" onClick={handleAddAllowedDomain} className="min-h-10 shrink-0">
                                            + Add domain
                                        </Button>
                                    </div>
                                    <p id="allowed-domains-help" className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                                        Hostname only — no scheme, path, port, credentials, or wildcards.
                                    </p>
                                    {allowedDomains.length > 0 && (
                                        <ul className="mt-3 flex flex-col gap-2">
                                            {allowedDomains.map((domain) => (
                                                <li key={domain} className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3.5 py-2 text-sm text-[var(--text-primary)]">
                                                    <code className="min-w-0 break-all font-mono text-xs">{domain}</code>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        onClick={() => {
                                                            setAllowedDomains((current) => current.filter((item) => item !== domain));
                                                            setAllowedDomainsError("");
                                                        }}
                                                        aria-label={`Remove ${domain}`}
                                                        className="shrink-0 hover:bg-[var(--error-soft)] hover:text-[var(--error)]"
                                                    >
                                                        Remove
                                                    </Button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    {allowedDomainsError && (
                                        <p role="alert" className="mt-2 text-xs font-medium text-[var(--error)]">{allowedDomainsError}</p>
                                    )}
                                </>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 sm:col-span-2">
                            <div className="min-h-5">
                                {identityLoading && <p className="text-xs text-[var(--text-secondary)]">Loading assistant settings…</p>}
                                {identityError && <p role="alert" aria-live="assertive" className="text-xs font-medium text-[var(--error)]">{identityError}</p>}
                                {identitySuccess && <p role="status" aria-live="polite" className="text-xs font-medium text-[var(--success)]">{identitySuccess}</p>}
                            </div>
                            <Button type="submit" loading={identitySaving} disabled={identityLoading}>
                                {identitySaving ? "Saving…" : "Save assistant settings"}
                            </Button>
                        </div>
                    </fieldset>
                </form>

                {/* Assistant ID */}
                <section id="settings-domains" aria-labelledby="assistant-id-heading" className={desk.settingsCard}>
                    <div className="mb-3">
                        <h2 id="assistant-id-heading" className="text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                            Assistant ID
                        </h2>
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                            Use this identifier to connect your assistant widget to any website.
                        </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                            aria-label="Assistant ID"
                            readOnly
                            value={assistantId ?? ""}
                            placeholder={identityLoading ? "Loading…" : ""}
                            className={`${FIELD_CONTROL_CLASS} min-w-0 flex-1 bg-[var(--background)] font-mono text-xs sm:text-sm`}
                        />
                        <Button variant="secondary" onClick={() => void handleCopyAssistantId()} disabled={!assistantId} className="shrink-0">
                            {assistantIdCopyStatus === "Assistant ID copied." ? "Copied" : "Copy ID"}
                        </Button>
                    </div>
                    {(assistantIdError || assistantIdCopyStatus) && (
                        <p role={assistantIdError ? "alert" : "status"} className={`mt-2 text-xs font-medium ${assistantIdError ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>
                            {assistantIdError || assistantIdCopyStatus}
                        </p>
                    )}
                </section>

                {/* General / Appearance */}
                <section id="settings-general" className={desk.settingsCard} aria-labelledby="appearance-heading">
                    <h2 id="appearance-heading" className="mb-4 text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                        Appearance
                    </h2>
                    <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="text-sm font-medium text-[var(--text-primary)]">Theme</p>
                            <p className="text-xs text-[var(--text-secondary)]">Choose your preferred workspace appearance.</p>
                        </div>
                        <RadioGroup<Theme>
                            name="theme"
                            value={theme}
                            onChange={setTheme}
                            options={[
                                { value: "system", label: "System" },
                                { value: "light", label: "Light" },
                                { value: "dark", label: "Dark" },
                            ]}
                        />
                    </div>
                </section>

                {/* AI Preferences */}
                <section id="settings-ai" className={desk.settingsCard} aria-labelledby="response-heading">
                    <h2 id="response-heading" className="mb-4 text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                        Response behavior
                    </h2>
                    <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] text-sm">
                        {!behaviorSettingsAvailable && (
                            <p role="status" className="bg-[var(--warning-soft)] px-5 py-3 text-xs text-[var(--warning)]">
                                Apply the assistant behavior migration before these settings can be saved.
                            </p>
                        )}
                        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                                <p className="font-medium text-[var(--text-primary)]">Response tone</p>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Grounding and safety rules always take precedence.</p>
                            </div>
                            <RadioGroup<ResponseTone>
                                name="response-tone"
                                value={responseTone}
                                onChange={setResponseTone}
                                disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                options={[
                                    { value: "professional", label: "Professional" },
                                    { value: "friendly", label: "Friendly" },
                                    { value: "concise", label: "Concise" },
                                    { value: "empathetic", label: "Empathetic" },
                                ]}
                            />
                        </div>
                        <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(220px,300px)] sm:items-center">
                            <div>
                                <label htmlFor="response-language" className="font-medium text-[var(--text-primary)]">Default language</label>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Automatic follows the visitor&apos;s language.</p>
                            </div>
                            <select
                                id="response-language"
                                value={responseLanguage}
                                onChange={(event) => setResponseLanguage(event.target.value as ResponseLanguage)}
                                disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                className={`${SELECT_CONTROL_CLASS} min-h-11 w-full`}
                            >
                                <option value="auto">Automatic (match customer)</option>
                                <option value="en">English</option>
                                <option value="es">Spanish</option>
                                <option value="fr">French</option>
                                <option value="de">German</option>
                                <option value="pt">Portuguese</option>
                                <option value="hi">Hindi</option>
                                <option value="ja">Japanese</option>
                                <option value="zh">Chinese</option>
                                <option value="ar">Arabic</option>
                            </select>
                        </div>
                        <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(220px,300px)] sm:items-start">
                            <div>
                                <label htmlFor="unknown-answer-behavior" className="font-medium text-[var(--text-primary)]">When the answer isn&apos;t in your docs</label>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Unsupported business claims are never invented.</p>
                            </div>
                            <div className="space-y-2">
                                <select
                                    id="unknown-answer-behavior"
                                    value={unknownAnswerBehavior}
                                    onChange={(event) => setUnknownAnswerBehavior(event.target.value as UnknownAnswerBehavior)}
                                    disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                    className={`${SELECT_CONTROL_CLASS} min-h-11 w-full`}
                                >
                                    <option value="contact_support">Admit uncertainty and suggest support</option>
                                    <option value="offer_handoff" disabled={!handoffEnabled}>Offer a support request</option>
                                    <option value="custom_message">Use my fallback message</option>
                                </select>
                                {unknownAnswerBehavior === "custom_message" && (
                                    <textarea
                                        aria-label="Unknown answer fallback message"
                                        value={unknownAnswerMessage}
                                        onChange={(event) => setUnknownAnswerMessage(event.target.value)}
                                        maxLength={500}
                                        rows={3}
                                        disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                        className={`${FIELD_CONTROL_CLASS} min-h-20`}
                                    />
                                )}
                            </div>
                        </div>
                        <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(220px,300px)] sm:items-start">
                            <div>
                                <label htmlFor="handoff-enabled" className="font-medium text-[var(--text-primary)]">Human support requests</label>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Lets visitors leave inquiries that sync to your Support Inbox and webhook.</p>
                            </div>
                            <div className="space-y-2.5">
                                <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-[var(--text-primary)]">
                                    <input
                                        id="handoff-enabled"
                                        type="checkbox"
                                        checked={handoffEnabled}
                                        onChange={(event) => {
                                            const enabled = event.target.checked;
                                            setHandoffEnabled(enabled);
                                            if (!enabled && unknownAnswerBehavior === "offer_handoff") setUnknownAnswerBehavior("contact_support");
                                        }}
                                        disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                        className="sr-only peer"
                                    />
                                    <span
                                        aria-hidden="true"
                                        className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface-muted)] transition-colors duration-150 peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus)] peer-focus-visible:ring-offset-2 peer-disabled:opacity-60"
                                    >
                                        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${handoffEnabled ? "translate-x-5" : "translate-x-1"}`} />
                                    </span>
                                    <span>Allow support requests</span>
                                </label>
                                {handoffEnabled && (
                                    <textarea
                                        aria-label="Human handoff introduction"
                                        value={handoffIntro}
                                        onChange={(event) => setHandoffIntro(event.target.value)}
                                        maxLength={500}
                                        rows={2}
                                        disabled={identityLoading || identitySaving || !behaviorSettingsAvailable}
                                        className={`${FIELD_CONTROL_CLASS} min-h-20`}
                                    />
                                )}
                            </div>
                        </div>
                        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                                <p className="font-medium text-[var(--text-primary)]">Response length</p>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Controls answer detail; grounding stays enabled.</p>
                                {!responsePreferencesAvailable && <p role="status" className="mt-1 text-xs text-[var(--warning)]">Apply the widget settings migration to save response preferences.</p>}
                            </div>
                            <RadioGroup<ResponseLength>
                                name="response-length"
                                value={responseLength}
                                onChange={setResponseLength}
                                disabled={identityLoading || identitySaving || !responsePreferencesAvailable}
                                options={[
                                    { value: "short", label: "Short" },
                                    { value: "balanced", label: "Balanced" },
                                    { value: "detailed", label: "Detailed" },
                                ]}
                            />
                        </div>
                        <div className="flex items-center justify-between gap-4 bg-[var(--background)]/45 px-5 py-3.5 text-sm">
                            <div>
                                <p className="font-medium text-[var(--text-primary)]">Knowledge grounding</p>
                                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Always enforced — unsupported claims are declined.</p>
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--success)]">
                                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                                Always on
                            </span>
                        </div>
                    </div>
                </section>

                {/* Account */}
                <section id="settings-account" className={desk.settingsCard} aria-labelledby="account-heading">
                    <h2 id="account-heading" className="mb-3 text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">Account</h2>
                    <div className="border-t border-[var(--border)]">
                        <Link
                            href="/profile"
                            className="flex min-h-[48px] items-center justify-between px-5 py-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus)]"
                        >
                            <span className="flex items-center gap-2.5">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[var(--text-secondary)]">
                                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                                    <circle cx="12" cy="7" r="4" />
                                </svg>
                                Profile details
                            </span>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[var(--text-muted)]">
                                <polyline points="9 18 15 12 9 6" />
                            </svg>
                        </Link>
                    </div>
                </section>

                <div className="border-t border-[var(--border)] pt-5 text-center text-xs text-[var(--text-muted)]">
                    Assistant identity and behavior settings sync to your account. Theme preference is stored in this browser.
                </div>
                </div>
                </div>
            </div>
        </PageFrame>
    );
}
