import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { AtividadesTabs } from "@/components/atividades-tabs";
import { formatData, formatMoeda, hojePortoVelho } from "@/lib/format";
import {
  URGENCIA_LABEL,
  URGENCIA_COR,
  CHAVE_POSSE_LABEL as CHAVE_POSSE_LABEL_MANUTENCAO,
  labelColuna as labelColunaManutencao,
  iconeTipoServico
} from "@/lib/manutencao/opcoes";
import { CHAVE_POSSE_LABEL as CHAVE_POSSE_LABEL_GESTAO, labelColuna as labelColunaGestao } from "@/lib/gestoes/opcoes";
import { labelColuna as labelColunaMarketing, COLUNAS_KANBAN, COLUNAS_ENCERRADAS, colunaDaOrdem, prazoVencido, slaDaOrdem } from "@/lib/marketing/opcoes";
import { lojasSelecionadas } from "@/lib/lojas/filtro";

export const dynamic = "force-dynamic";

// Ordem de urgência pra ordenar a lista "em aberto" com emergencial primeiro
// — não dá pra confiar em ORDER BY alfabético (alta vem antes de baixa).
const ORDEM_URGENCIA: Record<string, number> = { emergencial: 0, alta: 1, media: 2, baixa: 3 };

// Painel compartilhado entre Manutenção e Gestões — mesmos indicadores de
// atividades atrasadas/próximas e chaves fora da imobiliária somam as duas
// origens; as listas "em aberto" ficam uma ao lado da outra (Manutenção e
// Gestões separadas, já que os itens não são comparáveis entre si).
export default async function ManutencaoPainelPage() {
  const hoje = hojePortoVelho();
  const em7dias = new Date(hoje);
  em7dias.setDate(em7dias.getDate() + 7);
  // Filtro de Loja (seletor no Topbar) — manutenções/gestões não têm loja
  // própria, só através do imóvel vinculado (sempre existe um). Imóvel sem
  // loja definida (cadastro legado) continua aparecendo em qualquer filtro.
  const lojasFiltro = await lojasSelecionadas();
  const filtroLojaImovel = { OR: [{ loja_id: { in: lojasFiltro } }, { loja_id: null }] };

  const [
    emAberto,
    chavesForaManutencao,
    atividadesAtrasadasManutencao,
    atividadesProximasManutencao,
    gestoesAbertas,
    chavesForaGestao,
    atividadesAtrasadasGestao,
    atividadesProximasGestao,
    ordensMarketingAbertas,
    atividadesAtrasadasMarketing,
    atividadesProximasMarketing,
    todasOrdensMarketing
  ] = await Promise.all([
    prisma.manutencoes.findMany({
      where: { excluido: false, coluna: { not: "pago" }, imoveis: filtroLojaImovel },
      include: {
        imoveis: { select: { id: true, id_legado: true, endereco: true } },
        clientes: { select: { nome: true } },
        parceiros: { select: { nome: true } }
      }
    }),
    prisma.manutencoes.findMany({
      where: { excluido: false, chave_posse: { not: "imobiliaria" }, imoveis: filtroLojaImovel },
      orderBy: { chave_atualizado_em: "asc" },
      include: { imoveis: { select: { id: true, id_legado: true, endereco: true } } }
    }),
    prisma.manutencao_atividades.count({
      where: { feito: false, data: { lt: hoje }, manutencoes: { excluido: false, imoveis: filtroLojaImovel } }
    }),
    prisma.manutencao_atividades.count({
      where: {
        feito: false,
        data: { gte: hoje, lt: em7dias },
        manutencoes: { excluido: false, imoveis: filtroLojaImovel }
      }
    }),
    prisma.gestoes.findMany({
      where: { excluido: false, coluna: { not: "proposta_negociacao" }, imoveis: filtroLojaImovel },
      include: {
        imoveis: { select: { id: true, id_legado: true, endereco: true } },
        clientes: { select: { nome: true } },
        parceiros: { select: { nome: true } }
      }
    }),
    prisma.gestoes.findMany({
      where: { excluido: false, chave_posse: { not: "imobiliaria" }, imoveis: filtroLojaImovel },
      orderBy: { chave_atualizado_em: "asc" },
      include: { imoveis: { select: { id: true, id_legado: true, endereco: true } } }
    }),
    prisma.gestao_atividades.count({
      where: { feito: false, data: { lt: hoje }, gestoes: { excluido: false, imoveis: filtroLojaImovel } }
    }),
    prisma.gestao_atividades.count({
      where: {
        feito: false,
        data: { gte: hoje, lt: em7dias },
        gestoes: { excluido: false, imoveis: filtroLojaImovel }
      }
    }),
    // Marketing não tem loja própria — aparece pra todo mundo, sem o filtro
    // de loja dos outros dois módulos, e sem "chaves fora" (não se aplica).
    prisma.marketing_ordens.findMany({
      where: { excluido: false, coluna: { notIn: COLUNAS_ENCERRADAS } },
      orderBy: { created_at: "desc" },
      include: {
        parceiros_marketing_ordens_solicitante_parceiro_idToparceiros: { select: { nome: true } },
        parceiros_marketing_ordens_responsavel_atual_idToparceiros: { select: { nome: true } }
      }
    }),
    prisma.marketing_atividades.count({
      where: { feito: false, data: { lt: hoje }, marketing_ordens: { excluido: false } }
    }),
    prisma.marketing_atividades.count({
      where: { feito: false, data: { gte: hoje, lt: em7dias }, marketing_ordens: { excluido: false } }
    }),
    // Base pros KPIs de Marketing (Fase 4, 09/08/2026, Manual seção 11) —
    // busca TODAS as Ordens (inclusive publicado/resultados, que entram no
    // "OMs por etapa" e no tempo médio de produção, mesmo não tendo SLA).
    prisma.marketing_ordens.findMany({
      where: { excluido: false },
      select: { coluna: true, tipo: true, briefing_completo: true, data_captacao: true, data_publicacao: true, coluna_atualizada_em: true, prazo_entrega: true }
    })
  ]);

  const omsEmAtraso = todasOrdensMarketing.filter(
    (o) => slaDaOrdem(o.coluna, o.tipo, o.coluna_atualizada_em)?.atrasado || prazoVencido(o.coluna, o.prazo_entrega)
  ).length;
  const omsAguardandoBriefing = todasOrdensMarketing.filter((o) => ["recebido", "stand_by"].includes(colunaDaOrdem(o.coluna)));
  const briefingsCompletos = omsAguardandoBriefing.filter((o) => o.briefing_completo).length;
  const briefingsIncompletos = omsAguardandoBriefing.length - briefingsCompletos;
  const omsComProducaoCompleta = todasOrdensMarketing.filter((o) => o.data_captacao && o.data_publicacao);
  const tempoMedioProducaoDias =
    omsComProducaoCompleta.length > 0
      ? Math.round(
          omsComProducaoCompleta.reduce(
            (soma, o) => soma + (new Date(o.data_publicacao!).getTime() - new Date(o.data_captacao!).getTime()) / 86400000,
            0
          ) / omsComProducaoCompleta.length
        )
      : null;
  const omsPorColuna: Record<string, number> = {};
  for (const o of todasOrdensMarketing) omsPorColuna[colunaDaOrdem(o.coluna)] = (omsPorColuna[colunaDaOrdem(o.coluna)] ?? 0) + 1;

  const emAbertoOrdenado = [...emAberto].sort(
    (a, b) => (ORDEM_URGENCIA[a.urgencia] ?? 9) - (ORDEM_URGENCIA[b.urgencia] ?? 9)
  );

  const atividadesAtrasadas = atividadesAtrasadasManutencao + atividadesAtrasadasGestao + atividadesAtrasadasMarketing;
  const atividadesProximas = atividadesProximasManutencao + atividadesProximasGestao + atividadesProximasMarketing;
  const chavesFora = chavesForaManutencao.length + chavesForaGestao.length;

  return (
    <div>
      <Topbar />

      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="text-sm font-bold text-gray-800">Atividades · Manutenção, Gestões &amp; Marketing</div>
        <AtividadesTabs ativo="/manutencao/painel" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div className="bg-white border border-gray-200 rounded-xl p-3">
          <div className="text-xs text-gray-500">Manutenções em aberto</div>
          <div className="text-lg font-bold mt-1 text-gray-900">{emAberto.length}</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3">
          <div className="text-xs text-gray-500">Atividades atrasadas</div>
          <div className="text-lg font-bold mt-1 text-[#B14226]">{atividadesAtrasadas}</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3">
          <div className="text-xs text-gray-500">Atividades nos próximos 7 dias</div>
          <div className="text-lg font-bold mt-1 text-[#33587F]">{atividadesProximas}</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3">
          <div className="text-xs text-gray-500">Chaves fora da imobiliária</div>
          <div className="text-lg font-bold mt-1 text-[#A9822E]">{chavesFora}</div>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-4 mb-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-sm font-bold text-gray-800 mb-3">Manutenções em aberto</div>
          <div className="flex flex-col gap-2">
            {emAbertoOrdenado.map((t) => {
              const cor = URGENCIA_COR[t.urgencia] ?? URGENCIA_COR.media;
              return (
                <Link
                  key={t.id}
                  href={`/manutencao/${t.id}`}
                  className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-800 truncate">
                      {iconeTipoServico(t.tipo_servico)} {t.titulo}
                    </div>
                    <div className="text-[11px] text-gray-400 truncate">
                      {t.imoveis.endereco ?? t.imoveis.id_legado ?? "—"} · {labelColunaManutencao(t.coluna)}
                    </div>
                  </div>
                  <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border shrink-0 ${cor.bg} ${cor.texto} ${cor.borda}`}>
                    {URGENCIA_LABEL[t.urgencia] ?? t.urgencia}
                  </span>
                </Link>
              );
            })}
            {emAbertoOrdenado.length === 0 && <p className="text-xs text-gray-400">Nenhuma manutenção em aberto.</p>}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-sm font-bold text-gray-800 mb-3">Gestões em andamento</div>
          <div className="flex flex-col gap-2">
            {gestoesAbertas.map((g) => (
              <Link
                key={g.id}
                href={`/gestoes/${g.id}`}
                className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-800 truncate">
                    {g.imoveis.endereco ?? g.imoveis.id_legado ?? "—"}
                  </div>
                  <div className="text-[11px] text-gray-400 truncate">
                    {g.clientes.nome} · {labelColunaGestao(g.coluna)}
                    {g.parceiros?.nome ? ` · ${g.parceiros.nome}` : ""}
                  </div>
                </div>
                {g.valor_venda != null && (
                  <span className="text-[11px] font-medium text-gray-700 shrink-0">{formatMoeda(g.valor_venda)}</span>
                )}
              </Link>
            ))}
            {gestoesAbertas.length === 0 && <p className="text-xs text-gray-400">Nenhuma gestão em andamento.</p>}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-sm font-bold text-gray-800 mb-3">Ordens de Marketing em aberto</div>
          <div className="flex flex-col gap-2">
            {ordensMarketingAbertas.map((o) => (
              <Link
                key={o.id}
                href={`/marketing/${o.id}`}
                className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-800 truncate">{o.titulo}</div>
                  <div className="text-[11px] text-gray-400 truncate">
                    {labelColunaMarketing(o.coluna)}
                    {o.parceiros_marketing_ordens_responsavel_atual_idToparceiros?.nome
                      ? ` · ${o.parceiros_marketing_ordens_responsavel_atual_idToparceiros.nome}`
                      : ""}
                  </div>
                </div>
                <span className="text-[10px] text-gray-400 shrink-0">{o.id_legado ?? ""}</span>
              </Link>
            ))}
            {ordensMarketingAbertas.length === 0 && <p className="text-xs text-gray-400">Nenhuma ordem em aberto.</p>}
          </div>
        </div>
      </div>

      {/* Indicadores de Marketing (Fase 4, 09/08/2026, Manual seção 11) — só
          o que o sistema tem dado real pra calcular: OMs em atraso (SLA por
          etapa), briefings completos/incompletos, tempo médio de produção e
          OMs por etapa. Regravações/rodadas de alteração do Manual original
          ficaram de fora — o sistema não registra esses eventos hoje. */}
      <div className="grid md:grid-cols-3 gap-4 mb-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-xs text-gray-500 mb-2">Marketing atrasado (SLA)</div>
          <div className={`text-lg font-bold ${omsEmAtraso > 0 ? "text-red-600" : "text-gray-900"}`}>{omsEmAtraso}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">de {todasOrdensMarketing.length} Ordens ativas</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-xs text-gray-500 mb-2">Briefings — Aguardando briefing</div>
          <div className="text-lg font-bold text-gray-900">
            {briefingsCompletos} completos <span className="text-gray-300">/</span>{" "}
            <span className={briefingsIncompletos > 0 ? "text-[#A9822E]" : "text-gray-900"}>{briefingsIncompletos} incompletos</span>
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-xs text-gray-500 mb-2">Tempo médio de produção</div>
          <div className="text-lg font-bold text-gray-900">
            {tempoMedioProducaoDias !== null ? `${tempoMedioProducaoDias} dias` : "—"}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">captação → publicação, {omsComProducaoCompleta.length} OMs</div>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4">
        <div className="text-sm font-bold text-gray-800 mb-3">Ordens de Marketing por etapa</div>
        <div className="flex flex-wrap gap-2">
          {COLUNAS_KANBAN.map((c) => (
            <span
              key={c.id}
              className="text-[11px] bg-gray-50 border border-gray-200 text-gray-600 rounded-full px-2.5 py-1"
            >
              {c.label}: <span className="font-semibold text-gray-800">{omsPorColuna[c.id] ?? 0}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-sm font-bold text-gray-800 mb-3">Chaves fora da imobiliária · Manutenção</div>
          <div className="flex flex-col gap-2">
            {chavesForaManutencao.map((t) => (
              <Link
                key={t.id}
                href={`/manutencao/${t.id}`}
                className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-800 truncate">{t.titulo}</div>
                  <div className="text-[11px] text-gray-400 truncate">
                    {t.imoveis.endereco ?? t.imoveis.id_legado ?? "—"}
                    {t.chave_com ? ` · com ${t.chave_com}` : ""}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-semibold text-gray-700">
                    {CHAVE_POSSE_LABEL_MANUTENCAO[t.chave_posse] ?? t.chave_posse}
                  </div>
                  {t.chave_atualizado_em && (
                    <div className="text-[10px] text-gray-400">{formatData(t.chave_atualizado_em)}</div>
                  )}
                </div>
              </Link>
            ))}
            {chavesForaManutencao.length === 0 && <p className="text-xs text-gray-400">Todas as chaves estão na imobiliária.</p>}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="text-sm font-bold text-gray-800 mb-3">Chaves fora da imobiliária · Gestões</div>
          <div className="flex flex-col gap-2">
            {chavesForaGestao.map((g) => (
              <Link
                key={g.id}
                href={`/gestoes/${g.id}`}
                className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-800 truncate">
                    {g.imoveis.endereco ?? g.imoveis.id_legado ?? "—"}
                  </div>
                  <div className="text-[11px] text-gray-400 truncate">{g.chave_com ? `com ${g.chave_com}` : ""}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-semibold text-gray-700">
                    {CHAVE_POSSE_LABEL_GESTAO[g.chave_posse] ?? g.chave_posse}
                  </div>
                  {g.chave_atualizado_em && (
                    <div className="text-[10px] text-gray-400">{formatData(g.chave_atualizado_em)}</div>
                  )}
                </div>
              </Link>
            ))}
            {chavesForaGestao.length === 0 && <p className="text-xs text-gray-400">Todas as chaves estão na imobiliária.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
