"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { logAlteracao, requireEdicao } from "@/lib/auth";
import { registrarEJogarErro } from "@/lib/erros";
import { mensagemDeErro } from "@/lib/forms/resultado";
import { lerComposicao, mesmoValor, totais, type Composicao } from "@/lib/financeiro/demonstrativo";

// Grava o detalhamento do lançamento (somar / diminuir). O valor do lançamento passa a ser o líquido.
export async function salvarComposicaoAction(movimentacaoId: string, composicao: Composicao): Promise<{ erro?: string }> {
  await requireEdicao("financeiro");

  const lida = lerComposicao(composicao);
  if (!lida) return { erro: "Composição inválida." };
  const corta = (t: string, max = 160) => t.trim().slice(0, max);
  const itens = lida.itens.filter((i) => i.somar || i.diminuir).map((i) => ({ ...i, descricao: corta(i.descricao, 80) }));
  if (!itens.length) return { erro: "Informe pelo menos um valor." };
  if (itens.length > 40) return { erro: "No máximo 40 linhas por lançamento." };
  if (itens.some((i) => !i.descricao)) return { erro: "Toda linha com valor precisa de uma descrição." };
  const { liquido } = totais(itens);
  if (liquido <= 0) return { erro: "O valor líquido precisa ser maior que zero." };

  const antes = await prisma.movimentacoes.findUnique({
    where: { id: movimentacaoId },
    include: { pagamentos_pix: { select: { id: true } } }
  });
  if (!antes) return { erro: "Lançamento não encontrado." };
  if (antes.pagamentos_pix.length && !mesmoValor(liquido, Number(antes.valor))) {
    return { erro: "Este lançamento já tem pagamentos parciais via Pix: o valor não pode mudar." };
  }

  const gravar: Composicao = {
    itens,
    referencia: /^\d{4}-(0[1-9]|1[0-2])$/.test(lida.referencia) ? lida.referencia : "",
    referente: corta(lida.referente, 80),
    forma: corta(lida.forma, 40),
    conta: {
      titular: corta(lida.conta.titular),
      banco: corta(lida.conta.banco),
      agencia: corta(lida.conta.agencia, 20),
      conta: corta(lida.conta.conta, 30),
      tipo_pix: corta(lida.conta.tipo_pix, 30),
      pix: corta(lida.conta.pix)
    },
    observacao: corta(lida.observacao, 600)
  };

  try {
    const depois = await prisma.movimentacoes.update({
      where: { id: movimentacaoId },
      data: { demonstrativo: gravar, valor: liquido, updated_at: new Date() }
    });
    await logAlteracao({
      entidadeTipo: "movimentacoes",
      entidadeId: movimentacaoId,
      acao: "editar",
      dadosAntes: { valor: antes.valor, demonstrativo: antes.demonstrativo },
      dadosDepois: { valor: depois.valor, demonstrativo: depois.demonstrativo }
    });
  } catch (erro) {
    await registrarEJogarErro({ entidadeTipo: "movimentacoes", entidadeId: movimentacaoId, acao: "editar", erro }).catch(() => undefined);
    return { erro: mensagemDeErro(erro) };
  }

  revalidatePath(`/financeiro/${movimentacaoId}`);
  revalidatePath("/financeiro");
  return {};
}
