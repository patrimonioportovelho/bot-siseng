import { redirect } from "next/navigation";

export default async function PortalCaptacaoEtiquetaPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/portal/gestao/${(await params).id}`);
}
