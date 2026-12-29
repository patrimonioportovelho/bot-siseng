import { prisma } from "@/lib/prisma";
import { formatPercentual, hojeComoDataCalendario } from "@/lib/format";
import {
  CATEGORIAS_REPASSE_LOCACAO,
  CATEGORIA_REPASSE_PRIMEIRA,
  CONTA_VAZIA,
  TAXA_ADM,
  lerComposicao,
  mesmoValor,
  nomeDoMes,
  referenciaSugerida,
  totais,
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

export async function carregarDemonstrativo(movimentacaoId: string): Promise<DadosDemonstrativo | null> {
  const m = await prisma.movimentacoes.findUnique({
    where: { id: movimentacaoId },
    include: {
      categorias_financeiras: { select: { nome: true } },
      transacoes: {
        include: {
          imoveis: { include: { cidades: { include: { estados: true } } } },
          clientes_transacoes_cliente_idToclientes: { include: { bancos: true } },
          clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } },
          transacoes_contrapartes: { orderBy: { ordem: "asc" }, include: { clientes: { select: { nome: true } } } }
        }
      }
    }
  });
  if (!m) return null;

  const t = m.transacoes;
  const categoria = m.categorias_financeiras.nome;
  const repasseLocacao = m.tipo === "Despesa" && t?.tipo === "Locação" && CATEGORIAS_REPASSE_LOCACAO.includes(categoria);
  const valor = num(m.valor);
  const gravada = lerComposicao(m.demonstrativo);

  const locador = t?.clientes_transacoes_cliente_idToclientes ?? null;

  // Sugestão quando ainda não há composição gravada: aluguel e taxa de administração da transação. Só vale se fechar
  // com o valor do lançamento; senão fica uma linha única, pra pessoa detalhar.
  let itens: ItemComposicao[] = [{ descricao: categoria, somar: valor, diminuir: 0 }];
  if (repasseLocacao && t) {
    const condominio = num(t.condominio);
    const sugestao: ItemComposicao[] = [
      { descricao: "Aluguel", somar: num(t.valor_transacao) - condominio, diminuir: 0 },
      ...(condominio > 0 ? [{ descricao: "Condomínio", somar: condominio, diminuir: 0 }] : []),
      ...(t.eh_administracao && num(t.valor_administracao) > 0 ? [{ descricao: TAXA_ADM, somar: 0, diminuir: num(t.valor_administracao) }] : [])
    ];
    itens = mesmoValor(totais(sugestao).liquido, valor) ? sugestao : [{ descricao: "Aluguel", somar: valor, diminuir: 0 }];
  }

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

  // O repasse de vencimento mais antigo, perto da assinatura, é o do 1º aluguel.
  const inicial =
    repasseLocacao && t?.data_assinatura
      ? await prisma.movimentacoes.findFirst({
          where: { transacao_id: t.id, tipo: "Despesa", categorias_financeiras: { nome: { in: CATEGORIAS_REPASSE_LOCACAO } } },
          orderBy: { vencimento: "asc" },
          select: { id: true, vencimento: true }
        })
      : null;
  const idPrimeiro = inicial && t?.data_assinatura && inicial.vencimento.getTime() - t.data_assinatura.getTime() < 100 * 86_400_000 ? inicial.id : null;
  const referentePadrao = (mov: { id: string; vencimento: Date }, nomeCategoria: string) =>
    mov.id === idPrimeiro || nomeCategoria === CATEGORIA_REPASSE_PRIMEIRA ? "1º aluguel" : `aluguel de ${nomeDoMes(referenciaSugerida(mov.vencimento))}`;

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

  const imovel = t?.imoveis;
  const endereco = imovel ? enderecoDoImovel(imovel.endereco, imovel.complemento, imovel.bairro, imovel.cidades) : "";

  const locatarios = t
    ? [t.clientes_transacoes_cliente_contraparte_idToclientes?.nome, ...t.transacoes_contrapartes.map((c) => c.clientes.nome)]
        .filter((n, i, a): n is string => !!n && a.indexOf(n) === i)
        .join(", ")
    : "";

  return {
    composicao,
    salva: !!gravada,
    valorLancamento: valor,
    repasseLocacao,
    taxaPercentual: t?.tx_administracao ? formatPercentual(t.tx_administracao) : "",
    locacao: t
      ? {
          codigo: t.id_legado ?? t.id.slice(0, 8),
          locador: locador?.nome ?? "",
          locatario: locatarios,
          imovel: endereco,
          dataContrato: t.data_assinatura,
          tipoRepasse: primeira ? "Primeira locação" : "Aluguel mensal"
        }
      : null,
    pagamento: { pago: m.pago, data: m.pago && m.data_pagamento ? m.data_pagamento : m.vencimento, valor },
    historico,
    repassesEmAberto,
    emissao: hojeComoDataCalendario()
  };
}
