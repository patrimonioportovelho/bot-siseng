import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { MovimentacaoDetalhe } from "@/components/movimentacao-detalhe";
import { RateioForm } from "@/components/rateio-form";
import { ComposicaoMovimentacao } from "@/components/composicao-movimentacao";
import { carregarDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";
import { formatMoeda, formatPercentual, formatDataCalendario, formatDataHora, formatCpf, formatCnpj } from "@/lib/format";
import {
  atualizarMovimentacaoAction,
  gerarRateioAction,
  excluirMovimentacaoAction,
  atualizarStatusPagamentoAction,
  atualizarDataPagamentoAction,
  alternarPagamentoParcialAction
} from "../actions";
import { saldoDevido } from "@/lib/financeiro/pagamentos-pix";

export const dynamic = "force-dynamic";

export default async function MovimentacaoPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { salvo, erro } = await searchParams;

  const movimentacao = await prisma.movimentacoes.findUnique({
    where: { id },
    include: {
      parceiros: {
        select: {
          nome: true,
          cpf: true,
          agencia: true,
          conta: true,
          tipo_conta: true,
          codigo_banco: true,
          pix: true,
          tipo_pix: true,
          bancos: { select: { nome: true } }
        }
      },
      categorias_financeiras: { select: { nome: true } },
      // Pagamentos parciais via Pix gerados pelo corretor no Portal (Fase 8,
      // 14/08/2026) — só existe pra Recebimento vinculado a parceiro_id
      // (dívida dele, ex.: Fee Corretor Remax), ver movimentacoes_pagamentos_pix.
      pagamentos_pix: { orderBy: { criado_em: "asc" } },
      clientes_interessado: { select: { nome: true } },
      clientes_proprietario: {
        select: {
          nome: true,
          cpf: true,
          cnpj: true,
          agencia: true,
          conta: true,
          tipo_conta: true,
          codigo_banco: true,
          pix: true,
          tipo_pix: true,
          bancos: { select: { nome: true } }
        }
      }
    }
  });
  if (!movimentacao) notFound();

  const demonstrativo = (await carregarDemonstrativo(id))!;

  // Nome de quem conferiu / quem pagou (mesmo padrão de resolução manual do
  // Dashboard) — NULL nesses campos = feito automaticamente pelo sistema.
  const idsStatus = [movimentacao.conferido_por_parceiro_id, movimentacao.pago_por_parceiro_id].filter(
    (v): v is string => Boolean(v)
  );
  const parceirosStatus =
    idsStatus.length > 0
      ? await prisma.parceiros.findMany({ where: { id: { in: idsStatus } }, select: { id: true, nome: true } })
      : [];
  const nomeParceiroStatus = new Map(parceirosStatus.map((p) => [p.id, p.nome]));

  const [categorias, clientes, parceiros, transacoes] = await Promise.all([
    prisma.categorias_financeiras.findMany({ orderBy: { nome: "asc" } }),
    prisma.clientes.findMany({
      where: { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    prisma.parceiros.findMany({
      where: { OR: [{ status_funcao: "Ativo", funcao: { not: "Recrutados" } }, { movimentacoes: { some: { id } } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    // Lista enxuta (sem a cascata de comissionamento — essa é só pra
    // vincular/corrigir o transacao_id na edição, não pra sugerir valor) pro
    // buscador de "Transação vinculada" no formulário de edição — ver
    // achado de auditoria de 04/09/2026 no comentário de FinanceiroEditarForm.
    prisma.transacoes.findMany({
      where: { excluido: false },
      orderBy: { created_at: "desc" },
      select: { id: true, id_legado: true, tipo: true }
    })
  ]);

  const transacaoVinculada = movimentacao.transacao_id
    ? await prisma.transacoes.findUnique({
        where: { id: movimentacao.transacao_id },
        select: {
          id: true,
          id_legado: true,
          tipo: true,
          valor_transacao: true,
          data_assinatura: true,
          status: true,
          porc_honorario: true,
          tem_parceria: true,
          porc_parceria: true,
          porc_corretor_proprietario: true,
          porc_corretor_contraparte: true,
          imoveis: { select: { endereco: true } },
          clientes_transacoes_cliente_idToclientes: { select: { nome: true } },
          clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } },
          parceiros_transacoes_parceiro_externo_idToparceiros: { select: { id: true, nome: true } },
          parceiros_transacoes_corretor_proprietario_idToparceiros: { select: { id: true, nome: true } },
          parceiros_transacoes_corretor_contraparte_idToparceiros: { select: { id: true, nome: true } },
          transacoes_comissao_extra: {
            include: { parceiros: { select: { id: true, nome: true } } },
            orderBy: { created_at: "asc" }
          },
          condicoes_pagamento: {
            where: { gera_comissao: true },
            orderBy: { created_at: "asc" },
            select: { id: true, tipo: true, porc_comissao: true, desconto_comissao: true, data_pagamento: true }
          }
        }
      })
    : null;

  // Quais dessas condições já tiveram o rateio gerado (em qualquer
  // Recebimento, não só este) — pra não oferecer de novo no seletor do
  // RateioForm.
  const condicoesJaGeradasIds =
    transacaoVinculada && transacaoVinculada.condicoes_pagamento.length > 0
      ? new Set(
          (
            await prisma.pagamentos.findMany({
              where: { condicao_pagamento_id: { in: transacaoVinculada.condicoes_pagamento.map((c) => c.id) } },
              select: { condicao_pagamento_id: true }
            })
          ).map((p) => p.condicao_pagamento_id)
        )
      : new Set<string | null>();

  // Recebimento que efetivamente gerou esta despesa de repasse — via
  // pagamento_id -> pagamentos.recebimento_id (não mais um "chute" pelo
  // transacao_id, que numa Locação com vários meses podia linkar com o
  // recebimento errado).
  const recebimentoOrigem = movimentacao.pagamento_id
    ? await prisma.pagamentos
        .findUnique({ where: { id: movimentacao.pagamento_id }, select: { recebimento_id: true } })
        .then((pagamento) =>
          pagamento?.recebimento_id
            ? prisma.movimentacoes.findUnique({
                where: { id: pagamento.recebimento_id },
                select: { id: true, valor: true, pago: true, categorias_financeiras: { select: { nome: true } } }
              })
            : null
        )
    : null;


  const destinatarioRepasse =
    movimentacao.tipo === "Despesa" && movimentacao.parceiro_id && movimentacao.parceiros
      ? {
          tipoParte: "Parceiro" as const,
          nome: movimentacao.parceiros.nome,
          documento: movimentacao.parceiros.cpf ? formatCpf(movimentacao.parceiros.cpf) : null,
          banco: movimentacao.parceiros.bancos?.nome ?? null,
          codigo_banco: movimentacao.parceiros.codigo_banco,
          agencia: movimentacao.parceiros.agencia,
          conta: movimentacao.parceiros.conta,
          tipo_conta: movimentacao.parceiros.tipo_conta,
          pix: movimentacao.parceiros.pix,
          tipo_pix: movimentacao.parceiros.tipo_pix
        }
      : movimentacao.tipo === "Despesa" && movimentacao.cliente_proprietario_id && movimentacao.clientes_proprietario
        ? {
            tipoParte: "Proprietário" as const,
            nome: movimentacao.clientes_proprietario.nome,
            documento: movimentacao.clientes_proprietario.cpf
              ? formatCpf(movimentacao.clientes_proprietario.cpf)
              : movimentacao.clientes_proprietario.cnpj
                ? formatCnpj(movimentacao.clientes_proprietario.cnpj)
                : null,
            banco: movimentacao.clientes_proprietario.bancos?.nome ?? null,
            codigo_banco: movimentacao.clientes_proprietario.codigo_banco,
            agencia: movimentacao.clientes_proprietario.agencia,
            conta: movimentacao.clientes_proprietario.conta,
            tipo_conta: movimentacao.clientes_proprietario.tipo_conta,
            pix: movimentacao.clientes_proprietario.pix,
            tipo_pix: movimentacao.clientes_proprietario.tipo_pix
          }
        : null;

  // Filtrado por recebimento_id (este mês/recebimento específico), não por
  // transacao_id — senão o rateio do mês 1 de uma Locação escondia o botão
  // de gerar rateio dos meses seguintes, que têm o mesmo transacao_id.
  const pagamentosExistentes =
    movimentacao.tipo === "Recebimento" && transacaoVinculada
      ? await prisma.pagamentos.findMany({
          where: { recebimento_id: movimentacao.id },
          orderBy: { created_at: "asc" },
          include: {
            parceiros: { select: { nome: true } },
            movimentacoes: { select: { id: true, pago: true } }
          }
        })
      : [];

  return (
    <div>
      <Topbar />

      <Link href="/financeiro" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
        ← Voltar para Financeiro
      </Link>

      <div className="text-sm font-bold text-gray-800 mb-4">Movimentação</div>

      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mb-4">
          {erro}
        </div>
      )}

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Movimentação salva com sucesso.
        </div>
      )}

      <div className="flex flex-col gap-5">
        {transacaoVinculada && (
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="text-sm font-bold text-gray-800">Transação vinculada</div>
              <Link
                href={`/transacoes/${transacaoVinculada.id}`}
                className="text-xs text-primary font-semibold hover:underline"
              >
                Abrir transação →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-1 md:grid-cols-3 md:gap-4">
              <div>
                <div className="text-[11px] text-gray-400">Id / Tipo</div>
                <div className="text-xs text-gray-800 font-medium">
                  {transacaoVinculada.id_legado ?? transacaoVinculada.id} — {transacaoVinculada.tipo}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Imóvel</div>
                <div className="text-xs text-gray-800">{transacaoVinculada.imoveis?.endereco ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Status da transação</div>
                <div className="text-xs text-gray-800">{transacaoVinculada.status ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Cliente (proprietário)</div>
                <div className="text-xs text-gray-800">
                  {transacaoVinculada.clientes_transacoes_cliente_idToclientes?.nome ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Cliente (interessado)</div>
                <div className="text-xs text-gray-800">
                  {transacaoVinculada.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Valor da transação</div>
                <div className="text-xs text-gray-800">{formatMoeda(transacaoVinculada.valor_transacao)}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Data de assinatura</div>
                <div className="text-xs text-gray-800">{formatDataCalendario(transacaoVinculada.data_assinatura)}</div>
              </div>
            </div>
          </div>
        )}

        {destinatarioRepasse && (
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div>
                <div className="text-sm font-bold text-gray-800">Recibo de repasse — {destinatarioRepasse.nome}</div>
                <div className="text-[11px] text-gray-400">{destinatarioRepasse.tipoParte}</div>
              </div>
              <span className="text-sm font-bold text-gray-800">{formatMoeda(movimentacao.valor)}</span>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4 md:gap-4">
              <div>
                <div className="text-[11px] text-gray-400">CPF/CNPJ</div>
                <div className="text-xs text-gray-800">{destinatarioRepasse.documento ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Banco</div>
                <div className="text-xs text-gray-800">
                  {destinatarioRepasse.banco ?? "—"}
                  {destinatarioRepasse.codigo_banco ? ` (${destinatarioRepasse.codigo_banco})` : ""}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Agência / Conta</div>
                <div className="text-xs text-gray-800">
                  {destinatarioRepasse.agencia ?? "—"} / {destinatarioRepasse.conta ?? "—"}
                  {destinatarioRepasse.tipo_conta ? ` (${destinatarioRepasse.tipo_conta})` : ""}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Pix</div>
                <div className="text-xs text-gray-800">
                  {destinatarioRepasse.pix
                    ? `${destinatarioRepasse.pix}${destinatarioRepasse.tipo_pix ? ` (${destinatarioRepasse.tipo_pix})` : ""}`
                    : "—"}
                </div>
              </div>
            </div>
            {!destinatarioRepasse.pix && !destinatarioRepasse.conta && (
              <p className="text-[11px] text-amber-600 mt-2">
                {destinatarioRepasse.tipoParte === "Parceiro"
                  ? "Este parceiro ainda não tem dados bancários cadastrados. Complete o cadastro dele antes de repassar."
                  : "Este cliente ainda não tem dados bancários cadastrados. Complete o cadastro dele antes de repassar."}
              </p>
            )}
            {recebimentoOrigem && (
              <Link
                href={`/financeiro/${recebimentoOrigem.id}`}
                className="mt-3 flex items-center justify-between gap-2 border border-gray-100 rounded-lg px-3 py-2 hover:bg-gray-50"
              >
                <span className="text-[11px] text-gray-500">
                  Abatido do recebimento: {recebimentoOrigem.categorias_financeiras.nome} —{" "}
                  {formatMoeda(recebimentoOrigem.valor)}
                </span>
                <span className={`text-[11px] font-medium ${recebimentoOrigem.pago ? "text-green-700" : "text-gray-500"}`}>
                  {recebimentoOrigem.pago ? "Recebido" : "Ainda não recebido"} →
                </span>
              </Link>
            )}
          </div>
        )}

        <MovimentacaoDetalhe
          key={movimentacao.updated_at.toISOString()}
          movimentacao={movimentacao}
          categorias={categorias}
          clientes={clientes}
          parceiros={parceiros}
          transacoes={transacoes}
          action={atualizarMovimentacaoAction}
          excluirAction={excluirMovimentacaoAction}
          atualizarStatusPagamentoAction={atualizarStatusPagamentoAction}
          atualizarDataPagamentoAction={atualizarDataPagamentoAction}
          conferidoPorNome={
            movimentacao.conferido_por_parceiro_id
              ? nomeParceiroStatus.get(movimentacao.conferido_por_parceiro_id) ?? null
              : null
          }
          pagoPorNome={
            movimentacao.pago_por_parceiro_id
              ? nomeParceiroStatus.get(movimentacao.pago_por_parceiro_id) ?? null
              : null
          }
        />

        <ComposicaoMovimentacao
          key={`composicao-${movimentacao.updated_at.toISOString()}`}
          movimentacaoId={movimentacao.id}
          composicao={demonstrativo.composicao}
          salva={demonstrativo.salva}
          valorLancamento={demonstrativo.valorLancamento}
          repasseLocacao={demonstrativo.repasseLocacao}
          taxaPercentual={demonstrativo.taxaPercentual}
          repassesEmAberto={demonstrativo.repassesEmAberto}
        />

        {/* Pagamentos parciais via Pix gerados pelo corretor no Portal
            (Fase 8, 14/08/2026) — "administrativo vai lá vê que no
            recebimento abre, olha o extrato do banco se realmente tiver
            pago, ele confirma". Cada linha aqui é um pedaço; confirmar/
            desfazer chama alternarPagamentoParcialAction, que recalcula o
            saldo e fecha a movimentação sozinha quando bate o total. */}
        {movimentacao.tipo === "Recebimento" && movimentacao.parceiro_id && movimentacao.pagamentos_pix.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-bold text-gray-800">Pagamentos parciais via Pix (corretor)</div>
              <span className="text-xs text-gray-500">
                Saldo devedor:{" "}
                <strong className="text-gray-800">
                  {formatMoeda(
                    saldoDevido(
                      Number(movimentacao.valor),
                      movimentacao.pagamentos_pix.map((p) => ({ valor: Number(p.valor), pago: p.pago }))
                    )
                  )}
                </strong>
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {movimentacao.pagamentos_pix.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 border border-gray-100 rounded-lg px-3 py-2"
                >
                  <span className="text-xs text-gray-700">
                    {formatMoeda(p.valor)}
                    <span className="text-gray-400"> — gerado em {formatDataHora(p.criado_em)}</span>
                    {p.pago && p.confirmado_em && (
                      <span className="text-gray-400"> · confirmado em {formatDataHora(p.confirmado_em)}</span>
                    )}
                  </span>
                  <form action={alternarPagamentoParcialAction}>
                    <input type="hidden" name="pagamentoPixId" value={p.id} />
                    <button
                      type="submit"
                      className={`text-[11px] font-semibold rounded-full px-3 py-1 border ${
                        p.pago
                          ? "bg-green-50 text-green-700 border-green-200 hover:bg-green-100"
                          : "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                      }`}
                    >
                      {p.pago ? "Confirmado — desfazer" : "Confirmar pagamento"}
                    </button>
                  </form>
                </div>
              ))}
            </div>
          </div>
        )}

        {movimentacao.tipo === "Recebimento" && transacaoVinculada && pagamentosExistentes.length === 0 && (
          <RateioForm
            transacao={{
              id: transacaoVinculada.id,
              id_legado: transacaoVinculada.id_legado,
              valor_transacao: transacaoVinculada.valor_transacao,
              porc_honorario: transacaoVinculada.porc_honorario,
              tem_parceria: transacaoVinculada.tem_parceria,
              porc_parceria: transacaoVinculada.porc_parceria,
              porc_corretor_proprietario: transacaoVinculada.porc_corretor_proprietario,
              porc_corretor_contraparte: transacaoVinculada.porc_corretor_contraparte,
              parceiro_externo: transacaoVinculada.parceiros_transacoes_parceiro_externo_idToparceiros,
              corretor_proprietario: transacaoVinculada.parceiros_transacoes_corretor_proprietario_idToparceiros,
              corretor_contraparte: transacaoVinculada.parceiros_transacoes_corretor_contraparte_idToparceiros,
              extras: transacaoVinculada.transacoes_comissao_extra.map((e) => ({
                id: e.parceiros.id,
                nome: e.parceiros.nome,
                papel: e.papel,
                porcentagem: e.porcentagem
              })),
              condicoesComComissao: transacaoVinculada.condicoes_pagamento.map((c) => ({
                id: c.id,
                tipo: c.tipo,
                porc_comissao: c.porc_comissao,
                desconto_comissao: c.desconto_comissao,
                data_pagamento: c.data_pagamento ? c.data_pagamento.toISOString().slice(0, 10) : null,
                jaGerado: condicoesJaGeradasIds.has(c.id)
              }))
            }}
            recebimentoId={movimentacao.id}
            vencimentoSugerido={movimentacao.data_pagamento ?? movimentacao.vencimento}
            action={gerarRateioAction}
          />
        )}

        {pagamentosExistentes.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-sm font-bold text-gray-800 mb-3">Rateio já gerado</div>
            <div className="flex flex-col gap-2">
              {pagamentosExistentes.map((p) => {
                const despesa = p.movimentacoes[0];
                return (
                  <Link
                    key={p.id}
                    href={despesa ? `/financeiro/${despesa.id}` : "#"}
                    className="grid grid-cols-1 gap-1 md:grid-cols-[1fr_1fr_90px_100px_100px_90px] md:gap-3 md:items-center border border-gray-100 rounded-lg px-3 py-2 hover:bg-gray-50"
                  >
                    <span className="text-xs font-medium text-gray-800">{p.parte}</span>
                    <span className="text-xs text-gray-600 truncate">{p.parceiros.nome}</span>
                    <span className="text-xs text-gray-500 whitespace-nowrap">{formatPercentual(p.porcentagem)}%</span>
                    <span className="text-xs text-gray-500 whitespace-nowrap">
                      {p.desconto ? `− ${formatMoeda(p.desconto)}` : "—"}
                    </span>
                    <span className="text-xs font-semibold text-gray-800 whitespace-nowrap">
                      {formatMoeda(p.valor_parceiro)}
                    </span>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        p.pago_direto ? "text-primary" : despesa?.pago ? "text-green-700" : "text-gray-500"
                      }`}
                      title={p.pago_direto ? "Vendedor pagou direto na conta do corretor — não gerou despesa aqui" : undefined}
                    >
                      {p.pago_direto ? "Pago direto" : despesa?.pago ? "Pago" : "Pendente"}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
