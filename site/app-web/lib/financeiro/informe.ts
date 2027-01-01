import { carregarDimob, type LocacaoDimob, type Pessoa } from "@/lib/financeiro/dimob";
import { arredondar } from "@/lib/financeiro/dimob-regras";

// Informe anual de rendimentos de aluguel por proprietário. Usa os mesmos valores da conferência da DIMOB, para o
// que o cliente declara bater com o que a imobiliária declara.

export type Informe = {
  locador: Pessoa;
  locacoes: LocacaoDimob[];
  aluguel: number;
  comissao: number;
  encargos: number;
  liquido: number;
  avisos: string[];
  impedimento: string; // preenchido = o PDF não é emitido
};

// pendências da DIMOB que não mudam nada no informe do proprietário
const NAO_AFETA_O_INFORME = /sem CEP|imposto retido/;

export async function carregarInformes(ano: number): Promise<Informe[]> {
  const { locacoes } = await carregarDimob(ano);
  const porLocador = new Map<string, LocacaoDimob[]>();
  for (const l of locacoes) {
    if (!l.meses.length) continue;
    porLocador.set(l.locador.id, [...(porLocador.get(l.locador.id) ?? []), l]);
  }
  return [...porLocador.values()].map((lista) => {
    const soma = (campo: "aluguel" | "comissao" | "encargos") => arredondar(lista.reduce((s, l) => s + l[campo], 0));
    const aluguel = soma("aluguel");
    const comissao = soma("comissao");
    const encargos = soma("encargos");
    const repetido = lista.some((l) => l.meses.some((m) => m.comissao > m.aluguel));
    return {
      locador: lista[0].locador,
      locacoes: lista,
      aluguel,
      comissao,
      encargos,
      liquido: arredondar(aluguel - comissao - encargos),
      avisos: [...new Set(lista.flatMap((l) => l.avisos))].filter((a) => !NAO_AFETA_O_INFORME.test(a)),
      impedimento: repetido ? "Há mês com comissão maior que o aluguel. Corrija os lançamentos antes de emitir." : ""
    };
  });
}
