import PizZip from "pizzip";
import { arquivosDoCabecalho } from "@/lib/contratos/pdf";
import { formatDataCalendario } from "@/lib/format";
import { CONTA_ORIGEM, TAXA_ADM, linhasDoDemonstrativo, mesPorExtenso, totais } from "@/lib/financeiro/demonstrativo";
import type { DadosDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";

// Planilha do Demonstrativo de Repasse, escrita direto no formato .xlsx (um zip de XMLs): mesmo conteúdo do PDF,
// com os totais em fórmulas.

// Estilos (índice em cellXfs de ESTILOS abaixo)
const E = { faixa: 1, titulo: 2, direita: 3, pequeno: 4, secao: 5, rotulo: 6, valor: 7, cab: 8, cabDir: 9, texto: 10, moeda: 11, total: 12, totalMoeda: 13, liquido: 14, liquidoMoeda: 15, nota: 16 };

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
  xf(5, 3, 1),
  xf(5, 3, 1, { h: "right" }),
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

type Celula = { v: string | number; e: number; f?: string; ate?: string }; // ate = última coluna da mesclagem

export function gerarDemonstrativoXlsx(d: DadosDemonstrativo, modelo: Buffer): Buffer {
  const loc = d.locacao!;
  const c = d.composicao;
  const colunas = ["A", "B", "C", "D"];
  const linhas: string[] = [];
  const mesclas: string[] = [];
  let n = 0;

  const linha = (celulas: Partial<Record<"A" | "B" | "C" | "D", Celula>>, altura = 17) => {
    n++;
    const xml: string[] = [];
    for (const col of colunas) {
      const cel = celulas[col as "A"];
      if (!cel) continue;
      const ref = `${col}${n}`;
      if (cel.f) xml.push(`<c r="${ref}" s="${cel.e}"><f>${cel.f}</f><v>${cel.v}</v></c>`);
      else if (typeof cel.v === "number") xml.push(`<c r="${ref}" s="${cel.e}"><v>${cel.v}</v></c>`);
      else xml.push(`<c r="${ref}" s="${cel.e}" t="inlineStr"><is><t xml:space="preserve">${esc(cel.v)}</t></is></c>`);
      if (cel.ate) {
        mesclas.push(`${ref}:${cel.ate}${n}`);
        // as células cobertas recebem o mesmo estilo, senão a borda e o fundo somem
        for (const coberta of colunas.slice(colunas.indexOf(col) + 1, colunas.indexOf(cel.ate) + 1)) xml.push(`<c r="${coberta}${n}" s="${cel.e}"/>`);
      }
    }
    linhas.push(`<row r="${n}" ht="${altura}" customHeight="1">${xml.join("")}</row>`);
    return n;
  };
  const vazia = (altura = 8) => linha({}, altura);
  const secao = (titulo: string) => {
    vazia();
    linha({ A: { v: titulo, e: E.secao, ate: "D" } }, 18);
  };
  const campo = (rotulo: string, valor: string) => linha({ A: { v: rotulo, e: E.rotulo }, B: { v: valor || "–", e: E.valor, ate: "D" } }, valor.length > 68 ? 30 : 17);

  for (let i = 0; i < 3; i++) linha({ A: { v: "", e: E.faixa, ate: "D" } }, 22);
  vazia();
  linha({ A: { v: "Demonstrativo de Repasse", e: E.titulo, ate: "B" }, C: { v: `Referência: ${mesPorExtenso(c.referencia)}`, e: E.direita, ate: "D" } }, 24);
  linha({ A: { v: "JV Serviços de Engenharia, Consultoria e Negócios Imobiliários Ltda · CNPJ 30.902.268/0001-80 · CRECI 2648-J", e: E.pequeno, ate: "D" } });

  secao("Locação");
  campo("Locador(a)", loc.locador);
  campo("Locatário(a)", loc.locatario);
  campo("Imóvel", loc.imovel);
  campo("Data do contrato", loc.dataContrato ? formatDataCalendario(loc.dataContrato) : "");
  campo("Tipo de repasse", loc.tipoRepasse);

  secao("Valores");
  linha({ A: { v: "Descrição", e: E.cab, ate: "B" }, C: { v: "Somar (+)", e: E.cabDir }, D: { v: "Diminuir (–)", e: E.cabDir } });
  const itens = linhasDoDemonstrativo(c.itens);
  const primeira = n + 1;
  for (const i of itens) {
    const nome = i.descricao === TAXA_ADM && d.taxaPercentual ? `${i.descricao} (${d.taxaPercentual}%)` : i.descricao;
    linha({ A: { v: nome, e: E.texto, ate: "B" }, C: { v: i.somar, e: E.moeda }, D: { v: i.diminuir, e: E.moeda } });
  }
  const ultima = n;
  const t = totais(c.itens);
  const total = linha({
    A: { v: "Totais", e: E.total, ate: "B" },
    C: { v: t.somar, e: E.totalMoeda, f: `SUM(C${primeira}:C${ultima})` },
    D: { v: t.diminuir, e: E.totalMoeda, f: `SUM(D${primeira}:D${ultima})` }
  });
  linha(
    {
      A: { v: `Valor líquido ${d.pagamento.pago ? "repassado" : "a repassar"} (somar – diminuir)`, e: E.liquido, ate: "C" },
      D: { v: t.liquido, e: E.liquidoMoeda, f: `C${total}-D${total}` }
    },
    22
  );

  secao("Pagamento");
  linha({ A: { v: d.pagamento.pago ? "Data" : "Previsto para", e: E.cab }, B: { v: "Forma", e: E.cab, ate: "C" }, D: { v: "Valor", e: E.cabDir } });
  linha({ A: { v: formatDataCalendario(d.pagamento.data), e: E.texto }, B: { v: c.forma || "–", e: E.texto, ate: "C" }, D: { v: d.pagamento.valor, e: E.moeda } });

  secao("Conta para crédito");
  campo("Titular", c.conta.titular);
  campo("Banco", c.conta.banco);
  campo("Agência / conta", [c.conta.agencia, c.conta.conta].filter(Boolean).join(" / "));
  campo(c.conta.tipo_pix ? `Chave PIX (${c.conta.tipo_pix.toLowerCase()})` : "Chave PIX", c.conta.pix);

  if (d.historico.length) {
    secao("Total pago a cada mês");
    linha({ A: { v: "Mês do pagamento", e: E.cab }, B: { v: "Referente a", e: E.cab }, C: { v: "Pago no mês", e: E.cabDir }, D: { v: "Total acumulado", e: E.cabDir } });
    const inicio = n + 1;
    for (const h of d.historico) {
      const atual = n + 1;
      linha({
        A: { v: mesPorExtenso(h.mes), e: E.texto },
        B: { v: h.referente, e: E.texto },
        C: { v: h.valor, e: E.moeda },
        D: { v: h.acumulado, e: E.moeda, f: atual === inicio ? `C${atual}` : `D${atual - 1}+C${atual}` }
      });
    }
    const fim = n;
    linha({
      A: { v: `Total pago até ${formatDataCalendario(d.emissao)}`, e: E.total, ate: "C" },
      D: { v: d.historico[d.historico.length - 1].acumulado, e: E.totalMoeda, f: `SUM(C${inicio}:C${fim})` }
    });
  }

  vazia();
  if (c.observacao) linha({ A: { v: c.observacao, e: E.nota, ate: "D" } }, 26);
  linha(
    { A: { v: d.pagamento.pago ? `Conta de origem: ${CONTA_ORIGEM}. O comprovante bancário acompanha este demonstrativo.` : "Repasse ainda não efetuado.", e: E.nota, ate: "D" } },
    26
  );

  const imagens = arquivosDoCabecalho(modelo);
  const PT = 12700; // EMU por ponto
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
    `${xml}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Demonstrativo" sheetId="1" r:id="rId1"/></sheets></workbook>`
  );
  zip.file("xl/_rels/workbook.xml.rels", rels(rel("rId1", "worksheet", "worksheets/sheet1.xml") + rel("rId2", "styles", "styles.xml")));
  zip.file("xl/styles.xml", ESTILOS);

  const rodape = esc(`&L&8Identificado da Locação ${loc.codigo} · Emitido em ${formatDataCalendario(d.emissao)}&R&8Página &P de &N`);
  zip.file(
    "xl/worksheets/sheet1.xml",
    `${xml}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="2" width="36" customWidth="1"/><col min="3" max="3" width="18" customWidth="1"/><col min="4" max="4" width="18" customWidth="1"/></cols><sheetData>${linhas.join("")}</sheetData><mergeCells count="${mesclas.length}">${mesclas.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.4" bottom="0.6" header="0.2" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${rodape}</oddFooter></headerFooter>${imagens ? '<drawing r:id="rId1"/>' : ""}</worksheet>`
  );

  if (imagens) {
    zip.file("xl/worksheets/_rels/sheet1.xml.rels", rels(rel("rId1", "drawing", "../drawings/drawing1.xml")));
    zip.file(
      "xl/drawings/drawing1.xml",
      `${xml}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${ancora(1, 0, 2, 60, 60)}${ancora(2, 3, 8, 87.3, 51.6, '<a:srcRect t="20160" b="21071"/>')}</xdr:wsDr>`
    );
    zip.file("xl/drawings/_rels/drawing1.xml.rels", rels(rel("rId1", "image", "../media/image1.png") + rel("rId2", "image", "../media/image2.png")));
    zip.file("xl/media/image1.png", imagens.logo);
    zip.file("xl/media/image2.png", imagens.marca);
  }

  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
