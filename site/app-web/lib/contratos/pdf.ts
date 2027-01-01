import PizZip from "pizzip";
import { PDFDocument, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

// PDF do contrato feito direto do .docx (sem programa externo): lê parágrafo por parágrafo — alinhamento, recuos,
// espaçamento, negrito/itálico/tamanho — e desenha em A4 seguindo o modelo do Word: imagens (capa, selo), colunas, tabelas com
// borda e largura reais, quebra de página, cabeçalho da primeira página e rodapé. Quando houver conversor configurado
// (DOCUMENT_CONVERTER_URL), o sistema usa o PDF dele no lugar.
// O cabeçalho (faixa azul com o logo e o texto RE/MAX) é redesenhado a partir das imagens do próprio modelo.

const desesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

type Estilo = { b: boolean; i: boolean; tam: number; cor: [number, number, number] };
type Trecho = { texto: string; estilo: Estilo };
type Imagem = { rid: string; larg: number; alt: number; ancora: boolean; offH: number; offV: number; relH: string; relV: string };
type Coluna = { larg: number; espaco: number };
type ParagrafoPdf = {
  trechos: Trecho[];
  alinhamento: "left" | "right" | "center" | "justify";
  esq: number;
  dir: number;
  primeira: number;
  antes: number;
  depois: number;
  entrelinha: number;
  fundo: [number, number, number] | null;
  tamMarca: number; // tamanho do parágrafo vazio
  quebraAntes: boolean; // começa em página nova
  soQuebra: boolean; // só tem a quebra de página
  imagens: Imagem[];
  fimSecao: Coluna[] | null; // este parágrafo fecha uma seção (lista vazia = uma coluna)
};

const PADRAO_TAM = 11;
// cor de fundo (parágrafo ou célula): os títulos dos modelos são brancos sobre faixa colorida
const corDoFundo = (xml: string): [number, number, number] | null => {
  const f = xml.match(/<w:shd [^>]*w:fill="([0-9A-Fa-f]{6})"/)?.[1];
  return f ? ([0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255) as [number, number, number]) : null;
};
const lig = (v: string | undefined) => v !== undefined && v !== "0" && v !== "false";

function estiloDoRun(rpr: string): Estilo {
  const tam = rpr.match(/<w:sz w:val="(\d+)"/)?.[1];
  const cor = rpr.match(/<w:color w:val="([0-9A-Fa-f]{6})"/)?.[1];
  return {
    b: /<w:b(?:\s|\/)/.test(rpr) && lig(rpr.match(/<w:b\s+w:val="(\w+)"/)?.[1] ?? "1"),
    i: /<w:i(?:\s|\/)/.test(rpr) && lig(rpr.match(/<w:i\s+w:val="(\w+)"/)?.[1] ?? "1"),
    tam: tam ? Number(tam) / 2 : PADRAO_TAM,
    cor: cor ? [parseInt(cor.slice(0, 2), 16) / 255, parseInt(cor.slice(2, 4), 16) / 255, parseInt(cor.slice(4, 6), 16) / 255] : [0, 0, 0]
  };
}

const EMU = 12700;
const UTIL_PT = 451.28; // largura útil entre as margens (A4, 72pt de cada lado)

function colunasDoSect(sect: string): Coluna[] {
  const tag = sect.match(/<w:cols\b[^>]*?(?:\/>|>[\s\S]*?<\/w:cols>)/)?.[0] ?? "";
  const num = Number(tag.match(/<w:cols\b[^>]*w:num="(\d+)"/)?.[1] ?? 1);
  if (num < 2) return [];
  const itens = [...tag.matchAll(/<w:col\b[^>]*\/>/g)].map((m) => ({ larg: Number(m[0].match(/w:w="(\d+)"/)?.[1] ?? 0) / 20, espaco: Number(m[0].match(/w:space="(\d+)"/)?.[1] ?? 0) / 20 }));
  if (itens.length === num) return itens;
  const espaco = Number(tag.match(/<w:cols\b[^>]*w:space="(\d+)"/)?.[1] ?? 720) / 20;
  return Array.from({ length: num }, (_, i) => ({ larg: (UTIL_PT - espaco * (num - 1)) / num, espaco: i < num - 1 ? espaco : 0 }));
}

function lerImagens(p: string): Imagem[] {
  const out: Imagem[] = [];
  for (const d of p.matchAll(/<w:drawing>([\s\S]*?)<\/w:drawing>/g)) {
    const x = d[1];
    const ext = x.match(/<wp:extent cx="(\d+)" cy="(\d+)"/);
    const rid = x.match(/<a:blip\b[^>]*r:embed="(\w+)"/)?.[1];
    if (!ext || !rid) continue;
    const h = x.match(/<wp:positionH relativeFrom="(\w+)">[\s\S]*?<wp:posOffset>(-?\d+)<\/wp:posOffset>/);
    const v = x.match(/<wp:positionV relativeFrom="(\w+)">[\s\S]*?<wp:posOffset>(-?\d+)<\/wp:posOffset>/);
    out.push({
      rid,
      larg: Number(ext[1]) / EMU,
      alt: Number(ext[2]) / EMU,
      ancora: /<wp:anchor\b/.test(x),
      offH: Number(h?.[2] ?? 0) / EMU,
      offV: Number(v?.[2] ?? 0) / EMU,
      relH: h?.[1] ?? "column",
      relV: v?.[1] ?? "paragraph"
    });
  }
  return out;
}

function lerParagrafos(corpo: string): ParagrafoPdf[] {
  const out: ParagrafoPdf[] = [];
  for (const m of corpo.matchAll(/<w:p(?:\s[^>]*?)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
    const jc = pPr.match(/<w:jc w:val="(\w+)"/)?.[1];
    const esq = Number(pPr.match(/<w:ind[^>]*w:(?:left|start)="(-?\d+)"/)?.[1] ?? 0) / 20;
    const primeira = Number(pPr.match(/<w:ind[^>]*w:firstLine="(-?\d+)"/)?.[1] ?? 0) / 20 - Number(pPr.match(/<w:ind[^>]*w:hanging="(\d+)"/)?.[1] ?? 0) / 20;
    const linha = Number(pPr.match(/<w:spacing[^>]*w:line="(\d+)"/)?.[1] ?? 276) / 240;
    const trechos: Trecho[] = [];
    let quebraDePagina = false;
    for (const run of p.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      const rpr = run[1].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
      const estilo = estiloDoRun(rpr);
      for (const it of run[1].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\/>/g)) {
        if (it[1] === undefined && /w:type="page"/.test(it[0])) {
          quebraDePagina = true;
          continue;
        }
        const texto = it[1] !== undefined ? desesc(it[1]) : it[0].startsWith("<w:br") ? "\n" : "\t";
        if (texto) trechos.push({ texto, estilo });
      }
    }
    const marca = pPr.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
    const tamMarca = marca.match(/<w:sz w:val="(\d+)"/)?.[1];
    const sect = pPr.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/)?.[0];
    const imagens = lerImagens(p);
    const temTexto = trechos.some((t) => t.texto.trim() !== "");
    out.push({
      dir: Number(pPr.match(/<w:ind[^>]*w:(?:right|end)="(-?\d+)"/)?.[1] ?? 0) / 20,
      tamMarca: tamMarca ? Number(tamMarca) / 2 : PADRAO_TAM,
      quebraAntes: /<w:pageBreakBefore\s*\/>|<w:pageBreakBefore w:val="(?:1|true|on)"/.test(pPr) || (quebraDePagina && temTexto),
      soQuebra: quebraDePagina && !temTexto && imagens.length === 0,
      imagens,
      fimSecao: sect ? colunasDoSect(sect) : null,
      trechos,
      alinhamento: jc === "both" ? "justify" : jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : "left",
      esq,
      primeira,
      antes: Number(pPr.match(/<w:spacing[^>]*w:before="(\d+)"/)?.[1] ?? 0) / 20,
      depois: Number(pPr.match(/<w:spacing[^>]*w:after="(\d+)"/)?.[1] ?? 0) / 20,
      entrelinha: linha,
      fundo: corDoFundo(pPr.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, ""))
    });
  }
  return out;
}

type Celula = { largura: number; fundo: [number, number, number] | null; paragrafos: ParagrafoPdf[]; mar: { esq: number; dir: number; topo: number; base: number } };
type Borda = { w: number; cor: [number, number, number] };
type BlocoPdf =
  | { tipo: "paragrafo"; par: ParagrafoPdf; cols: Coluna[] }
  | { tipo: "tabela"; linhas: Celula[][]; indent: number; borda: Borda | null; cols: Coluna[] };

const corHex = (h: string): [number, number, number] => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];

function bordaDaTabela(tblPr: string): Borda | null {
  const lado = tblPr.match(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/)?.[0].match(/<w:(?:top|insideH|left)\b[^>]*\/>/)?.[0];
  if (!lado || /w:val="(?:nil|none)"/.test(lado)) return null;
  const cor = lado.match(/w:color="([0-9A-Fa-f]{6})"/)?.[1];
  return { w: Math.max(0.25, Number(lado.match(/w:sz="(\d+)"/)?.[1] ?? 4) / 8), cor: cor ? corHex(cor) : [0, 0, 0] };
}

// Corpo do documento na ordem: parágrafos soltos e tabelas (os modelos não têm tabela dentro de tabela). Cada bloco leva as
// colunas da seção em que está (o parágrafo que fecha a seção diz como ela é).
function lerBlocos(zip: PizZip): BlocoPdf[] {
  const xml = zip.file("word/document.xml")?.asText() ?? "";
  const corpo = xml.slice(xml.indexOf("<w:body>"));
  const out: BlocoPdf[] = [];
  const pendentes: BlocoPdf[] = [];
  const guardar = (b: BlocoPdf) => {
    out.push(b);
    pendentes.push(b);
    if (b.tipo === "paragrafo" && b.par.fimSecao) {
      const cols = b.par.fimSecao;
      for (const x of pendentes.splice(0)) x.cols = cols;
    }
  };
  let resto = 0;
  const soltos = (trecho: string) => lerParagrafos(trecho).forEach((par) => guardar({ tipo: "paragrafo", par, cols: [] }));
  for (const tbl of corpo.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) {
    soltos(corpo.slice(resto, tbl.index));
    resto = tbl.index + tbl[0].length;
    const tblPr = tbl[0].match(/<w:tblPr>[\s\S]*?<\/w:tblPr>/)?.[0] ?? "";
    const margemPadrao = tblPr.match(/<w:tblCellMar>[\s\S]*?<\/w:tblCellMar>/)?.[0] ?? "";
    const margem = (xml: string, lado: string, padrao: number) => Number(xml.match(new RegExp(`<w:${lado} w:w="(\\d+)"`))?.[1] ?? padrao) / 20;
    const grade = [...tbl[0].matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]) / 20);
    const linhas = [...tbl[0].matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((tr) => {
      let coluna = 0;
      return [...tr[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((tc) => {
        const span = Number(tc[0].match(/<w:gridSpan w:val="(\d+)"/)?.[1] ?? 1);
        const largura = grade.slice(coluna, coluna + span).reduce((s, v) => s + v, 0);
        coluna += span;
        const tcPr = tc[0].match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/)?.[0] ?? "";
        const tcMar = tcPr.match(/<w:tcMar>[\s\S]*?<\/w:tcMar>/)?.[0] ?? "";
        const mar = {
          esq: margem(tcMar || margemPadrao, "(?:left|start)", 108),
          dir: margem(tcMar || margemPadrao, "(?:right|end)", 108),
          topo: margem(tcMar || margemPadrao, "top", 0),
          base: margem(tcMar || margemPadrao, "bottom", 0)
        };
        return { largura, fundo: corDoFundo(tcPr), paragrafos: lerParagrafos(tc[0]), mar };
      });
    });
    guardar({ tipo: "tabela", linhas, indent: Number(tblPr.match(/<w:tblInd w:w="(-?\d+)"/)?.[1] ?? 0) / 20, borda: bordaDaTabela(tblPr), cols: [] });
  }
  soltos(corpo.slice(resto));
  const finais = colunasDoSect(corpo.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>\s*<\/w:body>/)?.[0] ?? "");
  for (const x of pendentes) x.cols = finais;
  return out;
}

// Imagens do corpo (capa, selo) pelo id da relação.
function arquivosDeImagem(zip: PizZip): Map<string, { dados: Uint8Array; png: boolean }> {
  const out = new Map<string, { dados: Uint8Array; png: boolean }>();
  const rels = zip.file("word/_rels/document.xml.rels")?.asText() ?? "";
  for (const m of rels.matchAll(/<Relationship\b[^>]*\/>/g)) {
    if (!/relationships\/image"/.test(m[0])) continue;
    const id = m[0].match(/\bId="([^"]+)"/)?.[1];
    const alvo = m[0].match(/\bTarget="([^"]+)"/)?.[1];
    const arq = alvo ? zip.file(`word/${alvo}`) : null;
    if (id && alvo && arq) out.set(id, { dados: arq.asUint8Array(), png: /\.png$/i.test(alvo) });
  }
  return out;
}

// Cabeçalho da primeira página quando ela é diferente (capa): só o texto, sem a faixa azul.
function cabecalhoDaPrimeira(zip: PizZip): { xml: string } | null {
  const doc = zip.file("word/document.xml")?.asText() ?? "";
  if (!/<w:titlePg\b/.test(doc)) return null;
  const id = doc.match(/<w:headerReference\b[^>]*w:type="first"[^>]*r:id="(\w+)"/)?.[1] ?? doc.match(/<w:headerReference\b[^>]*r:id="(\w+)"[^>]*w:type="first"/)?.[1];
  const rels = zip.file("word/_rels/document.xml.rels")?.asText() ?? "";
  const alvo = id && (rels.match(new RegExp(`<Relationship\\b[^>]*Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${id}"`))?.[1]);
  const xml = alvo ? zip.file(`word/${alvo}`)?.asText() : undefined;
  return xml && !xml.includes("000E35") ? { xml } : null;
}

type Palavra = { texto: string; fonte: PDFFont; tam: number; cor: [number, number, number]; largura: number; espaco: boolean };


// Cabeçalho do modelo: faixa azul-marinho de ponta a ponta, logo quadrado à esquerda e o texto da marca à direita
// (imagem recortada). Medidas tiradas do cabeçalho do .docx (EMU -> pontos).
export type ImagensCabecalho = { logo: PDFImage; marca: PDFImage } | null;

// As duas imagens (logo e texto da marca) do cabeçalho do modelo, como arquivos — também usadas na planilha.
export function arquivosDoCabecalho(docx: Buffer): { logo: Buffer; marca: Buffer } | null {
  try {
    const zip = new PizZip(docx);
    const n = [1, 2, 3].find((k) => zip.file(`word/header${k}.xml`)?.asText().includes("000E35"));
    if (!n) return null;
    const cab = zip.file(`word/header${n}.xml`)!.asText();
    const rels = zip.file(`word/_rels/header${n}.xml.rels`)?.asText() ?? "";
    const alvo = (id: string) => rels.match(new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${id}"`))?.[1];
    const ids = [...cab.matchAll(/r:embed="(\w+)"/g)].map((m) => m[1]);
    const arq = (id?: string) => (id && alvo(id) ? zip.file(`word/${alvo(id)}`)?.asNodeBuffer() : undefined);
    const logo = arq(ids[0]);
    const marca = arq(ids[1]);
    return logo && marca ? { logo, marca } : null;
  } catch {
    return null;
  }
}

export async function imagensDoCabecalho(pdf: PDFDocument, docx: Buffer): Promise<ImagensCabecalho> {
  const arquivos = arquivosDoCabecalho(docx);
  if (!arquivos) return null;
  try {
    return { logo: await pdf.embedPng(arquivos.logo), marca: await pdf.embedPng(arquivos.marca) };
  } catch {
    return null;
  }
}

export function desenharCabecalho(pagina: PDFPage, imgs: NonNullable<ImagensCabecalho>, alt: number, larg: number) {
  const topo = alt - 12.8;
  pagina.drawRectangle({ x: 0, y: topo - 62.9, width: larg, height: 62.9, color: rgb(0, 14 / 255, 53 / 255) });
  pagina.drawImage(imgs.logo, { x: 0, y: topo - 61.2, width: 61, height: 61 });
  // texto da marca: a imagem é quadrada e só a faixa do meio aparece (corte de 20% em cima e 21% embaixo)
  const x = 485.6;
  const caixaTopo = topo - 5.6;
  const caixaAlt = 51.6;
  const cheia = 87.8;
  pagina.pushOperators(pushGraphicsState(), rectangle(x, caixaTopo - caixaAlt, 87.3, caixaAlt), clip(), endPath());
  pagina.drawImage(imgs.marca, { x, y: caixaTopo - caixaAlt - 0.21071 * cheia, width: 87.3, height: cheia });
  pagina.pushOperators(popGraphicsState());
}

type SegmentoRodape = { texto?: string; campo?: "PAGE" | "NUMPAGES"; estilo: Estilo };
type LinhaRodape = { alinhamento: ParagrafoPdf["alinhamento"]; segmentos: SegmentoRodape[]; entrelinha: number };

// Rodapé padrão do .docx (com os campos de número de página), como o Word mostra.
function lerRodape(zip: PizZip): LinhaRodape[] {
  const doc = zip.file("word/document.xml")?.asText() ?? "";
  const rels = zip.file("word/_rels/document.xml.rels")?.asText() ?? "";
  const id = doc.match(/<w:footerReference\b[^>]*w:type="default"[^>]*r:id="(\w+)"/)?.[1] ?? doc.match(/<w:footerReference\b[^>]*r:id="(\w+)"[^>]*w:type="default"/)?.[1];
  const alvo = id ? (rels.match(new RegExp(`<Relationship\\b[^>]*Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${id}"`))?.[1]) : undefined;
  const xml = zip.file(alvo ? `word/${alvo}` : "word/footer1.xml")?.asText() ?? "";
  const linhas: LinhaRodape[] = [];
  for (const m of xml.matchAll(/<w:p(?:\s[^>]*?)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const pPr = m[0].match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
    const jc = pPr.match(/<w:jc w:val="(\w+)"/)?.[1];
    const alinhamento: ParagrafoPdf["alinhamento"] = jc === "right" || jc === "end" ? "right" : jc === "center" ? "center" : "left";
    const entrelinha = Number(pPr.match(/<w:spacing[^>]*w:line="(\d+)"/)?.[1] ?? 276) / 240;
    let segmentos: SegmentoRodape[] = [];
    let campo: string | null = null;
    let resultado = false;
    for (const run of m[0].matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      const estilo = estiloDoRun(run[1].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "");
      // um mesmo trecho pode trazer o início, a instrução e o fim do campo
      for (const tk of run[1].matchAll(/<w:fldChar w:fldCharType="(\w+)"[^>]*\/>|<w:instrText[^>]*>([^<]*)<\/w:instrText>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\b[^>]*\/>/g)) {
        if (tk[0].startsWith("<w:br")) {
          // quebra de linha dentro do parágrafo do rodapé
          linhas.push({ alinhamento, segmentos, entrelinha });
          segmentos = [];
        } else if (tk[1] === "begin") {
          campo = "";
          resultado = false;
        } else if (tk[1] === "separate") {
          if (campo !== null) resultado = true;
        } else if (tk[1] === "end") {
          if (campo !== null) {
            const nome = campo.trim().split(/\s+/)[0];
            if (nome === "PAGE" || nome === "NUMPAGES") segmentos.push({ campo: nome, estilo });
          }
          campo = null;
          resultado = false;
        } else if (tk[2] !== undefined) {
          if (campo !== null) campo += tk[2];
        } else if (tk[3] && !resultado) segmentos.push({ texto: desesc(tk[3]), estilo });
      }
    }
    linhas.push({ alinhamento, segmentos, entrelinha });
  }
  return linhas;
}

export async function docxParaPdf(docx: Buffer, rodape: string): Promise<Buffer> {
  const zip = new PizZip(docx);
  const pdf = await PDFDocument.create();
  const fontes = {
    n: await pdf.embedFont(StandardFonts.Helvetica),
    b: await pdf.embedFont(StandardFonts.HelveticaBold),
    i: await pdf.embedFont(StandardFonts.HelveticaOblique),
    bi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique)
  };
  // largura somando as letras: o pdf-lib aplica kerning ao medir mas não ao desenhar, o que fazia palavras em maiúsculas
  // (CONTRATADA) invadirem o espaço seguinte
  const larguras = new Map<string, number>();
  const medir = (fonte: PDFFont, texto: string, tam: number) => {
    const chave = `${fonte.name}|`;
    let total = 0;
    for (const c of texto) {
      const k = chave + c;
      let w = larguras.get(k);
      if (w === undefined) {
        w = fonte.widthOfTextAtSize(c, 1000);
        larguras.set(k, w);
      }
      total += w;
    }
    return (total * tam) / 1000;
  };
  const suportados = new Set(fontes.n.getCharacterSet());
  // o Word usa ligaduras ("ﬁ", "ﬂ") que a fonte do PDF não tem: viram as duas letras
  const limpar = (t: string) => [...t.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"))].map((c) => (suportados.has(c.codePointAt(0) ?? 0) ? c : c === " " ? " " : c === "‑" ? "-" : "?")).join("");

  const LARG = 595.28;
  const ALT = 841.89;
  const M = 72;
  const TOPO = 88.9; // onde o texto começa nas páginas com a faixa do cabeçalho
  const BASE = 72; // margem de baixo
  const util = LARG - 2 * M;
  const primeira = cabecalhoDaPrimeira(zip); // capa: sem a faixa, só o texto do cabeçalho
  // cada linha a mais no cabeçalho da capa (ex.: a faixa de minuta) empurra o corpo para baixo, como no Word
  const extrasNaCapa = primeira ? Math.max(0, lerParagrafos(primeira.xml).filter((p) => p.trechos.some((t) => t.texto.trim())).length - 1) : 0;
  const TOPO_PRIMEIRA = primeira ? 72 + extrasNaCapa * 16 : TOPO;
  let pagina = pdf.addPage([LARG, ALT]);
  let y = ALT - TOPO_PRIMEIRA;
  let topoPagina = y;

  // palavras com seu estilo, quebradas na largura disponível; \n = quebra forçada; \t = recuo de tabulação
  function quebrar(par: ParagrafoPdf, largura: number) {
    const itens: (Palavra | "quebra")[] = [];
    for (const t of par.trechos) {
      const fonte = t.estilo.b && t.estilo.i ? fontes.bi : t.estilo.b ? fontes.b : t.estilo.i ? fontes.i : fontes.n;
      for (const parte of t.texto.split(/(\n|\t| )/)) {
        if (parte === "") continue;
        if (parte === "\n") itens.push("quebra");
        else {
          const texto = parte === "\t" ? "    " : limpar(parte);
          itens.push({ texto, fonte, tam: t.estilo.tam, cor: t.estilo.cor, largura: medir(fonte, texto, t.estilo.tam), espaco: texto.trim() === "" });
        }
      }
    }
    const linhas: { palavras: Palavra[]; forcada: boolean }[] = [];
    let atual: Palavra[] = [];
    let larguraAtual = 0;
    // o Word aperta um pouco os espaços de linhas justificadas para caber mais uma palavra
    const folga = par.alinhamento === "justify" ? 3.5 : 0;
    const limite = (primeiraLinha: boolean) => largura - par.esq - par.dir - (primeiraLinha ? par.primeira : 0) + folga;
    const fechar = (forcada: boolean) => {
      while (atual.length && atual[atual.length - 1].espaco) atual.pop();
      linhas.push({ palavras: atual, forcada });
      atual = [];
      larguraAtual = 0;
    };
    const cabem = itens.flatMap((it) => {
      const max = largura - par.esq - par.dir - Math.max(par.primeira, 0);
      if (it === "quebra" || it.largura <= max) return [it];
      const pedacos: Palavra[] = [];
      let atualTexto = "";
      for (const c of it.texto) {
        if (atualTexto && medir(it.fonte, atualTexto + c, it.tam) > max) {
          pedacos.push({ ...it, texto: atualTexto, largura: medir(it.fonte, atualTexto, it.tam) });
          atualTexto = "";
        }
        atualTexto += c;
      }
      return [...pedacos, { ...it, texto: atualTexto, largura: medir(it.fonte, atualTexto, it.tam) }];
    });
    for (const it of cabem) {
      if (it === "quebra") {
        fechar(true);
        continue;
      }
      if (!it.espaco && larguraAtual + it.largura > limite(linhas.length === 0) && atual.some((p) => !p.espaco)) fechar(false);
      if (it.espaco && atual.length === 0) continue;
      atual.push(it);
      larguraAtual += it.largura;
    }
    fechar(true);
    // parágrafo vazio ocupa a linha no tamanho da marca de parágrafo
    const tamBase = par.trechos.length ? Math.max(PADRAO_TAM, ...par.trechos.map((t) => t.estilo.tam).filter(Boolean)) || PADRAO_TAM : par.tamMarca;
    return linhas.map((ln) => {
      const tam = ln.palavras.length ? Math.max(...ln.palavras.map((p) => p.tam)) : tamBase;
      return { ...ln, tam, altura: tam * 1.15 * par.entrelinha };
    });
  }

  type Linhas = ReturnType<typeof quebrar>;
  // desenha uma linha já quebrada com a base em "base", dentro da coluna que começa em "esquerda"
  function escrever(par: ParagrafoPdf, linhas: Linhas, idx: number, esquerda: number, largura: number, base: number) {
    const ln = linhas[idx];
    const recuoPrimeira = idx === 0 ? par.primeira : 0;
    const x0 = esquerda + par.esq + recuoPrimeira;
    const disponivel = largura - par.esq - par.dir - recuoPrimeira;
    const largTexto = ln.palavras.reduce((s, p) => s + p.largura, 0);
    const espacos = ln.palavras.filter((p) => p.espaco);
    const justificar = par.alinhamento === "justify" && !ln.forcada && idx < linhas.length - 1 && espacos.length > 0;
    const extra = justificar ? (disponivel - largTexto) / espacos.length : 0;
    let x = par.alinhamento === "center" ? x0 + (disponivel - largTexto) / 2 : par.alinhamento === "right" ? x0 + disponivel - largTexto : x0;
    for (const p of ln.palavras) {
      if (!p.espaco) pagina.drawText(p.texto, { x, y: base + ln.altura - ln.tam * 0.938, size: p.tam, font: p.fonte, color: rgb(p.cor[0], p.cor[1], p.cor[2]) });
      x += p.largura + (p.espaco && justificar ? extra : 0);
    }
  }

  // ---- imagens do corpo (capa, selo)
  const arquivos = arquivosDeImagem(zip);
  const embutidas = new Map<string, PDFImage>();
  const imagemPdf = async (rid: string): Promise<PDFImage | null> => {
    const ja = embutidas.get(rid);
    if (ja) return ja;
    const a = arquivos.get(rid);
    if (!a) return null;
    try {
      const img = a.png ? await pdf.embedPng(a.dados) : await pdf.embedJpg(a.dados);
      embutidas.set(rid, img);
      return img;
    } catch {
      return null;
    }
  };

  // ---- página, seção e colunas
  let cols: Coluna[] = [];
  let chaveCols = "[]";
  let colIdx = 0;
  let topoSecao = y;
  let yMin = y; // o ponto mais baixo que as colunas alcançaram
  let fundo = BASE; // até onde a coluna desce (colunas balanceadas terminam mais acima)
  const colEsq = (i = colIdx) => M + cols.slice(0, i).reduce((s, c) => s + c.larg + c.espaco, 0);
  const colLarg = () => (cols.length ? cols[colIdx].larg : util);
  const novaPagina = () => {
    pagina = pdf.addPage([LARG, ALT]);
    y = ALT - TOPO;
    topoPagina = y;
    colIdx = 0;
    topoSecao = y;
    yMin = y;
    fundo = BASE;
  };
  const proxima = () => {
    if (cols.length && colIdx < cols.length - 1) {
      colIdx++;
      y = topoSecao;
    } else novaPagina();
  };
  // abre espaço para algo de altura "alt": passa para a próxima coluna/página se não couber
  const cabe = (alt: number) => {
    const limiteInferior = cols.length && colIdx < cols.length - 1 ? fundo : BASE;
    const topo = cols.length ? topoSecao : topoPagina;
    if (y - alt < limiteInferior && y < topo - 0.5) proxima();
  };
  const alturaDe = (par: ParagrafoPdf, largura: number) => {
    const ls = quebrar(par, largura);
    return { total: par.antes + ls.reduce((s, l) => s + l.altura, 0) + par.depois, maior: Math.max(0, ...ls.map((l) => l.altura)) };
  };

  const blocos = lerBlocos(zip);
  for (let b = 0; b < blocos.length; b++) {
    const bloco = blocos[b];
    const chave = JSON.stringify(bloco.cols);
    if (chave !== chaveCols) {
      if (cols.length > 1) y = Math.min(y, yMin); // a seção seguinte começa abaixo da coluna mais comprida
      cols = bloco.cols;
      chaveCols = chave;
      colIdx = 0;
      topoSecao = y;
      yMin = y;
      fundo = BASE;
      if (cols.length > 1) {
        // colunas balanceadas, como o Word faz no fim de uma seção contínua
        let total = 0;
        let maior = 0;
        for (let k = b; k < blocos.length && JSON.stringify(blocos[k].cols) === chave; k++) {
          const bk = blocos[k];
          if (bk.tipo !== "paragrafo") continue;
          const h = alturaDe(bk.par, cols[0].larg);
          total += h.total;
          maior = Math.max(maior, h.maior);
        }
        if (total <= (y - BASE) * cols.length) fundo = Math.max(BASE, y - total / cols.length - maior);
      }
    }

    if (bloco.tipo === "paragrafo") {
      const { par } = bloco;
      if (par.soQuebra) {
        novaPagina();
        continue;
      }
      if (par.quebraAntes && y < topoPagina - 0.5) novaPagina();
      // parágrafo vazio que só carrega a quebra de seção: o Word não reserva linha para ele
      if (par.fimSecao && !par.trechos.length && !par.imagens.length) continue;

      // imagem na linha (capa): ocupa a linha inteira; se não cabe, vai para a página seguinte
      const naLinha = par.imagens.filter((im) => !im.ancora);
      if (naLinha.length) {
        const alt = Math.max(...naLinha.map((im) => im.alt));
        cabe(alt);
        let x = colEsq() + par.esq;
        for (const im of naLinha) {
          const img = await imagemPdf(im.rid);
          if (img) pagina.drawImage(img, { x, y: y - im.alt, width: im.larg, height: im.alt });
          x += im.larg;
        }
        y -= alt + par.depois;
        yMin = Math.min(yMin, y);
        continue;
      }

      const largura = colLarg();
      const linhas = quebrar(par, largura);
      y -= par.antes;
      // linha de assinatura: ela e o nome de quem assina ficam na mesma página
      if (/^\s*_{5,}/.test(par.trechos.map((x) => x.texto).join("")) && y - 110 < BASE) novaPagina();
      const topoPar = y;
      linhas.forEach((ln, idx) => {
        cabe(ln.altura);
        y -= ln.altura;
        if (par.fundo && ln.palavras.length) pagina.drawRectangle({ x: colEsq() + par.esq, y, width: colLarg() - par.esq - par.dir, height: ln.altura + 1, color: rgb(...par.fundo) });
        escrever(par, linhas, idx, colEsq(), colLarg(), y);
      });
      y -= par.depois;
      yMin = Math.min(yMin, y);

      // imagem solta (selo): posição dada em relação à coluna/margem/página e ao parágrafo
      for (const im of par.imagens.filter((i) => i.ancora)) {
        const img = await imagemPdf(im.rid);
        if (!img) continue;
        const x = im.relH === "page" ? im.offH : im.relH === "margin" ? M + im.offH : colEsq() + im.offH;
        const topo = im.relV === "page" ? ALT - im.offV : im.relV === "margin" ? ALT - M - im.offV : topoPar - im.offV;
        pagina.drawImage(img, { x, y: topo - im.alt, width: im.larg, height: im.alt });
      }
      continue;
    }

    // tabela: cada linha inteira na mesma página, células lado a lado com borda
    for (const celulas of bloco.linhas) {
      const x0 = colEsq() + bloco.indent;
      const total = celulas.reduce((s, c) => s + c.largura, 0) || util;
      const escala = Math.min(1, (LARG - 8 - x0) / total);
      const prontas = celulas.map((c) => {
        const largura = (c.largura || util / celulas.length) * escala;
        const pars = c.paragrafos.map((par) => ({ par, linhas: quebrar(par, largura - c.mar.esq - c.mar.dir) }));
        const altura = pars.reduce((s, p) => s + p.par.antes + p.linhas.reduce((a, l) => a + l.altura, 0) + p.par.depois, 0) + c.mar.topo + c.mar.base;
        return { largura, fundo: c.fundo, pars, altura, mar: c.mar };
      });
      const altura = Math.max(...prontas.map((c) => c.altura)) + (bloco.borda?.w ?? 0);
      cabe(altura);
      let x = x0;
      for (const c of prontas) {
        if (c.fundo || bloco.borda) {
          pagina.drawRectangle({
            x,
            y: y - altura,
            width: c.largura,
            height: altura,
            ...(c.fundo ? { color: rgb(...c.fundo) } : {}),
            ...(bloco.borda ? { borderColor: rgb(...bloco.borda.cor), borderWidth: bloco.borda.w } : {})
          });
        }
        let base = y - c.mar.topo - (bloco.borda?.w ?? 0) / 2;
        for (const p of c.pars) {
          base -= p.par.antes;
          p.linhas.forEach((ln, idx) => {
            base -= ln.altura;
            escrever(p.par, p.linhas, idx, x + c.mar.esq, c.largura - c.mar.esq - c.mar.dir, base);
          });
          base -= p.par.depois;
        }
        x += c.largura;
      }
      y -= altura;
      yMin = Math.min(yMin, y);
    }
  }

  const paginas = pdf.getPages();
  const imgs = await imagensDoCabecalho(pdf, docx);
  const linhasRodape = lerRodape(zip);
  const temVerificacao = linhasRodape.some((l) => l.segmentos.some((sg) => sg.texto && rodape && sg.texto.includes(rodape.slice(0, 24))));
  if (!temVerificacao && rodape) {
    linhasRodape.push({ alinhamento: "right", entrelinha: 1, segmentos: [{ texto: rodape, estilo: { b: false, i: false, tam: 7, cor: [0.5, 0.5, 0.5] } }] });
  }

  paginas.forEach((pg, i) => {
    pagina = pg;
    const capa = i === 0 && !!primeira;
    // cabeçalho: a capa só traz o texto do cabeçalho da primeira página; as demais, a faixa azul com o logo
    if (capa && primeira) {
      let topo = ALT - 36.6;
      for (const par of lerParagrafos(primeira.xml)) {
        const linhas = quebrar(par, util);
        topo -= par.antes;
        linhas.forEach((ln, idx) => {
          topo -= ln.altura;
          escrever(par, linhas, idx, M, util, topo);
        });
        topo -= par.depois;
      }
    } else if (imgs) desenharCabecalho(pg, imgs, ALT, LARG);

    // rodapé: ancorado perto da borda de baixo, como no Word (a capa não tem)
    if (capa) return;
    let base = 27;
    for (const ln of [...linhasRodape].reverse()) {
      const pecas = ln.segmentos.map((sg) => {
        const texto = limpar(sg.campo === "PAGE" ? String(i + 1) : sg.campo === "NUMPAGES" ? String(paginas.length) : (sg.texto ?? ""));
        const fonte = sg.estilo.b && sg.estilo.i ? fontes.bi : sg.estilo.b ? fontes.b : sg.estilo.i ? fontes.i : fontes.n;
        return { texto, fonte, tam: sg.estilo.tam, cor: sg.estilo.cor, largura: medir(fonte, texto, sg.estilo.tam) };
      });
      const tam = Math.max(PADRAO_TAM * 0.9, ...pecas.map((pc) => pc.tam));
      const total = pecas.reduce((s, pc) => s + pc.largura, 0);
      let x = ln.alinhamento === "right" ? M + util - total : ln.alinhamento === "center" ? M + (util - total) / 2 : M;
      for (const pc of pecas) {
        if (pc.texto.trim()) pg.drawText(pc.texto, { x, y: base + tam * 1.15 * ln.entrelinha - tam * 0.938, size: pc.tam, font: pc.fonte, color: rgb(pc.cor[0], pc.cor[1], pc.cor[2]) });
        x += pc.largura;
      }
      base += tam * 1.15 * ln.entrelinha;
    }
  });
  return Buffer.from(await pdf.save());
}
