import { formatDataCalendario, formatMoeda } from "@/lib/format";
import { CONTA_ORIGEM, TAXA_ADM, linhasDoDemonstrativo, mesPorExtenso, totais } from "@/lib/financeiro/demonstrativo";
import type { DadosDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";
import { UTIL, criarDocumento } from "@/lib/financeiro/pdf-padrao";

export async function gerarDemonstrativoPdf(d: DadosDemonstrativo, modelo: Buffer): Promise<Buffer> {
  const loc = d.locacao!;
  const c = d.composicao;
  const doc = await criarDocumento(modelo, `Demonstrativo de Repasse - ${loc.locador} - ${mesPorExtenso(c.referencia)}`);

  doc.titulo("Demonstrativo de Repasse", `Referência: ${mesPorExtenso(c.referencia)}`);

  doc.secao("Locação", 90);
  doc.campos([
    [["Locador(a)", loc.locador], ["Locatário(a)", loc.locatario]],
    [["Imóvel", loc.imovel]],
    [["Data do contrato", loc.dataContrato ? formatDataCalendario(loc.dataContrato) : ""], ["Tipo de repasse", loc.tipoRepasse]]
  ]);

  const linhas = linhasDoDemonstrativo(c.itens);
  const t = totais(c.itens);
  const valorOuTraco = (v: number) => (v ? formatMoeda(v) : "–");
  doc.secao("Valores", 60);
  doc.tabela(
    [{ titulo: "Descrição", larg: UTIL - 220 }, { titulo: "Somar (+)", larg: 110, direita: true }, { titulo: "Diminuir (–)", larg: 110, direita: true }],
    linhas.map((i) => [i.descricao, valorOuTraco(i.somar), valorOuTraco(i.diminuir)]),
    {
      total: ["Totais", formatMoeda(t.somar), formatMoeda(t.diminuir)],
      nota: (l, col) => (col === 0 && linhas[l].descricao === TAXA_ADM && d.taxaPercentual ? `(${d.taxaPercentual}%)` : null)
    }
  );
  doc.barra(`Valor líquido ${d.pagamento.pago ? "repassado" : "a repassar"} (somar – diminuir)`, formatMoeda(t.liquido));

  doc.secao("Pagamento", 29);
  doc.tabela(
    [{ titulo: d.pagamento.pago ? "Data" : "Previsto para", larg: 160 }, { titulo: "Forma", larg: UTIL - 270 }, { titulo: "Valor", larg: 110, direita: true }],
    [[formatDataCalendario(d.pagamento.data), c.forma || "–", formatMoeda(d.pagamento.valor)]]
  );

  doc.secao("Conta para crédito", 55);
  doc.campos([
    [["Titular", c.conta.titular], ["Banco", c.conta.banco]],
    [["Agência / conta", [c.conta.agencia, c.conta.conta].filter(Boolean).join(" / ")], [c.conta.tipo_pix ? `Chave PIX (${c.conta.tipo_pix.toLowerCase()})` : "Chave PIX", c.conta.pix]]
  ]);

  if (d.historico.length) {
    doc.secao("Total pago a cada mês", 45);
    const ultimo = d.historico[d.historico.length - 1];
    doc.tabela(
      [
        { titulo: "Mês do pagamento", larg: 120 },
        { titulo: "Referente a", larg: UTIL - 320 },
        { titulo: "Pago no mês", larg: 100, direita: true },
        { titulo: "Total acumulado", larg: 100, direita: true }
      ],
      d.historico.map((h) => [mesPorExtenso(h.mes), h.referente, formatMoeda(h.valor), formatMoeda(h.acumulado)]),
      { total: [`Total pago até ${formatDataCalendario(d.emissao)}`, "", "", formatMoeda(ultimo.acumulado)] }
    );
  }

  doc.notas([
    c.observacao,
    d.pagamento.pago ? `Conta de origem: ${CONTA_ORIGEM}. O comprovante bancário acompanha este demonstrativo.` : "Repasse ainda não efetuado."
  ]);

  return doc.salvar(`Identificado da Locação ${loc.codigo} · Emitido em ${formatDataCalendario(d.emissao)}`);
}
