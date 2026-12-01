import PizZip from "pizzip";

// Retoques no .docx do contrato já preenchido: faixa de MINUTA, cláusula de ajustes adicionais e linha de verificação.
// Mexe só no XML do documento e falha em voz alta se não achar o ponto de inserção (nunca descarta um ajuste em silêncio).

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const desesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

type Par = { ini: number; fim: number; xml: string; texto: string };

function paragrafos(xml: string): Par[] {
  const out: Par[] = [];
  const re = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const texto = desesc([...m[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join(""));
    out.push({ ini: m.index, fim: m.index + m[0].length, xml: m[0], texto });
  }
  return out;
}

// Parágrafo novo com o mesmo estilo (recuo, alinhamento, fonte) de um parágrafo do próprio contrato.
function comEstiloDe(modelo: string, texto: string): string {
  const pPr = modelo.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  const rPr = modelo.match(/<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/)?.[1] ?? "";
  return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`;
}

function livre(texto: string, opcoes: { negrito?: boolean; cor?: string; tamanho: number }): string {
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="120"/></w:pPr><w:r><w:rPr>${opcoes.negrito ? "<w:b/>" : ""}${opcoes.cor ? `<w:color w:val="${opcoes.cor}"/>` : ""}<w:sz w:val="${opcoes.tamanho}"/></w:rPr><w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`;
}

export function retocarContrato(
  docx: Buffer,
  opcoes: { faixa?: string; clausulasAdicionais?: string[]; verificacao: string }
): Buffer {
  const zip = new PizZip(docx);
  const arquivo = zip.file("word/document.xml");
  if (!arquivo) throw new Error("O modelo do contrato está sem o corpo do documento.");
  let xml = arquivo.asText();

  // 1) cláusula de ajustes adicionais, logo depois do Foro (antes da data e das assinaturas)
  const adicionais = (opcoes.clausulasAdicionais ?? []).map((c) => c.trim()).filter(Boolean);
  if (adicionais.length > 0) {
    const pars = paragrafos(xml);
    const foro = pars.find((p) => p.texto.includes("Fica eleito o foro da comarca"));
    const titulo = pars.filter((p) => /^CL[ÁA]USULA\s+23/i.test(p.texto.trim())).at(-1);
    if (!foro || !titulo) throw new Error("Não achei o ponto do contrato onde entram as cláusulas adicionais (Foro). Avise o suporte antes de gerar.");
    const novos = [comEstiloDe(titulo.xml, "CLÁUSULA 24ª — DAS CLÁUSULAS ADICIONAIS E AJUSTES"), ...adicionais.map((c, i) => comEstiloDe(foro.xml, `24.${i + 1}. ${c}`))].join("");
    xml = xml.slice(0, foro.fim) + novos + xml.slice(foro.fim);
  }

  // 2) faixa no topo (só minuta)
  if (opcoes.faixa) {
    const corpo = xml.match(/<w:body>/);
    if (!corpo || corpo.index === undefined) throw new Error("O modelo do contrato está sem o corpo do documento.");
    const pos = corpo.index + corpo[0].length;
    xml = xml.slice(0, pos) + livre(opcoes.faixa, { negrito: true, cor: "C00000", tamanho: 24 }) + xml.slice(pos);
  }

  // 3) linha de verificação no fim
  const sect = xml.lastIndexOf("<w:sectPr");
  const pos = sect >= 0 ? sect : xml.lastIndexOf("</w:body>");
  if (pos < 0) throw new Error("O modelo do contrato está sem o corpo do documento.");
  xml = xml.slice(0, pos) + livre(opcoes.verificacao, { cor: "808080", tamanho: 16 }) + xml.slice(pos);

  zip.file("word/document.xml", xml);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}
