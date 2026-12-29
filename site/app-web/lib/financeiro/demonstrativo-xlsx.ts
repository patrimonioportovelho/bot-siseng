import { formatDataCalendario } from "@/lib/format";
import { CONTA_ORIGEM, TAXA_ADM, linhasDoDemonstrativo, mesPorExtenso, totais } from "@/lib/financeiro/demonstrativo";
import type { DadosDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";
import { EMPRESA } from "@/lib/financeiro/pdf-padrao";
import { E, criarPlanilha } from "@/lib/financeiro/planilha";

// Planilha do Demonstrativo de Repasse: mesmo conteúdo do PDF, com os totais em fórmulas.
export function gerarDemonstrativoXlsx(d: DadosDemonstrativo, modelo: Buffer): Buffer {
  const loc = d.locacao!;
  const c = d.composicao;
  const p = criarPlanilha([20, 36, 18, 18]);

  const secao = (titulo: string) => {
    p.vazia();
    p.linha({ 0: { v: titulo, e: E.secao, ate: 3 } }, 18);
  };
  const campo = (rotulo: string, valor: string) => p.linha({ 0: { v: rotulo, e: E.rotulo }, 1: { v: valor || "–", e: E.valor, ate: 3 } }, valor.length > 68 ? 30 : 17);

  p.faixa();
  p.vazia();
  p.linha({ 0: { v: "Demonstrativo de Repasse", e: E.titulo, ate: 1 }, 2: { v: `Referência: ${mesPorExtenso(c.referencia)}`, e: E.direita, ate: 3 } }, 24);
  p.linha({ 0: { v: EMPRESA, e: E.pequeno, ate: 3 } });

  secao("Locação");
  campo("Locador(a)", loc.locador);
  campo("Locatário(a)", loc.locatario);
  campo("Imóvel", loc.imovel);
  campo("Data do contrato", loc.dataContrato ? formatDataCalendario(loc.dataContrato) : "");
  campo("Tipo de repasse", loc.tipoRepasse);

  secao("Valores");
  p.linha({ 0: { v: "Descrição", e: E.cab, ate: 1 }, 2: { v: "Somar (+)", e: E.cabDir }, 3: { v: "Diminuir (–)", e: E.cabDir } });
  const primeira = p.proxima();
  for (const i of linhasDoDemonstrativo(c.itens)) {
    const nome = i.descricao === TAXA_ADM && d.taxaPercentual ? `${i.descricao} (${d.taxaPercentual}%)` : i.descricao;
    p.linha({ 0: { v: nome, e: E.texto, ate: 1 }, 2: { v: i.somar, e: E.moeda }, 3: { v: i.diminuir, e: E.moeda } });
  }
  const ultima = p.proxima() - 1;
  const t = totais(c.itens);
  const total = p.linha({
    0: { v: "Totais", e: E.total, ate: 1 },
    2: { v: t.somar, e: E.totalMoeda, f: `SUM(C${primeira}:C${ultima})` },
    3: { v: t.diminuir, e: E.totalMoeda, f: `SUM(D${primeira}:D${ultima})` }
  });
  p.linha(
    {
      0: { v: `Valor líquido ${d.pagamento.pago ? "repassado" : "a repassar"} (somar – diminuir)`, e: E.liquido, ate: 2 },
      3: { v: t.liquido, e: E.liquidoMoeda, f: `C${total}-D${total}` }
    },
    22
  );

  secao("Pagamento");
  p.linha({ 0: { v: d.pagamento.pago ? "Data" : "Previsto para", e: E.cab }, 1: { v: "Forma", e: E.cab, ate: 2 }, 3: { v: "Valor", e: E.cabDir } });
  p.linha({ 0: { v: formatDataCalendario(d.pagamento.data), e: E.texto }, 1: { v: c.forma || "–", e: E.texto, ate: 2 }, 3: { v: d.pagamento.valor, e: E.moeda } });

  secao("Conta para crédito");
  campo("Titular", c.conta.titular);
  campo("Banco", c.conta.banco);
  campo("Agência / conta", [c.conta.agencia, c.conta.conta].filter(Boolean).join(" / "));
  campo(c.conta.tipo_pix ? `Chave PIX (${c.conta.tipo_pix.toLowerCase()})` : "Chave PIX", c.conta.pix);

  if (d.historico.length) {
    secao("Total pago a cada mês");
    p.linha({ 0: { v: "Mês do pagamento", e: E.cab }, 1: { v: "Referente a", e: E.cab }, 2: { v: "Pago no mês", e: E.cabDir }, 3: { v: "Total acumulado", e: E.cabDir } });
    const inicio = p.proxima();
    for (const h of d.historico) {
      const atual = p.proxima();
      p.linha({
        0: { v: mesPorExtenso(h.mes), e: E.texto },
        1: { v: h.referente, e: E.texto },
        2: { v: h.valor, e: E.moeda },
        3: { v: h.acumulado, e: E.moeda, f: atual === inicio ? `C${atual}` : `D${atual - 1}+C${atual}` }
      });
    }
    const fim = p.proxima() - 1;
    p.linha({
      0: { v: `Total pago até ${formatDataCalendario(d.emissao)}`, e: E.total, ate: 2 },
      3: { v: d.historico[d.historico.length - 1].acumulado, e: E.totalMoeda, f: `SUM(C${inicio}:C${fim})` }
    });
  }

  p.vazia();
  if (c.observacao) p.linha({ 0: { v: c.observacao, e: E.nota, ate: 3 } }, 26);
  p.linha(
    { 0: { v: d.pagamento.pago ? `Conta de origem: ${CONTA_ORIGEM}. O comprovante bancário acompanha este demonstrativo.` : "Repasse ainda não efetuado.", e: E.nota, ate: 3 } },
    26
  );

  return p.gerar({ aba: "Demonstrativo", rodape: `Identificado da Locação ${loc.codigo} · Emitido em ${formatDataCalendario(d.emissao)}`, modelo });
}
