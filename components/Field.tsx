/**
 * Shared SupportAI form-control and status styling primitives.
 * Keeps every textarea, select, inline badge, and alert visually identical
 * without introducing external UI dependencies.
 */

export const FIELD_CONTROL_CLASS =
  "w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base sm:text-sm text-[var(--text-primary)] shadow-[var(--shadow-control)] placeholder:text-[var(--text-muted)] transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-[var(--border-strong)] focus:border-[var(--focus)] focus:outline-none focus:ring-2 focus:ring-[var(--focus)]/20 disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--text-secondary)] disabled:shadow-none disabled:hover:border-[var(--border)]";

export const SELECT_CONTROL_CLASS =
  "harbor-select min-h-10 cursor-pointer rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] pl-3 pr-9 py-2 text-sm text-[var(--text-primary)] shadow-[var(--shadow-control)] whitespace-nowrap overflow-hidden text-ellipsis transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-[var(--border-strong)] focus:border-[var(--focus)] focus:outline-none focus:ring-2 focus:ring-[var(--focus)]/20 disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--text-secondary)] disabled:shadow-none";

type BadgeTone = "neutral" | "accent" | "brass" | "success" | "warning" | "error";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]",
  accent: "bg-[var(--accent-soft)] text-[var(--accent-link)] border-[color-mix(in_srgb,var(--accent)_22%,transparent)]",
  brass: "bg-[var(--brass-soft)] text-[var(--brass)] border-[color-mix(in_srgb,var(--brass)_24%,transparent)]",
  success: "bg-[var(--success-soft)] text-[var(--success)] border-[color-mix(in_srgb,var(--success)_22%,transparent)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)] border-[color-mix(in_srgb,var(--warning)_24%,transparent)]",
  error: "bg-[var(--error-soft)] text-[var(--error)] border-[color-mix(in_srgb,var(--error)_24%,transparent)]",
};

export function StatusBadge({
  children,
  tone = "neutral",
  dot = false,
  className = "",
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 ${BADGE_TONES[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      )}
      {children}
    </span>
  );
}

export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-9.5A7.5 7.5 0 0 1 10.5 4h2A7.5 7.5 0 0 1 20 11.5Z" />
      <path d="M8 12h8M8 15h5" />
    </svg>
  );
}
