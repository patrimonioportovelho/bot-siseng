"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { logAlteracao, requireEdicao } from "@/lib/auth";
import { hojeInputDate } from "@/lib/format";
import { carregarLocacao, lancamentosEmAberto, valoresAtuais } from "@/lib/locacao/reajustes";
import { INDICES, pendente, reajustar, valorNovoDoLancamento, type IndiceId } from "@/lib/locacao/reajuste-regras";

const TELA = "/transacoes/locacao/reajustes";
const dia = (d: Date) => d.toISOString().slice(0, 10);
const campo = (f: FormData, nome: string) => String(f.get(nome) ?? "");
const voltar = (mensagem: string): never => redirect(`${TELA}?erro=${encodeURIComponent(mensagem)}`);

// A locação e o aniversário que ainda espera decisão (o formulário não é fonte de verdade).
async function locacaoPendente(formData: FormData) {
  const t = await carregarLocacao(campo(formData, "transacao_id"));
  if (!t || !t.data_assinatura) return voltar("Locação não encontrada ou sem data de assinatura.");
  const p = pendente(dia(t.data_assinatura), hojeInputDate(), new Set(t.reajustes_aluguel.map((r) => dia(r.aniversario))));
  if (!p || p.aniversario !== campo(formData, "aniversario")) return voltar("Este reajuste já foi registrado.");
  return { t, aniversario: p.aniversario };
}

export async function aplicarReajusteAction(formData: FormData) {
  const sessao = await requireEdicao(["locacao"]);
  const { t, aniversario } = await locacaoPendente(formData);

  const indice = campo(formData, "indice") as IndiceId;
  const percentual = Number(campo(formData, "percentual"));
  if (!(indice in INDICES) || !Number.isFinite(percentual) || percentual <= 0 || percentual > 0.5) return voltar("Percentual de reajuste inválido.");

  const antes = valoresAtuais(t);
  const depois = reajustar(antes, percentual);
  const marcados = new Set(formData.getAll("lancamento").map(String));
  const mudancas = (await lancamentosEmAberto(t.id)).flatMap((m) => {
    if (!marcados.has(m.id)) return [];
    const novo = valorNovoDoLancamento({ tipo: m.tipo, categoria: m.categorias_financeiras.nome, valor: Number(m.valor) }, antes, depois);
    return novo === null ? [] : [{ id: m.id, de: Number(m.valor), para: novo }];
  });

  await prisma.$transaction([
    prisma.reajustes_aluguel.create({
      data: {
        transacao_id: t.id,
        aniversario: new Date(`${aniversario}T00:00:00Z`),
        indice: INDICES[indice],
        percentual,
        aluguel_anterior: antes.aluguel,
        aluguel_novo: depois.aluguel,
        valores_antes: { transacao: antes.transacao, administracao: antes.administracao, cliente: antes.cliente, lancamentos: mudancas },
        aplicado_por_parceiro_id: sessao.parceiroId
      }
    }),
    prisma.transacoes.update({
      where: { id: t.id },
      data: { valor_transacao: depois.transacao, valor_administracao: depois.administracao, valor_cliente: depois.cliente, updated_at: new Date() }
    }),
    ...mudancas.map((m) => prisma.movimentacoes.updateMany({ where: { id: m.id, pago: false }, data: { valor: m.para, updated_at: new Date() } }))
  ]);
  await logAlteracao({
    entidadeTipo: "transacoes",
    entidadeId: t.id,
    acao: "reajuste_aluguel",
    dadosAntes: antes,
    dadosDepois: { ...depois, indice: INDICES[indice], percentual, aniversario, lancamentos: mudancas }
  });
  revalidatePath(TELA);
  redirect(`${TELA}?feito=${t.id}`);
}

// Para contratos em que o valor atual já está reajustado (ou em que se combinou não reajustar).
export async function dispensarReajusteAction(formData: FormData) {
  const sessao = await requireEdicao(["locacao"]);
  const { t, aniversario } = await locacaoPendente(formData);
  const { aluguel } = valoresAtuais(t);
  const motivo = campo(formData, "motivo") === "sem_reajuste" ? "Sem reajuste neste ano" : "Já estava reajustado";
  await prisma.reajustes_aluguel.create({
    data: {
      transacao_id: t.id,
      aniversario: new Date(`${aniversario}T00:00:00Z`),
      indice: motivo,
      aluguel_anterior: aluguel,
      aluguel_novo: aluguel,
      aplicado_por_parceiro_id: sessao.parceiroId
    }
  });
  await logAlteracao({ entidadeTipo: "transacoes", entidadeId: t.id, acao: "reajuste_aluguel", dadosDepois: { aniversario, motivo } });
  revalidatePath(TELA);
  redirect(TELA);
}

// Desfaz o último registro da locação e devolve os valores que havia antes.
export async function desfazerReajusteAction(formData: FormData) {
  await requireEdicao(["locacao"]);
  const id = campo(formData, "reajuste_id");
  const r = await prisma.reajustes_aluguel.findUnique({ where: { id } });
  if (!r) return voltar("Registro não encontrado.");
  const ultimo = await prisma.reajustes_aluguel.findFirst({ where: { transacao_id: r.transacao_id }, orderBy: { aniversario: "desc" } });
  if (ultimo?.id !== r.id) return voltar("Só o último reajuste pode ser desfeito.");

  const antes = r.valores_antes as { transacao: number; administracao: number | null; cliente: number | null; lancamentos: { id: string; de: number; para: number }[] } | null;
  await prisma.$transaction([
    ...(antes
      ? [
          prisma.transacoes.update({
            where: { id: r.transacao_id },
            data: { valor_transacao: antes.transacao, valor_administracao: antes.administracao, valor_cliente: antes.cliente, updated_at: new Date() }
          }),
          // lançamento já pago, ou alterado depois, fica como está
          ...antes.lancamentos.map((m) => prisma.movimentacoes.updateMany({ where: { id: m.id, pago: false, valor: m.para }, data: { valor: m.de, updated_at: new Date() } }))
        ]
      : []),
    prisma.reajustes_aluguel.delete({ where: { id: r.id } })
  ]);
  await logAlteracao({ entidadeTipo: "transacoes", entidadeId: r.transacao_id, acao: "desfazer_reajuste_aluguel", dadosAntes: r });
  revalidatePath(TELA);
  redirect(TELA);
}
