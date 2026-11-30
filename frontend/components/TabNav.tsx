"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { CheckIcon, FileTextIcon, ImageIcon, UploadIcon } from "@/components/ui/Icons";

export const TABS: { href: string; label: string; icon: ReactNode; match: (path: string) => boolean }[] = [
  { href: "/eob/upload", label: "Upload EOB", icon: <UploadIcon width={18} height={18} />, match: (p) => p === "/eob/upload" },
  {
    href: "/eob",
    label: "EOB Images",
    icon: <ImageIcon width={18} height={18} />,
    match: (p) => p === "/eob" || (p.startsWith("/eob/") && p !== "/eob/upload"),
  },
  { href: "/837/upload", label: "Upload 837", icon: <UploadIcon width={18} height={18} />, match: (p) => p === "/837/upload" },
  { href: "/837", label: "837 Claims", icon: <FileTextIcon width={18} height={18} />, match: (p) => p === "/837" },
  { href: "/reconciliation", label: "Reconciliation", icon: <CheckIcon width={18} height={18} />, match: (p) => p.startsWith("/reconciliation") },
];

export function TabNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main sections" className="flex w-full max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 sm:inline-flex sm:w-auto">
      {TABS.map((tab) => {
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
              active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab.icon}
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
