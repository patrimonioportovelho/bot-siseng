// Imóvel "externo": de fora da imobiliária, criado a partir de uma proposta. Não tem proprietário nem captador;
// quando o administrativo coloca um corretor como captador ("reivindicou"), ele passa a contar como da casa.
// Funções puras: usadas no servidor e no formulário do portal.

export const ORIGEM_EXTERNO = "externo";

// Filtro do Prisma para tirar das estatísticas os externos ainda sem corretor (o valor deles é de oferta, e não
// são captação). `origem` só tem "externo" ou nulo.
export const SEM_EXTERNO_LIVRE = { OR: [{ origem: null }, { parceiro_id: { not: null } }] };

// Anúncios antigos trazidos de uma vez do iList: estão na carteira, mas não são captação do período em que entraram.
export const ORIGEM_CARGA_ILIST = "ilist";
export const SEM_CARGA = { OR: [{ origem: null }, { origem: { not: ORIGEM_CARGA_ILIST } }] };

export type EnderecoComparavel = { rua?: string | null; numero?: string | null; complemento?: string | null };

function limpo(v: string | null | undefined): string {
  return (v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ABREVIACOES: Record<string, string> = { r: "rua", av: "avenida", tv: "travessa", al: "alameda", rod: "rodovia", est: "estrada" };

const NOME_DE_CONDOMINIO = /^(residencial|condom[ií]nio|edif[ií]cio)\b/i;

export function chaveEndereco(e: EnderecoComparavel): string {
  const rua = limpo(e.rua)
    .split(" ")
    .map((p, i) => (i === 0 ? (ABREVIACOES[p] ?? p) : p))
    .join(" ");
  // "Apartamento n.º 306" e "ap 306" são a mesma unidade; lote e quadra não distinguem quem já tem rua e número
  // nome de condomínio também não: quem digita a proposta muitas vezes não o escreve
  const semCondominio = (e.complemento ?? "").split(/,|\s[–-]\s/).filter((t) => !NOME_DE_CONDOMINIO.test(t.trim())).join(" ");
  const unidade = limpo(semCondominio)
    .replace(/\b(apartamento|apto|apt)\b/g, "ap")
    .replace(/\b(lote|quadra|lt|qd)\s+\w+/g, "")
    .replace(/\b(n|no|de)\b/g, "")
    .replace(/ /g, "");
  return [rua, limpo(e.numero).replace(/ /g, ""), unidade].join("|");
}

// Boa parte do cadastro (vindo do AppSheet) tem o endereço só num texto corrido. Daqui saem rua, número, bairro e
// CEP para preencher a proposta e para reconhecer o mesmo imóvel. Campo já preenchido no cadastro vale mais.
// a rua pode vir depois do nome do condomínio ("Residencial X, Alameda Y, 10") ou de um "localizado na"
const RUA_NO_TEXTO = /(?:^|[,–-]\s*|\s(?:na|à)\s+)((?:rua|r\.|r\s|avenida|av\.|av\s|alameda|al\.|travessa|tv\.|rodovia|rod\.|estrada|est\.|beco|praça|linha|br-?\d)[\s\S]*)$/i;
const NUMERO_NO_TEXTO = /(?:,\s*(?:n\.?\s*[º°o]\.?\s*)?|\s+(?:n\.\s*[º°o]\.?|n[º°]\.?|no)\s*)(?!\d{2}\.?\d{3}\s*-\s*\d{3})(\d+(?:\.\d{3})?(?:-\d+)?[a-z]?)(?![a-z0-9])/i;
const FIM_DA_RUA = /,|\s+[–-]\s+|\s+n\.?\s*[º°]|\s+n\.\s*o\b|\s+no\s+(?=\d)/i;
const UNIDADE = /^(apartamento|apto|apt|ap|sala|bloco|casa|loja|lote|quadra)\b/i;

export type ImovelComEndereco = { endereco?: string | null; rua?: string | null; n_predial?: string | null; complemento?: string | null; bairro?: string | null };

export function partesDoEndereco(i: ImovelComEndereco) {
  const campos = {
    rua: (i.rua ?? "").trim(),
    numero: (i.n_predial ?? "").trim(),
    complemento: (i.complemento ?? "").trim(),
    bairro: (i.bairro ?? "").trim(),
    cep: ""
  };
  if (campos.rua && (campos.numero || !NUMERO_NO_TEXTO.test(campos.rua))) return campos;

  const inteiro = (i.endereco?.trim() || campos.rua).replace(/\s+/g, " ");
  const texto = inteiro.match(RUA_NO_TEXTO)?.[1];
  if (!texto) return { ...campos, rua: campos.rua || inteiro.split(" - ")[0] };
  const antes = inteiro.slice(0, inteiro.length - texto.length).replace(/(?:[,–-]|\s(?:na|à))\s*$/i, "").trim();
  const condominio = /residencial|condom[ií]nio|edif[ií]cio/i.test(antes) ? antes : "";

  const cep = inteiro.match(/(\d{2})\.?(\d{3})\s*-\s*(\d{3})/);
  // formato do Google: "Rua, 10 - complemento - Bairro, Cidade - UF, 76800-000"
  const google = texto.match(/^[^,]+,\s*[\w.-]+\s+[–-]\s+([^,]+),\s*[^,]+?\s*(?:-|,)\s*[A-Z]{2},\s*\d{5}/);
  const meio = google ? google[1].split(/\s+[–-]\s+/) : null;
  const unidades = texto
    .split(/,|\s+[–-]\s+/)
    .slice(1)
    .map((t) => t.trim().replace(/\s+bairro\s.*$/i, "").replace(/\.$/, ""))
    .filter((t) => UNIDADE.test(t))
    .join(", ");

  let rua = texto.split(FIM_DA_RUA)[0].trim();
  let numero = campos.numero || (texto.match(NUMERO_NO_TEXTO)?.[1].replace(/\./g, "") ?? "");
  // "Avenida Tal 2252": número colado no nome da rua, sem vírgula
  const colado = numero ? null : rua.match(/^(.*\D)\s+(\d{3,5})$/);
  if (colado) [rua, numero] = [colado[1], colado[2]];

  return {
    rua,
    numero,
    complemento: campos.complemento || [condominio, meio ? meio.slice(0, -1).join(" - ") : unidades].filter(Boolean).join(", "),
    bairro: campos.bairro || (meio ? meio[meio.length - 1] : (texto.match(/\bbairro\s+([^,–/]+?)\s*(?=,|–|\/|\s-\s|\.?$)/i)?.[1] ?? "")),
    cep: cep ? `${cep[1]}${cep[2]}-${cep[3]}` : ""
  };
}

// Só dá para afirmar que dois cadastros são o mesmo imóvel quando há rua e um número de verdade ("S/N" não serve).
export function enderecoIdentifica(e: EnderecoComparavel): boolean {
  return limpo(e.rua).length > 0 && /\d/.test(e.numero ?? "");
}

export function mesmoImovel(a: EnderecoComparavel, b: EnderecoComparavel): boolean {
  return enderecoIdentifica(a) && enderecoIdentifica(b) && chaveEndereco(a) === chaveEndereco(b);
}
