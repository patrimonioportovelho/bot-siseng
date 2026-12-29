// Blocos do texto do contrato (cláusulas e itens) para arrastar no editor: quem é filho de quem, mover e renumerar.
// Arquivo puro (sem banco nem navegador): usado pela tela e pelo servidor.

export type Linha = {
  chave: number;
  // posição do parágrafo na versão aberta; null = parágrafo novo
  i: number | null;
  texto: string;
  original: string | null;
  // parágrafo de tabela (dados bancários): só muda o texto; anda junto com o bloco em que está
  fixo: boolean;
  // para parágrafo novo: de qual parágrafo copiar o estilo (negrito de título etc.)
  modelo?: number | null;
};

// Os modelos numeram cláusula de três jeitos:
//  - "CLÁUSULA 5ª" ou "Cláusula 5.", também depois de um título em maiúsculas ("REMUNERAÇÃO: Cláusula 4.");
//  - por extenso, "CLÁUSULA QUINTA – DO FORO" (distratos);
//  - só o número, "5. DA REMUNERAÇÃO" ou "5. O corretor..." (administração e associação). Este último só vale no texto
//    que não usa "Cláusula", para uma lista numerada dentro de uma cláusula não virar cláusula.
// "Cláusula 1.1" não é cláusula: é item (modelo do contrato de gestão).
const UNIDADES = ["PRIMEIRA", "SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA", "SÉTIMA", "OITAVA", "NONA"];
const DEZENAS = ["DÉCIMA", "VIGÉSIMA", "TRIGÉSIMA"];
const capitalizado = (p: string) => p[0] + p.slice(1).toLowerCase();
const ou = (l: string[]) => `(?:${[...l, ...l.map(capitalizado)].join("|")})`;
const EXTENSO = `(?:${ou(DEZENAS)}(?:[ -]${ou(UNIDADES)})?|${ou(UNIDADES)})(?![A-Za-zÀ-ÿ])`;
const RE_CLAUSULA = new RegExp(`^(\\s*(?:[A-ZÀ-Ý ]{4,80}:\\s*)?[Cc][Ll][ÁáAa][Uu][Ss][Uu][Ll][Aa]\\s+)(\\d{1,3}(?!\\d|\\.\\d)|${EXTENSO})(\\s*[ªº]?)`);
// os grupos vazios mantêm a mesma forma da expressão de cima: começo, número, ordinal
const RE_NUMERADA = /^(\s*)(\d{1,3})(?=\.(?:\s*$|\s+[^\d\s]))()/;

// qual dos jeitos este texto usa
function cabecalhoDe(linhas: { texto: string }[]): RegExp {
  let comPalavra = 0;
  let soNumero = 0;
  for (const l of linhas) {
    if (RE_CLAUSULA.test(l.texto)) comPalavra++;
    else if (RE_NUMERADA.test(l.texto)) soNumero++;
  }
  return comPalavra >= 2 || (comPalavra > 0 && soNumero < 2) ? RE_CLAUSULA : RE_NUMERADA;
}

// "3" ou "DÉCIMA SEGUNDA" -> número
function valorDe(escrito: string): number {
  if (/^\d/.test(escrito)) return Number(escrito);
  return escrito
    .toUpperCase()
    .split(/[ -]/)
    .reduce((soma, p) => soma + (DEZENAS.indexOf(p) + 1) * 10 + (UNIDADES.indexOf(p) + 1), 0);
}

function porExtenso(n: number, maiusculas: boolean): string {
  const p = [DEZENAS[Math.floor(n / 10) - 1], UNIDADES[(n % 10) - 1]].filter(Boolean);
  if (!p.length || n >= 40) return String(n);
  return (maiusculas ? p : p.map(capitalizado)).join(" ");
}

// "5.1.", "9.4 ", "5.2.1)" ou "Cláusula 1.2." no começo do parágrafo (valores como "12.500,00" não entram)
const RE_ITEM = /^(\s*(?:[Cc][Ll][ÁáAa][Uu][Ss][Uu][Ll][Aa]\s+)?)(\d{1,3}(?:\.\d{1,3}){1,2})(?=[.)]?(?:\s|$)|\s*[–—-]\s)/;
// onde as cláusulas acabam: data do contrato, linha de assinatura ou testemunhas
const RE_FECHO = [/^\s*_{5,}/, /^\s*Testemunhas\b/i, /^[^,]{2,60}\/[A-Z]{2},\s*(\d|_)/, /^\s*(E,?\s+)?por\s+estarem\b/i, /^[^,]{2,60}[\/,]\s*Rond[ôo]nia\s*[-–]/i];

export const nivelDoItem = (t: string) => {
  const m = t.match(RE_ITEM);
  return m ? m[2].split(".").length : 0; // 2 = "5.1", 3 = "5.1.1"
};

export type Estrutura = { clausulas: { ini: number; fim: number }[]; fecho: number };

// fim é exclusivo. fecho = índice da primeira linha depois das cláusulas (data e assinaturas).
export function estrutura(linhas: { texto: string }[]): Estrutura {
  const re = cabecalhoDe(linhas);
  const primeira = linhas.findIndex((l) => re.test(l.texto));
  if (primeira < 0) return { clausulas: [], fecho: linhas.length };
  let fecho = linhas.length;
  for (let k = primeira + 1; k < linhas.length; k++) {
    if (RE_FECHO.some((r) => r.test(linhas[k].texto))) {
      fecho = k;
      break;
    }
  }
  const inicios: number[] = [];
  for (let k = primeira; k < fecho; k++) if (re.test(linhas[k].texto)) inicios.push(k);
  return { clausulas: inicios.map((ini, x) => ({ ini, fim: inicios[x + 1] ?? fecho })), fecho };
}

// O que vai junto quando se arrasta uma linha: um item numerado leva os parágrafos dele (incisos, alíneas, contas e os
// subitens); um parágrafo sem número anda sozinho.
export function blocoDaLinha(linhas: { texto: string }[], k: number): { ini: number; fim: number } {
  const nivel = nivelDoItem(linhas[k].texto);
  if (!nivel) return { ini: k, fim: k + 1 };
  const { clausulas, fecho } = estrutura(linhas);
  const cabecalhos = new Set(clausulas.map((c) => c.ini));
  let fim = k + 1;
  while (fim < linhas.length && fim !== fecho && !cabecalhos.has(fim)) {
    const n = nivelDoItem(linhas[fim].texto);
    if (n && n <= nivel) break;
    fim++;
  }
  return { ini: k, fim };
}

// Dá para soltar antes da linha `destino`? (nunca no meio do próprio bloco, no meio de uma tabela nem antes do título)
export function podeSoltar(linhas: Linha[], ini: number, fim: number, destino: number): boolean {
  if (destino < 1 || destino > linhas.length) return false;
  if (destino >= ini && destino <= fim) return false;
  if (linhas[destino - 1]?.fixo && linhas[destino]?.fixo) return false;
  return destino <= estrutura(linhas).fecho;
}

export function mover(linhas: Linha[], ini: number, fim: number, destino: number): Linha[] {
  const bloco = linhas.slice(ini, fim);
  const resto = [...linhas.slice(0, ini), ...linhas.slice(fim)];
  const pos = destino > ini ? destino - bloco.length : destino;
  return [...resto.slice(0, pos), ...bloco, ...resto.slice(pos)];
}

export type Renumeracao = { linhas: Linha[]; clausulas: { de: string; para: string }[]; referencias: number };

// Renumera cláusulas e itens pela ordem em que estão e acerta as menções ("cláusula 5", "item 5.2") no texto.
export function renumerar(linhas: Linha[]): Renumeracao {
  const { clausulas, fecho } = estrutura(linhas);
  if (!clausulas.length) return { linhas, clausulas: [], referencias: 0 };
  const re = cabecalhoDe(linhas);
  // se alguma já está por extenso, todas ficam (a cláusula nova entra como "0ª" e é convertida aqui)
  const extenso = clausulas.map((x) => linhas[x.ini].texto.match(re)![2]).find((n) => !/^\d/.test(n));
  const mapaClausula = new Map<string, string>();
  const mapaItem = new Map<string, string>();
  let c = 0;
  let item = 0;
  let sub = 0;
  const novas = linhas.map((l, k) => {
    if (k < clausulas[0].ini || k >= fecho) return l;
    const cab = l.texto.match(re);
    if (cab) {
      c++;
      item = 0;
      sub = 0;
      const antes = valorDe(cab[2]);
      if (antes !== c && antes !== 0) mapaClausula.set(String(antes), String(c));
      return { ...l, texto: l.texto.replace(re, (_m, a: string, _n: string, o: string) => (extenso ? `${a}${porExtenso(c, extenso === extenso.toUpperCase())}${o.replace(/[ªº]/, "")}` : `${a}${c}${o}`)) };
    }
    const it = l.texto.match(RE_ITEM);
    if (!it) return l;
    const nivel = it[2].split(".").length;
    if (nivel === 2) {
      item++;
      sub = 0;
    } else {
      if (!item) item = 1;
      sub++;
    }
    const novo = nivel === 2 ? `${c}.${item}` : `${c}.${item}.${sub}`;
    if (it[2] !== novo && !it[2].startsWith("0.")) mapaItem.set(it[2], novo);
    return { ...l, texto: l.texto.replace(RE_ITEM, (_m, a: string) => `${a}${novo}`) };
  });

  let referencias = 0;
  // "Cláusulas 2 e 8 do contrato original" fala de outro documento: não mexe
  const fora = String.raw`(?!(?:\s*(?:,|e)\s*\d{1,3}(?:\.\d{1,3})*)*\s+do contrato original)`;
  const reClausulaCitada = new RegExp(String.raw`(cl[áa]usulas?\s+)(\d{1,3})(?![\d.])` + fora, "gi");
  const reItemCitado = new RegExp(String.raw`(\b(?:(?:sub)?ite(?:m|ns)|cl[áa]usulas?)\s+)(\d{1,3}(?:\.\d{1,3}){1,2})` + fora, "gi");
  const comRefs = novas.map((l) => {
    // o número da própria linha ("Cláusula 2.1.") não é menção a outra cláusula
    const cab = l.texto.match(re)?.[0] ?? l.texto.match(RE_ITEM)?.[0] ?? "";
    const resto = l.texto.slice(cab.length);
    const trocado = resto
      .replace(reClausulaCitada, (m, a: string, n: string) => {
        const para = mapaClausula.get(n);
        if (!para) return m;
        referencias++;
        return `${a}${para}`;
      })
      .replace(reItemCitado, (m, a: string, n: string) => {
        const para = mapaItem.get(n);
        if (!para) return m;
        referencias++;
        return `${a}${para}`;
      });
    return trocado === resto ? l : { ...l, texto: cab + trocado };
  });

  return { linhas: comRefs, clausulas: [...mapaClausula].map(([de, para]) => ({ de, para })), referencias };
}

// Quais parágrafos originais saíram do lugar: os que ficam fora da maior sequência que continua em ordem.
export function movidos(ordem: number[]): Set<number> {
  const pontas: number[] = [];
  const anterior: number[] = new Array(ordem.length).fill(-1);
  for (let k = 0; k < ordem.length; k++) {
    let a = 0;
    let b = pontas.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (ordem[pontas[m]] < ordem[k]) a = m + 1;
      else b = m;
    }
    anterior[k] = a > 0 ? pontas[a - 1] : -1;
    pontas[a] = k;
  }
  const ficam = new Set<number>();
  for (let k = pontas.length ? pontas[pontas.length - 1] : -1; k >= 0; k = anterior[k]) ficam.add(k);
  return new Set(ordem.filter((_, k) => !ficam.has(k)));
}

// Texto sem a numeração do começo, para comparar versões sem acusar o que só foi renumerado ou mudou de lugar.
export const semNumero = (t: string) => t.replace(RE_CLAUSULA, "$1#").replace(RE_NUMERADA, "$1#").replace(RE_ITEM, "$1#");

// título da cláusula sem o número; no estagiário a cláusula é o parágrafo inteiro, então corta
const tituloDe = (linha: string, cab: RegExpMatchArray) => {
  const t = linha.slice(cab[0].length).replace(/^[\s.–—-]+/, "").trim();
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
};

// Itens e parágrafos que mudaram de cláusula, ou de ordem dentro dela. Arrastar uma cláusula inteira não conta aqui.
export function itensMudados(antes: string[], depois: string[]): string[] {
  const porTexto = (t: string[]) => {
    const m = new Map<string, { clausula: string; pos: number }>();
    let clausula = "";
    const repetidas = new Set<string>();
    const linhas = t.map((texto) => ({ texto }));
    const { fecho } = estrutura(linhas);
    const re = cabecalhoDe(linhas);
    t.forEach((linha, pos) => {
      const cab = linha.match(re);
      if (cab) clausula = tituloDe(linha, cab);
      else if (clausula && pos < fecho && linha.trim().length > 3) {
        const k = semNumero(linha).trim();
        // linha repetida (ex.: o mesmo valor em duas contas) não serve para dizer quem se moveu
        if (m.has(k)) repetidas.add(k);
        else m.set(k, { clausula, pos });
      }
    });
    for (const k of repetidas) m.delete(k);
    return m;
  };
  const a = porTexto(antes);
  const d = [...porTexto(depois)].filter(([k]) => a.has(k));
  const ficaram = d.filter(([k, v]) => a.get(k)!.clausula === v.clausula);
  // dentro da mesma cláusula: quem saiu da ordem em que estava
  const trocados = new Set<string>();
  for (const titulo of new Set(ficaram.map(([, v]) => v.clausula))) {
    const grupo = ficaram.filter(([, v]) => v.clausula === titulo);
    const fora = movidos(grupo.map(([k]) => a.get(k)!.pos));
    for (const [k] of grupo) if (fora.has(a.get(k)!.pos)) trocados.add(k);
  }
  const out: string[] = [];
  let anterior = "";
  for (const [k, v] of d) {
    const destino = a.get(k)!.clausula !== v.clausula ? `foi para ${v.clausula}` : trocados.has(k) ? `mudou de posição em ${v.clausula}` : "";
    // um item arrastado com os incisos aparece uma vez só
    if (destino && destino !== anterior) out.push(`“${k.replace(/^#[.)]?\s*/, "").slice(0, 60)}…” ${destino}`);
    anterior = destino;
  }
  return out;
}

// Cláusulas que ganharam outro número entre duas versões (reconhecidas pelo título).
export function clausulasMudadas(antes: string[], depois: string[]): string[] {
  const titulos = (t: string[]) => {
    const m = new Map<string, string>();
    const re = cabecalhoDe(t.map((texto) => ({ texto })));
    for (const linha of t) {
      const cab = linha.match(re);
      if (cab) m.set(tituloDe(linha, cab), String(valorDe(cab[2])));
    }
    return m;
  };
  const a = titulos(antes);
  return [...titulos(depois)].filter(([titulo, n]) => titulo && a.has(titulo) && a.get(titulo) !== n).map(([titulo, n]) => `${titulo}: ${a.get(titulo)}ª → ${n}ª`);
}
