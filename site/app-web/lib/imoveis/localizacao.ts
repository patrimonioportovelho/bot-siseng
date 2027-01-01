import { prisma } from "@/lib/prisma";

// Onde fica cada imóvel no mapa. Para Porto Velho, o ponto sai do lote do GeoPortal da Prefeitura (serviço público),
// achado pela inscrição municipal. Não guardamos o desenho do lote, só o centro. Ponto marcado à mão
// ("manual") nunca é sobrescrito. Nada vem de geocodificação do Google (os termos não deixam guardar).

const GEOSERVER = "https://geoportal.portovelho.ro.gov.br/api/geoserver/geo/ows";
const CAMADA_LOTE = "geo:bc_lote_geoportal_050724";

export const ORIGEM_PREFEITURA = "prefeitura";
export const ORIGEM_MANUAL = "manual";
export const ORIGEM_SEM_LOTE = "nao_encontrado";

export type Ponto = { latitude: number; longitude: number };

// Só a inscrição completa (14 dígitos): com menos, o risco de cair no lote errado é grande.
export function prefixosDaInscricao(inscricao: string | null | undefined): { pontuado: string; corrido: string } | null {
  const d = (inscricao ?? "").replace(/\D/g, "");
  if (d.length !== 14) return null;
  // zona.setor.quadra.lote (os 11 primeiros); os 3 últimos são a unidade
  const corrido = d.slice(0, 11);
  return { corrido, pontuado: `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4, 7)}.${d.slice(7, 11)}` };
}

export function estaEmPortoVelho(cidade: string | null | undefined, loja: string | null | undefined): boolean {
  if (cidade) return cidade.trim().toLowerCase() === "porto velho";
  return !/jaru/i.test(loja ?? "");
}

function centroDe(geometria: { type: string; coordinates: unknown } | null | undefined): Ponto | null {
  if (!geometria) return null;
  const pontos: [number, number][] = [];
  const coletar = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === "number" && typeof c[1] === "number") pontos.push([c[0], c[1]]);
    else c.forEach(coletar);
  };
  coletar(geometria.coordinates);
  if (!pontos.length) return null;
  const longitude = pontos.reduce((s, p) => s + p[0], 0) / pontos.length;
  const latitude = pontos.reduce((s, p) => s + p[1], 0) / pontos.length;
  // fora do município de Porto Velho = resposta em outro sistema de coordenadas ou lote errado
  if (latitude < -10.6 || latitude > -7.5 || longitude < -67 || longitude > -61) return null;
  return { latitude, longitude };
}

// null = a Prefeitura não tem lote com essa inscrição. Lança erro se o serviço não responder.
export async function pontoPelaInscricao(inscricao: string, esperaMs = 6000): Promise<Ponto | null> {
  const p = prefixosDaInscricao(inscricao);
  if (!p) return null;
  const url = new URL(GEOSERVER);
  url.search = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: CAMADA_LOTE,
    outputFormat: "application/json",
    srsName: "EPSG:4326",
    count: "1",
    CQL_FILTER: `inscricao_cartografica like '${p.pontuado}%' OR inscricao_cartografica like '${p.corrido}%'`
  }).toString();
  const resposta = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(esperaMs) });
  if (!resposta.ok) throw new Error(`GeoPortal respondeu ${resposta.status}`);
  const dados = (await resposta.json()) as { features?: { geometry?: { type: string; coordinates: unknown } | null }[] };
  return centroDe(dados.features?.[0]?.geometry);
}

export type ResultadoLocalizacao = "localizado" | "sem_lote" | "ignorado" | "falhou";

// Nunca lança erro: localizar é um extra, não pode impedir o cadastro de ser salvo.
// `pedido` = a pessoa clicou em "Buscar pela inscrição": aí um ponto achado substitui o marcado à mão. Sem achar
// lote (ou sem resposta), o ponto marcado à mão continua como está.
export async function atualizarLocalizacao(imovelId: string, esperaMs = 6000, pedido = false): Promise<ResultadoLocalizacao> {
  try {
    const imovel = await prisma.imoveis.findUnique({
      where: { id: imovelId },
      select: { inscricao: true, localizacao_origem: true, cidades: { select: { nome: true } }, lojas: { select: { nome: true } } }
    });
    if (!imovel) return "ignorado";
    const manual = imovel.localizacao_origem === ORIGEM_MANUAL;
    if (manual && !pedido) return "ignorado";

    const gravar = (ponto: Ponto | null, origem: string | null) =>
      prisma.imoveis.update({ where: { id: imovelId }, data: { latitude: ponto?.latitude ?? null, longitude: ponto?.longitude ?? null, localizacao_origem: origem } });

    if (!imovel.inscricao || !prefixosDaInscricao(imovel.inscricao) || !estaEmPortoVelho(imovel.cidades?.nome, imovel.lojas?.nome)) {
      if (imovel.localizacao_origem && !manual) await gravar(null, null);
      return "ignorado";
    }
    const ponto = await pontoPelaInscricao(imovel.inscricao, esperaMs);
    if (ponto) await gravar(ponto, ORIGEM_PREFEITURA);
    else if (!manual) await gravar(null, ORIGEM_SEM_LOTE);
    return ponto ? "localizado" : "sem_lote";
  } catch {
    return "falhou";
  }
}

// Imóveis com inscrição utilizável que ainda não foram procurados.
export async function idsPendentesDeLocalizacao(): Promise<string[]> {
  const lista = await prisma.imoveis.findMany({
    where: { excluido: false, latitude: null, localizacao_origem: null, inscricao: { not: null } },
    select: { id: true, inscricao: true, cidades: { select: { nome: true } }, lojas: { select: { nome: true } } },
    orderBy: { created_at: "desc" }
  });
  return lista.filter((i) => prefixosDaInscricao(i.inscricao) && estaEmPortoVelho(i.cidades?.nome, i.lojas?.nome)).map((i) => i.id);
}

// Em lotes pequenos e com limite de tempo, para caber na função do servidor e não sobrecarregar a Prefeitura.
export async function localizarPendentes(orcamentoMs = 20_000) {
  const ids = await idsPendentesDeLocalizacao();
  const inicio = Date.now();
  const total: Record<ResultadoLocalizacao, number> = { localizado: 0, sem_lote: 0, ignorado: 0, falhou: 0 };
  let feitos = 0;
  while (feitos < ids.length && Date.now() - inicio < orcamentoMs) {
    const grupo = ids.slice(feitos, feitos + 4);
    for (const r of await Promise.all(grupo.map((id) => atualizarLocalizacao(id)))) total[r]++;
    feitos += grupo.length;
    // serviço fora do ar: não adianta insistir
    if (total.falhou >= 8 && !total.localizado) break;
  }
  return { ...total, restantes: ids.length - feitos + total.falhou };
}
