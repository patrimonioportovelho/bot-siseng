import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatCnpj, formatCpf, hojeInputDate } from "@/lib/format";
import { calcularValorLocacaoSemEncargos } from "@/lib/transacoes/valores";
import { CATEGORIAS_REPASSE_LOCACAO, lerComposicao, mesmoValor, totais } from "@/lib/financeiro/demonstrativo";
import { aluguelNoMes } from "@/lib/locacao/reajuste-regras";
import { MESES_CURTOS, arredondar, cepDoImovel, daComposicao, digitos, mesesSemLancamento, valorDoMes, type ValorDoMes } from "@/lib/financeiro/dimob-regras";

// Conferência dos dados do ano para a DIMOB: locações (aluguel e comissão mês a mês) e vendas intermediadas.

const CATEGORIAS_ALUGUEL = ["Locações", "Aluguéis"];
const CATEGORIA_TAXA = "Administração de Imóveis Locados";
const CATEGORIA_VENDA = "Compra e venda";
const FORA_DA_DECLARACAO = ["Cancelado", "Distrato"];

export type Pendencia = { texto: string; onde: string; href: string };
export type Pessoa = { id: string; nome: string; documento: string };
type Imovel = { id: string; endereco: string; cep: string } | null;

export type LocacaoDimob = {
  id: string;
  codigo: string;
  loja: string;
  administrada: boolean;
  locador: Pessoa;
  locatario: Pessoa;
  imovel: Imovel;
  contrato: string; // "2026-04-08"
  meses: ({ mes: number } & ValorDoMes)[];
  aluguel: number;
  comissao: number;
  encargos: number;
  avisos: string[]; // o que conferir nesta locação
};

export type VendaDimob = {
  id: string;
  codigo: string;
  loja: string;
  vendedor: Pessoa;
  comprador: Pessoa;
  imovel: Imovel;
  contrato: string;
  valor: number;
  comissao: number;
  recebido: number;
};

const CLIENTE = { select: { id: true, nome: true, cpf: true, cnpj: true } } as const;
const INCLUIR = {
  lojas: { select: { nome: true } },
  imoveis: { select: { id: true, endereco: true, rua: true, n_predial: true, bairro: true, cep: true } },
  clientes_transacoes_cliente_idToclientes: CLIENTE,
  clientes_transacoes_cliente_contraparte_idToclientes: CLIENTE,
  reajustes_aluguel: { select: { aniversario: true, aluguel_anterior: true }, orderBy: { aniversario: "asc" } },
  movimentacoes: { where: { pago: true }, select: { tipo: true, valor: true, data_pagamento: true, demonstrativo: true, categorias_financeiras: { select: { nome: true } } } }
} satisfies Prisma.transacoesInclude;

type Transacao = Prisma.transacoesGetPayload<{ include: typeof INCLUIR }>;

const dia = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const codigoDe = (t: Transacao) => t.id_legado ?? t.id.slice(0, 8);

function pessoa(c: { id: string; nome: string; cpf: string | null; cnpj: string | null }): Pessoa {
  const cnpj = digitos(c.cnpj);
  const cpf = digitos(c.cpf);
  const documento = cpf.length === 11 ? formatCpf(cpf) : cnpj.length === 14 ? formatCnpj(cnpj) : "";
  return { id: c.id, nome: c.nome, documento };
}

function imovelDe(t: Transacao): Imovel {
  const i = t.imoveis;
  if (!i) return null;
  const endereco = (i.endereco ?? [i.rua, i.n_predial, i.bairro].filter(Boolean).join(", ")).replace(/,\s*Brasil\s*$/i, "").replace(/[\s,]+$/, "");
  return { id: i.id, endereco, cep: cepDoImovel(i.cep, i.endereco) };
}

function pendenciasDeCadastro(t: Transacao, partes: [string, Pessoa][], imovel: Imovel): Pendencia[] {
  const transacao = { onde: `Transação ${codigoDe(t)}`, href: `/transacoes/${t.id}` };
  const lista: Pendencia[] = partes.filter(([, p]) => !p.documento).map(([papel, p]) => ({ texto: `${papel} sem CPF/CNPJ completo`, onde: p.nome, href: `/clientes/${p.id}` }));
  if (!t.data_assinatura) lista.push({ texto: "sem data de assinatura", ...transacao });
  if (!imovel) lista.push({ texto: "sem imóvel vinculado", ...transacao });
  else {
    const doImovel = { onde: imovel.endereco || `Imóvel da transação ${codigoDe(t)}`, href: `/imoveis/${imovel.id}` };
    if (!imovel.endereco) lista.push({ texto: "imóvel sem endereço", ...doImovel });
    if (!imovel.cep) lista.push({ texto: "imóvel sem CEP", ...doImovel });
  }
  return lista;
}

function montarLocacao(t: Transacao, ano: number, hoje: string): { locacao: LocacaoDimob; pendencias: Pendencia[] } | null {
  const contrato = {
    aluguel: calcularValorLocacaoSemEncargos({ valorTransacao: t.valor_transacao, iptu: t.iptu, trsd: t.trsd, condominio: t.condominio, encargos: t.encargos }),
    taxa: Number(t.tx_administracao ?? 0),
    administrada: !!t.eh_administracao
  };
  // detalhado: soma dos repasses do mês que têm composição; semDetalhe: algum repasse do mês não tem
  const porMes = new Map<number, { recebido: number; taxa: number; repasse: number; semDetalhe: boolean; detalhado: ReturnType<typeof daComposicao> }>();
  for (const m of t.movimentacoes) {
    if (!m.data_pagamento || m.data_pagamento.getUTCFullYear() !== ano) continue;
    const categoria = m.categorias_financeiras.nome;
    const campo =
      categoria === CATEGORIA_TAXA ? "taxa"
      : m.tipo === "Recebimento" && CATEGORIAS_ALUGUEL.includes(categoria) ? "recebido"
      : m.tipo === "Despesa" && CATEGORIAS_REPASSE_LOCACAO.includes(categoria) ? "repasse"
      : null;
    if (!campo) continue;
    const mes = m.data_pagamento.getUTCMonth() + 1;
    const soma = porMes.get(mes) ?? { recebido: 0, taxa: 0, repasse: 0, semDetalhe: false, detalhado: null };
    soma[campo] += Number(m.valor);
    if (campo === "repasse") {
      const gravada = lerComposicao(m.demonstrativo);
      // composição que deixou de fechar com o valor lançado não vale
      const itens = gravada && mesmoValor(totais(gravada.itens).liquido, Number(m.valor)) ? daComposicao(gravada.itens) : null;
      if (!itens) soma.semDetalhe = true;
      else {
        const d = soma.detalhado ?? { aluguel: 0, comissao: 0, encargos: 0 };
        soma.detalhado = { aluguel: d.aluguel + itens.aluguel, comissao: d.comissao + itens.comissao, encargos: d.encargos + itens.encargos };
      }
    }
    porMes.set(mes, soma);
  }
  const meses = [...porMes.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([mes, soma]) => {
      const d = soma.semDetalhe ? null : soma.detalhado;
      const v: ValorDoMes | null = d
        ? { aluguel: arredondar(d.aluguel), comissao: arredondar(d.comissao), encargos: arredondar(d.encargos), aviso: "", calculado: false }
        : valorDoMes(soma, {
            ...contrato,
            // o aluguel que valia no mês, antes de reajustes posteriores
            aluguel: aluguelNoMes(
              t.reajustes_aluguel.map((r) => ({ aniversario: dia(r.aniversario), anterior: Number(r.aluguel_anterior) })),
              ano,
              mes,
              contrato.aluguel
            )
          });
      return v ? [{ mes, ...v }] : [];
    });

  const assinadaNoAno = dia(t.data_assinatura).startsWith(String(ano));
  const cancelada = /cancel|distrat/i.test(t.status ?? "");
  if (!meses.length && (cancelada || !assinadaNoAno)) return null;

  const imovel = imovelDe(t);
  const locacao: LocacaoDimob = {
    id: t.id,
    codigo: codigoDe(t),
    loja: t.lojas.nome,
    administrada: contrato.administrada,
    locador: pessoa(t.clientes_transacoes_cliente_idToclientes),
    locatario: pessoa(t.clientes_transacoes_cliente_contraparte_idToclientes),
    imovel,
    contrato: dia(t.data_assinatura),
    meses,
    aluguel: arredondar(meses.reduce((s, m) => s + m.aluguel, 0)),
    comissao: arredondar(meses.reduce((s, m) => s + m.comissao, 0)),
    encargos: arredondar(meses.reduce((s, m) => s + m.encargos, 0)),
    avisos: []
  };

  const pendencias = pendenciasDeCadastro(t, [["Locador", locacao.locador], ["Locatário", locacao.locatario]], imovel);
  const onde = { onde: `Locação ${locacao.codigo} – ${locacao.locador.nome}`, href: `/transacoes/${t.id}` };
  if (contrato.administrada && !cancelada) {
    // contrato vencido que segue "em locação" continua valendo
    const fim = /em loca/i.test(t.status ?? "") ? null : dia(t.data_vencimento) || null;
    const faltam = mesesSemLancamento(ano, dia(t.data_assinatura) || null, fim, hoje, new Set(meses.map((m) => m.mes)));
    if (faltam.length) pendencias.push({ texto: `sem pagamento lançado em ${faltam.map((m) => MESES_CURTOS[m - 1]).join(", ")}`, ...onde });
  }
  for (const aviso of [...new Set(meses.map((m) => m.aviso).filter(Boolean))]) {
    const quais = meses.filter((m) => m.aviso === aviso).map((m) => MESES_CURTOS[m.mes - 1]);
    pendencias.push({ texto: `${aviso} (${quais.join(", ")})`, ...onde });
  }
  if (locacao.locador.documento.length === 14 && locacao.locatario.documento.length === 18) {
    pendencias.push({ texto: "locador pessoa física e locatário empresa: conferir imposto retido", ...onde });
  }
  locacao.avisos = pendencias.map((p) => p.texto);
  return { locacao, pendencias };
}

function montarVenda(t: Transacao): { venda: VendaDimob; pendencias: Pendencia[] } {
  const imovel = imovelDe(t);
  const valor = Number(t.valor_transacao);
  const venda: VendaDimob = {
    id: t.id,
    codigo: codigoDe(t),
    loja: t.lojas.nome,
    vendedor: pessoa(t.clientes_transacoes_cliente_idToclientes),
    comprador: pessoa(t.clientes_transacoes_cliente_contraparte_idToclientes),
    imovel,
    contrato: dia(t.data_assinatura),
    valor,
    comissao: arredondar(valor * Number(t.porc_honorario)),
    recebido: arredondar(
      t.movimentacoes.filter((m) => m.tipo === "Recebimento" && m.categorias_financeiras.nome === CATEGORIA_VENDA).reduce((s, m) => s + Number(m.valor), 0)
    )
  };
  const pendencias = pendenciasDeCadastro(t, [["Vendedor", venda.vendedor], ["Comprador", venda.comprador]], imovel);
  const onde = { onde: `Venda ${venda.codigo} – ${venda.vendedor.nome}`, href: `/transacoes/${t.id}` };
  if (!venda.comissao) pendencias.push({ texto: "sem percentual de honorário", ...onde });
  else if (venda.recebido && Math.abs(venda.recebido - venda.comissao) >= 1) pendencias.push({ texto: "comissão recebida diferente da calculada", ...onde });
  if (t.tem_parceria) pendencias.push({ texto: "venda com parceria: confirmar a comissão que é só de vocês", ...onde });
  return { venda, pendencias };
}

// Duas locações do mesmo endereço recebendo no mesmo mês costuma ser contrato que foi trocado e não cancelado.
function imovelRepetido(locacoes: LocacaoDimob[]): Pendencia[] {
  const porEndereco = new Map<string, LocacaoDimob[]>();
  for (const l of locacoes) {
    const chave = l.imovel?.endereco.toLowerCase().replace(/\s+/g, " ");
    if (chave) porEndereco.set(chave, [...(porEndereco.get(chave) ?? []), l]);
  }
  const texto = "mesmo endereço com outra locação no mesmo mês";
  return [...porEndereco.values()].flatMap((lista) =>
    lista
      .filter((l) => lista.some((o) => o !== l && o.meses.some((m) => l.meses.some((n) => n.mes === m.mes))))
      .map((l) => {
        l.avisos.push(texto);
        return { texto, onde: `Locação ${l.codigo} – ${l.locador.nome}`, href: `/transacoes/${l.id}` };
      })
  );
}

export async function carregarDimob(ano: number) {
  const inicio = new Date(Date.UTC(ano, 0, 1));
  const fim = new Date(Date.UTC(ano, 11, 31));
  const noAno = { gte: inicio, lte: fim };
  // a declaração é da empresa toda: não segue o filtro de loja da tela
  const transacoes = await prisma.transacoes.findMany({
    where: {
      excluido: false,
      OR: [
        { tipo: "Locação", OR: [{ data_assinatura: noAno }, { movimentacoes: { some: { pago: true, data_pagamento: noAno } } }] },
        { tipo: "Compra e Venda", data_assinatura: noAno }
      ]
    },
    include: INCLUIR,
    orderBy: [{ data_assinatura: "asc" }]
  });

  const hoje = hojeInputDate();
  const locacoes: LocacaoDimob[] = [];
  const vendas: VendaDimob[] = [];
  const pendencias: Pendencia[] = [];
  for (const t of transacoes) {
    if (t.tipo === "Locação") {
      const r = montarLocacao(t, ano, hoje);
      if (!r) continue;
      locacoes.push(r.locacao);
      pendencias.push(...r.pendencias);
    } else if (!FORA_DA_DECLARACAO.includes(t.status ?? "")) {
      const r = montarVenda(t);
      vendas.push(r.venda);
      pendencias.push(...r.pendencias);
    }
  }
  pendencias.push(...imovelRepetido(locacoes));
  locacoes.sort((a, b) => a.locador.nome.localeCompare(b.locador.nome, "pt-BR"));

  // o mesmo cliente ou imóvel aparece em várias transações: uma pendência só
  const unicas = [...new Map(pendencias.map((p) => [`${p.href}|${p.texto}`, p])).values()];
  return { ano, locacoes, vendas, pendencias: unicas };
}

export type DadosDimob = Awaited<ReturnType<typeof carregarDimob>>;
