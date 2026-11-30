import Link from "next/link";

export function AppHeader() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white" aria-label="Home">
          DI
        </Link>
        <div>
          <p className="text-lg font-semibold leading-tight text-slate-900">Healthcare Document Ingestion</p>
          <p className="text-xs text-slate-500">837 EDI claims &amp; EOB / 835 images</p>
        </div>
      </div>
    </header>
  );
}
