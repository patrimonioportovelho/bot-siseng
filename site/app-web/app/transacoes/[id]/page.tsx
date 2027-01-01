import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { TransacaoDetalhe } from "@/components/transacao-detalhe";
import { GerarBoletosForm } from "@/components/gerar-boletos-form";
import { MovimentacoesTransacaoLista } from "@/components/movimentacoes-transacao-lista";
import { RelatorioRepasses } from "@/components/relatorio-repasses";
import { carregarRepasses } from "@/lib/financeiro/demonstrativo-dados";
import { ContratoCV } from "@/components/contrato-cv";
import { TransacaoHistorico } from "@/components/transacao-historico";
import { historicoDaTransacao } from "@/lib/transacoes/historico";
import { carregarContrato } from "@/lib/contratos/servico";
import { MODELOS_CONTRATO, administracaoDaLocacao, modeloDaTransacao, type ModeloContrato } from "@/lib/contratos/modelos";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { formatDataCalendario, formatMoeda, formatPercentual, formatValorEditavel, statusCancelado } from "@/lib/format";
import { categoriaHonorarioDoTipo, resumoHonorario } from "@/lib/financeiro/honorario-lancado";
import { SeloHonorario } from "@/components/selo-honorario";
import { DistratoPedido } from "@/components/distrato-pedido";
import { pedidosDaVenda, financiamentosLigados } from "@/lib/transacoes/distrato";
import { atualizarTransacaoAction, apagarTransacaoAction, gerarBoletosAction, alternarBoletoEmitidoAction } from "../actions";

export const dynamic = "force-dynamic";
// o envio para assinatura faz várias chamadas à Clicksign
export const maxDuration = 60;

function dataInput(d: Date | null) {
  if (!d) return "";
  return new Date(d).toISOString().slice(0, 10);
}

export default async function TransacaoDetalhePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string; boletos?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { salvo, boletos, erro } = await searchParams;
  const session = await getAdminSession();

  const [transacao, lojas, clientes, imoveis, parceiros, admImoveisAtivos] = await Promise.all([
    prisma.transacoes.findUnique({
      where: { id },
      include: {
        imoveis: { include: { imoveis_proprietarios: { include: { clientes: true }, orderBy: { ordem: "asc" } } } },
        transacoes_contrapartes: { include: { clientes: true }, orderBy: { ordem: "asc" } },
        condicoes_pagamento: { orderBy: { created_at: "asc" } },
        transacoes_comissao_extra: { include: { parceiros: { select: { nome: true } } }, orderBy: { created_at: "asc" } },
        adm_imoveis: { select: { id: true, id_legado: true, parceiro_id: true, imovel_id: true, status: true, clientes: { select: { nome: true } } } },
        lojas: { select: { nome: true } },
        parceiros_transacoes_corretor_proprietario_idToparceiros: { select: { nome: true } },
        parceiros_transacoes_corretor_contraparte_idToparceiros: { select: { nome: true } },
        parceiros_transacoes_parceiro_externo_idToparceiros: { select: { nome: true } }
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
        parceiro_id: true,
        imoveis_proprietarios: {
          orderBy: { ordem: "asc" },
          select: { clientes: { select: { id: true, nome: true, parceiro_id: true } } }
        }
      }
    }),
    prisma.parceiros.findMany({
      where: {
        OR: [
          { funcao: { not: "Recrutados" } },
          { transacoes_transacoes_corretor_proprietario_idToparceiros: { some: { id } } },
          { transacoes_transacoes_corretor_contraparte_idToparceiros: { some: { id } } },
          { transacoes_transacoes_parceiro_externo_idToparceiros: { some: { id } } }
        ]
      },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, funcao: true, porc_proprietario: true, porc_interessado: true }
    }),
    prisma.adm_imoveis.findMany({
      where: { status: "Ativo", excluido: false },
      orderBy: { created_at: "desc" },
      select: {
        id: true,
        id_legado: true,
        parceiro_id: true,
        imovel_id: true,
        imoveis: { select: { endereco: true, inscricao: true } },
        clientes: { select: { nome: true } }
      }
    })
  ]);

  if (!transacao) notFound();
  // um contrato já iniciado continua aparecendo mesmo que o status da transação mude depois
  const iniciado = await prisma.contratos_cv.findUnique({ where: { transacao_id: transacao.id }, select: { modelo: true } });
  const modeloContrato = (iniciado?.modelo as ModeloContrato | undefined) ?? modeloDaTransacao(transacao);
  const semDefinicao = !iniciado && transacao.tipo === "Locação" && administracaoDaLocacao(transacao) === "indefinida";
  const dadosContrato = modeloContrato ? await carregarContrato(transacao.id, modeloContrato) : null;
  // o nome da aba já diz em que ponto o contrato está
  const contratoAtual = dadosContrato?.contrato;
  const rotuloContrato = !contratoAtual ? "Contrato" : contratoAtual.status === "em_edicao" ? (contratoAtual.versaoAtual ? `Contrato · minuta ${contratoAtual.versaoAtual}` : "Contrato · aberto") : `Contrato · ${contratoAtual.status}`;

  // Relatório de movimentações financeiras ligadas a esta transação
  // (Recebimentos e Despesas) — pedido do usuário: "acompanhamento mais
  // rápido", tanto pra Locação quanto pra Compra e Venda.
  const movimentacoesDaTransacao = await prisma.movimentacoes.findMany({
    where: { transacao_id: id },
    orderBy: [{ vencimento: "asc" }, { created_at: "asc" }],
    include: { categorias_financeiras: { select: { nome: true } }, parceiros: { select: { nome: true } } }
  });

  const historico = await historicoDaTransacao(id, movimentacoesDaTransacao.map((m) => m.id));

  const relatorioRepasses = transacao.tipo === "Locação" ? await carregarRepasses(id) : null;

  // Pedido de distrato do corretor (só compra e venda) e o financiamento ligado ao imóvel, que precisa saber.
  const pedidosDistrato = transacao.tipo === "Compra e Venda" ? await pedidosDaVenda(id) : [];
  const financiamentosDoDistrato = pedidosDistrato.some((p) => p.status === "pendente") ? await financiamentosLigados(transacao) : [];

  // Honorário no Financeiro: Recebimentos da categoria do honorário deste
  // contrato (ver lib/financeiro/honorario-lancado.ts) — sem consulta extra.
  const rateiosPagoDireto = await prisma.pagamentos.findMany({
    where: { transacao_id: id, pago_direto: true },
    select: { valor_parceiro: true }
  });
  const resumoHon = resumoHonorario(
    { id: transacao.id, tipo: transacao.tipo, status: transacao.status, data_assinatura: transacao.data_assinatura },
    movimentacoesDaTransacao
      .filter((m) => m.tipo === "Recebimento" && m.categorias_financeiras.nome === categoriaHonorarioDoTipo(transacao.tipo))
      .map((m) => ({ status_pagamento: m.status_pagamento, valor: Number(m.valor) })),
    rateiosPagoDireto.map((r) => Number(r.valor_parceiro ?? 0))
  );

  const ehLocacaoComOuSemAdm =
    transacao.tipo === "Locação" &&
    (transacao.status === "Imóvel em Locação" || transacao.status === "Imóvel em locação sem administração");

  const [categoriasRecebimento, mesesJaGerados] = ehLocacaoComOuSemAdm
    ? await Promise.all([
        prisma.categorias_financeiras.findMany({
          where: { tipo: "Recebimento", nome: { in: ["Locações - cauções", "Locações", "Administração de Imóveis Locados"] } },
          select: { id: true, nome: true }
        }),
        prisma.movimentacoes.count({ where: { transacao_id: id, tipo: "Recebimento" } })
      ])
    : [[], 0];

  const parceirosComComissao = parceiros.map((p) => ({
    id: p.id,
    nome: p.nome,
    funcao: p.funcao,
    porcProprietario: p.porc_proprietario != null ? Number(p.porc_proprietario) : null,
    porcInteressado: p.porc_interessado != null ? Number(p.porc_interessado) : null
  }));

  const clientesComParceiro = clientes.map((c) => ({
    id: c.id,
    nome: c.nome,
    id_legado: c.id_legado,
    parceiroId: c.parceiro_id
  }));

  const imoveisComProprietarios = imoveis.map((i) => ({
    id: i.id,
    id_legado: i.id_legado,
    endereco: i.endereco,
    inscricao: i.inscricao,
    parceiroId: i.parceiro_id,
    proprietarios: i.imoveis_proprietarios.map((v) => ({
      id: v.clientes.id,
      nome: v.clientes.nome,
      parceiroId: v.clientes.parceiro_id
    }))
  }));

  let administracoes = admImoveisAtivos.map((a) => ({
    id: a.id,
    id_legado: a.id_legado,
    parceiroId: a.parceiro_id,
    imovelId: a.imovel_id,
    imovelEndereco: a.imoveis.endereco,
    imovelInscricao: a.imoveis.inscricao,
    clienteNome: a.clientes.nome
  }));

  // Se a transação já está presa a uma administração que não está mais
  // "Ativo" (ex.: virou "Locado" depois que essa locação foi criada), mantém
  // ela na lista pra não sumir do formulário ao editar.
  if (transacao.adm_imoveis && !administracoes.some((a) => a.id === transacao.adm_imoveis!.id)) {
    administracoes = [
      {
        id: transacao.adm_imoveis.id,
        id_legado: transacao.adm_imoveis.id_legado,
        parceiroId: transacao.adm_imoveis.parceiro_id,
        imovelId: transacao.adm_imoveis.imovel_id,
        imovelEndereco: transacao.imoveis?.endereco ?? null,
        imovelInscricao: transacao.imoveis?.inscricao ?? null,
        clienteNome: transacao.adm_imoveis.clientes.nome
      },
      ...administracoes
    ];
  }

  const imoveisComAdmAtivaIds = admImoveisAtivos.map((a) => a.imovel_id);

  const proprietarios = transacao.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
  const nomesProprietarios = proprietarios.map((c) => c.nome).join(", ");
  const interessados = transacao.transacoes_contrapartes.map((v) => v.clientes);
  const nomesInteressados = interessados.map((c) => c.nome).join(", ");

  const interessadosComParceiro = interessados.map((c) => ({
    id: c.id,
    nome: c.nome,
    id_legado: c.id_legado,
    parceiroId: c.parceiro_id
  }));

  const condicoesIniciais = transacao.condicoes_pagamento.map((c) => ({
    tipo: c.tipo ?? "",
    valor: c.valor != null ? String(c.valor) : "",
    forma_pagamento: c.forma_pagamento ?? "",
    parcelas: c.parcelas != null ? String(c.parcelas) : "",
    momento: c.momento ?? "",
    data_pagamento: dataInput(c.data_pagamento),
    descricao: c.descricao ?? "",
    gera_comissao: c.gera_comissao,
    porc_comissao: c.porc_comissao != null ? formatPercentual(c.porc_comissao) : "",
    desconto_comissao: c.desconto_comissao != null ? formatValorEditavel(c.desconto_comissao) : ""
  }));

  const extrasIniciais = transacao.transacoes_comissao_extra.map((e) => ({
    parceiro_id: e.parceiro_id,
    papel: e.papel ?? "",
    porcentagem: formatPercentual(e.porcentagem),
    observacao: e.observacao ?? ""
  }));

  // Mesma lista, mas já com o nome do parceiro pronto — usada só na
  // visualização (modo não-editando) do Comissionamento.
  const comissaoExtraDisplay = transacao.transacoes_comissao_extra.map((e) => ({
    nome: e.parceiros.nome,
    papel: e.papel,
    porcentagem: e.porcentagem
  }));

  const voltarHref = transacao.tipo === "Locação" ? "/transacoes/locacao" : "/transacoes/venda";

  return (
    <div>
      <Topbar />

      <div className="flex items-center justify-between mb-3">
        <Link href={voltarHref} className="text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para {transacao.tipo === "Locação" ? "Locação" : "Compra e Venda"}
        </Link>
        {session?.isAdm && !transacao.excluido && (
          <form action={apagarTransacaoAction}>
            <input type="hidden" name="transacaoId" value={transacao.id} />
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
        // Next já decodifica searchParams sozinho — sem decodeURIComponent
        // aqui de novo (repetir a decodificação quebra se a mensagem tiver
        // um "%" de verdade, ex.: "não fecha 100%").
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mb-4">
          {erro}
        </div>
      )}

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Transação salva com sucesso.
        </div>
      )}
      {boletos === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Movimentação gerada com sucesso — veja no Financeiro.
        </div>
      )}

      <DistratoPedido
        transacaoId={transacao.id}
        pedidos={pedidosDistrato.map((p) => ({
          id: p.id,
          status: p.status,
          condicoes: p.condicoes,
          solicitadoEm: p.solicitadoEm.toISOString(),
          solicitadoPor: p.solicitadoPor,
          decididoEm: p.decididoEm ? p.decididoEm.toISOString() : null,
          decididoPor: p.decididoPor,
          resposta: p.resposta
        }))}
        financiamentos={financiamentosDoDistrato}
        podeDecidir={!!session && nivelEmModulos(acessosDaSessao(session), ["compra_venda"]) === "editar"}
      />

      {resumoHon.situacao === "nao_lancado" && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mb-4">
          <span className="font-semibold">Honorário ainda não lançado no Financeiro.</span> Contrato assinado em{" "}
          {formatDataCalendario(transacao.data_assinatura)} — o Financeiro precisa lançar o Recebimento do honorário
          (Pendente ou Pago) na categoria &quot;{categoriaHonorarioDoTipo(transacao.tipo)}&quot; ligado a esta transação.{" "}
          <Link href="/financeiro/novo" className="underline font-semibold whitespace-nowrap">
            Lançar no Financeiro
          </Link>
        </div>
      )}
      {resumoHon.situacao !== "nao_lancado" && resumoHon.situacao !== "nao_se_aplica" && (
        <div className="flex items-center gap-2 text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 mb-4 flex-wrap">
          <span className="font-semibold text-gray-700">Honorário no Financeiro:</span>
          <SeloHonorario resumo={resumoHon} />
          <span>
            {resumoHon.pagos} de {resumoHon.lancamentos} lançamento(s) pago(s) · {formatMoeda(resumoHon.valorLancado)}{" "}
            lançado
          </span>
        </div>
      )}
      {resumoHon.situacao === "nao_se_aplica" && statusCancelado(transacao.status) && (
        <div className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 mb-4">
          Transação cancelada — não há honorário a lançar no Financeiro.
        </div>
      )}

      <TransacaoDetalhe
        transacao={transacao}
        lojaNome={transacao.lojas?.nome ?? ""}
        imovelInfo={
          transacao.imoveis
            ? {
                id: transacao.imoveis.id,
                label: [transacao.imoveis.id_legado ?? transacao.imoveis.id, transacao.imoveis.endereco]
                  .filter(Boolean)
                  .join(" — ")
              }
            : null
        }
        administracaoInfo={
          transacao.adm_imoveis
            ? {
                id: transacao.adm_imoveis.id,
                label: `${transacao.adm_imoveis.id_legado ?? transacao.adm_imoveis.id} — ${transacao.adm_imoveis.clientes.nome}`
              }
            : null
        }
        proprietarios={proprietarios.map((c) => ({ id: c.id, nome: c.nome }))}
        interessados={interessados.map((c) => ({ id: c.id, nome: c.nome }))}
        corretorProprietario={transacao.parceiros_transacoes_corretor_proprietario_idToparceiros?.nome ?? null}
        corretorContraparte={transacao.parceiros_transacoes_corretor_contraparte_idToparceiros?.nome ?? null}
        parceiroExterno={transacao.parceiros_transacoes_parceiro_externo_idToparceiros?.nome ?? null}
        condicoesPagamento={condicoesIniciais}
        comissaoExtra={comissaoExtraDisplay}
        lojas={lojas}
        clientes={clientesComParceiro}
        imoveis={imoveisComProprietarios}
        parceiros={parceirosComComissao}
        administracoes={administracoes}
        imoveisComAdmAtivaIds={imoveisComAdmAtivaIds}
        interessadosIniciais={interessadosComParceiro}
        condicoesIniciais={condicoesIniciais}
        extrasIniciais={extrasIniciais}
        dataDoContrato={contratoAtual?.status === "assinado"}
        action={atualizarTransacaoAction}
        alternarBoletoEmitidoAction={alternarBoletoEmitidoAction}
        endereco={transacao.imoveis?.endereco ?? ""}
        abaInicial={boletos === "1" ? "financeiro" : null}
        totalMovimentacoes={movimentacoesDaTransacao.length}
        financeiro={
          <>
            {/* gerar o boleto e já conferir na lista logo abaixo */}
            {ehLocacaoComOuSemAdm && (
              <GerarBoletosForm
                transacao={{
                  id: transacao.id,
                  status: transacao.status,
                  valor_transacao: transacao.valor_transacao,
                  valor_caucao: transacao.valor_caucao,
                  dia_vencimento: transacao.dia_vencimento,
                  data_assinatura: transacao.data_assinatura
                }}
                categorias={categoriasRecebimento}
                mesesJaGerados={mesesJaGerados}
                action={gerarBoletosAction}
              />
            )}
            {relatorioRepasses && relatorioRepasses.repasses.length > 0 && (
              <RelatorioRepasses transacaoId={transacao.id} repasses={relatorioRepasses.repasses} hoje={relatorioRepasses.emissao.toISOString().slice(0, 10)} />
            )}
            <MovimentacoesTransacaoLista movimentacoes={movimentacoesDaTransacao} />
          </>
        }
        contratoRotulo={rotuloContrato}
        contrato={
          dadosContrato && modeloContrato ? (
            <ContratoCV
              transacaoId={transacao.id}
              dados={dadosContrato}
              avisoInicial={semDefinicao ? "O cadastro ainda não diz se esta locação tem administração, por isso o modelo é o SEM administração. Se tiver, edite a transação e vincule a administração antes de iniciar o contrato." : undefined}
              podeEditar={!!session && nivelEmModulos(acessosDaSessao(session), [MODELOS_CONTRATO[modeloContrato].modulo]) === "editar"}
            />
          ) : null
        }
        historico={<TransacaoHistorico itens={historico} />}
      />

    </div>
  );
}
