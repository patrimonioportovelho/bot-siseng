// O que o contrato controlado (envio e assinatura) grava na venda ou locação: data de assinatura e, na compra e venda,
// o andamento. O Status continua sendo do administrativo.
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import type { Ator } from "@/lib/contratos/cadeia";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const ANTES_DA_ASSINATURA = ["Elaboração", "Conferência", "Assinatura"];

// Só leva para a frente: depois de assinado, quem movimenta o andamento é o administrativo.
export function andamentoNovo(atual: string | null, evento: "enviado" | "assinado", financiada: boolean): string | null {
  if (atual && !ANTES_DA_ASSINATURA.includes(atual)) return null;
  const alvo = evento === "enviado" ? "Assinatura" : financiada ? "Financiamento" : "Escritura";
  return alvo === atual ? null : alvo;
}

export async function registrarNaTransacao(tx: Tx, transacaoId: string, ator: Ator | null, d: { evento: "enviado" } | { evento: "assinado"; data: string }) {
  const t = await tx.transacoes.findUnique({
    where: { id: transacaoId },
    select: { tipo: true, status: true, andamento: true, data_assinatura: true, condicoes_pagamento: { select: { tipo: true } } }
  });
  if (!t) return;
  const antes: Record<string, unknown> = {};
  const depois: { andamento?: string; data_assinatura?: Date } = {};
  // Locação: a data que já estava na transação é o início escrito no contrato (e a base do reajuste);
  // a assinatura pela Clicksign (sem ator) não troca essa data.
  const manterInicio = !ator && t.tipo === "Locação" && t.data_assinatura !== null;
  if (d.evento === "assinado" && !manterInicio) {
    const data = new Date(`${d.data}T00:00:00.000Z`);
    if (t.data_assinatura?.getTime() !== data.getTime()) {
      antes.data_assinatura = t.data_assinatura;
      depois.data_assinatura = data;
    }
  }
  const emAberto = t.status !== "Distrato" && t.status !== "Cancelado";
  if (t.tipo === "Compra e Venda" && emAberto) {
    const andamento = andamentoNovo(t.andamento, d.evento, t.condicoes_pagamento.some((c) => c.tipo === "Financiamento"));
    if (andamento) {
      antes.andamento = t.andamento;
      depois.andamento = andamento;
    }
  }
  if (!Object.keys(depois).length) return;
  await tx.transacoes.update({ where: { id: transacaoId }, data: { ...depois, updated_at: new Date() } });
  // aparece na aba Histórico da transação
  await tx.logs_alteracao.create({
    data: { parceiro_id: ator?.parceiroId ?? null, entidade_tipo: "transacoes", entidade_id: transacaoId, acao: "editar", dados_antes: antes as Prisma.InputJsonValue, dados_depois: depois as unknown as Prisma.InputJsonValue }
  });
}
