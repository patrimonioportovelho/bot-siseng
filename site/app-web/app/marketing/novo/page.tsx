import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { MarketingForm } from "@/components/marketing-form";
import { listarParceirosAdministrativos } from "@/lib/parceiros/administrativos";
import { criarOrdemAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NovaOrdemMarketingPage({
  searchParams
}: {
  searchParams: Promise<{ imovel_id?: string }>;
}) {
  const { imovel_id: imovelIdInicial } = await searchParams;

  const [corretores, administrativos, empreendimentos, imoveis] = await Promise.all([
    prisma.parceiros.findMany({
      where: { funcao: "Corretor", status_funcao: "Ativo" },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    listarParceirosAdministrativos(),
    prisma.marketing_empreendimentos.findMany({
      where: { excluido: false, status: "Ativo" },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    // Pra permitir vincular a Ordem a um imóvel cadastrado já na criação
    // manual (pedido do usuário, 09/08/2026 — "marketing ir para os imóveis
    // como relatório"), mesmo padrão de app/manutencao/novo/page.tsx.
    prisma.imoveis.findMany({
      where: { excluido: false },
      orderBy: { created_at: "desc" },
      select: { id: true, id_legado: true, endereco: true }
    })
  ]);

  return (
    <div>
      <Topbar />

      <Link href="/marketing" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
        ← Voltar para Marketing
      </Link>

      <div className="text-sm font-bold text-gray-800 mb-4">Nova demanda de Marketing</div>

      <MarketingForm
        corretores={corretores}
        administrativos={administrativos}
        empreendimentos={empreendimentos}
        imoveis={imoveis}
        imovelIdInicial={imovelIdInicial ?? null}
        action={criarOrdemAction}
      />
    </div>
  );
}
