// Em que pé está o imóvel, deduzido do que está ligado a ele. É a coluna do quadro de Imóveis: ninguém arrasta,
// muda quando a transação, a administração, a captação ou o anúncio mudam.
export type SituacaoId = "captacao" | "anunciado" | "negociacao" | "locado" | "vendido" | "carteira";

export const SITUACOES: { id: SituacaoId; label: string; tom: string }[] = [
  { id: "captacao", label: "Em captação / gestão", tom: "bg-violet-50 text-violet-700 border-violet-200" },
  { id: "anunciado", label: "Anunciado", tom: "bg-sky-50 text-sky-700 border-sky-200" },
  { id: "negociacao", label: "Em negociação", tom: "bg-amber-50 text-amber-700 border-amber-200" },
  { id: "locado", label: "Locado", tom: "bg-green-50 text-green-700 border-green-200" },
  { id: "vendido", label: "Vendido", tom: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  { id: "carteira", label: "Sem negócio ativo", tom: "bg-gray-100 text-gray-600 border-gray-200" }
];

export const labelSituacao = (id: SituacaoId) => SITUACOES.find((s) => s.id === id)?.label ?? id;

// O que precisa ser buscado junto com o imóvel (só o que não foi apagado).
export const VINCULOS_DA_SITUACAO = {
  transacoes: { where: { excluido: false }, select: { tipo: true, status: true } },
  adm_imoveis: { where: { excluido: false }, select: { status: true } },
  gestoes: { where: { excluido: false }, select: { coluna: true } },
  propostas: { select: { created_at: true } }
} as const;

type Dados = {
  anuncio_id: string | null;
  anuncio_validade: Date | null;
  transacoes: { tipo: string; status: string | null }[];
  adm_imoveis: { status: string }[];
  gestoes: { coluna: string }[];
  propostas: { created_at: Date }[];
};

const DIAS_DE_PROPOSTA_ABERTA = 30;

export function anuncioAtivo(i: { anuncio_id: string | null; anuncio_validade: Date | null }, agora = new Date()): boolean {
  if (!i.anuncio_id?.trim()) return false;
  // sem validade informada conta como ativo; a validade vale até o fim do dia
  return !i.anuncio_validade || i.anuncio_validade.getTime() + 24 * 3600 * 1000 > agora.getTime();
}

export function situacaoDoImovel(i: Dados, agora = new Date()): SituacaoId {
  const gestoes = i.gestoes.map((g) => g.coluna);
  const adm = i.adm_imoveis.map((a) => a.status);
  const propostaRecente = i.propostas.some((p) => agora.getTime() - p.created_at.getTime() < DIAS_DE_PROPOSTA_ABERTA * 24 * 3600 * 1000);

  if (i.transacoes.some((t) => t.status?.startsWith("Elaboração")) || gestoes.includes("proposta_negociacao") || propostaRecente) return "negociacao";
  if (i.transacoes.some((t) => t.status === "Imóvel em Locação" || t.status === "Imóvel em locação sem administração") || adm.includes("Locado")) return "locado";
  if (anuncioAtivo(i, agora) || gestoes.some((c) => c === "comercializacao" || c === "visitas") || adm.includes("Ativo")) return "anunciado";
  if (gestoes.length > 0 || adm.includes("Captação")) return "captacao";
  if (i.transacoes.some((t) => t.tipo === "Compra e Venda" && t.status === "Transação Finalizada")) return "vendido";
  return "carteira";
}
