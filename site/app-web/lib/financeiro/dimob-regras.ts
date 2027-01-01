// Regras da conferência da DIMOB e do informe de rendimentos. Sem acesso a banco.
import type { ItemComposicao } from "@/lib/financeiro/demonstrativo";

export const MESES_CURTOS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const centavos = (v: number) => Math.round((Number.isFinite(v) ? v : 0) * 100);
export const arredondar = (v: number) => centavos(v) / 100;

export type LancamentosDoMes = { recebido: number; taxa: number; repasse: number };
export type ContratoDeLocacao = { aluguel: number; taxa: number; administrada: boolean }; // taxa em fração (0.1 = 10%)
// encargos = IPTU e condomínio descontados do repasse; calculado = algum valor veio do contrato, não de um lançamento
export type ValorDoMes = { aluguel: number; comissao: number; encargos: number; aviso: string; calculado: boolean };

// Aluguel, taxa e encargos de um repasse que já foi detalhado no demonstrativo. Sem linha de aluguel, não serve.
export function daComposicao(itens: readonly ItemComposicao[]): { aluguel: number; comissao: number; encargos: number } | null {
  const liquido = (nomes: string[]) => itens.filter((i) => nomes.includes(i.descricao)).reduce((s, i) => s + centavos(i.somar) - centavos(i.diminuir), 0) / 100;
  const descontado = (nomes: string[]) => itens.filter((i) => nomes.includes(i.descricao)).reduce((s, i) => s + centavos(i.diminuir), 0) / 100;
  const aluguel = liquido(["Aluguel", "Juros / multa"]);
  if (aluguel <= 0) return null;
  return { aluguel, comissao: descontado(["Taxa de administração"]), encargos: descontado(["IPTU / TRSD", "Condomínio"]) };
}

// Valor bruto do aluguel e comissão da imobiliária num mês, conforme o que foi lançado como pago.
export function valorDoMes(l: LancamentosDoMes, c: ContratoDeLocacao): ValorDoMes | null {
  const valor = (aluguel: number, comissao: number, aviso = "", calculado = false): ValorDoMes => ({ aluguel: arredondar(aluguel), comissao: arredondar(comissao), encargos: 0, aviso, calculado });

  if (l.repasse > 0 && l.taxa > 0) {
    const bruto = l.repasse + l.taxa;
    return valor(bruto, l.taxa, c.aluguel && centavos(bruto) !== centavos(c.aluguel) ? "diferente do aluguel do contrato" : "");
  }
  if (!c.administrada && l.repasse > 0) {
    // parte do que entrou foi repassada ao proprietário: a comissão é só o que ficou
    const aluguel = l.recebido || c.aluguel || l.repasse;
    return valor(aluguel, Math.max(0, l.recebido - l.repasse) + l.taxa, "sem administração: confirmar com o contador", !l.recebido);
  }
  if (!c.administrada) {
    // sem administração, o que entra para a imobiliária é o honorário da intermediação
    const comissao = l.recebido + l.taxa;
    const aluguel = c.aluguel || comissao;
    const aviso = centavos(comissao) > centavos(aluguel) ? "comissão maior que o aluguel: ver se há lançamento repetido" : "sem administração: confirmar com o contador";
    return comissao > 0 ? valor(aluguel, comissao, aviso, true) : null;
  }
  if (l.recebido > 0) {
    // o recebido pode vir com condomínio e outros encargos juntos, que não são aluguel
    const aluguel = c.aluguel > 0 && l.recebido > c.aluguel ? c.aluguel : l.recebido;
    if (l.taxa > 0) return valor(aluguel, l.taxa, "", aluguel !== l.recebido);
    return valor(aluguel, aluguel * c.taxa, c.taxa ? "comissão calculada pela taxa do contrato" : "sem taxa de administração no contrato", true);
  }
  if (l.repasse > 0) {
    const bruto = c.taxa > 0 && c.taxa < 1 ? l.repasse / (1 - c.taxa) : l.repasse;
    return valor(bruto, bruto - l.repasse, "estimado a partir do repasse", true);
  }
  if (l.taxa > 0) return valor(c.aluguel, l.taxa, "aluguel tirado do contrato", true);
  return null;
}

// Meses do ano em que o contrato estava em vigor e já deveriam ter lançamento (o 1º vence no mês seguinte à assinatura).
export function mesesSemLancamento(
  ano: number,
  assinatura: string | null, // "2026-04-08"
  vencimento: string | null,
  hoje: string,
  comLancamento: ReadonlySet<number>
): number[] {
  if (!assinatura) return [];
  const doMes = (data: string) => Number(data.slice(0, 4)) * 12 + Number(data.slice(5, 7)) - 1;
  const inicio = Math.max(ano * 12, doMes(assinatura) + 1);
  // o mês corrente ainda pode não ter sido pago
  const fim = Math.min(ano * 12 + 11, doMes(hoje) - 1, vencimento ? doMes(vencimento) : Infinity);
  const faltam: number[] = [];
  for (let m = inicio; m <= fim; m++) if (!comLancamento.has((m % 12) + 1)) faltam.push((m % 12) + 1);
  return faltam;
}

export const digitos = (v: string | null | undefined) => String(v ?? "").replace(/\.0$/, "").replace(/\D/g, "");

// CEP do cadastro; se vazio, o que vier junto no endereço do mapa.
export function cepDoImovel(cep: string | null | undefined, endereco: string | null | undefined): string {
  const limpo = digitos(cep);
  if (limpo.length === 8) return limpo;
  const achado = String(endereco ?? "").match(/\b\d{5}-\d{3}\b/);
  return achado ? achado[0].replace("-", "") : "";
}
