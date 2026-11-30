"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { CheckIcon, FileTextIcon, ImageIcon, UploadIcon } from "@/components/ui/Icons";

export const TABS: { href: string; label: string; short: string; icon: ReactNode; match: (path: string) => boolean }[] = [
  { href: "/eob/upload", label: "Upload EOB", short: "Upload EOB", icon: <UploadIcon width={18} height={18} />, match: (p) => p === "/eob/upload" },
  {
    href: "/eob",
    label: "EOB Images",
    short: "EOB Images",
    icon: <ImageIcon width={18} height={18} />,
    match: (p) => p === "/eob" || (p.startsWith("/eob/") && p !== "/eob/upload"),
  },
  { href: "/837/upload", label: "Upload 837", short: "Upload 837", icon: <UploadIcon width={18} height={18} />, match: (p) => p === "/837/upload" },
  { href: "/837", label: "837 Claims", short: "837 Claims", icon: <FileTextIcon width={18} height={18} />, match: (p) => p === "/837" || (p.startsWith("/837/") && p !== "/837/upload") },
  { href: "/reconciliation", label: "Reconciliation", short: "Reconcile", icon: <CheckIcon width={18} height={18} />, match: (p) => p.startsWith("/reconciliation") },
];

export function TabNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main sections" className="grid w-full grid-cols-5 gap-1 rounded-xl bg-slate-200/70 p-1 sm:inline-flex sm:w-auto">
      {TABS.map((tab) => {
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            aria-label={tab.label}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-2 text-[11px] font-semibold leading-tight transition sm:shrink-0 sm:flex-row sm:gap-2 sm:whitespace-nowrap sm:px-4 sm:py-2.5 sm:text-sm ${
              active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab.icon}
            <span className="text-center sm:hidden">{tab.short}</span>
            <span className="hidden sm:inline">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
