import type { ReactNode } from "react";

import { AppHeader } from "@/components/AppHeader";
import { TabNav } from "@/components/TabNav";

export default function TabsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6 lg:px-8">
        <TabNav />
        <div>{children}</div>
      </main>
    </div>
  );
}
