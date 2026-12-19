type PageHeaderProps = {
    eyebrow?: string;
    title: string;
    description: string;
    action?: React.ReactNode;
};

export default function PageHeader({
    title,
    description,
    action,
}: PageHeaderProps) {
    return (
        <header className="mb-7 flex flex-col gap-4 sm:mb-9 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
                <h1 className="text-[1.9rem] font-semibold leading-[1.12] tracking-[-0.034em] text-[var(--text-primary)] sm:text-[2.25rem]">
                    {title}
                </h1>
                <p className="mt-2 max-w-[64ch] text-[0.9375rem] leading-6 text-[var(--text-secondary)]">
                    {description}
                </p>
            </div>
            {action && <div className="shrink-0">{action}</div>}
        </header>
    );
}
