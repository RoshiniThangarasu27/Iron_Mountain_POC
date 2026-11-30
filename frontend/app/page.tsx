import { redirect } from "next/navigation";

const LEGACY_TABS: Record<string, string> = {
  upload_eob: "/eob/upload",
  view_eob: "/eob",
  upload_837: "/837/upload",
  view_837: "/837",
  reconcile: "/reconciliation",
};

export default async function HomePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect((tab && LEGACY_TABS[tab]) || "/eob/upload");
}
