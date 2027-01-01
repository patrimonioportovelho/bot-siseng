import { prisma } from "@/lib/prisma";

// Endereços do IBGE (CNEFE, Censo 2022) de Porto Velho e Jaru, na tabela enderecos_ibge. Servem para achar o ponto de
// um imóvel por rua e número e, ao contrário, sugerir o endereço mais próximo de um ponto. Fonte: IBGE.

export type CidadeIbge = "porto velho" | "jaru";

const limpo = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const TIPOS = new Set("rua r avenida av alameda al travessa tv estrada est rodovia rod linha ln ramal beco praca br".split(" "));
const TITULOS = new Set(
  "marechal mal doutor dr doutora dra presidente pres governador gov senador sen deputado dep coronel cel capitao cap tenente ten padre pe professor prof professora sargento sgt general gen dom santo sto santa sta sao major maj vereador ver prefeito pref engenheiro eng".split(" ")
);
const PARTICULAS = new Set("de da do das dos e d".split(" "));
const UNIDADES: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
const ATE_DEZENOVE: Record<string, number> = { dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 };
const DEZENAS: Record<string, number> = { vinte: 20, trinta: 30 };

const ABREVIATURAS: Record<string, string> = { r: "rua", av: "avenida", al: "alameda", tv: "travessa", est: "estrada", rod: "rodovia", ln: "linha" };

// "Av. Sete de Setembro" → "avenida". Vazio quando o nome não traz o tipo.
export function tipoDaRua(nome: string | null | undefined): string {
  const primeiro = limpo(nome).split(" ")[0] ?? "";
  return TIPOS.has(primeiro) ? (ABREVIATURAS[primeiro] ?? primeiro) : "";
}

// Avenida conhecida por dois nomes em Porto Velho. O IBGE usa o oficial, e "Rua Rio Madeira" é outra rua.
const OUTRO_NOME_DE_AVENIDA: Record<string, string> = { "rio madeira": "chiquilito erse" };

// "Av. Mal. Rondon" e "AVENIDA MARECHAL RONDON" viram "rondon"; "Sete de Setembro" vira "7 setembro".
export function chaveRua(nome: string | null | undefined): string {
  let t = limpo(nome).split(" ").filter(Boolean);
  while (t.length > 1 && TIPOS.has(t[0])) t = t.slice(1);
  t = t.filter((x) => !PARTICULAS.has(x));
  if (t.length > 1) t = t.filter((x, i) => !(TITULOS.has(x) && i < t.length - 1));
  const saida: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (DEZENAS[x]) {
      const u = UNIDADES[t[i + 1]];
      saida.push(String(DEZENAS[x] + (u || 0)));
      if (u) i++;
    } else if (ATE_DEZENOVE[x]) saida.push(String(ATE_DEZENOVE[x]));
    else if (UNIDADES[x] && x !== "um" && x !== "uma") saida.push(String(UNIDADES[x]));
    else saida.push(x);
  }
  const chave = saida.join(" ");
  return (tipoDaRua(nome) === "avenida" && OUTRO_NOME_DE_AVENIDA[chave]) || chave;
}

export function numeroDe(s: string | null | undefined): number | null {
  const v = String(s ?? "").trim();
  if (/^1-\d+$/.test(v)) return null; // o Google escreve assim faixas de numeração, não é o número do imóvel
  const m = v.replace(/\./g, "").match(/\d+/);
  return m && +m[0] > 0 && +m[0] < 1_000_000 ? +m[0] : null;
}

export function cepFormatado(s: string | null | undefined): string | null {
  const d = String(s ?? "").replace(/\D/g, "");
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : null;
}

// Só temos os arquivos destes dois municípios.
export function cidadeDoIbge(cidade: string | null | undefined, loja: string | null | undefined, endereco?: string | null): CidadeIbge | null {
  const c = limpo(cidade);
  if (c) return c === "porto velho" || c === "jaru" ? c : null;
  return /jaru/i.test(`${loja ?? ""} ${endereco ?? ""}`) ? "jaru" : "porto velho";
}

export function metrosEntre(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

type Linha = { logradouro: string; numero: number; cep: string | null; bairro: string | null; latitude: number; longitude: number; nivel: number };

export type AchadoIbge = { exato: boolean; latitude: number; longitude: number; cep: string | null };

const MAIOR_ESPALHAMENTO_M = 300; // mesmo nome e número em lugares distantes: não dá para saber qual é
const MAIOR_DIFERENCA_DE_NUMERO = 60;

// Em rodovia e estrada o "número" costuma ser o km ou nada: número vizinho pode cair a dezenas de quilômetros.
const SEM_APROXIMACAO = new Set(["br", "linha", "ramal", "rodovia", "estrada"]);
// Nome que se repete pela cidade: só vale se o CEP ou o bairro confirmarem qual é.
const NOME_GENERICO = /^(projetada|sem denominacao|principal|[a-z]|\d{1,2})\b/;

export async function procurarNoIbge(e: { cidade: CidadeIbge; rua: string; numero: string; cep?: string | null; bairro?: string | null }): Promise<AchadoIbge | null> {
  const numero = numeroDe(e.numero);
  const chave = chaveRua(e.rua);
  if (!numero || !chave) return null;
  const linhas: Linha[] = await prisma.enderecos_ibge.findMany({
    where: { cidade: e.cidade, rua_chave: chave, numero: { gte: numero - MAIOR_DIFERENCA_DE_NUMERO, lte: numero + MAIOR_DIFERENCA_DE_NUMERO } },
    select: { logradouro: true, numero: true, cep: true, bairro: true, latitude: true, longitude: true, nivel: true }
  });
  const cep = cepFormatado(e.cep);
  const bairro = limpo(e.bairro);
  const generica = NOME_GENERICO.test(chave) && chave.split(" ").length < 3;
  const tipo = tipoDaRua(e.rua);
  const preferir = (todas: Linha[]) => {
    // "Rua Amazonas" e "Avenida Amazonas" são ruas diferentes: quando há o mesmo tipo, fica só ele
    const doTipo = tipo ? todas.filter((x) => tipoDaRua(x.logradouro) === tipo) : [];
    let l = doTipo.length ? doTipo : todas;
    if (generica) l = l.filter((x) => (cep && cep !== "76890-000" && x.cep === cep) || (bairro && limpo(x.bairro) === bairro));
    // 76890-000 é o CEP geral de Jaru: não distingue nada
    if (cep && cep !== "76890-000") {
      const f = l.filter((x) => x.cep === cep);
      if (f.length) return f;
    }
    if (bairro) {
      const f = l.filter((x) => limpo(x.bairro) === bairro);
      if (f.length) return f;
    }
    return l;
  };

  let candidatos = preferir(linhas.filter((x) => x.numero === numero));
  const mesmoNumero = candidatos.length > 0;
  if (!mesmoNumero) {
    if (SEM_APROXIMACAO.has(tipo)) return null;
    const perto = preferir(linhas);
    if (!perto.length) return null;
    const menor = Math.min(...perto.map((x) => Math.abs(x.numero - numero)));
    candidatos = perto.filter((x) => Math.abs(x.numero - numero) === menor);
  }
  const meio: [number, number] = [
    candidatos.reduce((s, x) => s + x.latitude, 0) / candidatos.length,
    candidatos.reduce((s, x) => s + x.longitude, 0) / candidatos.length
  ];
  if (Math.max(...candidatos.map((x) => metrosEntre(meio, [x.latitude, x.longitude]))) > MAIOR_ESPALHAMENTO_M) return null;
  return { exato: mesmoNumero && candidatos.every((x) => x.nivel <= 3), latitude: meio[0], longitude: meio[1], cep: candidatos[0].cep };
}

export type EnderecoProximo = { logradouro: string; numero: number; bairro: string | null; cep: string | null; metros: number };

// O caminho inverso: de um ponto marcado no mapa para o endereço mais próximo (até uns 500 m).
export async function enderecoMaisProximo(latitude: number, longitude: number): Promise<EnderecoProximo | null> {
  for (const graus of [0.0015, 0.005]) {
    const linhas = await prisma.enderecos_ibge.findMany({
      where: { latitude: { gte: latitude - graus, lte: latitude + graus }, longitude: { gte: longitude - graus, lte: longitude + graus } },
      select: { logradouro: true, numero: true, bairro: true, cep: true, latitude: true, longitude: true },
      take: 3000
    });
    if (!linhas.length) continue;
    const [melhor] = linhas
      .map((x) => ({ logradouro: x.logradouro, numero: x.numero, bairro: x.bairro, cep: x.cep, metros: Math.round(metrosEntre([latitude, longitude], [x.latitude, x.longitude])) }))
      .sort((a, b) => a.metros - b.metros);
    return melhor;
  }
  return null;
}
