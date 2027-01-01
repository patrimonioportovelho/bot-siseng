// Ponto de uma amostra no mapa. Anúncio quase nunca traz o número, então vale o CEP ou a rua com o bairro, sempre como
// aproximado; sem rua reconhecida, o meio do condomínio ou bairro citado. Base: endereços do IBGE (só Porto Velho e
// Jaru). Bairro comprido demais ou desconhecido fica sem ponto.
import { prisma } from "@/lib/prisma";
import { partesDoEndereco } from "@/lib/imoveis/externo";
import { cepFormatado, chaveRua, metrosEntre, numeroDe, procurarNoIbge, tipoDaRua, type CidadeIbge } from "@/lib/imoveis/ibge";

export type PontoDaAmostra = { latitude: number; longitude: number; localizacao_origem: string };

const ESPALHAMENTO_MAXIMO_M = 700; // um CEP ou um trecho de rua cabe nisso; mais que isso, o ponto enganaria
const CEP_GERAL_DE_JARU = "76890-000";
const ESPALHAMENTO_DO_BAIRRO_M = 1200;
const BAIRRO_PEQUENO = 150; // endereços no IBGE: condomínio fechado ou loteamento

type Linha = { logradouro: string; cep: string | null; bairro: string | null; latitude: number; longitude: number };
const CAMPOS = { logradouro: true, cep: true, bairro: true, latitude: true, longitude: true } as const;

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function cidadeDaAmostra(endereco: string, cep: string | null, padrao: CidadeIbge | null): CidadeIbge | null {
  const e = limpo(endereco);
  if (/\bporto velho\b/.test(e) || (cep && /^768[0-3]/.test(cep))) return "porto velho";
  if (/\bjaru\b/.test(e) || cep === CEP_GERAL_DE_JARU) return "jaru";
  // "… - Ariquemes - RO": é outra cidade, e a rua de mesmo nome daqui não serve
  return /\bro\b/.test(e) ? null : padrao;
}

// O endereço do IBGE mais perto do meio do grupo, quando o grupo é pequeno o bastante.
function meioDe(linhas: Linha[], limite = ESPALHAMENTO_MAXIMO_M): { latitude: number; longitude: number } | null {
  if (!linhas.length) return null;
  const meio: [number, number] = [linhas.reduce((s, x) => s + x.latitude, 0) / linhas.length, linhas.reduce((s, x) => s + x.longitude, 0) / linhas.length];
  const distancias = linhas.map((x) => metrosEntre(meio, [x.latitude, x.longitude]));
  // 1 em cada 20 pode estar longe (erro de coordenada no cadastro do IBGE)
  const quase = [...distancias].sort((a, b) => a - b)[Math.floor((distancias.length - 1) * 0.95)];
  if (quase > limite) return null;
  const perto = linhas[distancias.indexOf(Math.min(...distancias))];
  return { latitude: perto.latitude, longitude: perto.longitude };
}

// Condomínio ou bairro citado no anúncio. O condomínio aparece de vários jeitos ("Avenida Alphaville",
// "Residencial Alphaville", "Lote Condomínio Alphaville") e vale mais que o bairro grande em volta.
async function noBairro(cidade: CidadeIbge, endereco: string, titulo: string) {
  const pedacos = endereco.split(/,|\s[–-]\s/).map(limpo).filter(Boolean);
  const citados = [endereco, titulo].flatMap((t) => [...limpo(t).matchAll(/\b(?:condominio|residencial|loteamento) ([a-z0-9]+)(?: ([a-z0-9]+))?/g)]).flatMap((m) => (m[2] ? [`${m[1]} ${m[2]}`, m[1]] : [m[1]]));
  const semPrefixo = pedacos.map((x) => x.replace(/^(?:(?:rua|avenida|av|alameda|estrada|travessa|rodovia|residencial|condominio|loteamento|bairro) )+/, ""));
  const nomes = [...new Set([...citados, ...semPrefixo, ...pedacos])].filter((x) => x.length >= 4 && x !== cidade).slice(0, 12);
  const achados: { nome: string; linhas: Linha[] }[] = [];
  for (const nome of nomes) {
    const linhas = await prisma.enderecos_ibge.findMany({ where: { cidade, bairro: { equals: nome, mode: "insensitive" } }, select: CAMPOS, take: 5000 });
    if (linhas.length) achados.push({ nome, linhas });
  }
  // o bairro grande só vale quando é ele mesmo um pedaço do endereço (não o nome de uma avenida)
  for (const a of [...achados.filter((x) => x.linhas.length < BAIRRO_PEQUENO), ...achados.filter((x) => x.linhas.length >= BAIRRO_PEQUENO && pedacos.includes(x.nome))]) {
    const ponto = meioDe(a.linhas, ESPALHAMENTO_DO_BAIRRO_M);
    if (ponto) return ponto;
  }
  return null;
}

export async function localizarAmostra(endereco: string, cidadePadrao: CidadeIbge | null = null, titulo = ""): Promise<PontoDaAmostra | null> {
  const cepAchado = endereco.match(/\b(\d{2})\.?(\d{3})-?(\d{3})\b/);
  const cep = cepAchado ? cepFormatado(cepAchado.slice(1).join("")) : null;
  const cidade = cidadeDaAmostra(endereco, cep, cidadePadrao);
  if (!cidade) return null;

  const semCep = cepAchado ? endereco.replace(cepAchado[0], "") : endereco;
  const partes = partesDoEndereco({ endereco: semCep });
  // o bairro vem em qualquer pedaço depois da rua; quem confirma qual é um bairro é a própria base do IBGE
  const pedacos = [partes.bairro, ...semCep.split(/,|\s[–-]\s/).slice(1)].map(limpo).filter(Boolean);

  if (numeroDe(partes.numero)) {
    const achado = await procurarNoIbge({ cidade, rua: partes.rua, numero: partes.numero, cep, bairro: pedacos[0] });
    if (achado) return { latitude: achado.latitude, longitude: achado.longitude, localizacao_origem: achado.exato ? "ibge" : "ibge_aproximado" };
  }

  const aproximado = (p: { latitude: number; longitude: number } | null) => (p ? { ...p, localizacao_origem: "ibge_aproximado" } : null);
  const cepUtil = cep && cep !== CEP_GERAL_DE_JARU ? cep : null;

  const chave = chaveRua(partes.rua);
  if (chave) {
    let linhas: Linha[] = await prisma.enderecos_ibge.findMany({ where: { cidade, rua_chave: chave }, select: CAMPOS, take: 5000 });
    const tipo = tipoDaRua(partes.rua);
    const doTipo = tipo ? linhas.filter((x) => tipoDaRua(x.logradouro) === tipo) : [];
    if (doTipo.length) linhas = doTipo;
    const doCep = cepUtil ? linhas.filter((x) => x.cep === cepUtil) : [];
    const doBairro = linhas.filter((x) => x.bairro && pedacos.includes(limpo(x.bairro)));
    const ponto = meioDe(doCep.length ? doCep : doBairro.length ? doBairro : linhas);
    if (ponto) return aproximado(ponto);
  }
  // rua escrita de outro jeito: o CEP sozinho ainda aponta o trecho
  if (cepUtil) {
    const doTrecho = meioDe(await prisma.enderecos_ibge.findMany({ where: { cidade, cep: cepUtil }, select: CAMPOS, take: 2000 }));
    if (doTrecho) return aproximado(doTrecho);
  }
  return aproximado(await noBairro(cidade, semCep, titulo));
}
