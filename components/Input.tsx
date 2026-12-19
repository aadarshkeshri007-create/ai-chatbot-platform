type InputProps = {
  label?: string;
  hint?: string;
  type?: string;
  id: string;
  name?: string;
  placeholder?: string;
  value: string;
  className?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  required?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  error?: string;
  rightSlot?: React.ReactNode;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
};

export default function Input({
  label = "",
  hint,
  type = "text",
  id,
  name,
  placeholder,
  value,
  onChange,
  className,
  disabled = false,
  required = false,
  readOnly = false,
  autoComplete,
  minLength,
  maxLength,
  error,
  rightSlot,
  onKeyDown,
}: InputProps) {
  const hasError = Boolean(error);
  const describedBy = [hint ? `${id}-hint` : "", hasError ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={id}
          className="text-[13px] font-medium text-[var(--text-primary)]"
        >
          {label}
          {required && (
            <span className="ml-1 text-[var(--brass)]" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <div className="relative">
        <input
          id={id}
          name={name}
          type={type}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          onKeyDown={onKeyDown}
          disabled={disabled}
          required={required}
          readOnly={readOnly}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          aria-invalid={hasError ? "true" : undefined}
          aria-describedby={describedBy}
          className={`w-full min-h-11 rounded-[var(--radius-control)] border bg-[var(--surface)] px-3.5 py-2.5 text-base sm:text-sm text-[var(--text-primary)] shadow-[var(--shadow-control)] placeholder:text-[var(--text-muted)] transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-[var(--border-strong)] focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--text-secondary)] disabled:shadow-none disabled:hover:border-[var(--border)] ${
            rightSlot ? "pr-11" : ""
          } ${
            hasError
              ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/20"
              : "border-[var(--border)] focus:border-[var(--focus)] focus:ring-[var(--focus)]/20"
          } ${className || ""}`}
        />
        {rightSlot}
      </div>

      {hint && !hasError && (
        <p id={`${id}-hint`} className="text-xs leading-5 text-[var(--text-secondary)]">
          {hint}
        </p>
      )}

      {hasError && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs font-medium text-[var(--error)] animate-[revealSoft_160ms_cubic-bezier(0.16,1,0.3,1)]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
