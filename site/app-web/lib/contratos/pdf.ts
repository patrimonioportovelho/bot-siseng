import PizZip from "pizzip";
import { PDFDocument, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

// PDF do contrato feito direto do .docx (sem programa externo): lê parágrafo por parágrafo — alinhamento, recuo,
// espaçamento, negrito/itálico/tamanho — e desenha em A4. Não reproduz o papel timbrado (cabeçalho com imagens) do Word;
// quando houver conversor configurado (DOCUMENT_CONVERTER_URL), o sistema usa o PDF dele no lugar.
// O cabeçalho (faixa azul com o logo e o texto RE/MAX) é redesenhado a partir das imagens do próprio modelo.

const desesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

type Estilo = { b: boolean; i: boolean; tam: number; cor: [number, number, number] };
type Trecho = { texto: string; estilo: Estilo };
type ParagrafoPdf = { trechos: Trecho[]; alinhamento: "left" | "right" | "center" | "justify"; esq: number; primeira: number; antes: number; depois: number; entrelinha: number };

const PADRAO_TAM = 11;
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

function lerParagrafos(docx: Buffer): ParagrafoPdf[] {
  const xml = new PizZip(docx).file("word/document.xml")?.asText() ?? "";
  const corpo = xml.slice(xml.indexOf("<w:body>"));
  const out: ParagrafoPdf[] = [];
  for (const m of corpo.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
    const jc = pPr.match(/<w:jc w:val="(\w+)"/)?.[1];
    const esq = Number(pPr.match(/<w:ind[^>]*w:(?:left|start)="(-?\d+)"/)?.[1] ?? 0) / 20;
    const primeira = Number(pPr.match(/<w:ind[^>]*w:firstLine="(-?\d+)"/)?.[1] ?? 0) / 20 - Number(pPr.match(/<w:ind[^>]*w:hanging="(\d+)"/)?.[1] ?? 0) / 20;
    const linha = Number(pPr.match(/<w:spacing[^>]*w:line="(\d+)"/)?.[1] ?? 276) / 240;
    const trechos: Trecho[] = [];
    for (const run of p.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      const rpr = run[1].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
      const estilo = estiloDoRun(rpr);
      for (const it of run[1].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\/>/g)) {
        const texto = it[1] !== undefined ? desesc(it[1]) : it[0].startsWith("<w:br") ? "\n" : "\t";
        if (texto) trechos.push({ texto, estilo });
      }
    }
    out.push({
      trechos,
      alinhamento: jc === "both" ? "justify" : jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : "left",
      esq,
      primeira,
      antes: Number(pPr.match(/<w:spacing[^>]*w:before="(\d+)"/)?.[1] ?? 0) / 20,
      depois: Number(pPr.match(/<w:spacing[^>]*w:after="(\d+)"/)?.[1] ?? 0) / 20,
      entrelinha: linha
    });
  }
  return out;
}

type Palavra = { texto: string; fonte: PDFFont; tam: number; cor: [number, number, number]; largura: number; espaco: boolean };


// Cabeçalho do modelo: faixa azul-marinho de ponta a ponta, logo quadrado à esquerda e o texto da marca à direita
// (imagem recortada). Medidas tiradas do cabeçalho do .docx (EMU -> pontos).
type ImagensCabecalho = { logo: PDFImage; marca: PDFImage } | null;

async function imagensDoCabecalho(pdf: PDFDocument, docx: Buffer): Promise<ImagensCabecalho> {
  try {
    const zip = new PizZip(docx);
    const n = [1, 2, 3].find((k) => zip.file(`word/header${k}.xml`)?.asText().includes("000E35"));
    if (!n) return null;
    const cab = zip.file(`word/header${n}.xml`)!.asText();
    const rels = zip.file(`word/_rels/header${n}.xml.rels`)?.asText() ?? "";
    const alvo = (id: string) => rels.match(new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${id}"`))?.[1];
    const ids = [...cab.matchAll(/r:embed="(\w+)"/g)].map((m) => m[1]);
    const arq = (id?: string) => (id && alvo(id) ? zip.file(`word/${alvo(id)}`)?.asNodeBuffer() : undefined);
    const a = arq(ids[0]);
    const b = arq(ids[1]);
    if (!a || !b) return null;
    return { logo: await pdf.embedPng(a), marca: await pdf.embedPng(b) };
  } catch {
    return null;
  }
}

function desenharCabecalho(pagina: PDFPage, imgs: NonNullable<ImagensCabecalho>, alt: number, larg: number) {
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

export async function docxParaPdf(docx: Buffer, rodape: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const fontes = {
    n: await pdf.embedFont(StandardFonts.Helvetica),
    b: await pdf.embedFont(StandardFonts.HelveticaBold),
    i: await pdf.embedFont(StandardFonts.HelveticaOblique),
    bi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique)
  };
  const suportados = new Set(fontes.n.getCharacterSet());
  const limpar = (t: string) => [...t].map((c) => (suportados.has(c.codePointAt(0) ?? 0) ? c : c === " " ? " " : c === "‑" ? "-" : "?")).join("");

  const LARG = 595.28;
  const ALT = 841.89;
  const M = 72;
  const TOPO = 92; // abaixo da faixa do cabeçalho
  const util = LARG - 2 * M;
  let pagina = pdf.addPage([LARG, ALT]);
  let y = ALT - TOPO;

  for (const par of lerParagrafos(docx)) {
    // palavras com seu estilo; \n = quebra forçada; \t = recuo de tabulação
    const itens: (Palavra | "quebra")[] = [];
    for (const t of par.trechos) {
      const fonte = t.estilo.b && t.estilo.i ? fontes.bi : t.estilo.b ? fontes.b : t.estilo.i ? fontes.i : fontes.n;
      for (const parte of t.texto.split(/(\n|\t| )/)) {
        if (parte === "") continue;
        if (parte === "\n") itens.push("quebra");
        else {
          const texto = parte === "\t" ? "    " : limpar(parte);
          itens.push({ texto, fonte, tam: t.estilo.tam, cor: t.estilo.cor, largura: fonte.widthOfTextAtSize(texto, t.estilo.tam), espaco: texto.trim() === "" });
        }
      }
    }

    // quebra em linhas
    const linhas: { palavras: Palavra[]; forcada: boolean }[] = [];
    let atual: Palavra[] = [];
    let larguraAtual = 0;
    const limite = (primeira: boolean) => util - par.esq - (primeira ? par.primeira : 0);
    const fechar = (forcada: boolean) => {
      while (atual.length && atual[atual.length - 1].espaco) atual.pop();
      linhas.push({ palavras: atual, forcada });
      atual = [];
      larguraAtual = 0;
    };
    for (const it of itens) {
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

    y -= par.antes;
    const tamBase = Math.max(PADRAO_TAM, ...par.trechos.map((t) => t.estilo.tam).filter(Boolean)) || PADRAO_TAM;
    linhas.forEach((ln, idx) => {
      const tam = ln.palavras.length ? Math.max(...ln.palavras.map((p) => p.tam)) : tamBase;
      const altura = tam * 1.15 * par.entrelinha;
      if (y - altura < M * 0.9) {
        pagina = pdf.addPage([LARG, ALT]);
        y = ALT - TOPO;
      }
      y -= altura;
      const recuoPrimeira = idx === 0 ? par.primeira : 0;
      const x0 = M + par.esq + recuoPrimeira;
      const disponivel = util - par.esq - recuoPrimeira;
      const largTexto = ln.palavras.reduce((s, p) => s + p.largura, 0);
      const espacos = ln.palavras.filter((p) => p.espaco);
      const justificar = par.alinhamento === "justify" && !ln.forcada && idx < linhas.length - 1 && espacos.length > 0;
      const extra = justificar ? (disponivel - largTexto) / espacos.length : 0;
      let x = par.alinhamento === "center" ? x0 + (disponivel - largTexto) / 2 : par.alinhamento === "right" ? x0 + disponivel - largTexto : x0;
      for (const p of ln.palavras) {
        if (!p.espaco) pagina.drawText(p.texto, { x, y: y + tam * 0.22, size: p.tam, font: p.fonte, color: rgb(p.cor[0], p.cor[1], p.cor[2]) });
        x += p.largura + (p.espaco && justificar ? extra : 0);
      }
    });
    y -= par.depois;
  }

  const paginas = pdf.getPages();
  const imgs = await imagensDoCabecalho(pdf, docx);
  paginas.forEach((pg, i) => {
    if (imgs) desenharCabecalho(pg, imgs, ALT, LARG);
    const texto = limpar(`Página ${i + 1} de ${paginas.length}  ·  ${rodape}`);
    const w = fontes.n.widthOfTextAtSize(texto, 8);
    pg.drawText(texto, { x: (LARG - w) / 2, y: 36, size: 8, font: fontes.n, color: rgb(0.45, 0.45, 0.45) });
  });
  return Buffer.from(await pdf.save());
}
