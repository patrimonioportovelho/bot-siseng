// Imóvel de outro cliente como amostra: sai rua e bairro, sem número, quadra, lote nem apartamento.
import { partesDoEndereco, type ImovelComEndereco } from "@/lib/imoveis/externo";

const VIA = /^(r\.|rua\b|av\b|av\.|avenida\b|travessa\b|tv\.|estr\.|estrada\b|rod\.|rod\b|rodovia\b|br[\s-]?\d|alameda\b|linha\b|ramal\b)/i;
const LOTEAMENTO = /\b(?:loteamento|residencial|condom[ií]nio)\s+[^,.(/0-9–-]{3,40}/i;

export function ruaEBairro(im: ImovelComEndereco): { rua: string; bairro: string } {
  const p = partesDoEndereco({ ...im, complemento: null });
  // sem campo de rua, o texto inteiro só serve se começar como um logradouro (descrição de matrícula não serve)
  const rua = im.rua?.trim() || VIA.test(p.rua) ? p.rua : "";
  return {
    rua: rua
      .split(/,|\(|\s+n\.?\s*[º°]|\s+(?:quadra|qd\.?|lote|lt\.?|casa|apto?\.?|apartamento|bloco|cep)\b/i)[0]
      .replace(/^(.*[A-Za-zÀ-ú]{3,}\.?)\s+\d{3,5}$/, "$1")
      .replace(/^(?:quadra|qd\.?|lote|lt\.?)\s.*$/i, "")
      .trim(),
    bairro: (p.bairro || (im.endereco?.match(LOTEAMENTO)?.[0] ?? "")).replace(/\s*\bCEP\b.*$/i, "").trim()
  };
}
