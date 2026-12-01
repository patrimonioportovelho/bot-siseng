import PizZip from "pizzip";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

// PDF do contrato feito direto do .docx (sem programa externo): lê parágrafo por parágrafo — alinhamento, recuo,
// espaçamento, negrito/itálico/tamanho — e desenha em A4. Não reproduz o papel timbrado (cabeçalho com imagens) do Word;
// quando houver conversor configurado (DOCUMENT_CONVERTER_URL), o sistema usa o PDF dele no lugar.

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
  const util = LARG - 2 * M;
  let pagina = pdf.addPage([LARG, ALT]);
  let y = ALT - M;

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
        y = ALT - M;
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
  paginas.forEach((pg, i) => {
    const texto = limpar(`Página ${i + 1} de ${paginas.length}  ·  ${rodape}`);
    const w = fontes.n.widthOfTextAtSize(texto, 8);
    pg.drawText(texto, { x: (LARG - w) / 2, y: 36, size: 8, font: fontes.n, color: rgb(0.45, 0.45, 0.45) });
  });
  return Buffer.from(await pdf.save());
}
