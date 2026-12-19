type ButtonProps = {
  children: React.ReactNode;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  loading?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  "aria-label"?: string;
  title?: string;
  variant?: "primary" | "secondary" | "tertiary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
};

export default function Button({
  children,
  type = "button",
  disabled = false,
  loading = false,
  onClick,
  className,
  "aria-label": ariaLabel,
  title,
  variant = "primary",
  size = "md",
}: ButtonProps) {
  const isEffectivelyDisabled = disabled || loading;

  const variants = {
    primary:
      "bg-[var(--accent)] text-white shadow-[var(--shadow-control)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-hover)]",
    secondary:
      "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-control)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]",
    tertiary:
      "bg-transparent text-[var(--accent-link)] hover:bg-[var(--accent-soft)]",
    ghost:
      "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
    danger:
      "border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--surface)] text-[var(--error)] hover:border-[color-mix(in_srgb,var(--error)_48%,var(--border))] hover:bg-[var(--error-soft)]",
  };

  const sizes = {
    sm: "min-h-9 px-3 py-1.5 text-xs gap-1.5",
    md: "min-h-11 px-4 py-2.5 text-sm gap-2",
    lg: "min-h-12 px-5 py-3 text-sm gap-2",
  };

  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center rounded-[var(--radius-control)] font-semibold transition-[background-color,border-color,color,transform,box-shadow,opacity] duration-150 ease-out active:scale-[0.985] active:translate-y-[0.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] disabled:cursor-not-allowed disabled:border-[var(--border)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--text-secondary)] disabled:shadow-none disabled:opacity-70 disabled:active:scale-100 disabled:active:translate-y-0 ${sizes[size]} ${variants[variant]} ${className || ""}`}
      type={type}
      disabled={isEffectivelyDisabled}
      aria-busy={loading ? "true" : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
    >
      {loading && (
        <svg
          className="h-4 w-4 shrink-0 animate-spin-slow"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="2.75"
            opacity="0.25"
          />
          <path
            d="M12 2a10 10 0 0 1 10 10"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
          />
        </svg>
      )}
      {children}
    </button>
  );
}
