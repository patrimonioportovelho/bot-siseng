// Lê os dados de um anúncio (de qualquer portal) a partir do que a própria página mostra: dados estruturados,
// metadados e o texto. Arquivo puro: usado no servidor (link) e no navegador (texto colado e botão de captura).
export type PaginaDeAnuncio = { url?: string; titulo?: string; foto?: string; descricao?: string; ld?: string[]; texto?: string };

export type DadosDoAnuncio = {
  url: string;
  titulo: string;
  tipo_imovel: string; // uma das opções de TIPOS_AMOSTRA, ou vazio
  endereco: string;
  anunciado_por: string;
  anunciado_em: string; // AAAA-MM-DD
  valor: number | null;
  area_total: number | null;
  area_construida: number | null;
  condominio: number | null;
  iptu: number | null;
  dormitorios: number | null;
  suites: number | null;
  banheiros: number | null;
  vagas: number | null;
  foto: string;
};

// o tipo sai do título; vale o que aparece primeiro ("Terreno em condomínio" é terreno)
const TIPOS_NO_TITULO: [string, RegExp][] = [
  ["Casa de condomínio", /casas? (?:de|em) condom[íi]nio/i],
  ["Casa", /\bcasas?\b/i],
  ["Sobrado", /\bsobrados?\b/i],
  ["Apartamento", /\bapartamentos?\b|\bapto\b/i],
  ["Cobertura", /\bcoberturas?\b/i],
  ["Kitnet", /\bkit(?:i?net(?:e)?)\b/i],
  ["Studio", /\bst[úu]dios?\b/i],
  ["Terreno", /\bterrenos?\b|\blotes?\b/i],
  ["Chácara / Sítio / Fazenda", /\bch[áa]caras?\b|\bs[íi]tios?\b|\bfazendas?\b/i],
  ["Sala comercial", /\bsalas? comercia(?:l|is)\b/i],
  ["Loja / Ponto comercial", /\blojas?\b|\bpontos? comercia(?:l|is)\b/i],
  ["Galpão", /\bgalp(?:ão|ões)(?![a-zà-ú])/i],
  ["Prédio", /\bpr[ée]dios?\b/i]
];
function tipoDoTitulo(titulo: string) {
  let melhor = "";
  let onde = Infinity;
  for (const [tipo, padrao] of TIPOS_NO_TITULO) {
    const i = titulo.search(padrao);
    if (i >= 0 && i < onde) [melhor, onde] = [tipo, i];
  }
  return melhor;
}

const numeroBr = (t: string) => {
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

type Obj = Record<string, unknown>;
function* objetos(v: unknown): Generator<Obj> {
  if (Array.isArray(v)) for (const x of v) yield* objetos(x);
  else if (v && typeof v === "object") {
    yield v as Obj;
    for (const x of Object.values(v)) yield* objetos(x);
  }
}
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const numero = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

function doLd(blocos: string[]) {
  const r: Partial<DadosDoAnuncio> & { descricao?: string } = {};
  for (const bloco of blocos) {
    let json: unknown;
    try {
      json = JSON.parse(bloco);
    } catch {
      continue;
    }
    for (const o of objetos(json)) {
      if (r.valor == null && (o.price !== undefined || o.lowPrice !== undefined)) {
        const n = numero(o.price ?? o.lowPrice);
        if (n && n >= 10_000) r.valor = n;
      }
      const end = o.address;
      if (!r.endereco && end) {
        if (typeof end === "string") r.endereco = end.trim();
        else {
          const a = end as Obj;
          const partes = [texto(a.streetAddress), texto(a.addressLocality), texto(a.addressRegion)].filter(Boolean);
          if (partes.length) r.endereco = partes.join(" - ");
        }
      }
      if (typeof o.description === "string") r.descricao = `${r.descricao ?? ""}\n${o.description}`.slice(0, 8000);
      const area = o.floorSize as Obj | undefined;
      if (r.area_construida == null && area) r.area_construida = numero(area.value ?? area);
      if (r.dormitorios == null) r.dormitorios = numero(o.numberOfBedrooms) ?? undefined;
      if (r.banheiros == null) r.banheiros = numero(o.numberOfBathroomsTotal ?? o.numberOfFullBathrooms) ?? undefined;
      const vendedor = (o.seller ?? o.offeredBy) as Obj | undefined;
      if (!r.anunciado_por && vendedor) r.anunciado_por = texto(vendedor.name);
      if (!r.anunciado_em) r.anunciado_em = /^\d{4}-\d{2}-\d{2}/.exec(texto(o.datePosted) || texto(o.datePublished))?.[0] ?? "";
    }
  }
  return r;
}

// "Quartos: 3", "Quartos\n3" (rótulo antes) ou "3 quartos" (número antes)
function quantidade(t: string, palavras: string) {
  const depois = new RegExp(`(?:^|\\n)[ \\t]*(?:${palavras})[ \\t]*:?[ \\t]*\\n?[ \\t]*(\\d{1,2})(?![\\d.,])`, "i").exec(t);
  const antes = new RegExp(`(?<![\\d.,])(\\d{1,2})[ \\t]+(?:${palavras})(?![a-zà-ú])`, "i").exec(t);
  const achado = depois?.[1] ?? antes?.[1];
  return achado ? Number(achado) : null;
}
function areaRotulada(t: string, rotulos: string) {
  const m = new RegExp(`(?:${rotulos})[ \\t]*(?:\\(m²\\))?[ \\t]*:?[ \\t]*\\n?[ \\t]*([\\d.]+(?:,\\d+)?)[ \\t]*(?:m²|m2)?`, "i").exec(t);
  return m ? numeroBr(m[1]) : null;
}
// metragem escrita no meio da frase: "terreno de 360 m²", "250 m² de área construída"
const M2 = "[ \\t]*(?:m²|m2(?![0-9])|metros quadrados)";
function areaNaFrase(t: string, antes: string, depois: string) {
  const m = new RegExp(`(?:${antes})(?:[ \\t]+(?:de|com|medindo))?[ \\t]*:?[ \\t]*([\\d.]+(?:,\\d+)?)${M2}`, "i").exec(t) ?? new RegExp(`([\\d.]+(?:,\\d+)?)${M2}[ \\t]+(?:${depois})`, "i").exec(t);
  return m ? numeroBr(m[1]) : null;
}
function dinheiro(t: string, rotulo: string) {
  const m = new RegExp(`(?:${rotulo})[ \\t]*:?\\s*R\\$[ \\t]*([\\d.]+(?:,\\d{2})?)`, "i").exec(t);
  return m ? numeroBr(m[1]) : null;
}
// rótulo numa linha, resposta na seguinte (é como a OLX mostra o endereço)
function linhaDepois(t: string, rotulo: string) {
  return new RegExp(`(?:^|\\n)[ \\t]*${rotulo}[ \\t]*:?[ \\t]*\\n[ \\t]*([^\\n]{2,80})`, "i").exec(t)?.[1].trim() ?? "";
}

export function lerAnuncio(p: PaginaDeAnuncio): DadosDoAnuncio {
  const t = (p.texto ?? "").replace(/\r/g, "").replace(/\u00a0/g, " ");
  const tudo = `${p.titulo ?? ""}\n${p.descricao ?? ""}\n${t}`;
  const ld = doLd(p.ld ?? []);

  // primeiro preço de imóvel que não seja condomínio, IPTU nem parcela
  let valor = ld.valor ?? null;
  if (valor === null) {
    for (const m of tudo.matchAll(/R\$\s*([\d.]+(?:,\d{2})?)/g)) {
      const n = numeroBr(m[1]);
      const antes = tudo.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
      if (n && n >= 10_000 && !/condom|iptu|parcela|entrada/.test(antes)) {
        valor = n;
        break;
      }
    }
  }

  const tipo = tipoDoTitulo(p.titulo ?? "");
  const solta = /([\d.]+(?:,\d+)?)\s*m²/.exec(tudo)?.[1];
  const qualquer = solta ? numeroBr(solta) : null;
  const frases = `${tudo}\n${ld.descricao ?? ""}`;
  const noTexto = areaNaFrase(frases, "área do terreno|terreno|lote", "de (?:área de )?terreno");
  const obra = areaRotulada(t, "área construída") ?? areaNaFrase(frases, "área construída", "de (?:área construída|construção)|construídos");
  // em terreno e chácara, a metragem solta do anúncio é a do terreno, não de construção
  const semObra = tipo === "Terreno" || tipo.startsWith("Chácara");
  const construida = semObra ? obra : (areaRotulada(t, "área construída|área útil|área privativa") ?? obra ?? ld.area_construida ?? null);
  const total =
    areaRotulada(t, "área total|área do terreno|tamanho do terreno") ??
    noTexto ??
    (semObra ? (areaRotulada(t, "tamanho|área útil|área privativa") ?? ld.area_construida ?? qualquer) : null);

  const olx = [linhaDepois(t, "Logradouro"), linhaDepois(t, "Bairro"), linhaDepois(t, "Município"), linhaDepois(t, "CEP")].filter(Boolean).join(" - ");
  // OLX: "Localização", rua numa linha e bairro, cidade e CEP na seguinte
  const bloco = /(?:^|\n)Localização\n([^\n]{3,120})\n([^\n]{3,120})/.exec(t);
  const local = bloco && /,|^(Rua|Avenida|Av\.|Travessa|Estrada|Rodovia|Alameda)\b/i.test(bloco[1]) ? [bloco[1].replace(/\s+-\s+(?:de\s+\d|até\s+\d|lado\s+(?:par|[íi]mpar)).*$/i, ""), /exibir no mapa/i.test(bloco[2]) ? "" : bloco[2]].filter(Boolean).join(" - ") : "";

  // ZAP e VivaReal: "Localização" e, logo abaixo, o endereço inteiro numa linha: "Rua X - Bairro, Cidade - UF"
  const completo = /(?:^|\n)Localização\n+[ \t]*([^\n]{3,160}?,[^\n,]{2,60} - [A-Z]{2})[ \t]*(?:\n|$)/.exec(t)?.[1] ?? "";

  const corrido = /((?:Rua|Avenida|Av\.|Travessa|Estrada|Rodovia|Alameda)\s+[^\n]{3,90})/.exec(t)?.[1] ?? "";

  return {
    url: p.url ?? "",
    titulo: (p.titulo ?? "").replace(/\s*[|–-]\s*(OLX|Zap Imóveis|VivaReal|Imovelweb|Wimoveis|Mercado Livre|RE\/MAX)[^|]*$/i, "").trim().slice(0, 200),
    tipo_imovel: tipo,
    endereco: (completo || local || olx || ld.endereco || corrido).trim().slice(0, 300),
    anunciado_por: (ld.anunciado_por || linhaDepois(t, "Anunciado por") || /Entre em contato com ([^!\n]{3,80})!/.exec(p.descricao ?? "")?.[1] || "").slice(0, 120),
    anunciado_em: ld.anunciado_em || "",
    valor,
    area_construida: construida ?? (!semObra && qualquer !== total ? qualquer : null),
    area_total: total,
    condominio: dinheiro(t, "condomínio"),
    iptu: dinheiro(t, "iptu"),
    dormitorios: ld.dormitorios ?? quantidade(t, "quartos?|dormitórios?"),
    suites: quantidade(t, "suítes?"),
    banheiros: ld.banheiros ?? quantidade(t, "banheiros?"),
    vagas: quantidade(t, "vagas(?: na garagem| de garagem)?|vaga(?: na garagem| de garagem)?"),
    foto: p.foto ?? ""
  };
}

// Botão que o corretor arrasta para a barra de favoritos: com o anúncio aberto, manda o que está na tela para o
// SisEng (no endereço depois do "#", que não vai para o servidor).
export const botaoDeCaptura = (destino: string) =>
  `javascript:(()=>{const m=p=>document.querySelector('meta[property="'+p+'"],meta[name="'+p+'"]')?.content||"";` +
  `const d={url:location.href,titulo:m("og:title")||document.title,foto:m("og:image"),descricao:m("og:description").slice(0,2000),` +
  `ld:[...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>s.textContent).filter(s=>s.length<30000).slice(0,8),` +
  `texto:document.body.innerText.slice(0,14000)};window.open("${destino}#"+encodeURIComponent(JSON.stringify(d)),"_blank")})()`;
