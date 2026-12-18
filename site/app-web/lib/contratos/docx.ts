import PizZip from "pizzip";
import { movidos } from "@/lib/contratos/blocos";

// Trabalho no .docx do contrato já preenchido: faixa de MINUTA e linha de verificação (os "retoques", sempre refeitos a
// cada versão), leitura do texto em parágrafos e reescrita dos parágrafos editados dentro do sistema, preservando a
// formatação do que não foi mexido. Mexe só no XML do documento e falha em voz alta (nunca descarta uma edição em silêncio).

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const desesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const RE_PARAGRAFO = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
const RE_RUN = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
const RE_ITEM = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\/>/g;
const MARCA = "sis_retoque";

function ehRetoqueAntigo(xml: string): boolean {
  const t = atomosDe(xml).map((a) => a.c).join("");
  return /^MINUTA — VERSÃO \d+ — NÃO VÁLIDA PARA ASSINATURA$/.test(t) || /^SisEng · Contrato .+ código de verificação [0-9A-F-]+$/.test(t);
}

export type Paragrafo = { ini: number; fim: number; xml: string; texto: string; fixo: boolean; retoque: boolean };

function abrirCorpo(docx: Buffer) {
  const zip = new PizZip(docx);
  const arquivo = zip.file("word/document.xml");
  if (!arquivo) throw new Error("O modelo do contrato está sem o corpo do documento.");
  return { zip, xml: arquivo.asText() };
}

// Caracteres do parágrafo, cada um com o formato (rPr) da run de onde veio. Quebra de linha vira \n e tabulação \t.
type Atomo = { c: string; rpr: string };
function atomosDe(paragrafoXml: string): Atomo[] {
  const out: Atomo[] = [];
  for (const run of paragrafoXml.matchAll(RE_RUN)) {
    const rpr = run[1].match(/<w:rPr>[\s\S]*?<\/w:rPr>|<w:rPr\/>/)?.[0] ?? "";
    for (const it of run[1].matchAll(RE_ITEM)) {
      if (it[1] !== undefined) for (const c of desesc(it[1])) out.push({ c, rpr });
      else out.push({ c: it[0].startsWith("<w:br") ? "\n" : "\t", rpr });
    }
  }
  return out;
}

export function paragrafosDoXml(xml: string): Paragrafo[] {
  const tabelas: [number, number][] = [];
  for (let i = xml.indexOf("<w:tbl>"); i >= 0; ) {
    const j = xml.indexOf("</w:tbl>", i);
    if (j < 0) break;
    tabelas.push([i, j]);
    i = xml.indexOf("<w:tbl>", j);
  }
  const out: Paragrafo[] = [];
  for (const m of xml.matchAll(RE_PARAGRAFO)) {
    const ini = m.index ?? 0;
    out.push({
      ini,
      fim: ini + m[0].length,
      xml: m[0],
      texto: atomosDe(m[0]).map((a) => a.c).join(""),
      fixo: tabelas.some(([a, b]) => ini > a && ini < b),
      // versões feitas antes da marcação: reconhece a faixa e a linha de verificação pelo texto
      retoque: m[0].includes(`w:name="${MARCA}"`) || ehRetoqueAntigo(m[0])
    });
  }
  return out;
}

// Parágrafos editáveis (sem a faixa de minuta e a linha de verificação), na ordem do documento.
export function paragrafosEditaveis(docx: Buffer): { texto: string; fixo: boolean }[] {
  const { xml } = abrirCorpo(docx);
  return paragrafosDoXml(xml).filter((p) => !p.retoque).map((p) => ({ texto: p.texto, fixo: p.fixo }));
}

const livre = (texto: string, opcoes: { negrito?: boolean; cor?: string; tamanho: number }, id: number) =>
  `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="120"/></w:pPr><w:bookmarkStart w:id="${id}" w:name="${MARCA}"/><w:bookmarkEnd w:id="${id}"/><w:r><w:rPr>${opcoes.negrito ? "<w:b/>" : ""}${opcoes.cor ? `<w:color w:val="${opcoes.cor}"/>` : ""}<w:sz w:val="${opcoes.tamanho}"/></w:rPr><w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`;

function tirarRetoquesDoXml(xml: string): string {
  return paragrafosDoXml(xml)
    .filter((p) => p.retoque)
    .reverse()
    .reduce((acc, p) => acc.slice(0, p.ini) + acc.slice(p.fim), xml);
}

// Cabeçalho da primeira página (capa), quando o modelo tem um: a faixa de minuta vai nele, não no corpo, para não empurrar a
// imagem de capa para a página seguinte.
function arquivoDoCabecalhoDaCapa(zip: PizZip, xml: string): string | null {
  if (!/<w:titlePg\b/.test(xml)) return null;
  const id = xml.match(/<w:headerReference\b[^>]*w:type="first"[^>]*r:id="(\w+)"/)?.[1] ?? xml.match(/<w:headerReference\b[^>]*r:id="(\w+)"[^>]*w:type="first"/)?.[1];
  const rels = zip.file("word/_rels/document.xml.rels")?.asText() ?? "";
  const alvo = id ? (rels.match(new RegExp(`<Relationship\\b[^>]*Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${id}"`))?.[1]) : undefined;
  const caminho = alvo ? `word/${alvo.replace(/^\//, "").replace(/^word\//, "")}` : null;
  return caminho && zip.file(caminho) ? caminho : null;
}

export function removerRetoques(docx: Buffer): Buffer {
  const { zip, xml } = abrirCorpo(docx);
  zip.file("word/document.xml", tirarRetoquesDoXml(xml));
  const capa = arquivoDoCabecalhoDaCapa(zip, xml);
  if (capa) zip.file(capa, tirarRetoquesDoXml(zip.file(capa)!.asText()));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

// Põe (ou refaz) a faixa de minuta no topo do corpo e a linha de verificação no rodapé de cada página (nunca no corpo,
// para não aparecer colada nas assinaturas).
export function retocarContrato(docx: Buffer, opcoes: { faixa?: string; verificacao: string }): Buffer {
  const { zip, xml: original } = abrirCorpo(docx);
  let xml = tirarRetoquesDoXml(original);

  const capa = arquivoDoCabecalhoDaCapa(zip, xml);
  const faixa = opcoes.faixa ? livre(opcoes.faixa, { negrito: true, cor: "C00000", tamanho: 24 }, 9001) : "";
  if (capa) {
    let hdr = tirarRetoquesDoXml(zip.file(capa)!.asText());
    if (faixa) {
      const fim = hdr.lastIndexOf("</w:hdr>");
      if (fim < 0) throw new Error("O cabeçalho da capa do modelo está fora do padrão.");
      hdr = hdr.slice(0, fim) + faixa + hdr.slice(fim);
    }
    zip.file(capa, hdr);
  } else if (faixa) {
    const corpo = xml.match(/<w:body>/);
    if (!corpo || corpo.index === undefined) throw new Error("O modelo do contrato está sem o corpo do documento.");
    const pos = corpo.index + corpo[0].length;
    xml = xml.slice(0, pos) + faixa + xml.slice(pos);
  }
  zip.file("word/document.xml", xml);

  const rodape = zip.file("word/footer1.xml");
  if (!rodape) throw new Error("O modelo do contrato está sem rodapé para a linha de verificação.");
  let ftr = tirarRetoquesDoXml(rodape.asText());
  const fim = ftr.lastIndexOf("</w:ftr>");
  if (fim < 0) throw new Error("O rodapé do modelo está fora do padrão.");
  const linha = `<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:bookmarkStart w:id="9003" w:name="${MARCA}"/><w:bookmarkEnd w:id="9003"/><w:r><w:rPr><w:color w:val="808080"/><w:sz w:val="14"/></w:rPr><w:t xml:space="preserve">${esc(opcoes.verificacao)}</w:t></w:r></w:p>`;
  ftr = ftr.slice(0, fim) + linha + ftr.slice(fim);
  zip.file("word/footer1.xml", ftr);

  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

// ---------------------------------------------------------------------------------------------------------
// Edição do texto
// ---------------------------------------------------------------------------------------------------------
export type ItemEditado = { i: number | null; texto: string; modelo?: number | null };
export type ResumoEdicao = { alterados: number; incluidos: number; removidos: number; movidos: number };

function runsDe(atomos: Atomo[]): string {
  const grupos: { rpr: string; texto: string }[] = [];
  for (const a of atomos) {
    const g = grupos[grupos.length - 1];
    if (g && g.rpr === a.rpr) g.texto += a.c;
    else grupos.push({ rpr: a.rpr, texto: a.c });
  }
  return grupos
    .map((g) => {
      const partes = g.texto.split(/(\n|\t)/).filter((x) => x !== "");
      const corpo = partes.map((p) => (p === "\n" ? "<w:br/>" : p === "\t" ? "<w:tab/>" : `<w:t xml:space="preserve">${esc(p)}</w:t>`)).join("");
      return `<w:r>${g.rpr}${corpo}</w:r>`;
    })
    .join("");
}

// Reescreve um parágrafo com o texto novo: o começo e o fim que não mudaram ficam com a formatação de antes; o trecho
// novo herda a formatação do caractere onde a edição começou.
function reescrever(paragrafoXml: string, novo: string): string {
  const atomos = atomosDe(paragrafoXml);
  const antigo = atomos.map((a) => a.c);
  const nv = [...novo];
  let a = 0;
  while (a < antigo.length && a < nv.length && antigo[a] === nv[a]) a++;
  let b = 0;
  while (b < antigo.length - a && b < nv.length - a && antigo[antigo.length - 1 - b] === nv[nv.length - 1 - b]) b++;
  const rprMeio = atomos[a]?.rpr ?? atomos[a - 1]?.rpr ?? atomos[0]?.rpr ?? "";
  const resultado: Atomo[] = [
    ...atomos.slice(0, a),
    ...nv.slice(a, nv.length - b).map((c) => ({ c, rpr: atomos[a]?.rpr ?? atomos[a - 1]?.rpr ?? rprMeio })),
    ...atomos.slice(atomos.length - b)
  ];
  const pPr = paragrafoXml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  const abertura = paragrafoXml.match(/^<w:p(?:\s[^>]*)?>/)?.[0] ?? "<w:p>";
  return `${abertura}${pPr}${runsDe(resultado)}</w:p>`;
}

// Parágrafo novo, com o estilo de um vizinho.
function novoComEstiloDe(modelo: string, texto: string): string {
  const pPr = modelo.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  const atomos = atomosDe(modelo);
  const rpr = atomos[atomos.length - 1]?.rpr ?? "";
  return `<w:p>${pPr}${runsDe([...texto].map((c) => ({ c, rpr })))}</w:p>`;
}

export const MAX_PARAGRAFOS = 1500;
export const MAX_TEXTO_PARAGRAFO = 20000;

// Pedaços do corpo do documento que podem trocar de lugar: cada parágrafo solto, ou uma tabela inteira.
type Elemento = { ini: number; fim: number; tabela: boolean; paragrafos: number[] };
function elementosDe(xml: string, pars: Paragrafo[]): Elemento[] {
  const out: Elemento[] = [];
  pars.forEach((p, i) => {
    if (!p.fixo) {
      out.push({ ini: p.ini, fim: p.fim, tabela: false, paragrafos: [i] });
      return;
    }
    const ini = xml.lastIndexOf("<w:tbl>", p.ini);
    const fim = xml.indexOf("</w:tbl>", p.ini) + "</w:tbl>".length;
    const ultimo = out[out.length - 1];
    if (ultimo?.tabela && ultimo.ini === ini) ultimo.paragrafos.push(i);
    else out.push({ ini, fim, tabela: true, paragrafos: [i] });
  });
  return out;
}

// Aplica as edições: itens na ordem final do documento. i = posição do parágrafo no texto lido (paragrafosEditaveis);
// i nulo = parágrafo novo. Parágrafos fora da lista foram removidos; a ordem pode mudar (cláusulas e itens arrastados).
// Parágrafos de tabela só mudam de texto e andam juntos, com a tabela.
export function aplicarEdicao(docx: Buffer, itens: ItemEditado[]): { docx: Buffer; texto: string[]; resumo: ResumoEdicao } {
  const { zip, xml: bruto } = abrirCorpo(docx);
  const xml = tirarRetoquesDoXml(bruto);
  const originais = paragrafosDoXml(xml);
  if (itens.length === 0 || itens.length > MAX_PARAGRAFOS) throw new Error("Texto do contrato inválido.");

  const usados = new Set<number>();
  const ordem: number[] = [];
  for (const it of itens) {
    if (typeof it.texto !== "string" || it.texto.length > MAX_TEXTO_PARAGRAFO) throw new Error("Um dos parágrafos está grande demais.");
    if (it.i === null) continue;
    if (!Number.isInteger(it.i) || it.i < 0 || it.i >= originais.length || usados.has(it.i)) throw new Error("O texto não confere com a versão aberta. Reabra o editor.");
    usados.add(it.i);
    ordem.push(it.i);
  }
  if (!usados.size) throw new Error("O contrato precisa manter ao menos um parágrafo original.");
  originais.forEach((p, i) => {
    if (p.fixo && !usados.has(i)) throw new Error("Parágrafos de tabela (dados bancários) não podem ser removidos.");
  });

  const resumo: ResumoEdicao = { alterados: 0, incluidos: 0, removidos: originais.length - usados.size, movidos: movidos(ordem).size };
  const elementos = elementosDe(xml, originais);
  const elementoDe = new Map(elementos.flatMap((e) => e.paragrafos.map((i) => [i, e] as const)));
  const inicioCorpo = xml.indexOf("<w:body>") + "<w:body>".length;
  // o que fica solto antes de cada elemento (marcadores) acompanha o elemento
  const antesDe = new Map(elementos.map((e, k) => [e, xml.slice(k ? elementos[k - 1].fim : inicioCorpo, e.ini)]));

  const novoTexto = new Map<number, string>();
  for (const it of itens) {
    if (it.i !== null && it.texto !== originais[it.i].texto) {
      resumo.alterados++;
      novoTexto.set(it.i, it.texto);
    }
  }
  const paragrafoFinal = (i: number) => (novoTexto.has(i) ? reescrever(originais[i].xml, novoTexto.get(i)!) : originais[i].xml);
  const tabelaFinal = (e: Elemento) =>
    [...e.paragrafos].reverse().reduce((acc, i) => acc.slice(0, originais[i].ini - e.ini) + paragrafoFinal(i) + acc.slice(originais[i].fim - e.ini), xml.slice(e.ini, e.fim));

  const saida: string[] = [];
  for (let k = 0; k < itens.length; k++) {
    const it = itens[k];
    if (it.i === null) {
      resumo.incluidos++;
      // copia o estilo indicado pela tela; sem indicação, o do vizinho que veio antes (ou depois)
      const vizinho = [...itens.slice(0, k).reverse(), ...itens.slice(k + 1)].find((x) => x.i !== null);
      const base = Number.isInteger(it.modelo) && originais[it.modelo!] ? originais[it.modelo!] : originais[vizinho!.i!];
      saida.push(novoComEstiloDe(base.xml, it.texto));
      continue;
    }
    const e = elementoDe.get(it.i)!;
    if (!e.tabela) {
      saida.push(antesDe.get(e)! + paragrafoFinal(it.i));
      continue;
    }
    // a tabela entra de uma vez: os parágrafos dela têm de vir juntos e na ordem
    const trecho = itens.slice(k, k + e.paragrafos.length);
    if (trecho.length !== e.paragrafos.length || trecho.some((x, j) => x.i !== e.paragrafos[j])) throw new Error("Não dá para separar ou colocar texto no meio da tabela de dados bancários.");
    saida.push(antesDe.get(e)! + tabelaFinal(e));
    k += e.paragrafos.length - 1;
  }

  zip.file("word/document.xml", xml.slice(0, inicioCorpo) + saida.join("") + xml.slice(elementos[elementos.length - 1].fim));
  const novoBuffer = zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
  return { docx: novoBuffer, texto: paragrafosEditaveis(novoBuffer).map((p) => p.texto), resumo };
}
