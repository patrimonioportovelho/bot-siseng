// Imóvel "externo": de fora da imobiliária, criado a partir de uma proposta. Não tem proprietário nem captador;
// quando o administrativo coloca um corretor como captador ("reivindicou"), ele passa a contar como da casa.
// Funções puras: usadas no servidor e no formulário do portal.

export const ORIGEM_EXTERNO = "externo";

// Filtro do Prisma para tirar das estatísticas os externos ainda sem corretor (o valor deles é de oferta, e não
// são captação). `origem` só tem "externo" ou nulo.
export const SEM_EXTERNO_LIVRE = { OR: [{ origem: null }, { parceiro_id: { not: null } }] };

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

export function chaveEndereco(e: EnderecoComparavel): string {
  const rua = limpo(e.rua)
    .split(" ")
    .map((p, i) => (i === 0 ? (ABREVIACOES[p] ?? p) : p))
    .join(" ");
  return [rua, limpo(e.numero).replace(/ /g, ""), limpo(e.complemento).replace(/ /g, "")].join("|");
}

// Só dá para afirmar que dois cadastros são o mesmo imóvel quando há rua e um número de verdade ("S/N" não serve).
export function enderecoIdentifica(e: EnderecoComparavel): boolean {
  return limpo(e.rua).length > 0 && /\d/.test(e.numero ?? "");
}

export function mesmoImovel(a: EnderecoComparavel, b: EnderecoComparavel): boolean {
  return enderecoIdentifica(a) && enderecoIdentifica(b) && chaveEndereco(a) === chaveEndereco(b);
}
