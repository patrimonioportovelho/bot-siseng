import Link from "next/link";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { CapturarAmostra } from "@/components/capturar-amostra";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Destino do botão do navegador: conferir o anúncio capturado e incluir num estudo de mercado.
export default async function PortalAmostraPage() {
  const session = await requirePortalSession();
  const gestoes = await prisma.gestoes.findMany({
    where: { parceiro_id: session.parceiroId, excluido: false },
    orderBy: { updated_at: "desc" },
    select: { id: true, clientes: { select: { nome: true } }, imoveis: { select: { endereco: true, id_legado: true } } }
  });
  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />
      <div className="w-full max-w-3xl mx-auto px-4 py-6 flex flex-col gap-3">
        <Link href="/portal/gestao" className="text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para Gestão dos Imóveis
        </Link>
        <div className="text-lg font-bold text-gray-900">Amostra para o estudo de mercado</div>
        <CapturarAmostra area="portal" etiquetas={gestoes.map((g) => ({ id: g.id, rotulo: `${g.imoveis.endereco ?? g.imoveis.id_legado ?? "Imóvel"} — ${g.clientes.nome}` }))} />
      </div>
    </div>
  );
}
