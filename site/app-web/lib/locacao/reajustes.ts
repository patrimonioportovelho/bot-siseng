import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hojeInputDate } from "@/lib/format";
import { whereLojaFiltroObrigatorio } from "@/lib/lojas/filtro";
import { calcularValorLocacaoSemEncargos } from "@/lib/transacoes/valores";
import { aniversarios, diasEntre, pendente, type ValoresAtuais } from "@/lib/locacao/reajuste-regras";

// Locações administradas em andamento: o que reajustar e o que conferir na garantia.

const INCLUIR = {
  imoveis: { select: { endereco: true, rua: true, n_predial: true, bairro: true } },
  clientes_transacoes_cliente_idToclientes: { select: { nome: true } },
  clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true, cpf: true, cnpj: true } },
  reajustes_aluguel: { orderBy: { aniversario: "asc" } }
} satisfies Prisma.transacoesInclude;

export type TransacaoDeLocacao = Prisma.transacoesGetPayload<{ include: typeof INCLUIR }>;

const EM_ANDAMENTO = { tipo: "Locação", excluido: false, eh_administracao: true, status: "Imóvel em Locação" } as const;

const dia = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function valoresAtuais(t: TransacaoDeLocacao): ValoresAtuais {
  return {
    transacao: Number(t.valor_transacao),
    aluguel: calcularValorLocacaoSemEncargos({ valorTransacao: t.valor_transacao, iptu: t.iptu, trsd: t.trsd, condominio: t.condominio, encargos: t.encargos }),
    administracao: numero(t.valor_administracao),
    cliente: numero(t.valor_cliente)
  };
}

export function resumo(t: TransacaoDeLocacao) {
  const i = t.imoveis;
  return {
    id: t.id,
    codigo: t.id_legado ?? t.id.slice(0, 8),
    locador: t.clientes_transacoes_cliente_idToclientes.nome,
    locatario: t.clientes_transacoes_cliente_contraparte_idToclientes.nome,
    imovel: (i?.endereco ?? [i?.rua, i?.n_predial, i?.bairro].filter(Boolean).join(", ")).replace(/,\s*Brasil\s*$/i, "").replace(/[\s,]+$/, ""),
    assinatura: dia(t.data_assinatura),
    vencimento: dia(t.data_vencimento),
    garantia: t.garantia ?? "",
    aluguel: valoresAtuais(t).aluguel
  };
}

export type ResumoLocacao = ReturnType<typeof resumo>;

export function carregarLocacao(id: string) {
  return prisma.transacoes.findFirst({ where: { id, tipo: "Locação", excluido: false }, include: INCLUIR });
}

export async function carregarReajustes(lojas: string[]) {
  const transacoes = await prisma.transacoes.findMany({
    where: { ...EM_ANDAMENTO, ...whereLojaFiltroObrigatorio(lojas) },
    include: INCLUIR,
    orderBy: { data_assinatura: "asc" }
  });
  const hoje = hojeInputDate();

  const fazer: (ResumoLocacao & { aniversario: string; situacao: "atrasado" | "proximo"; dias: number })[] = [];
  const garantias: (ResumoLocacao & { motivo: string })[] = [];
  const feitos: (ResumoLocacao & { reajusteId: string; aniversario: string; indice: string; anterior: number; novo: number })[] = [];
  let semData = 0;

  for (const t of transacoes) {
    const r = resumo(t);
    if (!r.assinatura) semData++;
    else {
      const p = pendente(r.assinatura, hoje, new Set(t.reajustes_aluguel.map((x) => dia(x.aniversario))));
      if (p) fazer.push({ ...r, ...p, dias: diasEntre(hoje, p.aniversario) });
    }
    const ultimo = t.reajustes_aluguel[t.reajustes_aluguel.length - 1];
    if (ultimo) {
      feitos.push({ ...r, reajusteId: ultimo.id, aniversario: dia(ultimo.aniversario), indice: ultimo.indice, anterior: Number(ultimo.aluguel_anterior), novo: Number(ultimo.aluguel_novo) });
    }

    const motivo = (texto: string) => garantias.push({ ...r, motivo: texto });
    if (!t.garantia || t.garantia === "Sem garantias") motivo("sem garantia registrada");
    else if (t.garantia === "Caução" && !Number(t.valor_caucao)) motivo("caução sem valor informado");
    else if (r.assinatura && diasEntre(hoje, aniversarios(r.assinatura, hoje).proximo) <= 60) {
      if (t.garantia === "Seguro fiança") motivo("contrato faz aniversário: conferir a validade da apólice");
      if (t.garantia === "Fiador") motivo("contrato faz aniversário: conferir o cadastro do fiador");
    }
    if (r.vencimento && diasEntre(hoje, r.vencimento) <= 90) {
      motivo(diasEntre(hoje, r.vencimento) < 0 ? "contrato vencido: renovar com a garantia" : "contrato vence em até 90 dias: renovar a garantia junto");
    }
  }

  fazer.sort((a, b) => a.aniversario.localeCompare(b.aniversario));
  return { fazer, garantias, feitos, semData, total: transacoes.length };
}

// Só a contagem, para o aviso do Dashboard.
export async function contarReajustesAtrasados(lojas: string[]): Promise<number> {
  const transacoes = await prisma.transacoes.findMany({
    where: { ...EM_ANDAMENTO, data_assinatura: { not: null }, ...whereLojaFiltroObrigatorio(lojas) },
    select: { data_assinatura: true, reajustes_aluguel: { select: { aniversario: true } } }
  });
  const hoje = hojeInputDate();
  return transacoes.filter((t) => pendente(dia(t.data_assinatura), hoje, new Set(t.reajustes_aluguel.map((x) => dia(x.aniversario))))?.situacao === "atrasado").length;
}

// Lançamentos ainda não pagos desta locação.
export function lancamentosEmAberto(transacaoId: string) {
  return prisma.movimentacoes.findMany({
    where: { transacao_id: transacaoId, pago: false },
    orderBy: { vencimento: "asc" },
    select: { id: true, tipo: true, valor: true, vencimento: true, categorias_financeiras: { select: { nome: true } } }
  });
}
