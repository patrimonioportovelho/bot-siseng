// Regras do reajuste anual do aluguel. Sem acesso a banco. Datas no formato "2026-12-31"; valores em reais.

// O contrato de locação atual (cláusula 7ª) prevê 5% ao ano; contratos antigos podem ter índice.
export const PERCENTUAL_DO_CONTRATO = 0.05;
export const INDICES = { fixo: "Fixo do contrato", ipca: "IPCA", igpm: "IGP-M", outro: "Outro percentual" } as const;
export type IndiceId = keyof typeof INDICES;
export const DIAS_DE_ANTECEDENCIA = 60;

const centavos = (v: number) => Math.round((Number.isFinite(v) ? v : 0) * 100);
const reais = (c: number) => c / 100;
const mesDe = (data: string) => Number(data.slice(0, 4)) * 12 + Number(data.slice(5, 7)) - 1;

// O mesmo dia e mês, n anos depois (29/02 vira 28/02 em ano comum).
export function somarAnos(data: string, anos: number): string {
  const [ano, mes, dia] = data.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(ano + anos, mes, 0)).getUTCDate();
  return `${ano + anos}-${String(mes).padStart(2, "0")}-${String(Math.min(dia, ultimoDia)).padStart(2, "0")}`;
}

// Último aniversário que já passou (se houver) e o próximo.
export function aniversarios(assinatura: string, hoje: string): { ultimo: string | null; proximo: string } {
  let anos = 1;
  while (somarAnos(assinatura, anos) <= hoje) anos++;
  return { ultimo: anos > 1 ? somarAnos(assinatura, anos - 1) : null, proximo: somarAnos(assinatura, anos) };
}

export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

// Qual aniversário está esperando decisão: o que passou sem registro, ou o que chega nos próximos dias.
export function pendente(assinatura: string, hoje: string, registrados: ReadonlySet<string>): { aniversario: string; situacao: "atrasado" | "proximo" } | null {
  const { ultimo, proximo } = aniversarios(assinatura, hoje);
  if (ultimo && !registrados.has(ultimo)) return { aniversario: ultimo, situacao: "atrasado" };
  if (diasEntre(hoje, proximo) <= DIAS_DE_ANTECEDENCIA && !registrados.has(proximo)) return { aniversario: proximo, situacao: "proximo" };
  return null;
}

export type ValoresAtuais = {
  transacao: number; // o que o inquilino paga (pode ter condomínio embutido)
  aluguel: number; // só o aluguel
  administracao: number | null; // taxa da imobiliária
  cliente: number | null; // o que vai para o proprietário
};

// O reajuste é só sobre o aluguel: o condomínio embutido não muda.
export function reajustar(v: ValoresAtuais, percentual: number): ValoresAtuais {
  const fator = 1 + percentual;
  const aluguel = Math.round(centavos(v.aluguel) * fator);
  const diferenca = aluguel - centavos(v.aluguel);
  const administracao = v.administracao === null ? null : Math.round(centavos(v.administracao) * fator);
  const diferencaAdm = administracao === null ? 0 : administracao - centavos(v.administracao!);
  return {
    transacao: reais(centavos(v.transacao) + diferenca),
    aluguel: reais(aluguel),
    administracao: administracao === null ? null : reais(administracao),
    cliente: v.cliente === null ? null : reais(centavos(v.cliente) + diferenca - diferencaAdm)
  };
}

// Novo valor de um lançamento em aberto que estava com um dos valores antigos; null = não mexer.
export function valorNovoDoLancamento(
  lancamento: { tipo: string; categoria: string; valor: number },
  antes: ValoresAtuais,
  depois: ValoresAtuais
): number | null {
  const igual = (v: number | null) => v !== null && v > 0 && centavos(v) === centavos(lancamento.valor);
  let novo: number | null = null;
  if (lancamento.categoria === "Administração de Imóveis Locados") novo = igual(antes.administracao) ? depois.administracao : null;
  else if (lancamento.tipo === "Despesa") novo = /repass.*propriet/i.test(lancamento.categoria) && igual(antes.cliente) ? depois.cliente : null;
  else if (["Locações", "Aluguéis"].includes(lancamento.categoria)) {
    novo = igual(antes.transacao) ? depois.transacao : igual(antes.aluguel) ? depois.aluguel : null;
  }
  return novo !== null && centavos(novo) !== centavos(lancamento.valor) ? novo : null;
}

// O aluguel é pago depois do mês: o valor novo vale nos vencimentos a partir do mês seguinte ao aniversário.
export const venceComValorNovo = (vencimento: string, aniversario: string) => mesDe(vencimento) > mesDe(aniversario);

// Aluguel que valia num lançamento pago em determinado mês, pelo histórico (em ordem de aniversário).
export function aluguelNoMes(historico: readonly { aniversario: string; anterior: number }[], ano: number, mes: number, atual: number): number {
  const depois = historico.find((h) => mesDe(h.aniversario) >= ano * 12 + mes - 1);
  return depois ? depois.anterior : atual;
}
