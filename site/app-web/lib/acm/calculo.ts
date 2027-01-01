// Conta do estudo de mercado. Arquivo puro: a tela e o PDF usam a mesma.
// Média do preço por m² das amostras; cada valor sugerido é a média ajustada pelo seu percentual, vezes a área do imóvel.
export type Base = "construida" | "total";
export type Faixa = "otimista" | "mercado" | "competitivo";

export const FAIXAS: { id: Faixa; rotulo: string; texto: string; pct: number }[] = [
  { id: "otimista", rotulo: "Valor otimista", texto: "Acima do mercado: tende a demorar mais para vender.", pct: 15 },
  { id: "mercado", rotulo: "Valor de mercado", texto: "Alinhado com o que se pede por imóveis parecidos.", pct: -15 },
  { id: "competitivo", rotulo: "Valor competitivo", texto: "Abaixo ou igual aos similares: tende a vender mais rápido.", pct: -30 }
];

export const ROTULO_BASE: Record<Base, string> = { construida: "Área construída", total: "Área total" };

type ComArea = { area_construida: number | null; area_total: number | null };
// terreno e imóvel rural se comparam pela área do terreno
export const baseInicial = (tipo: string | null | undefined): Base => (/^(terreno|lote|ch[áa]cara|s[íi]tio|fazenda)/i.test(tipo?.trim() ?? "") ? "total" : "construida");
export const areaDe = (x: ComArea, base: Base) => (base === "construida" ? x.area_construida : x.area_total) ?? null;
export const valorPorM2 = (x: ComArea & { valor: number }, base: Base) => {
  const area = areaDe(x, base);
  return area && area > 0 ? x.valor / area : null;
};

export type Sugestao = { id: Faixa; rotulo: string; texto: string; pct: number; m2: number; total: number; digitado: boolean; mostrar: boolean };

export function calcular(e: {
  amostras: (ComArea & { valor: number })[];
  base: Base;
  area: number | null;
  pct: Record<Faixa, number>;
  valor: Record<Faixa, number | null>;
  mostrar: Record<Faixa, boolean>;
}) {
  const m2s = e.amostras.map((a) => valorPorM2(a, e.base)).filter((v): v is number => v !== null);
  const media = m2s.length ? m2s.reduce((s, v) => s + v, 0) / m2s.length : null;
  const ordenados = [...m2s].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  const mediana = ordenados.length ? (ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2) : null;
  const area = e.area && e.area > 0 ? e.area : null;

  const sugestoes: Sugestao[] = [];
  for (const f of FAIXAS) {
    const digitado = e.valor[f.id];
    const calculado = media !== null && area ? Math.round(media * (1 + e.pct[f.id] / 100) * area * 100) / 100 : null;
    const total = digitado ?? calculado;
    if (total === null) continue;
    const m2 = digitado === null && media !== null ? media * (1 + e.pct[f.id] / 100) : area ? total / area : 0;
    sugestoes.push({ id: f.id, rotulo: f.rotulo, texto: f.texto, pct: e.pct[f.id], m2, total, digitado: digitado !== null, mostrar: e.mostrar[f.id] });
  }
  return { media, mediana, usadas: m2s.length, semArea: e.amostras.length - m2s.length, sugestoes };
}

// amostra muito fora das outras: puxa a média e merece ser conferida
export const destoa = (m2: number | null, mediana: number | null, quantas: number) => quantas >= 3 && m2 !== null && mediana !== null && (m2 > mediana * 1.5 || m2 < mediana * 0.5);
