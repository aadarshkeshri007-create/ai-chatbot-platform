export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="flex min-h-[60vh] items-center justify-center bg-[var(--background)] px-6"
    >
      <div className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin-slow rounded-full border-2 border-[var(--border)] border-t-[var(--accent)]"
        />
        <span>Loading…</span>
      </div>
    </div>
  );
}
