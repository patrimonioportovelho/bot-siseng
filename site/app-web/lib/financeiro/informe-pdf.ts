import { formatDataCalendario, formatMoeda, hojeComoDataCalendario } from "@/lib/format";
import { MESES_CURTOS } from "@/lib/financeiro/dimob-regras";
import type { Informe } from "@/lib/financeiro/informe";
import { UTIL, criarDocumento } from "@/lib/financeiro/pdf-padrao";

const data = (iso: string) => (iso ? formatDataCalendario(new Date(`${iso}T00:00:00Z`)) : "");

export async function gerarInformePdf(informe: Informe, ano: number, modelo: Buffer): Promise<Buffer> {
  const { locador } = informe;
  const hoje = hojeComoDataCalendario();
  const parcial = ano >= hoje.getUTCFullYear();
  const comEncargos = informe.encargos > 0;
  const doc = await criarDocumento(modelo, `Informe de Rendimentos ${ano} - ${locador.nome}`);

  doc.titulo("Informe de Rendimentos de Aluguel", `Ano-calendário ${ano}${parcial ? " (parcial)" : ""}`);

  doc.secao("Proprietário(a)", 40);
  doc.campos([[["Nome", locador.nome], ["CPF/CNPJ", locador.documento || "não informado"]]]);

  const colunas = [
    { titulo: "Mês do recebimento", larg: UTIL - (comEncargos ? 360 : 270) },
    { titulo: "Aluguel", larg: 90, direita: true },
    { titulo: "Taxa / comissão", larg: 90, direita: true },
    ...(comEncargos ? [{ titulo: "IPTU / condomínio", larg: 90, direita: true }] : []),
    { titulo: "Líquido", larg: 90, direita: true }
  ];
  const linha = (rotulo: string, v: { aluguel: number; comissao: number; encargos: number }) => [
    rotulo,
    formatMoeda(v.aluguel),
    formatMoeda(v.comissao),
    ...(comEncargos ? [formatMoeda(v.encargos)] : []),
    formatMoeda(v.aluguel - v.comissao - v.encargos)
  ];

  for (const l of informe.locacoes) {
    doc.secao("Imóvel locado", 110);
    doc.campos([
      [["Endereço", l.imovel?.endereco ?? ""]],
      [["Locatário(a)", l.locatario.nome], ["CPF/CNPJ do locatário", l.locatario.documento || "não informado"]],
      [["Data do contrato", data(l.contrato)], ["Identificação", l.codigo]]
    ]);
    doc.tabela(
      colunas,
      l.meses.map((m) => linha(`${MESES_CURTOS[m.mes - 1]}/${ano}${m.calculado ? " *" : ""}`, m)),
      { total: linha("Total do imóvel", l) }
    );
  }

  doc.secao("Resumo do ano", 100);
  doc.tabela(
    [{ titulo: "Descrição", larg: UTIL - 130 }, { titulo: "Valor", larg: 130, direita: true }],
    [
      ["Aluguéis recebidos", formatMoeda(informe.aluguel)],
      ["Taxa de administração e comissão", formatMoeda(informe.comissao)],
      ...(comEncargos ? [["IPTU e condomínio descontados", formatMoeda(informe.encargos)]] : [])
    ]
  );
  doc.barra("Aluguéis menos descontos", formatMoeda(informe.liquido));

  doc.notas([
    `Valores pelo mês do recebimento, conforme os lançamentos registrados até ${formatDataCalendario(hoje)}.`,
    informe.locacoes.some((l) => l.meses.some((m) => m.calculado)) ? "* Valor calculado com base no contrato ou no repasse, sem lançamento individual." : "",
    "Imposto de renda retido na fonte, quando houver, é informado pela empresa locatária e não consta deste informe.",
    "Confira com o seu contador como lançar cada valor na declaração."
  ]);

  return doc.salvar(`Informe de Rendimentos ${ano} · Emitido em ${formatDataCalendario(hoje)}`);
}
