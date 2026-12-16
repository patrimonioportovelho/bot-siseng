import Link from "next/link";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { PortalRascunhoAviso } from "@/components/portal-rascunho-aviso";
import { GestaoKanbanCorretor } from "@/components/gestao-kanban-corretor";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Gestão dos Imóveis do corretor: fichas de captação e contratos de gestão no mesmo quadro do administrativo.
// Quem move os cards é o administrativo; aqui só se acompanha. Só sai da lista o que for excluído.
export default async function PortalGestaoPage() {
  const session = await requirePortalSession();

  const gestoes = await prisma.gestoes.findMany({
    where: { parceiro_id: session.parceiroId, excluido: false },
    orderBy: { created_at: "desc" },
    select: {
      id: true,
      coluna: true,
      tipo: true,
      valor_venda: true,
      chave_posse: true,
      clientes: { select: { nome: true } },
      parceiros: { select: { nome: true } },
      imoveis: { select: { endereco: true, id_legado: true, anuncio_id: true } }
    }
  });

  const cards = gestoes.map((g) => ({
    id: g.id,
    coluna: g.coluna,
    tipo: g.tipo,
    endereco: g.imoveis?.endereco ?? g.imoveis?.id_legado ?? "Sem endereço",
    cliente: g.clientes?.nome ?? null,
    corretor: g.parceiros?.nome ?? null,
    valorVenda: g.valor_venda === null ? null : Number(g.valor_venda),
    chavePosse: g.chave_posse,
    anuncioId: g.imoveis?.anuncio_id ?? null
  }));

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6">
        <Link href="/portal" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
          ← Voltar
        </Link>

        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <div className="text-lg font-bold text-gray-900">Gestão dos Imóveis</div>
          <div className="flex gap-2 flex-wrap">
            <Link href="/portal/captacao/novo" className="text-xs bg-white border border-gray-300 text-gray-700 rounded-lg px-4 py-2 font-semibold hover:bg-gray-50">
              + Nova ficha de captação
            </Link>
            <Link href="/portal/gestao/novo" className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold hover:opacity-90">
              + Novo contrato de gestão
            </Link>
          </div>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Ficha de captação é para imóvel sem exclusividade; contrato de gestão, para imóvel com exclusividade. Os cards mudam de coluna aqui conforme o
          administrativo avança. Clique em um card para abrir os detalhes e o documento.
        </p>

        <div className="mb-4 flex flex-col gap-2">
          <PortalRascunhoAviso chave="sis_rascunho_captacao" href="/portal/captacao/novo" label="ficha de captação" />
          <PortalRascunhoAviso chave="sis_rascunho_gestao" href="/portal/gestao/novo" label="contrato de gestão" />
        </div>

        <GestaoKanbanCorretor cards={cards} />
      </div>
    </div>
  );
}
