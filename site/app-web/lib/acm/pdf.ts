import { PDFDocument, PDFString, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { arquivosDoCabecalho } from "@/lib/contratos/pdf";
import { ROTULO_BASE, valorPorM2, type Base, type Sugestao } from "@/lib/acm/calculo";
import { formatDataCalendario, formatMoeda, formatTelefone } from "@/lib/format";

// PDF do estudo de mercado, em páginas deitadas (16:9) para apresentar ao proprietário.
export type ImovelDoPdf = {
  endereco: string;
  tipo: string | null;
  area_total: number | null;
  area_construida: number | null;
  dormitorios: number | null;
  suites: number | null;
  banheiros: number | null;
  vagas: number | null;
};
export type AmostraDoPdf = ImovelDoPdf & {
  titulo: string | null;
  anunciado_por: string | null;
  anunciado_em: string | null;
  valor: number;
  valor_tipo: string;
  condominio: number | null;
  iptu: number | null;
  ano_construcao: number | null;
  observacoes: string | null;
  url: string | null;
  foto: Buffer | null;
};
export type EstudoDoPdf = {
  imovel: ImovelDoPdf & { foto: Buffer | null; proprietario: string | null; valorPretendido: number | null };
  base: Base;
  sugestoes: Sugestao[];
  amostras: AmostraDoPdf[];
  conclusao: string;
  // sem corretor, o estudo sai em nome da empresa
  corretor: { nome: string; funcao: string | null; creci: string | null; telefone: string | null; email: string | null; foto: Buffer | null } | null;
  emissao: Date;
};

const W = 961;
const H = 541;
const NAVY = rgb(0, 14 / 255, 53 / 255);
const AZUL = rgb(0, 0.26, 1);
const VERMELHO = rgb(0.86, 0.11, 0.18);
const VERDE = rgb(0.06, 0.6, 0.4);
const LARANJA = rgb(0.92, 0.55, 0.1);
const ARDOSIA = rgb(0.45, 0.52, 0.64);
const PRETO = rgb(0.1, 0.11, 0.13);
const CINZA = rgb(0.42, 0.45, 0.5);
const FUNDO = rgb(0.95, 0.96, 0.98);
const BRANCO = rgb(1, 1, 1);
const CLARO = rgb(0.78, 0.82, 0.9);

const EMPRESA = "Imóveis RE/MAX Engimob";
const DADOS_EMPRESA = "JV Serviços de Engenharia, Consultoria e Negócios Imobiliários Ltda · CNPJ 30.902.268/0001-80 · CRECI 2648-J";

const m2 = (v: number | null) => (v ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m²` : "—");
const qtd = (v: number | null) => (v === null || v === undefined ? "—" : String(v));

export async function gerarEstudoPdf(d: EstudoDoPdf, modelo: Buffer): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Estudo de Mercado - ${d.imovel.endereco}`);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const arquivos = arquivosDoCabecalho(modelo);
  const balao = arquivos ? await pdf.embedPng(arquivos.logo) : null;
  const marca = arquivos ? await pdf.embedPng(arquivos.marca) : null;
  const imagem = async (b: Buffer | null) => (b ? pdf.embedJpg(b).catch(() => null) : null);

  // a fonte padrão do PDF não tem todos os caracteres (emoji, por exemplo): tira o que não couber
  const suportados = new Set(normal.getCharacterSet());
  const limpar = (t: string) => [...t.replace(/\s+/g, " ")].filter((c) => suportados.has(c.codePointAt(0)!)).join("").trim();

  let p!: PDFPage;
  const nova = (fundo: RGB = BRANCO) => {
    p = pdf.addPage([W, H]);
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: fundo });
  };
  type Op = { tam?: number; fonte?: PDFFont; cor?: RGB; centro?: number; direita?: number };
  const texto = (t: string, x: number, y: number, o: Op = {}) => {
    const tam = o.tam ?? 12;
    const fonte = o.fonte ?? normal;
    const s = limpar(t);
    const larg = fonte.widthOfTextAtSize(s, tam);
    p.drawText(s, { x: o.direita !== undefined ? o.direita - larg : o.centro !== undefined ? o.centro - larg / 2 : x, y, size: tam, font: fonte, color: o.cor ?? PRETO });
  };
  const quebrar = (t: string, largura: number, tam: number, fonte: PDFFont) => {
    const linhas: string[] = [];
    for (const paragrafo of t.split(/\n+/)) {
      let atual = "";
      for (const palavra of limpar(paragrafo).split(" ")) {
        let pal = palavra;
        while (fonte.widthOfTextAtSize(pal, tam) > largura) pal = pal.slice(0, -1);
        const junto = atual ? `${atual} ${pal}` : pal;
        if (atual && fonte.widthOfTextAtSize(junto, tam) > largura) {
          linhas.push(atual);
          atual = pal;
        } else atual = junto;
      }
      if (atual) linhas.push(atual);
    }
    return linhas;
  };
  // escreve um parágrafo de cima para baixo e devolve onde parou
  const paragrafo = (t: string, x: number, topo: number, largura: number, o: Op & { entre?: number; max?: number } = {}) => {
    const tam = o.tam ?? 12;
    const entre = o.entre ?? tam * 1.45;
    let linhas = quebrar(t, largura, tam, o.fonte ?? normal);
    if (o.max && linhas.length > o.max) linhas = [...linhas.slice(0, o.max - 1), `${linhas[o.max - 1]}…`];
    linhas.forEach((l, i) => texto(l, x, topo - tam - i * entre, { ...o, centro: o.centro }));
    return topo - linhas.length * entre;
  };
  const caixa = (x: number, y: number, larg: number, alt: number, cor: RGB) => p.drawRectangle({ x, y, width: larg, height: alt, color: cor });
  // preenche a moldura toda, cortando o que sobrar
  const foto = (img: PDFImage, x: number, y: number, larg: number, alt: number) => {
    const escala = Math.max(larg / img.width, alt / img.height);
    const w = img.width * escala;
    const h = img.height * escala;
    p.pushOperators(pushGraphicsState(), rectangle(x, y, larg, alt), clip(), endPath());
    p.drawImage(img, { x: x - (w - larg) / 2, y: y - (h - alt) / 2, width: w, height: h });
    p.pushOperators(popGraphicsState());
  };
  const semFoto = (x: number, y: number, larg: number, alt: number) => {
    caixa(x, y, larg, alt, FUNDO);
    texto("Sem foto", 0, y + alt / 2 - 5, { tam: 13, cor: CINZA, centro: x + larg / 2 });
  };
  const link = (url: string, x: number, y: number, larg: number, alt: number) => {
    const anot = pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, y, x + larg, y + alt], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } });
    p.node.addAnnot(pdf.context.register(anot));
  };
  const listras = () => {
    for (let i = 0; i < 6; i++) {
      p.drawLine({ start: { x: W - 190 + i * 34, y: H - 110 }, end: { x: W - 135 + i * 34, y: H }, thickness: 1.4, color: AZUL });
      p.drawLine({ start: { x: -20 + i * 34, y: 0 }, end: { x: 35 + i * 34, y: 110 }, thickness: 1.4, color: AZUL });
    }
  };
  // a imagem da marca é quadrada, com o texto na faixa do meio
  const desenharMarca = (x: number, y: number, larg: number) => {
    if (marca) p.drawImage(marca, { x, y: y - larg * 0.2, width: larg, height: larg });
    else texto(EMPRESA, x, y + 20, { tam: 14, fonte: negrito, cor: BRANCO });
  };
  const titulo = (t: string, sub?: string) => {
    nova();
    caixa(0, H - 78, W, 78, NAVY);
    caixa(0, H - 82, W, 4, VERMELHO);
    texto(t, 48, H - (sub ? 42 : 48), { tam: 24, fonte: negrito, cor: BRANCO });
    if (sub) texto(sub, 48, H - 63, { tam: 11, cor: CLARO });
    if (balao) p.drawImage(balao, { x: W - 96, y: H - 74, width: 70, height: 70 });
  };

  const contato = d.corretor ? [d.corretor.creci ? `CRECI ${d.corretor.creci}` : d.corretor.funcao, d.corretor.telefone ? formatTelefone(d.corretor.telefone) : null, d.corretor.email].filter((x): x is string => !!x) : ["CRECI 2648-J"];
  const fotoCorretor = await imagem(d.corretor?.foto ?? null);

  // 1. capa
  nova(NAVY);
  listras();
  if (balao) p.drawImage(balao, { x: 40, y: H - 170, width: 140, height: 140 });
  texto("ESTUDO DE", 58, 308, { tam: 50, fonte: negrito, cor: BRANCO });
  texto("MERCADO", 58, 252, { tam: 50, fonte: negrito, cor: BRANCO });
  caixa(60, 234, 90, 5, VERMELHO);
  const yEnd = paragrafo(d.imovel.endereco, 58, 220, 500, { tam: 16, fonte: negrito, cor: BRANCO, max: 3 });
  paragrafo("Análise comparativa com imóveis semelhantes, anunciados ou vendidos na região, para apoiar a definição do preço.", 58, yEnd - 8, 470, { tam: 11.5, cor: CLARO });
  const cx = 770;
  if (fotoCorretor) {
    caixa(cx - 89, 281, 178, 178, BRANCO);
    foto(fotoCorretor, cx - 85, 285, 170, 170);
  }
  const yNome = paragrafo(d.corretor?.nome ?? EMPRESA, 0, fotoCorretor ? 268 : 320, 320, { tam: 16, fonte: negrito, cor: BRANCO, centro: cx, max: 2 });
  contato.forEach((l, i) => texto(l, 0, yNome - 12 - i * 15, { tam: 11, cor: CLARO, centro: cx }));
  desenharMarca(cx - 85, 40, 170);
  texto(`Emitido em ${formatDataCalendario(d.emissao)}`, 0, 16, { tam: 9, cor: CLARO, centro: W / 2 });

  // 2. preço x tempo de venda
  titulo("O preço define o tempo de venda");
  const degraus: [string, string, RGB][] = [
    ["Acima do mercado", "Poucas visitas, o anúncio envelhece e as propostas não vêm.", VERMELHO],
    ["De mercado", "Alinhado com imóveis parecidos: visitas e propostas no ritmo normal.", LARANJA],
    ["Competitivo", "Chama atenção, gera mais visitas e mais poder de negociação.", VERDE],
    ["Abaixo do mercado", "Vende depressa, mas pode deixar dinheiro na mesa.", AZUL]
  ];
  degraus.forEach(([nome, desc, cor], i) => {
    const x = 48 + i * 219;
    caixa(x, 300, 207, 130, FUNDO);
    caixa(x, 426, 207, 5, cor);
    texto(nome, x + 14, 400, { tam: 15, fonte: negrito, cor });
    paragrafo(desc, x + 14, 388, 180, { tam: 11.5, cor: PRETO });
  });
  caixa(48, 272, 864, 3, NAVY);
  texto("MAIOR TEMPO DE VENDA", 48, 255, { tam: 10, fonte: negrito, cor: VERMELHO });
  texto("MENOR TEMPO DE VENDA", 0, 255, { tam: 10, fonte: negrito, cor: VERDE, direita: 912 });
  [
    "Os primeiros dias de anúncio concentram o maior interesse de quem está procurando.",
    "Imóvel parado por muito tempo costuma sair por menos do que valia no começo.",
    "O banco financia pelo valor da avaliação dele, não pelo preço pedido.",
    "Ajustar o preço cedo custa menos do que insistir em um valor fora da realidade."
  ].forEach((t, i) => {
    caixa(50, 206 - i * 38, 8, 8, VERMELHO);
    texto(t, 70, 205 - i * 38, { tam: 13.5 });
  });

  // 3. metodologia
  titulo("Metodologia");
  [
    ["Coleta de dados", "Anúncios dos portais e negócios registrados pela imobiliária."],
    ["Seleção das amostras", "Imóveis com tipo, região e tamanho parecidos com o avaliado."],
    ["Análise comparativa", "Preço por metro quadrado de cada amostra, na mesma base de área."],
    ["Oferta e procura", "Quanto há de imóvel semelhante disponível e como o comprador tem reagido."],
    ["Fatores próprios", "Conservação, posição, acabamento e documentação ajustam a leitura final."]
  ].forEach(([nome, desc], i) => {
    const x = 48 + i * 175;
    caixa(x, 130, 164, 270, FUNDO);
    caixa(x, 336, 44, 44, NAVY);
    texto(String(i + 1), 0, 350, { tam: 20, fonte: negrito, cor: BRANCO, centro: x + 22 });
    const y = paragrafo(nome, x + 12, 316, 140, { tam: 15, fonte: negrito, cor: NAVY });
    paragrafo(desc, x + 12, y - 10, 140, { tam: 12, cor: PRETO });
  });

  const ficha = async (im: ImovelDoPdf & { foto: Buffer | null }, linhas: [string, string][], url: string | null) => {
    const img = await imagem(im.foto);
    if (img) foto(img, 40, 40, 420, 400);
    else semFoto(40, 40, 420, 400);
    let y = 440;
    for (const [rotulo, valor] of linhas) {
      if (!valor || valor === "—") continue;
      texto(rotulo.toUpperCase(), 490, y - 8, { tam: 8.5, fonte: negrito, cor: CINZA });
      const ate = paragrafo(valor, 490, y - 12, 430, { tam: 13, max: 2, entre: 16 });
      y = ate - 11;
      if (y < 70) break;
    }
    if (url) {
      texto("Ver o anúncio", 490, 44, { tam: 11, fonte: negrito, cor: AZUL });
      link(url, 490, 40, 90, 16);
      texto(new URL(url).hostname.replace(/^www\./, ""), 580, 44, { tam: 10, cor: CINZA });
    }
  };
  const areas = (x: ImovelDoPdf) => [x.area_construida ? `Construída ${m2(x.area_construida)}` : "", x.area_total ? `Total ${m2(x.area_total)}` : ""].filter(Boolean).join("   ·   ");
  const comodos = (x: ImovelDoPdf) =>
    ([["dormitório(s)", x.dormitorios], ["suíte(s)", x.suites], ["banheiro(s)", x.banheiros], ["vaga(s)", x.vagas]] as const).filter(([, v]) => v !== null && v !== undefined).map(([n, v]) => `${v} ${n}`).join("   ·   ");

  // 4. imóvel em avaliação
  titulo("Imóvel em avaliação");
  const porM2Pretendido = d.imovel.valorPretendido ? valorPorM2({ ...d.imovel, valor: d.imovel.valorPretendido }, d.base) : null;
  await ficha(
    d.imovel,
    [
      ["Endereço", d.imovel.endereco],
      ["Proprietário", d.imovel.proprietario ?? ""],
      ["Tipo", d.imovel.tipo ?? ""],
      ["Área", areas(d.imovel)],
      ["Cômodos", comodos(d.imovel)],
      ["Valor pretendido", d.imovel.valorPretendido ? formatMoeda(d.imovel.valorPretendido) : ""],
      [`Valor por m² (${ROTULO_BASE[d.base].toLowerCase()})`, porM2Pretendido ? formatMoeda(porM2Pretendido) : ""]
    ],
    null
  );

  // 5. uma página por amostra
  for (const [i, a] of d.amostras.entries()) {
    titulo(`Amostra ${i + 1}`, a.titulo ?? undefined);
    const porM2 = valorPorM2(a, d.base);
    await ficha(
      a,
      [
        ["Endereço", a.endereco],
        [a.valor_tipo === "vendido" ? "Valor da venda" : "Valor anunciado", formatMoeda(a.valor)],
        [`Valor por m² (${ROTULO_BASE[d.base].toLowerCase()})`, porM2 ? formatMoeda(porM2) : ""],
        ["Tipo", a.tipo ?? ""],
        ["Área", areas(a)],
        ["Cômodos", comodos(a)],
        ["Anunciado por", [a.anunciado_por, a.anunciado_em ? `em ${formatDataCalendario(new Date(`${a.anunciado_em}T12:00:00Z`))}` : ""].filter(Boolean).join(" ")],
        ["Ano de construção", a.ano_construcao ? String(a.ano_construcao) : ""],
        ["Condomínio e IPTU", [a.condominio ? `Condomínio ${formatMoeda(a.condominio)}` : "", a.iptu ? `IPTU ${formatMoeda(a.iptu)}` : ""].filter(Boolean).join("   ·   ")],
        ["Observações", a.observacoes ?? ""]
      ],
      a.url
    );
  }

  // 6. resumo comparativo
  const colunas: [string, number, boolean][] = [["Imóvel", 410, false], ["Á. constr.", 74, true], ["Á. total", 74, true], ["Dorm.", 42, true], ["Banh.", 42, true], ["Vagas", 42, true], ["Valor", 104, true], ["Valor/m²", 76, true]];
  for (let inicio = 0; inicio < d.amostras.length; inicio += 6) {
    titulo("Resumo comparativo");
    let x = 48;
    for (const [nome, larg, dir] of colunas) {
      texto(nome, x, 436, { tam: 10, fonte: negrito, cor: NAVY, direita: dir ? x + larg - 4 : undefined });
      x += larg;
    }
    caixa(48, 428, 864, 1.5, NAVY);
    for (const [n, a] of d.amostras.slice(inicio, inicio + 6).entries()) {
      const y = 370 - n * 62;
      if (n % 2 === 0) caixa(48, y, 864, 56, FUNDO);
      const img = await imagem(a.foto);
      if (img) foto(img, 54, y + 6, 58, 44);
      else semFoto(54, y + 6, 58, 44);
      texto(`Amostra ${inicio + n + 1}`, 120, y + 40, { tam: 10, fonte: negrito, cor: VERMELHO });
      paragrafo(a.endereco, 120, y + 36, 330, { tam: 9.5, max: 2, entre: 12 });
      const porM2 = valorPorM2(a, d.base);
      const valores = [m2(a.area_construida), m2(a.area_total), qtd(a.dormitorios), qtd(a.banheiros), qtd(a.vagas), formatMoeda(a.valor), porM2 ? formatMoeda(porM2) : "—"];
      let cx2 = 48 + colunas[0][1];
      valores.forEach((v, k) => {
        texto(v, 0, y + 24, { tam: 10, direita: cx2 + colunas[k + 1][1] - 4 });
        cx2 += colunas[k + 1][1];
      });
    }
  }

  // 7. valor sugerido
  titulo("Valor sugerido para a venda", `Preço por metro quadrado na base ${ROTULO_BASE[d.base].toLowerCase()}`);
  const cores: Record<string, RGB> = { otimista: LARANJA, mercado: VERDE, competitivo: AZUL };
  const mostradas = d.sugestoes.filter((s) => s.mostrar);
  const largura = mostradas.length ? (864 - (mostradas.length - 1) * 14) / mostradas.length : 0;
  mostradas.forEach((s, i) => {
    const x = 48 + i * (largura + 14);
    caixa(x, 328, largura, 112, FUNDO);
    caixa(x, 436, largura, 5, cores[s.id]);
    texto(s.rotulo, 0, 414, { tam: 13, fonte: negrito, cor: cores[s.id], centro: x + largura / 2 });
    texto(formatMoeda(s.total), 0, 382, { tam: 27, fonte: negrito, cor: NAVY, centro: x + largura / 2 });
    texto(`${formatMoeda(s.m2)} por m²`, 0, 364, { tam: 10.5, cor: CINZA, centro: x + largura / 2 });
    texto(s.texto, 0, 342, { tam: mostradas.length > 2 ? 8.5 : 10, cor: PRETO, centro: x + largura / 2 });
  });
  const barras: [string, number, RGB, boolean][] = [
    ...mostradas.map((s): [string, number, RGB, boolean] => [s.rotulo, s.m2, cores[s.id], true]),
    ...d.amostras.map((a, i): [string, number, RGB, boolean] => [`Amostra ${i + 1}`, valorPorM2(a, d.base) ?? 0, ARDOSIA, false]).filter((b) => b[1] > 0)
  ];
  if (barras.length) {
    const maior = Math.max(...barras.map((b) => b[1]));
    const passo = Math.min(24, 290 / barras.length);
    barras.forEach(([nome, v, cor, forte], i) => {
      const y = 306 - (i + 1) * passo;
      const tam = Math.min(10, passo * 0.6);
      texto(nome, 0, y + passo * 0.25, { tam, fonte: forte ? negrito : normal, direita: 178 });
      caixa(186, y + passo * 0.15, Math.max(2, (v / maior) * 640), passo * 0.65, cor);
      texto(formatMoeda(v), 186 + (v / maior) * 640 + 8, y + passo * 0.25, { tam, fonte: forte ? negrito : normal, cor: CINZA });
    });
  }

  // 8. conclusão
  if (d.conclusao.trim()) {
    const linhas = quebrar(d.conclusao, 830, 14, normal);
    for (let i = 0; i < linhas.length; i += 17) {
      titulo("Conclusão do estudo");
      linhas.slice(i, i + 17).forEach((l, k) => texto(l, 64, 420 - k * 22, { tam: 14 }));
    }
  }

  // 9. contracapa
  nova(NAVY);
  listras();
  if (balao) p.drawImage(balao, { x: W / 2 - 100, y: 250, width: 200, height: 200 });
  desenharMarca(W / 2 - 130, 110, 260);
  texto([d.corretor?.nome, ...contato].filter(Boolean).join("  ·  "), 0, 78, { tam: 12, cor: BRANCO, centro: W / 2 });
  texto(DADOS_EMPRESA, 0, 20, { tam: 8.5, cor: CLARO, centro: W / 2 });

  return pdf.save();
}
