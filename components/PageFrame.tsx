type PageFrameProps = {
    children: React.ReactNode;
    className?: string;
};

export default function PageFrame({ children, className = "" }: PageFrameProps) {
    return (
        <div className={`app-scroll scrollbar-thin min-h-0 flex-1 bg-[var(--background)] px-4 pt-6 pb-[max(1.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))] sm:px-8 sm:pt-8 lg:px-10 lg:pt-10 ${className}`}>
            <div className="mx-auto w-full max-w-[77rem]">{children}</div>
        </div>
    );
}
