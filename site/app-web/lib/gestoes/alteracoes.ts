// Em que trechos o corretor mexeu em relação ao padrão RE/MAX. Arquivo puro.
import { ehClausula, semNumero } from "@/lib/contratos/blocos";

const RE_CLAUSULA = /^\s*(?:[A-ZÀ-Ý ]{4,80}:\s*)?[Cc][Ll][ÁáAa][Uu][Ss][Uu][Ll][Aa]\s+(\d{1,3}(?:\.\d{1,3})*)/;
const RE_TITULO = /^\s*([A-ZÀ-Ý][A-ZÀ-Ý ,()/]{5,70}?)\s*:?\s*$/;

// de que cláusula (ou seção) é cada linha
function secoes(linhas: string[]): string[] {
  let atual = "Abertura";
  return linhas.map((l) => {
    // "Cláusula 4" ou o título numerado "4. DO MANDATO"
    const c = l.match(RE_CLAUSULA) ?? (ehClausula(l) ? l.match(/^\s*(\d{1,3})/) : null);
    if (c) atual = `Cláusula ${c[1]}`;
    else {
      const t = l.match(RE_TITULO);
      if (t) atual = t[1].trim();
      else if (/^\s*_{5,}/.test(l)) atual = "Assinaturas";
    }
    return atual;
  });
}

// linhas de "de" que não existem em "em" (renumerar ou mudar de lugar não conta)
function sobrando(de: string[], em: string[]): number[] {
  const disponiveis = new Map<string, number>();
  for (const l of em) disponiveis.set(semNumero(l), (disponiveis.get(semNumero(l)) ?? 0) + 1);
  const out: number[] = [];
  de.forEach((l, i) => {
    const k = semNumero(l);
    const n = disponiveis.get(k) ?? 0;
    if (n > 0) disponiveis.set(k, n - 1);
    else if (l.trim()) out.push(i);
  });
  return out;
}

export function trechosAlterados(padrao: string[], atual: string[]): string[] {
  const sa = secoes(atual);
  const sp = secoes(padrao);
  return [...new Set([...sobrando(atual, padrao).map((i) => sa[i]), ...sobrando(padrao, atual).map((i) => sp[i])])];
}
