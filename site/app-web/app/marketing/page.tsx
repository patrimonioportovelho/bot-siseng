import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { MarketingKanban, type DemandaKanban } from "@/components/marketing-kanban";
import { AtividadesTabs } from "@/components/atividades-tabs";
import { MarketingAbas } from "@/components/marketing-abas";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { moverColunaAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function MarketingPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const sessao = await getAdminSession();
  const podeEditar = !!sessao && nivelEmModulos(acessosDaSessao(sessao), ["marketing"]) === "editar";

  const [ordens, pedidosPendentesQtd] = await Promise.all([
    prisma.marketing_ordens.findMany({
      where: { excluido: false },
      orderBy: { created_at: "desc" },
      include: {
        parceiros_marketing_ordens_solicitante_parceiro_idToparceiros: { select: { nome: true } },
        parceiros_marketing_ordens_responsavel_atual_idToparceiros: { select: { nome: true } },
        imoveis: { select: { endereco: true, id_legado: true } },
        solicitacoes_agenda: { where: { excluido: false }, orderBy: { created_at: "desc" }, take: 1, select: { status: true } },
        producoes: { where: { excluido: false }, select: { id: true } }
      }
    }),
    prisma.solicitacoes_agenda.count({ where: { excluido: false, status: "pendente" } })
  ]);

  const demandas: DemandaKanban[] = ordens.map((o) => ({
    id: o.id,
    id_legado: o.id_legado,
    titulo: o.titulo,
    coluna: o.coluna,
    tipo: o.tipo,
    prioridade: o.prioridade,
    prazo_entrega: o.prazo_entrega?.toISOString() ?? null,
    coluna_atualizada_em: o.coluna_atualizada_em?.toISOString() ?? null,
    data_captacao: o.data_captacao?.toISOString() ?? null,
    bloqueio: o.bloqueio,
    briefing_completo: o.briefing_completo,
    solicitante: o.parceiros_marketing_ordens_solicitante_parceiro_idToparceiros?.nome ?? null,
    responsavel: o.parceiros_marketing_ordens_responsavel_atual_idToparceiros?.nome ?? null,
    agendamento: o.solicitacoes_agenda[0]?.status ?? null,
    producoes: o.producoes.length,
    texto: [o.imoveis?.endereco, o.imoveis?.id_legado, o.empreendimento, o.objetivo, o.briefing_dados ? Object.values(o.briefing_dados as Record<string, unknown>).join(" ") : ""].filter(Boolean).join(" ")
  }));

  return (
    <div>
      <Topbar />

      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <div className="text-sm font-bold text-gray-800">Marketing · Demandas</div>
          <div className="text-[11px] text-gray-500">Pedidos dos corretores e demandas internas, do recebimento à entrega</div>
        </div>
        <AtividadesTabs ativo="/marketing" />
      </div>

      <MarketingAbas ativa="demandas" />

      <div className="flex items-center justify-end gap-2 mb-3 flex-wrap">
        <Link href="/marketing/empreendimentos" className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
          Empreendimentos
        </Link>
        <Link href="/marketing/corretores" className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
          Corretores
        </Link>
        <Link href="/marketing/agenda" className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap flex items-center gap-1.5">
          Pedidos da Agenda
          {pedidosPendentesQtd > 0 && <span className="bg-[#A9822E] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">{pedidosPendentesQtd}</span>}
        </Link>
        {podeEditar && (
          <Link href="/marketing/novo" className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
            + Nova demanda
          </Link>
        )}
      </div>

      <MarketingKanban ordens={demandas} moverColuna={moverColunaAction} buscaInicial={(q ?? "").trim()} podeEditar={podeEditar} />
    </div>
  );
}
