import { formatCnpj, formatCpf, formatDataCalendario, formatMoeda, formatPercentual, hojeComoDataCalendario } from "@/lib/format";
import { criarDocumento, UTIL } from "@/lib/financeiro/pdf-padrao";
import { resumo, type TransacaoDeLocacao } from "@/lib/locacao/reajustes";

// Comunicado ao inquilino do novo valor do aluguel, no padrão da imobiliária.
export async function gerarCartaReajuste(t: TransacaoDeLocacao, reajusteId: string, modelo: Buffer): Promise<Buffer | null> {
  const r = t.reajustes_aluguel.find((x) => x.id === reajusteId);
  if (!r || Number(r.aluguel_novo) === Number(r.aluguel_anterior)) return null;

  const loc = resumo(t);
  const locatario = t.clientes_transacoes_cliente_contraparte_idToclientes;
  const documento = locatario.cpf ? formatCpf(locatario.cpf) : formatCnpj(locatario.cnpj);
  const aniversario = formatDataCalendario(r.aniversario);
  const anterior = formatMoeda(r.aluguel_anterior);
  const novo = formatMoeda(r.aluguel_novo);
  // aplicado bem depois do aniversário: a carta não cobra para trás, isso é decisão da equipe
  const comAtraso = (r.created_at ?? new Date()).getTime() - r.aniversario.getTime() > 30 * 86_400_000;
  const doc = await criarDocumento(modelo, `Comunicado de Reajuste - ${loc.locatario}`);

  doc.titulo("Comunicado de Reajuste de Aluguel", formatDataCalendario(hojeComoDataCalendario()));
  doc.secao("Locação", 100);
  doc.campos([
    [["Locatário(a)", loc.locatario], ["CPF/CNPJ", documento]],
    [["Imóvel", loc.imovel]],
    [["Locador(a)", loc.locador], ["Data do contrato", t.data_assinatura ? formatDataCalendario(t.data_assinatura) : ""]]
  ]);

  doc.paragrafo(`Prezado(a) ${loc.locatario},`);
  doc.paragrafo(
    `Comunicamos que, conforme o contrato de locação do imóvel acima, o aluguel é reajustado anualmente na data de aniversário do contrato. Com o aniversário em ${aniversario}, o valor do aluguel passa de ${anterior} para ${novo}, aplicado o percentual de ${formatPercentual(r.percentual)}% (${r.indice}).`
  );

  doc.secao("Novo valor", 40);
  doc.tabela(
    [
      { titulo: "Aluguel atual", larg: UTIL - 330, direita: true },
      { titulo: "Índice", larg: 130 },
      { titulo: "Percentual", larg: 80, direita: true },
      { titulo: "Novo aluguel", larg: 120, direita: true }
    ],
    [[anterior, r.indice, `${formatPercentual(r.percentual)}%`, novo]]
  );

  doc.paragrafo(
    `O novo valor vale ${comAtraso ? "a partir do próximo vencimento" : "para os aluguéis do período que começa no aniversário do contrato"}. Os demais encargos seguem como estão. Em caso de dúvida, fale com a nossa equipe.`
  );
  doc.assinatura("JV - Imobiliária", "Administradora");

  return doc.salvar(`Locação ${loc.codigo} · Comunicado de reajuste`);
}
