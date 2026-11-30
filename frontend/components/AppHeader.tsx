import Link from "next/link";

export function AppHeader() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
        <Link href="/" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white" aria-label="Home">
          DI
        </Link>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold sm:text-lg leading-tight text-slate-900">Healthcare Document Ingestion</p>
          <p className="truncate text-xs text-slate-500">837 EDI claims &amp; EOB / 835 images</p>
        </div>
      </div>
    </header>
  );
}
