import { formatDataCalendario, formatMoeda } from "@/lib/format";
import { CONTA_ORIGEM, TAXA_ADM, descreverPeriodo, resumoDoPeriodo, textoDaComposicao, type Periodo } from "@/lib/financeiro/demonstrativo";
import type { DadosRepasses } from "@/lib/financeiro/demonstrativo-dados";
import { EMPRESA, UTIL, criarDocumento } from "@/lib/financeiro/pdf-padrao";
import { E, criarPlanilha, letraDaColuna, type Celula } from "@/lib/financeiro/planilha";

// Relatório dos repasses efetivados ao proprietário num período: cada pagamento com a sua composição e os totais.

const rotuloTaxa = (descricao: string, percentual: string) => (descricao === TAXA_ADM && percentual ? `${descricao} (${percentual}%)` : descricao);
const identificacao = (d: DadosRepasses) => `Identificado da Locação ${d.locacao.codigo} · Emitido em ${formatDataCalendario(d.emissao)}`;
const NOTA = `Constam somente os repasses já efetuados no período, pela data do pagamento. Conta de origem: ${CONTA_ORIGEM}.`;

export async function gerarRelatorioPdf(d: DadosRepasses, periodo: Periodo, modelo: Buffer): Promise<Buffer> {
  const r = resumoDoPeriodo(d.repasses, periodo, d.emissao.toISOString().slice(0, 10));
  const doc = await criarDocumento(modelo, `Relatório de Repasses - ${d.locacao.locador} - ${descreverPeriodo(periodo)}`);

  doc.titulo("Relatório de Repasses", `Período: ${descreverPeriodo(periodo)}`);
  doc.secao("Locação", 90);
  doc.campos([
    [["Locador(a)", d.locacao.locador], ["Locatário(a)", d.locacao.locatario]],
    [["Imóvel", d.locacao.imovel]],
    [["Data do contrato", d.locacao.dataContrato ? formatDataCalendario(d.locacao.dataContrato) : ""], ["Repasses no período", String(r.pagos.length)]]
  ]);

  doc.secao("Pagamentos no período", 60);
  doc.tabela(
    [
      { titulo: "Referente a", larg: UTIL - 394 },
      { titulo: "Vencimento", larg: 62 },
      { titulo: "Pago em", larg: 62 },
      { titulo: "Bruto (+)", larg: 90, direita: true },
      { titulo: "Descontos (–)", larg: 90, direita: true },
      { titulo: "Líquido", larg: 90, direita: true }
    ],
    r.pagos.map((p) => {
      const soma = resumoDoPeriodo([p], { de: "", ate: "" }, "");
      return [p.referente, formatDataCalendario(p.vencimento), formatDataCalendario(p.pagamento), formatMoeda(soma.somar), formatMoeda(soma.diminuir), formatMoeda(p.valor)];
    }),
    {
      detalhe: (i) => textoDaComposicao(r.pagos[i].itens, formatMoeda),
      total: ["Totais do período", "", "", formatMoeda(r.somar), formatMoeda(r.diminuir), formatMoeda(r.liquido)]
    }
  );

  doc.secao("Resumo do período por item", 60);
  doc.tabela(
    [{ titulo: "Descrição", larg: UTIL - 220 }, { titulo: "Somar (+)", larg: 110, direita: true }, { titulo: "Diminuir (–)", larg: 110, direita: true }],
    r.porItem.map((i) => [rotuloTaxa(i.descricao, d.taxaPercentual), i.somar ? formatMoeda(i.somar) : "–", i.diminuir ? formatMoeda(i.diminuir) : "–"]),
    { total: ["Totais", formatMoeda(r.somar), formatMoeda(r.diminuir)] }
  );
  doc.barra("Total líquido recebido no período", formatMoeda(r.liquido));
  doc.notas([NOTA]);

  return doc.salvar(identificacao(d));
}

export function gerarRelatorioXlsx(d: DadosRepasses, periodo: Periodo, modelo: Buffer): Buffer {
  const r = resumoDoPeriodo(d.repasses, periodo, d.emissao.toISOString().slice(0, 10));
  // uma coluna por item usado no período: primeiro o que soma, depois o que diminui
  const somam = r.porItem.filter((i) => i.somar).map((i) => i.descricao);
  const diminuem = r.porItem.filter((i) => i.diminuir).map((i) => i.descricao);
  const primeiroValor = 3;
  const colBruto = primeiroValor + somam.length + diminuem.length;
  const [colDesc, colLiq] = [colBruto + 1, colBruto + 2];
  const p = criarPlanilha([24, 13, 13, ...somam.map(() => 17), ...diminuem.map(() => 17), 17, 17, 17]);
  const fim = p.ultima;

  p.faixa();
  p.vazia();
  p.linha({ 0: { v: "Relatório de Repasses", e: E.titulo, ate: 2 }, 3: { v: `Período: ${descreverPeriodo(periodo)}`, e: E.direita, ate: fim } }, 24);
  p.linha({ 0: { v: EMPRESA, e: E.pequeno, ate: fim } });
  p.vazia();
  const campo = (rotulo: string, valor: string) => p.linha({ 0: { v: rotulo, e: E.rotulo }, 1: { v: valor || "–", e: E.valor, ate: fim } });
  campo("Locador(a)", d.locacao.locador);
  campo("Locatário(a)", d.locacao.locatario);
  campo("Imóvel", d.locacao.imovel);
  campo("Data do contrato", d.locacao.dataContrato ? formatDataCalendario(d.locacao.dataContrato) : "");

  p.vazia();
  const cabecalho: Record<number, Celula> = {
    0: { v: "Referente a", e: E.cab },
    1: { v: "Vencimento", e: E.cab },
    2: { v: "Pago em", e: E.cab },
    [colBruto]: { v: "Bruto (+)", e: E.cabDir },
    [colDesc]: { v: "Descontos (–)", e: E.cabDir },
    [colLiq]: { v: "Líquido", e: E.cabDir }
  };
  somam.forEach((nome, i) => (cabecalho[primeiroValor + i] = { v: `${nome} (+)`, e: E.cabDir }));
  diminuem.forEach((nome, i) => (cabecalho[primeiroValor + somam.length + i] = { v: `${rotuloTaxa(nome, d.taxaPercentual)} (–)`, e: E.cabDir }));
  p.linha(cabecalho, 30);

  const col = letraDaColuna;
  const somaDe = (n: number, de: number, quantas: number) => (quantas ? `SUM(${col(de)}${n}:${col(de + quantas - 1)}${n})` : "0");
  const primeira = p.proxima();
  for (const pg of r.pagos) {
    const n = p.proxima();
    const soma = resumoDoPeriodo([pg], { de: "", ate: "" }, "");
    const linha: Record<number, Celula> = {
      0: { v: pg.referente, e: E.texto },
      1: { v: formatDataCalendario(pg.vencimento), e: E.texto },
      2: { v: formatDataCalendario(pg.pagamento), e: E.texto },
      [colBruto]: { v: soma.somar, e: E.moeda, f: somaDe(n, primeiroValor, somam.length) },
      [colDesc]: { v: soma.diminuir, e: E.moeda, f: somaDe(n, primeiroValor + somam.length, diminuem.length) },
      [colLiq]: { v: soma.liquido, e: E.moeda, f: `${col(colBruto)}${n}-${col(colDesc)}${n}` }
    };
    somam.forEach((nome, i) => (linha[primeiroValor + i] = { v: soma.porItem.find((x) => x.descricao === nome)?.somar ?? 0, e: E.moeda }));
    diminuem.forEach((nome, i) => (linha[primeiroValor + somam.length + i] = { v: soma.porItem.find((x) => x.descricao === nome)?.diminuir ?? 0, e: E.moeda }));
    p.linha(linha);
  }
  const ultima = p.proxima() - 1;

  const totalDaColuna = (c: number, v: number): Celula => ({ v, e: E.totalMoeda, f: `SUM(${col(c)}${primeira}:${col(c)}${ultima})` });
  const total: Record<number, Celula> = {
    0: { v: "Totais do período", e: E.total, ate: 2 },
    [colBruto]: totalDaColuna(colBruto, r.somar),
    [colDesc]: totalDaColuna(colDesc, r.diminuir),
    [colLiq]: totalDaColuna(colLiq, r.liquido)
  };
  somam.forEach((nome, i) => (total[primeiroValor + i] = totalDaColuna(primeiroValor + i, r.porItem.find((x) => x.descricao === nome)!.somar)));
  diminuem.forEach((nome, i) => (total[primeiroValor + somam.length + i] = totalDaColuna(primeiroValor + somam.length + i, r.porItem.find((x) => x.descricao === nome)!.diminuir)));
  const linhaTotal = p.linha(total);
  p.linha(
    { 0: { v: "Total líquido recebido no período", e: E.liquido, ate: fim - 1 }, [fim]: { v: r.liquido, e: E.liquidoMoeda, f: `${col(colLiq)}${linhaTotal}` } },
    22
  );

  p.vazia();
  p.linha({ 0: { v: NOTA, e: E.nota, ate: fim } }, 26);

  return p.gerar({ aba: "Repasses", rodape: identificacao(d), modelo, paisagem: true });
}
