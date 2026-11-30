import { AppHeader } from "@/components/AppHeader";
import { EdiDetailPage } from "@/components/edi/EdiDetailPage";

export default async function EdiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="min-h-screen">
      <AppHeader />
      <EdiDetailPage id={id} />
    </div>
  );
}
