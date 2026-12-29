import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { ContratoAdministracao } from "@/components/contrato-administracao";
import { carregarDocumentoAdministracao, faltasDaAdministracao } from "@/lib/administracoes/contrato";
import { AdministracaoForm } from "@/components/administracao-form";
import { StatusTransacaoSelect } from "@/components/status-transacao-select";
import { FUNCOES_CAPTADOR } from "@/lib/administracoes/opcoes";
import { formatMoeda, formatDataCalendario } from "@/lib/format";
import { AdministracaoEtiqueta } from "@/components/administracao-etiqueta";
import { LinkPainel } from "@/components/etiqueta-abas";
import { Secao } from "@/components/etiqueta-campos";
import { MovimentacoesTransacaoLista } from "@/components/movimentacoes-transacao-lista";
import { TransacaoHistorico } from "@/components/transacao-historico";
import { historicoDaAdministracao } from "@/lib/transacoes/historico";
import { atualizarAdministracaoAction, apagarAdministracaoAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AdministracaoDetalhePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string; embed?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { salvo, embed, erro } = await searchParams;
  const embutido = embed === "1";
  const session = await getAdminSession();

  const [administracao, lojas, clientes, imoveis, parceiros, transacoes] = await Promise.all([
    prisma.adm_imoveis.findUnique({
      where: { id },
      include: {
        clientes: true,
        lojas: true,
        parceiros: { select: { nome: true } },
        imoveis: {
          include: {
            imoveis_proprietarios: { orderBy: { ordem: "asc" }, include: { clientes: true } }
          }
        }
      }
    }),
    prisma.lojas.findMany({ orderBy: { nome: "asc" } }),
    prisma.clientes.findMany({
      // NULL em status_cadastro conta como "não arquivado" — ver mesmo
      // comentário em app/imoveis/novo/page.tsx.
      where: { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, id_legado: true, parceiro_id: true }
    }),
    prisma.imoveis.findMany({
      where: { excluido: false },
      orderBy: { created_at: "desc" },
      select: {
        id: true,
        id_legado: true,
        endereco: true,
        inscricao: true,
        imoveis_proprietarios: {
          orderBy: { ordem: "asc" },
          select: { clientes: { select: { id: true, nome: true } } }
        }
      }
    }),
    prisma.parceiros.findMany({
      // quem está gravado continua na lista (mesmo externo ou desligado), senão salvar apagaria o corretor
      where: { OR: [{ funcao: { in: FUNCOES_CAPTADOR } }, { adm_imoveis: { some: { id } } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    prisma.transacoes.findMany({
      where: { adm_imovel_id: id, excluido: false },
      orderBy: { created_at: "desc" },
      include: {
        clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } }
      }
    })
  ]);

  if (!administracao) notFound();

  // lançamentos do Financeiro ligados às locações deste imóvel
  const movimentacoes = await prisma.movimentacoes.findMany({
    where: { transacao_id: { in: transacoes.map((t) => t.id) } },
    orderBy: [{ vencimento: "asc" }, { created_at: "asc" }],
    include: { categorias_financeiras: { select: { nome: true } }, parceiros: { select: { nome: true } } }
  });
  const historico = await historicoDaAdministracao(id, movimentacoes.map((m) => m.id));
  const [contrato, faltas] = await Promise.all([carregarDocumentoAdministracao(id), faltasDaAdministracao(id)]);
  const podeEditar = !!session && !administracao.excluido && nivelEmModulos(acessosDaSessao(session), ["administracoes"]) === "editar";

  const proprietariosImovel = administracao.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
  const endereco = administracao.imoveis?.endereco ?? "Imóvel sem endereço";
  const nomesProprietarios = proprietariosImovel.map((c) => c.nome).join(", ");

  const imoveisComProprietarios = imoveis.map((i) => ({
    id: i.id,
    id_legado: i.id_legado,
    endereco: i.endereco,
    inscricao: i.inscricao,
    proprietarios: i.imoveis_proprietarios.map((v) => v.clientes)
  }));

  return (
    <div>
      {!embutido && <Topbar />}

      <div className="flex items-center justify-between mb-3">
        {embutido ? (
          <span />
        ) : (
          <Link href="/administracoes" className="text-xs text-gray-500 hover:text-gray-800">
            ← Voltar para Administrações
          </Link>
        )}
        {session?.isAdm && !administracao.excluido && (
          <form action={apagarAdministracaoAction}>
            <input type="hidden" name="administracaoId" value={administracao.id} />
            <button
              type="submit"
              className="text-xs border border-red-200 text-red-600 rounded-lg px-3 py-1.5 hover:bg-red-50"
            >
              Apagar cadastro
            </button>
          </form>
        )}
      </div>

      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mb-4">
          {erro}
        </div>
      )}

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Administração salva com sucesso.
        </div>
      )}

      <AdministracaoEtiqueta
        // depois de salvar, volta para a visualização
        key={administracao.updated_at.toISOString()}
        administracao={administracao}
        lojaNome={administracao.lojas?.nome ?? ""}
        endereco={endereco}
        inscricao={administracao.imoveis?.inscricao ?? null}
        imovel={
          administracao.imoveis ? (
            <LinkPainel href={`/imoveis/${administracao.imovel_id}`} titulo={`Imóvel — ${endereco}`}>
              {endereco}
            </LinkPainel>
          ) : null
        }
        proprietarios={
          proprietariosImovel.length > 0 ? (
            <span className="flex flex-col items-start">
              {proprietariosImovel.map((c) => (
                <LinkPainel key={c.id} href={`/clientes/${c.id}`} titulo={`Cliente — ${c.nome}`}>
                  {c.nome}
                </LinkPainel>
              ))}
            </span>
          ) : null
        }
        proprietariosNomes={nomesProprietarios}
        corretor={administracao.parceiros?.nome ?? null}
        pasta={administracao.pasta_url}
        contrato={<ContratoAdministracao admId={administracao.id} dados={contrato} podeEditar={podeEditar} faltas={faltas} />}
        totalLocacoes={transacoes.length}
        locacoes={
          <Secao titulo="Transações de locação" subtitulo="Locatários deste imóvel; o status muda aqui mesmo">
            {transacoes.length === 0 && <p className="text-xs text-gray-400">Nenhuma transação vinculada a esta administração ainda.</p>}
            <div className="flex flex-col gap-1.5">
              {transacoes.map((t) => (
                <div key={t.id} className="bg-gray-50 rounded-lg px-3 py-2 grid grid-cols-1 gap-1 md:grid-cols-[1.4fr_1fr_auto_auto] md:gap-3 md:items-center">
                  <Link href={`/transacoes/${t.id}`} className="text-xs font-medium text-primary hover:underline truncate">
                    {t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? t.id_legado ?? "Transação"}
                  </Link>
                  <span className="text-xs text-gray-500">{t.data_assinatura ? `assinada em ${formatDataCalendario(t.data_assinatura)}` : "sem assinatura"}</span>
                  <span className="text-xs text-gray-600 md:text-right whitespace-nowrap">{formatMoeda(t.valor_transacao)}</span>
                  <StatusTransacaoSelect transacaoId={t.id} admImovelId={administracao.id} statusAtual={t.status} />
                </div>
              ))}
            </div>
          </Secao>
        }
        financeiro={<MovimentacoesTransacaoLista movimentacoes={movimentacoes} />}
        totalMovimentacoes={movimentacoes.length}
        historico={<TransacaoHistorico itens={historico} subtitulo="Quem alterou o quê nesta administração e nos lançamentos ligados a ela" />}
        edicao={
          <AdministracaoForm
            administracao={administracao}
            lojas={lojas}
            clientes={clientes}
            imoveis={imoveisComProprietarios}
            parceiros={parceiros}
            action={atualizarAdministracaoAction}
            embutido={embutido}
          />
        }
      />
    </div>
  );
}
