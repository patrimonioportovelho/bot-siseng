import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { desenharCabecalho, imagensDoCabecalho } from "@/lib/contratos/pdf";

// Documento A4 no padrão da imobiliária (faixa azul com o logo, seções, tabelas e rodapé), usado pelo demonstrativo
// e pelo relatório de repasses.

export const LARG = 595.28;
const ALT = 841.89;
export const M = 45;
export const UTIL = LARG - 2 * M;
const TOPO = ALT - 98; // abaixo da faixa azul do cabeçalho
const PE = 46;

const NAVY = rgb(0, 14 / 255, 53 / 255);
const PRETO = rgb(0.1, 0.11, 0.13);
const CINZA = rgb(0.42, 0.45, 0.5);
const BORDA = rgb(0.8, 0.82, 0.86);
const FUNDO = rgb(0.95, 0.96, 0.98);
const BRANCO = rgb(1, 1, 1);

export const EMPRESA = "JV Serviços de Engenharia, Consultoria e Negócios Imobiliários Ltda · CNPJ 30.902.268/0001-80 · CRECI 2648-J";

export type Coluna = { titulo: string; larg: number; direita?: boolean };
export type OpcoesTabela = {
  total?: string[];
  nota?: (linha: number, coluna: number) => string | null; // texto cinza pequeno ao lado do valor da célula
  detalhe?: (linha: number) => string | null; // texto que quebra, embaixo da linha
};

export async function criarDocumento(modelo: Buffer, tituloPdf: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(tituloPdf);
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

  novaPagina();

  return {
    titulo(titulo: string, direita: string) {
      y -= 6;
      texto(titulo, M, y - 8, { tam: 17, fonte: negrito, cor: NAVY });
      texto(direita, 0, y - 8, { tam: 10.5, fonte: negrito, direita: LARG - M });
      texto(EMPRESA, M, y - 21, { tam: 7.8, cor: CINZA });
      y -= 27;
      pagina.drawLine({ start: { x: M, y }, end: { x: LARG - M, y }, color: NAVY, thickness: 1.2 });
    },

    secao(titulo: string, alturaMinima: number) {
      garantir(alturaMinima + 22);
      y -= 15;
      texto(titulo, M, y, { tam: 11, fonte: negrito, cor: NAVY });
      y -= 6;
    },

    // Campos "rótulo em cima, valor embaixo", em linhas de uma ou duas colunas.
    campos(linhas: [string, string][][]) {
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
    },

    tabela(colunas: Coluna[], linhas: string[][], o: OpcoesTabela = {}) {
      const ALTURA = 14.5;
      const linha = (celulas: string[], p: { fundo?: RGB; fonte?: PDFFont; tam?: number; cor?: RGB; indice?: number; cols?: Coluna[] }) => {
        retangulo(M, y, UTIL, ALTURA, p.fundo);
        let x = M;
        celulas.forEach((c, i) => {
          const col = (p.cols ?? colunas)[i];
          const tam = p.tam ?? 9.5;
          const fonte = p.fonte ?? normal;
          if (i > 0) pagina.drawLine({ start: { x, y }, end: { x, y: y - ALTURA }, color: BORDA, thickness: 0.6 });
          let s = limpar(c);
          while (s.length > 1 && fonte.widthOfTextAtSize(s, tam) > col.larg - 10) s = `${s.slice(0, -2)}…`;
          texto(s, x + 6, y - 10.3, { tam, fonte, cor: p.cor, direita: col.direita ? x + col.larg - 6 : undefined });
          const extra = p.indice !== undefined ? o.nota?.(p.indice, i) : null;
          if (extra) texto(extra, x + 10 + fonte.widthOfTextAtSize(s, tam), y - 10.3, { tam: 7.5, cor: CINZA });
          x += col.larg;
        });
        y -= ALTURA;
      };
      const titulos = () => linha(colunas.map((c) => c.titulo), { fundo: FUNDO, fonte: negrito, tam: 7.8, cor: CINZA });
      garantir(ALTURA * 2);
      titulos();
      linhas.forEach((l, i) => {
        const detalhe = o.detalhe?.(i);
        const partes = detalhe ? quebrar(detalhe, UTIL - 12, 8, normal) : [];
        const altDetalhe = partes.length ? partes.length * 10 + 5 : 0;
        // a linha e o seu detalhe ficam sempre na mesma página
        if (garantir(ALTURA + altDetalhe)) titulos();
        linha(l, { indice: i });
        if (altDetalhe) {
          retangulo(M, y, UTIL, altDetalhe);
          partes.forEach((p, k) => texto(p, M + 6, y - 9.5 - k * 10, { tam: 8, cor: CINZA }));
          y -= altDetalhe;
        }
      });
      if (o.total) {
        if (garantir(ALTURA)) titulos();
        // no total, o rótulo ocupa também as colunas vazias ao lado dele
        let juntas = 1;
        while (juntas < o.total.length && !o.total[juntas]) juntas++;
        const primeira = { titulo: "", larg: colunas.slice(0, juntas).reduce((s, c) => s + c.larg, 0) };
        linha([o.total[0], ...o.total.slice(juntas)], { fundo: FUNDO, fonte: negrito, cols: [primeira, ...colunas.slice(juntas)] });
      }
    },

    // Texto corrido justificado, com espaçamento 1,5 (cartas e comunicados).
    paragrafo(conteudo: string) {
      const tam = 10.5;
      const linhas = quebrar(conteudo, UTIL, tam, normal);
      y -= 8;
      linhas.forEach((linha, i) => {
        garantir(16);
        y -= 16;
        const palavras = linha.split(" ");
        if (i === linhas.length - 1 || palavras.length < 2) return texto(linha, M, y, { tam });
        const sobra = (UTIL - palavras.reduce((s, p) => s + normal.widthOfTextAtSize(p, tam), 0)) / (palavras.length - 1);
        let x = M;
        for (const p of palavras) {
          texto(p, x, y, { tam });
          x += normal.widthOfTextAtSize(p, tam) + sobra;
        }
      });
    },

    assinatura(nome: string, papel: string) {
      garantir(70);
      y -= 55;
      pagina.drawLine({ start: { x: LARG / 2 - 130, y }, end: { x: LARG / 2 + 130, y }, color: PRETO, thickness: 0.7 });
      const centro = (t: string, base: number, tam: number, fonte: PDFFont) => texto(t, LARG / 2 - fonte.widthOfTextAtSize(limpar(t), tam) / 2, base, { tam, fonte });
      centro(nome, y - 13, 9.5, negrito);
      centro(papel, y - 25, 8.5, normal);
      y -= 25;
    },

    // Faixa de destaque com o valor final.
    barra(rotulo: string, valor: string) {
      garantir(22);
      pagina.drawRectangle({ x: M, y: y - 22, width: UTIL, height: 22, color: NAVY });
      texto(rotulo, M + 8, y - 14.8, { tam: 11, fonte: negrito, cor: BRANCO });
      texto(valor, 0, y - 14.8, { tam: 12, fonte: negrito, cor: BRANCO, direita: LARG - M - 8 });
      y -= 22;
    },

    notas(notas: string[]) {
      y -= 6;
      for (const nota of notas.filter(Boolean)) {
        for (const l of quebrar(nota, UTIL, 8, normal)) {
          garantir(11);
          y -= 11;
          texto(l, M, y, { tam: 8, cor: CINZA });
        }
      }
    },

    async salvar(identificacao: string) {
      const paginas = pdf.getPages();
      paginas.forEach((p, i) => {
        pagina = p;
        pagina.drawLine({ start: { x: M, y: 34 }, end: { x: LARG - M, y: 34 }, color: BORDA, thickness: 0.6 });
        texto(identificacao, M, 23, { tam: 7.5, cor: CINZA });
        texto(`Página ${i + 1} de ${paginas.length}`, 0, 23, { tam: 7.5, cor: CINZA, direita: LARG - M });
      });
      return Buffer.from(await pdf.save());
    }
  };
}
