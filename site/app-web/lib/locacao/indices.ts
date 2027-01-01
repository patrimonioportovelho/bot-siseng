// Acumulado de 12 meses do IPCA ou IGP-M (Banco Central), encerrado no mês anterior ao aniversário do contrato.

const SERIES = { ipca: 433, igpm: 189 } as const;

export async function acumulado12m(indice: keyof typeof SERIES, aniversario: string): Promise<{ percentual: number; periodo: string } | null> {
  const [ano, mes] = aniversario.split("-").map(Number);
  const inicio = new Date(Date.UTC(ano, mes - 13, 1));
  const fim = new Date(Date.UTC(ano, mes - 1, 0));
  const br = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  try {
    const resposta = await fetch(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${SERIES[indice]}/dados?formato=json&dataInicial=${br(inicio)}&dataFinal=${br(fim)}`,
      { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } }
    );
    if (!resposta.ok) return null;
    const pontos = (await resposta.json()) as { data: string; valor: string }[];
    // com menos de 12 meses o índice do último ainda não saiu
    if (!Array.isArray(pontos) || pontos.length !== 12) return null;
    const fator = pontos.reduce((f, p) => f * (1 + Number(p.valor) / 100), 1);
    if (!Number.isFinite(fator)) return null;
    const mesAno = (d: string) => d.slice(3);
    return { percentual: Math.round((fator - 1) * 1_000_000) / 1_000_000, periodo: `${mesAno(pontos[0].data)} a ${mesAno(pontos[11].data)}` };
  } catch {
    return null;
  }
}
