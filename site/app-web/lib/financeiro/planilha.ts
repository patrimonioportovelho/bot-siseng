import PizZip from "pizzip";
import { arquivosDoCabecalho } from "@/lib/contratos/pdf";

// Planilha .xlsx escrita direto no formato (um zip de XMLs), com o cabeçalho e o rodapé no padrão da imobiliária.

// Estilos (índice em cellXfs de ESTILOS abaixo)
export const E = { faixa: 1, titulo: 2, direita: 3, pequeno: 4, secao: 5, rotulo: 6, valor: 7, cab: 8, cabDir: 9, texto: 10, moeda: 11, total: 12, totalMoeda: 13, liquido: 14, liquidoMoeda: 15, nota: 16 };

const borda = '<border><left style="thin"><color rgb="FFCDD1DB"/></left><right style="thin"><color rgb="FFCDD1DB"/></right><top style="thin"><color rgb="FFCDD1DB"/></top><bottom style="thin"><color rgb="FFCDD1DB"/></bottom><diagonal/></border>';
const xf = (font: number, fill: number, border: number, o: { num?: number; h?: string; wrap?: boolean } = {}) =>
  `<xf numFmtId="${o.num ?? 0}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${o.num ? ' applyNumberFormat="1"' : ""}><alignment vertical="center"${o.h ? ` horizontal="${o.h}"` : ""}${o.wrap ? ' wrapText="1"' : ""}/></xf>`;
const fonte = (tam: number, cor: string, negrito = false) => `<font>${negrito ? "<b/>" : ""}<sz val="${tam}"/><color rgb="FF${cor}"/><name val="Arial"/><family val="2"/></font>`;
const preenchimento = (cor: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${cor}"/><bgColor indexed="64"/></patternFill></fill>`;

const CELULAS = [
  xf(0, 0, 0),
  xf(0, 2, 0),
  xf(1, 0, 0),
  xf(2, 0, 0, { h: "right" }),
  xf(3, 0, 0),
  xf(4, 0, 0),
  xf(3, 0, 1),
  xf(0, 0, 1, { wrap: true }),
  xf(5, 3, 1, { wrap: true }),
  xf(5, 3, 1, { h: "right", wrap: true }),
  xf(0, 0, 1),
  xf(0, 0, 1, { num: 164, h: "right" }),
  xf(2, 3, 1),
  xf(2, 3, 1, { num: 164, h: "right" }),
  xf(6, 2, 0),
  xf(6, 2, 0, { num: 164, h: "right" }),
  xf(3, 0, 0, { wrap: true })
];

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;\\-&quot;R$&quot;\\ #,##0.00;&quot;–&quot;"/></numFmts><fonts count="7">${[
  fonte(10, "1A1C21"),
  fonte(16, "000E35", true),
  fonte(10, "1A1C21", true),
  fonte(8, "6B7380"),
  fonte(11, "000E35", true),
  fonte(8, "6B7380", true),
  fonte(11, "FFFFFF", true)
].join("")}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${preenchimento("000E35")}${preenchimento("F2F4F8")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${borda}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${CELULAS.length}">${CELULAS.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// caracteres de controle não são aceitos no XML da planilha
const esc = (t: string) =>
  t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type Celula = { v: string | number; e: number; f?: string; ate?: number }; // ate = índice da última coluna mesclada

export const letraDaColuna = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letraDaColuna(Math.floor(i / 26) - 1) + letraDaColuna(i % 26));

export function criarPlanilha(larguras: number[]) {
  const linhas: string[] = [];
  const mesclas: string[] = [];
  let n = 0;
  const ultima = larguras.length - 1;

  // Acrescenta uma linha; as chaves são o índice da coluna (0 = A). Devolve o número da linha.
  const linha = (celulas: Record<number, Celula>, altura = 17) => {
    n++;
    const xml: string[] = [];
    for (let col = 0; col <= ultima; col++) {
      const cel = celulas[col];
      if (!cel) continue;
      const ref = `${letraDaColuna(col)}${n}`;
      if (cel.f) xml.push(`<c r="${ref}" s="${cel.e}"><f>${cel.f}</f><v>${cel.v}</v></c>`);
      else if (typeof cel.v === "number") xml.push(`<c r="${ref}" s="${cel.e}"><v>${cel.v}</v></c>`);
      else xml.push(`<c r="${ref}" s="${cel.e}" t="inlineStr"><is><t xml:space="preserve">${esc(cel.v)}</t></is></c>`);
      if (cel.ate !== undefined && cel.ate > col) {
        mesclas.push(`${ref}:${letraDaColuna(cel.ate)}${n}`);
        // as células cobertas recebem o mesmo estilo, senão a borda e o fundo somem
        for (let c = col + 1; c <= cel.ate; c++) xml.push(`<c r="${letraDaColuna(c)}${n}" s="${cel.e}"/>`);
      }
    }
    linhas.push(`<row r="${n}" ht="${altura}" customHeight="1">${xml.join("")}</row>`);
    return n;
  };

  return {
    linha,
    ultima,
    proxima: () => n + 1,
    vazia: (altura = 8) => linha({}, altura),
    // Faixa azul do topo (o logo e a marca são colocados por cima em `gerar`).
    faixa: () => {
      for (let i = 0; i < 3; i++) linha({ 0: { v: "", e: E.faixa, ate: ultima } }, 22);
    },

    gerar(o: { aba: string; rodape: string; modelo: Buffer; paisagem?: boolean }): Buffer {
      const imagens = arquivosDoCabecalho(o.modelo);
      const PT = 12700; // EMU por ponto
      const emPontos = (chars: number) => (chars * 7 + 5) * 0.75;
      // a marca fica encostada na direita da faixa: acha a coluna onde ela começa
      let resto = larguras.reduce((s, l) => s + emPontos(l), 0) - 87.3 - 3;
      let colMarca = 0;
      while (colMarca < ultima && resto >= emPontos(larguras[colMarca])) resto -= emPontos(larguras[colMarca++]);

      const ancora = (id: number, col: number, offCol: number, larg: number, alt: number, recorte = "") =>
        `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${Math.round(offCol * PT)}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${Math.round(((66 - alt) / 2) * PT)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(larg * PT)}" cy="${Math.round(alt * PT)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Imagem ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${id}"/>${recorte}<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(larg * PT)}" cy="${Math.round(alt * PT)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;

      const zip = new PizZip();
      const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
      const rel = (id: string, tipo: string, alvo: string) =>
        `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${tipo}" Target="${alvo}"/>`;
      const rels = (conteudo: string) => `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${conteudo}</Relationships>`;
      const tipo = (parte: string, t: string) => `<Override PartName="${parte}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`;

      zip.file(
        "[Content_Types].xml",
        `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${tipo("/xl/workbook.xml", "spreadsheetml.sheet.main")}${tipo("/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet")}${tipo("/xl/styles.xml", "spreadsheetml.styles")}${imagens ? tipo("/xl/drawings/drawing1.xml", "drawing") : ""}</Types>`
      );
      zip.file("_rels/.rels", rels(rel("rId1", "officeDocument", "xl/workbook.xml")));
      zip.file(
        "xl/workbook.xml",
        `${xml}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(o.aba)}" sheetId="1" r:id="rId1"/></sheets></workbook>`
      );
      zip.file("xl/_rels/workbook.xml.rels", rels(rel("rId1", "worksheet", "worksheets/sheet1.xml") + rel("rId2", "styles", "styles.xml")));
      zip.file("xl/styles.xml", ESTILOS);

      const rodape = esc(`&L&8${o.rodape.replace(/&/g, "&&")}&R&8Página &P de &N`);
      const cols = larguras.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join("");
      zip.file(
        "xl/worksheets/sheet1.xml",
        `${xml}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${linhas.join("")}</sheetData>${mesclas.length ? `<mergeCells count="${mesclas.length}">${mesclas.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.4" bottom="0.6" header="0.2" footer="0.3"/><pageSetup paperSize="9" orientation="${o.paisagem ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${rodape}</oddFooter></headerFooter>${imagens ? '<drawing r:id="rId1"/>' : ""}</worksheet>`
      );

      if (imagens) {
        zip.file("xl/worksheets/_rels/sheet1.xml.rels", rels(rel("rId1", "drawing", "../drawings/drawing1.xml")));
        zip.file(
          "xl/drawings/drawing1.xml",
          `${xml}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${ancora(1, 0, 2, 60, 60)}${ancora(2, colMarca, Math.max(0, resto), 87.3, 51.6, '<a:srcRect t="20160" b="21071"/>')}</xdr:wsDr>`
        );
        zip.file("xl/drawings/_rels/drawing1.xml.rels", rels(rel("rId1", "image", "../media/image1.png") + rel("rId2", "image", "../media/image2.png")));
        zip.file("xl/media/image1.png", imagens.logo);
        zip.file("xl/media/image2.png", imagens.marca);
      }

      return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
    }
  };
}
