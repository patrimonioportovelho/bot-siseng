import { prisma } from "@/lib/prisma";
import { partesDoEndereco } from "@/lib/imoveis/externo";
import { cidadeDoIbge, numeroDe, procurarNoIbge } from "@/lib/imoveis/ibge";

// Onde fica cada imóvel no mapa. Primeiro o lote do GeoPortal da Prefeitura de Porto Velho, achado pela inscrição
// municipal (só o centro, sem o desenho). Sem isso, rua e número nos endereços do IBGE (Porto Velho e Jaru).
// Ponto marcado à mão ("manual") nunca é sobrescrito. Nada vem de geocodificação do Google (os termos não deixam guardar).

const GEOSERVER = "https://geoportal.portovelho.ro.gov.br/api/geoserver/geo/ows";
const CAMADA_LOTE = "geo:bc_lote_geoportal_050724";

export const ORIGEM_PREFEITURA = "prefeitura";
export const ORIGEM_MANUAL = "manual";
export const ORIGEM_SEM_LOTE = "nao_encontrado";
export const ORIGEM_IBGE = "ibge";
export const ORIGEM_IBGE_APROXIMADO = "ibge_aproximado";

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

export type ResultadoLocalizacao = "localizado" | "pelo_endereco" | "aproximado" | "sem_lote" | "mantido" | "ignorado" | "falhou";

const DADOS_PARA_LOCALIZAR = {
  id: true,
  inscricao: true,
  endereco: true,
  rua: true,
  n_predial: true,
  complemento: true,
  bairro: true,
  cep: true,
  localizacao_origem: true,
  cidades: { select: { nome: true } },
  lojas: { select: { nome: true } }
} as const;

type Dados = {
  inscricao: string | null;
  endereco: string | null;
  rua: string | null;
  n_predial: string | null;
  complemento: string | null;
  bairro: string | null;
  cep: string | null;
  cidades: { nome: string } | null;
  lojas: { nome: string } | null;
};

// O que dá para procurar neste imóvel: lote pela inscrição e/ou rua e número no IBGE.
function meios(i: Dados) {
  const pelaInscricao = !!prefixosDaInscricao(i.inscricao) && estaEmPortoVelho(i.cidades?.nome, i.lojas?.nome);
  const cidade = cidadeDoIbge(i.cidades?.nome, i.lojas?.nome, i.endereco);
  const partes = partesDoEndereco(i);
  const peloEndereco = cidade && partes.rua && numeroDe(partes.numero) ? { cidade, partes } : null;
  return { pelaInscricao, peloEndereco };
}

// Nunca lança erro: localizar é um extra, não pode impedir o cadastro de ser salvo.
// `pedido` = a pessoa clicou em "Buscar ponto": aí só o lote da Prefeitura substitui o marcado à mão (o ponto do IBGE é
// menos preciso que o pino), e o CEP não é preenchido (a ficha aberta o apagaria ao salvar).
export async function atualizarLocalizacao(imovelId: string, esperaMs = 6000, pedido = false): Promise<ResultadoLocalizacao> {
  try {
    const imovel = await prisma.imoveis.findUnique({ where: { id: imovelId }, select: DADOS_PARA_LOCALIZAR });
    if (!imovel) return "ignorado";
    const origem = imovel.localizacao_origem;
    const manual = origem === ORIGEM_MANUAL;
    if (manual && !pedido) return "ignorado";

    const gravar = (ponto: Ponto | null, novaOrigem: string | null, cep?: string) =>
      prisma.imoveis.update({
        where: { id: imovelId },
        data: { latitude: ponto?.latitude ?? null, longitude: ponto?.longitude ?? null, localizacao_origem: novaOrigem, ...(cep ? { cep } : {}) }
      });

    const { pelaInscricao, peloEndereco } = meios(imovel);
    if (!pelaInscricao && !peloEndereco) {
      if (origem && !manual) await gravar(null, null);
      return "ignorado";
    }

    let prefeituraFalhou = false;
    if (pelaInscricao) {
      try {
        const lote = await pontoPelaInscricao(imovel.inscricao!, esperaMs);
        if (lote) {
          await gravar(lote, ORIGEM_PREFEITURA);
          return "localizado";
        }
      } catch {
        prefeituraFalhou = true;
        // serviço fora do ar não pode trocar um ponto de lote já conhecido por um menos preciso
        if (origem === ORIGEM_PREFEITURA) return "falhou";
      }
    }

    if (peloEndereco && !manual) {
      const { cidade, partes } = peloEndereco;
      const achado = await procurarNoIbge({ cidade, rua: partes.rua, numero: partes.numero, bairro: partes.bairro, cep: imovel.cep || partes.cep });
      if (achado) {
        const semCep = !imovel.cep?.trim() && !partes.cep;
        await gravar(achado, achado.exato ? ORIGEM_IBGE : ORIGEM_IBGE_APROXIMADO, !pedido && achado.exato && semCep ? (achado.cep ?? undefined) : undefined);
        return achado.exato ? "pelo_endereco" : "aproximado";
      }
    }

    if (prefeituraFalhou) return "falhou";
    if (manual) return "mantido";
    await gravar(null, ORIGEM_SEM_LOTE);
    return "sem_lote";
  } catch {
    return "falhou";
  }
}

// Imóveis com inscrição ou rua e número que ainda não foram procurados.
export async function idsPendentesDeLocalizacao(): Promise<string[]> {
  const lista = await prisma.imoveis.findMany({
    where: { excluido: false, latitude: null, localizacao_origem: null },
    select: DADOS_PARA_LOCALIZAR,
    orderBy: { created_at: "desc" }
  });
  return lista
    .filter((i) => {
      const m = meios(i);
      return m.pelaInscricao || m.peloEndereco;
    })
    .map((i) => i.id);
}

// Em lotes pequenos e com limite de tempo, para caber na função do servidor e não sobrecarregar a Prefeitura.
export async function localizarPendentes(orcamentoMs = 20_000) {
  const ids = await idsPendentesDeLocalizacao();
  const inicio = Date.now();
  const total: Record<ResultadoLocalizacao, number> = { localizado: 0, pelo_endereco: 0, aproximado: 0, sem_lote: 0, mantido: 0, ignorado: 0, falhou: 0 };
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
