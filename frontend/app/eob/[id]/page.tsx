import { AppHeader } from "@/components/AppHeader";
import { EobDetailPage } from "@/components/eob/EobDetailPage";

export default async function EobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ claim?: string }>;
}) {
  const { id } = await params;
  const { claim } = await searchParams;
  const focusClaim = claim != null && /^\d+$/.test(claim) ? Number(claim) : null;
  return (
    <div className="min-h-screen">
      <AppHeader />
      <EobDetailPage id={id} focusClaim={focusClaim} />
    </div>
  );
}
