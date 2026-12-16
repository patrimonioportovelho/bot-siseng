import { Topbar } from "@/components/topbar";
import { MarketingAbas } from "@/components/marketing-abas";
import { ProducaoKanban, type ProducaoCard } from "@/components/producao-kanban";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { listarParceirosAdministrativos } from "@/lib/parceiros/administrativos";
import { ehGerenteMarketing } from "@/lib/marketing/gerente";
import { COLUNA_ARQUIVADA } from "@/lib/marketing/opcoes";

export const dynamic = "force-dynamic";

export default async function ProducaoPage({ searchParams }: { searchParams: Promise<{ producao?: string }> }) {
  const { producao } = await searchParams;
  const sessao = await getAdminSession();
  const acessos = sessao ? acessosDaSessao(sessao) : [];
  const podeEditar = !!sessao && nivelEmModulos(acessos, ["marketing"]) === "editar";

  const [producoes, demandas, administrativos] = await Promise.all([
    prisma.marketing_producoes.findMany({
      where: { excluido: false, marketing_ordens: { excluido: false, coluna: { not: COLUNA_ARQUIVADA } } },
      orderBy: { created_at: "desc" },
      include: {
        parceiros: { select: { nome: true } },
        marketing_ordens: {
          select: {
            id: true,
            id_legado: true,
            titulo: true,
            briefing_completo: true,
            imoveis: { select: { endereco: true } },
            parceiros_marketing_ordens_solicitante_parceiro_idToparceiros: { select: { nome: true, link_drive: true } }
          }
        }
      }
    }),
    // para criar produção direto do quadro: demandas ainda abertas
    prisma.marketing_ordens.findMany({ where: { excluido: false, coluna: { in: ["recebido", "stand_by", "em_andamento", "aguardando_briefing", "validacao", "roteiro", "aguardando_corretor", "gravacao", "triagem", "edicao", "aprovacao", "agendado"] } }, orderBy: { created_at: "desc" }, select: { id: true, id_legado: true, titulo: true } }),
    listarParceirosAdministrativos()
  ]);

  const eventos = await prisma.marketing_producao_eventos.findMany({ where: { producao_id: { in: producoes.map((p) => p.id) } }, orderBy: { criado_em: "desc" } });

  const cards: ProducaoCard[] = producoes.map((p) => {
    const o = p.marketing_ordens;
    const corretor = o.parceiros_marketing_ordens_solicitante_parceiro_idToparceiros;
    const dos = eventos.filter((e) => e.producao_id === p.id);
    return {
      id: p.id,
      peca: p.peca,
      status: p.status,
      pendencia: p.pendencia,
      marcos: (p.marcos ?? {}) as Record<string, string>,
      prazo: p.prazo_entrega?.toISOString().slice(0, 10) ?? null,
      responsavelId: p.responsavel_parceiro_id,
      responsavel: p.parceiros?.nome ?? null,
      revisoes: p.revisoes,
      versoes: dos.filter((e) => e.para === "em_aprovacao").length,
      demandaId: o.id,
      demandaCodigo: o.id_legado,
      demandaTitulo: o.titulo,
      briefingCompleto: o.briefing_completo,
      imovel: o.imoveis?.endereco ?? null,
      corretor: corretor?.nome ?? null,
      pastaCorretor: corretor?.link_drive ?? null,
      linkBrutos: p.arquivos_brutos_url,
      linkRevisao: p.versao_aprovacao_url,
      linkFinal: p.arquivo_final_url,
      historico: dos.slice(0, 30).map((e) => ({ id: e.id, quando: e.criado_em.toISOString(), quem: e.autor_nome, de: e.de, para: e.para, comentario: e.comentario, link: e.link }))
    };
  });

  return (
    <div>
      <Topbar />
      <div className="mb-2">
        <div className="text-sm font-bold text-gray-800">Marketing · Produção</div>
        <div className="text-[11px] text-gray-500">Cada entrega com responsável, prazo, aprovação e link no Drive</div>
      </div>
      <MarketingAbas ativa="producao" />
      <ProducaoKanban
        cards={cards}
        podeEditar={podeEditar}
        gerente={ehGerenteMarketing(acessos)}
        responsaveis={administrativos}
        demandas={demandas.map((d) => ({ id: d.id, rotulo: `${d.id_legado ?? ""} · ${d.titulo}` }))}
        abrirId={producao ?? null}
      />
    </div>
  );
}
