import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatPercentual, hojeComoDataCalendario } from "@/lib/format";
import {
  CATEGORIAS_REPASSE_LOCACAO,
  CATEGORIA_REPASSE_PRIMEIRA,
  CONTA_VAZIA,
  lerComposicao,
  nomeDoMes,
  mesmoValor,
  referenciaSugerida,
  sugerirComHistorico,
  totais,
  type Repasse,
  type Composicao,
  type ContaCredito,
  type ItemComposicao
} from "@/lib/financeiro/demonstrativo";

export type LinhaHistorico = { mes: string; referente: string; valor: number; acumulado: number };

export type DadosDemonstrativo = {
  composicao: Composicao; // a gravada, ou a sugerida a partir da transação
  salva: boolean;
  valorLancamento: number;
  repasseLocacao: boolean; // só o repasse de locação gera o demonstrativo
  taxaPercentual: string;
  locacao: {
    codigo: string;
    locador: string;
    locatario: string;
    imovel: string;
    dataContrato: Date | null;
    tipoRepasse: string;
  } | null;
  pagamento: { pago: boolean; data: Date; valor: number };
  historico: LinhaHistorico[];
  repassesEmAberto: number; // vencidos e ainda não marcados como pagos: ficam fora do histórico
  emissao: Date;
};

const num = (v: unknown) => Number(v ?? 0);

// Endereço sem repetição: o endereço vindo do mapa já traz bairro, cidade, CEP e país.
function enderecoDoImovel(
  endereco: string | null,
  complemento: string | null,
  bairro: string | null,
  cidade: { nome: string; estados: { nome: string } } | null
): string {
  const base = (endereco ?? "").replace(/,\s*Brasil\s*$/i, "").trim();
  const contem = (parte: string) => base.toLowerCase().includes(parte.toLowerCase());
  const uf = cidade?.estados.nome === "Rondônia" ? "RO" : cidade?.estados.nome;
  return [
    base,
    complemento?.trim() && !contem(complemento.trim()) ? complemento.trim() : "",
    bairro?.trim() && !contem(bairro.trim()) ? bairro.trim() : "",
    cidade && !contem(cidade.nome) ? `${cidade.nome}/${uf}` : ""
  ]
    .filter(Boolean)
    .join(", ");
}

const INCLUIR_LOCACAO = {
  imoveis: { include: { cidades: { include: { estados: true } } } },
  clientes_transacoes_cliente_idToclientes: { include: { bancos: true } },
  clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } },
  transacoes_contrapartes: { orderBy: { ordem: "asc" }, include: { clientes: { select: { nome: true } } } },
  reajustes_aluguel: { orderBy: { aniversario: "desc" }, select: { valores_antes: true } }
} satisfies Prisma.transacoesInclude;

type Transacao = Prisma.transacoesGetPayload<{ include: typeof INCLUIR_LOCACAO }>;

function baseDaSugestao(t: Transacao, valor: number) {
  return { aluguel: num(t.valor_transacao), condominio: num(t.condominio), taxaAdm: t.eh_administracao ? num(t.valor_administracao) : 0, valor };
}

function sugestaoDaLocacao(t: Transacao, valor: number) {
  const anteriores = t.reajustes_aluguel.flatMap((r) => {
    const a = r.valores_antes as { transacao: number; administracao: number | null } | null;
    return a ? [{ aluguel: a.transacao, taxaAdm: t.eh_administracao ? num(a.administracao) : 0 }] : [];
  });
  return sugerirComHistorico(baseDaSugestao(t, valor), anteriores);
}

function dadosDaLocacao(t: Transacao, tipoRepasse: string) {
  const imovel = t.imoveis;
  const locatarios = [t.clientes_transacoes_cliente_contraparte_idToclientes?.nome, ...t.transacoes_contrapartes.map((c) => c.clientes.nome)]
    .filter((n, i, a): n is string => !!n && a.indexOf(n) === i)
    .join(", ");
  return {
    codigo: t.id_legado ?? t.id.slice(0, 8),
    locador: t.clientes_transacoes_cliente_idToclientes?.nome ?? "",
    locatario: locatarios,
    imovel: imovel ? enderecoDoImovel(imovel.endereco, imovel.complemento, imovel.bairro, imovel.cidades) : "",
    dataContrato: t.data_assinatura,
    tipoRepasse
  };
}

// Como cada repasse aparece no histórico. O de vencimento mais antigo, perto da assinatura, é o do 1º aluguel.
async function referenteDosRepasses(t: { id: string; data_assinatura: Date | null } | null) {
  const inicial = t?.data_assinatura
    ? await prisma.movimentacoes.findFirst({
        where: { transacao_id: t.id, tipo: "Despesa", categorias_financeiras: { nome: { in: CATEGORIAS_REPASSE_LOCACAO } } },
        orderBy: { vencimento: "asc" },
        select: { id: true, vencimento: true }
      })
    : null;
  const idPrimeiro = inicial && t?.data_assinatura && inicial.vencimento.getTime() - t.data_assinatura.getTime() < 100 * 86_400_000 ? inicial.id : null;
  return (mov: { id: string; vencimento: Date }, categoria: string) =>
    mov.id === idPrimeiro || categoria === CATEGORIA_REPASSE_PRIMEIRA ? "1º aluguel" : `aluguel de ${nomeDoMes(referenciaSugerida(mov.vencimento))}`;
}

// Todos os repasses ao proprietário desta locação (pagos e em aberto), já com a composição, para o relatório por período.
export async function carregarRepasses(transacaoId: string) {
  const t = await prisma.transacoes.findUnique({ where: { id: transacaoId }, include: INCLUIR_LOCACAO });
  if (!t || t.tipo !== "Locação") return null;
  const movs = await prisma.movimentacoes.findMany({
    where: { transacao_id: transacaoId, tipo: "Despesa", categorias_financeiras: { nome: { in: CATEGORIAS_REPASSE_LOCACAO } } },
    orderBy: { vencimento: "asc" },
    include: { categorias_financeiras: { select: { nome: true } } }
  });
  const referente = await referenteDosRepasses(t);
  const repasses: Repasse[] = movs.map((m) => {
    const valor = num(m.valor);
    const gravada = lerComposicao(m.demonstrativo);
    // composição gravada que deixou de fechar (valor editado depois) não vale
    const vale = gravada && mesmoValor(totais(gravada.itens).liquido, valor);
    const sugerida = sugestaoDaLocacao(t, valor);
    return {
      id: m.id,
      referente: gravada?.referente || referente(m, m.categorias_financeiras.nome),
      vencimento: m.vencimento.toISOString().slice(0, 10),
      pagamento: m.pago && m.data_pagamento ? m.data_pagamento.toISOString().slice(0, 10) : null,
      valor,
      itens: vale ? gravada.itens : sugerida.itens,
      detalhado: vale || sugerida.fecha
    };
  });
  return {
    locacao: dadosDaLocacao(t, ""),
    taxaPercentual: t.tx_administracao ? formatPercentual(t.tx_administracao) : "",
    repasses,
    emissao: hojeComoDataCalendario()
  };
}

export type DadosRepasses = NonNullable<Awaited<ReturnType<typeof carregarRepasses>>>;

export async function carregarDemonstrativo(movimentacaoId: string): Promise<DadosDemonstrativo | null> {
  const m = await prisma.movimentacoes.findUnique({
    where: { id: movimentacaoId },
    include: {
      categorias_financeiras: { select: { nome: true } },
      transacoes: { include: INCLUIR_LOCACAO }
    }
  });
  if (!m) return null;

  const t = m.transacoes;
  const categoria = m.categorias_financeiras.nome;
  const repasseLocacao = m.tipo === "Despesa" && t?.tipo === "Locação" && CATEGORIAS_REPASSE_LOCACAO.includes(categoria);
  const valor = num(m.valor);
  const gravada = lerComposicao(m.demonstrativo);

  const locador = t?.clientes_transacoes_cliente_idToclientes ?? null;

  // Sugestão quando ainda não há composição gravada.
  const itens: ItemComposicao[] = repasseLocacao && t ? sugestaoDaLocacao(t, valor).itens : [{ descricao: categoria, somar: valor, diminuir: 0 }];

  // Conta para crédito: a última usada num repasse desta locação (pode ser de terceiro); senão, a do cadastro do locador.
  let conta: ContaCredito = gravada?.conta ?? CONTA_VAZIA;
  if (!gravada && repasseLocacao && t) {
    const anteriores = await prisma.movimentacoes.findMany({
      where: { transacao_id: t.id, id: { not: m.id }, tipo: "Despesa" },
      orderBy: { vencimento: "desc" },
      select: { demonstrativo: true }
    });
    const usada = anteriores.map((a) => lerComposicao(a.demonstrativo)?.conta).find((c) => c?.titular);
    conta = usada ?? {
      titular: locador?.nome ?? "",
      banco: [locador?.codigo_banco, locador?.bancos?.nome].filter(Boolean).join(" – "),
      agencia: locador?.agencia ?? "",
      conta: locador?.conta ?? "",
      tipo_pix: locador?.tipo_pix ?? "",
      pix: locador?.pix ?? ""
    };
  }

  const referentePadrao = await referenteDosRepasses(repasseLocacao && t ? t : null);

  const referencia = referenciaSugerida(m.vencimento);
  const primeira = categoria === CATEGORIA_REPASSE_PRIMEIRA;
  const composicao: Composicao = gravada ?? {
    itens,
    referencia,
    referente: referentePadrao(m, categoria),
    forma: "PIX",
    conta,
    observacao: ""
  };

  // "Total pago a cada mês": todos os repasses desta locação já marcados como pagos.
  const historico: LinhaHistorico[] = [];
  if (repasseLocacao && t) {
    const pagos = await prisma.movimentacoes.findMany({
      where: {
        transacao_id: t.id,
        tipo: "Despesa",
        pago: true,
        data_pagamento: { not: null },
        categorias_financeiras: { nome: { in: CATEGORIAS_REPASSE_LOCACAO } }
      },
      orderBy: [{ data_pagamento: "asc" }, { vencimento: "asc" }],
      include: { categorias_financeiras: { select: { nome: true } } }
    });
    let acumulado = 0;
    for (const p of pagos) {
      const c = lerComposicao(p.demonstrativo);
      const mesPagamento = p.data_pagamento!.toISOString().slice(0, 7);
      acumulado = Math.round((acumulado + num(p.valor)) * 100) / 100;
      historico.push({
        mes: mesPagamento,
        referente: c?.referente || referentePadrao(p, p.categorias_financeiras.nome),
        valor: num(p.valor),
        acumulado
      });
    }
  }

  const repassesEmAberto =
    repasseLocacao && t
      ? await prisma.movimentacoes.count({
          where: {
            transacao_id: t.id,
            id: { not: m.id },
            tipo: "Despesa",
            pago: false,
            vencimento: { lt: hojeComoDataCalendario() },
            categorias_financeiras: { nome: { in: CATEGORIAS_REPASSE_LOCACAO } }
          }
        })
      : 0;

  return {
    composicao,
    salva: !!gravada,
    valorLancamento: valor,
    repasseLocacao,
    taxaPercentual: t?.tx_administracao ? formatPercentual(t.tx_administracao) : "",
    locacao: t ? dadosDaLocacao(t, primeira ? "Primeira locação" : "Aluguel mensal") : null,
    pagamento: { pago: m.pago, data: m.pago && m.data_pagamento ? m.data_pagamento : m.vencimento, valor },
    historico,
    repassesEmAberto,
    emissao: hojeComoDataCalendario()
  };
}
