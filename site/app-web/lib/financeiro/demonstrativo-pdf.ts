import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { desenharCabecalho, imagensDoCabecalho } from "@/lib/contratos/pdf";
import { formatDataCalendario, formatMoeda } from "@/lib/format";
import { CONTA_ORIGEM, TAXA_ADM, linhasDoDemonstrativo, mesPorExtenso, totais } from "@/lib/financeiro/demonstrativo";
import type { DadosDemonstrativo } from "@/lib/financeiro/demonstrativo-dados";

const LARG = 595.28;
const ALT = 841.89;
const M = 45;
const UTIL = LARG - 2 * M;
const TOPO = ALT - 98; // abaixo da faixa azul do cabeçalho
const PE = 46;

const NAVY = rgb(0, 14 / 255, 53 / 255);
const PRETO = rgb(0.1, 0.11, 0.13);
const CINZA = rgb(0.42, 0.45, 0.5);
const BORDA = rgb(0.8, 0.82, 0.86);
const FUNDO = rgb(0.95, 0.96, 0.98);
const BRANCO = rgb(1, 1, 1);

export async function gerarDemonstrativoPdf(d: DadosDemonstrativo, modelo: Buffer): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Demonstrativo de Repasse - ${d.locacao?.locador ?? ""} - ${mesPorExtenso(d.composicao.referencia)}`);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cabecalho = await imagensDoCabecalho(pdf, modelo);

  // a fonte padrão do PDF não tem todos os caracteres: troca o que não couber, pra não falhar a geração
  const suportados = new Set(normal.getCharacterSet());
  const limpar = (t: string) => [...t.replace(/\s+/g, " ")].map((c) => (suportados.has(c.codePointAt(0)!) ? c : "?")).join("");

  let pagina!: PDFPage;
  let y = 0;
  const novaPagina = () => {
    pagina = pdf.addPage([LARG, ALT]);
    if (cabecalho) desenharCabecalho(pagina, cabecalho, ALT, LARG);
    y = TOPO;
  };
  const garantir = (altura: number) => {
    if (y - altura >= PE) return false;
    novaPagina();
    return true;
  };

  const texto = (t: string, x: number, base: number, o: { tam?: number; fonte?: PDFFont; cor?: RGB; direita?: number } = {}) => {
    const tam = o.tam ?? 9.5;
    const fonte = o.fonte ?? normal;
    const s = limpar(t);
    pagina.drawText(s, { x: o.direita !== undefined ? o.direita - fonte.widthOfTextAtSize(s, tam) : x, y: base, size: tam, font: fonte, color: o.cor ?? PRETO });
  };

  const quebrar = (t: string, largura: number, tam: number, fonte: PDFFont) => {
    const linhas: string[] = [];
    let atual = "";
    for (const palavra of limpar(t).split(" ")) {
      const junto = atual ? `${atual} ${palavra}` : palavra;
      if (atual && fonte.widthOfTextAtSize(junto, tam) > largura) {
        linhas.push(atual);
        atual = palavra;
      } else atual = junto;
    }
    linhas.push(atual);
    return linhas;
  };

  const retangulo = (x: number, topo: number, larg: number, alt: number, fundo?: RGB) =>
    pagina.drawRectangle({ x, y: topo - alt, width: larg, height: alt, color: fundo, borderColor: BORDA, borderWidth: 0.6 });

  const secao = (titulo: string, alturaMinima: number) => {
    garantir(alturaMinima + 22);
    y -= 15;
    texto(titulo, M, y, { tam: 11, fonte: negrito, cor: NAVY });
    y -= 6;
  };

  // Campos "rótulo em cima, valor embaixo", em linhas de uma ou duas colunas.
  const campos = (linhas: [string, string][][]) => {
    for (const colunas of linhas) {
      const larg = UTIL / colunas.length;
      const valores = colunas.map(([, v]) => quebrar(v || "–", larg - 12, 10, normal));
      const alt = 16 + Math.max(...valores.map((v) => v.length)) * 11.5;
      garantir(alt);
      colunas.forEach(([rotulo], i) => {
        const x = M + i * larg;
        retangulo(x, y, larg, alt);
        texto(rotulo, x + 6, y - 9.5, { tam: 7.5, cor: CINZA });
        valores[i].forEach((v, k) => texto(v, x + 6, y - 21 - k * 11.5, { tam: 10 }));
      });
      y -= alt;
    }
  };

  type Coluna = { titulo: string; larg: number; direita?: boolean };
  const tabela = (colunas: Coluna[], linhas: string[][], total?: string[], nota?: (linha: number, coluna: number) => string | null) => {
    const ALTURA = 14.5;
    const linha = (celulas: string[], o: { fundo?: RGB; fonte?: PDFFont; tam?: number; cor?: RGB; indice?: number; cols?: Coluna[] }) => {
      retangulo(M, y, UTIL, ALTURA, o.fundo);
      let x = M;
      celulas.forEach((c, i) => {
        const col = (o.cols ?? colunas)[i];
        const tam = o.tam ?? 9.5;
        const fonte = o.fonte ?? normal;
        if (i > 0) pagina.drawLine({ start: { x, y }, end: { x, y: y - ALTURA }, color: BORDA, thickness: 0.6 });
        let s = limpar(c);
        while (s.length > 1 && fonte.widthOfTextAtSize(s, tam) > col.larg - 10) s = `${s.slice(0, -2)}…`;
        texto(s, x + 6, y - 10.3, { tam, fonte, cor: o.cor, direita: col.direita ? x + col.larg - 6 : undefined });
        const extra = o.indice !== undefined ? nota?.(o.indice, i) : null;
        if (extra) texto(extra, x + 10 + fonte.widthOfTextAtSize(s, tam), y - 10.3, { tam: 7.5, cor: CINZA });
        x += col.larg;
      });
      y -= ALTURA;
    };
    const titulos = () => linha(colunas.map((c) => c.titulo), { fundo: FUNDO, fonte: negrito, tam: 7.8, cor: CINZA });
    garantir(ALTURA * 2);
    titulos();
    linhas.forEach((l, i) => {
      if (garantir(ALTURA)) titulos();
      linha(l, { indice: i });
    });
    if (total) {
      if (garantir(ALTURA)) titulos();
      // no total, o rótulo ocupa também as colunas vazias ao lado dele
      let juntas = 1;
      while (juntas < total.length && !total[juntas]) juntas++;
      const primeira = { titulo: "", larg: colunas.slice(0, juntas).reduce((s, c) => s + c.larg, 0) };
      linha([total[0], ...total.slice(juntas)], { fundo: FUNDO, fonte: negrito, cols: [primeira, ...colunas.slice(juntas)] });
    }
  };

  novaPagina();
  const loc = d.locacao!;
  const c = d.composicao;

  y -= 6;
  texto("Demonstrativo de Repasse", M, y - 8, { tam: 17, fonte: negrito, cor: NAVY });
  texto(`Referência: ${mesPorExtenso(c.referencia)}`, 0, y - 8, { tam: 10.5, fonte: negrito, direita: LARG - M });
  texto("JV Serviços de Engenharia, Consultoria e Negócios Imobiliários Ltda · CNPJ 30.902.268/0001-80 · CRECI 2648-J", M, y - 21, { tam: 7.8, cor: CINZA });
  y -= 27;
  pagina.drawLine({ start: { x: M, y }, end: { x: LARG - M, y }, color: NAVY, thickness: 1.2 });

  secao("Locação", 90);
  campos([
    [["Locador(a)", loc.locador], ["Locatário(a)", loc.locatario]],
    [["Imóvel", loc.imovel]],
    [["Data do contrato", loc.dataContrato ? formatDataCalendario(loc.dataContrato) : ""], ["Tipo de repasse", loc.tipoRepasse]]
  ]);

  const linhas = linhasDoDemonstrativo(c.itens);
  const t = totais(c.itens);
  const valorOuTraco = (v: number) => (v ? formatMoeda(v) : "–");
  secao("Valores", 60);
  tabela(
    [{ titulo: "Descrição", larg: UTIL - 220 }, { titulo: "Somar (+)", larg: 110, direita: true }, { titulo: "Diminuir (–)", larg: 110, direita: true }],
    linhas.map((i) => [i.descricao, valorOuTraco(i.somar), valorOuTraco(i.diminuir)]),
    ["Totais", formatMoeda(t.somar), formatMoeda(t.diminuir)],
    (l, col) => (col === 0 && linhas[l].descricao === TAXA_ADM && d.taxaPercentual ? `(${d.taxaPercentual}%)` : null)
  );
  garantir(22);
  pagina.drawRectangle({ x: M, y: y - 22, width: UTIL, height: 22, color: NAVY });
  texto(`Valor líquido ${d.pagamento.pago ? "repassado" : "a repassar"} (somar – diminuir)`, M + 8, y - 14.8, { tam: 11, fonte: negrito, cor: BRANCO });
  texto(formatMoeda(t.liquido), 0, y - 14.8, { tam: 12, fonte: negrito, cor: BRANCO, direita: LARG - M - 8 });
  y -= 22;

  secao("Pagamento", 29);
  tabela(
    [{ titulo: d.pagamento.pago ? "Data" : "Previsto para", larg: 160 }, { titulo: "Forma", larg: UTIL - 270 }, { titulo: "Valor", larg: 110, direita: true }],
    [[formatDataCalendario(d.pagamento.data), c.forma || "–", formatMoeda(d.pagamento.valor)]]
  );

  secao("Conta para crédito", 55);
  campos([
    [["Titular", c.conta.titular], ["Banco", c.conta.banco]],
    [["Agência / conta", [c.conta.agencia, c.conta.conta].filter(Boolean).join(" / ")], [c.conta.tipo_pix ? `Chave PIX (${c.conta.tipo_pix.toLowerCase()})` : "Chave PIX", c.conta.pix]]
  ]);

  if (d.historico.length) {
    secao("Total pago a cada mês", 45);
    const ultimo = d.historico[d.historico.length - 1];
    tabela(
      [
        { titulo: "Mês do pagamento", larg: 120 },
        { titulo: "Referente a", larg: UTIL - 320 },
        { titulo: "Pago no mês", larg: 100, direita: true },
        { titulo: "Total acumulado", larg: 100, direita: true }
      ],
      d.historico.map((h) => [mesPorExtenso(h.mes), h.referente, formatMoeda(h.valor), formatMoeda(h.acumulado)]),
      [`Total pago até ${formatDataCalendario(d.emissao)}`, "", "", formatMoeda(ultimo.acumulado)]
    );
  }

  const notas = [
    c.observacao,
    d.pagamento.pago ? `Conta de origem: ${CONTA_ORIGEM}. O comprovante bancário acompanha este demonstrativo.` : "Repasse ainda não efetuado."
  ].filter(Boolean);
  y -= 6;
  for (const nota of notas) {
    for (const l of quebrar(nota, UTIL, 8, normal)) {
      garantir(11);
      y -= 11;
      texto(l, M, y, { tam: 8, cor: CINZA });
    }
  }

  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    pagina = p;
    pagina.drawLine({ start: { x: M, y: 34 }, end: { x: LARG - M, y: 34 }, color: BORDA, thickness: 0.6 });
    texto(`Identificado da Locação ${loc.codigo} · Emitido em ${formatDataCalendario(d.emissao)}`, M, 23, { tam: 7.5, cor: CINZA });
    texto(`Página ${i + 1} de ${paginas.length}`, 0, 23, { tam: 7.5, cor: CINZA, direita: LARG - M });
  });

  return Buffer.from(await pdf.save());
}
