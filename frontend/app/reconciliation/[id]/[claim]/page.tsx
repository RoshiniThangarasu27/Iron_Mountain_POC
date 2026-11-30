import { AppHeader } from "@/components/AppHeader";
import { ReconciliationDetailPage } from "@/components/reconciliation/ReconciliationDetailPage";

export default async function ReconciliationClaimPage({ params }: { params: Promise<{ id: string; claim: string }> }) {
  const { id, claim } = await params;
  const claimIndex = /^\d+$/.test(claim) ? Number(claim) : -1;
  return (
    <div className="min-h-screen">
      <AppHeader />
      <ReconciliationDetailPage documentId={id} claimIndex={claimIndex} />
    </div>
  );
}
