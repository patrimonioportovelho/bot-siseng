// Quadro de PRODUÇÃO (Central de Marketing, 16/12/2026): cada entrega (foto, vídeo, Reels...) de uma demanda tem sua
// própria esteira. Arquivo puro (sem banco): usado pelas telas e pelo servidor.

export const STATUS_PRODUCAO = [
  { id: "pronto", label: "Pronto para produzir", cor: "border-t-sky-500" },
  { id: "pausado", label: "Pausado", cor: "border-t-amber-400" },
  { id: "em_producao", label: "Em produção", cor: "border-t-primary" },
  { id: "em_aprovacao", label: "Em aprovação", cor: "border-t-violet-500" },
  { id: "correcao", label: "Correção", cor: "border-t-orange-500" },
  { id: "aprovado", label: "Aprovado", cor: "border-t-teal-500" },
  { id: "concluido", label: "Concluído", cor: "border-t-green-600" }
] as const;

export type StatusProducaoId = (typeof STATUS_PRODUCAO)[number]["id"];

// peças cadastradas antes do quadro guardam os nomes antigos
const ANTIGO: Record<string, StatusProducaoId> = {
  Pendente: "pronto",
  "Em produção": "em_producao",
  "Em revisão": "em_aprovacao",
  Aprovado: "aprovado",
  Entregue: "concluido"
};
export const statusDaProducao = (s: string): StatusProducaoId => ANTIGO[s] ?? (STATUS_PRODUCAO.some((x) => x.id === s) ? (s as StatusProducaoId) : "pronto");
export const labelProducao = (s: string) => STATUS_PRODUCAO.find((x) => x.id === statusDaProducao(s))!.label;

const PASSOS: Record<StatusProducaoId, StatusProducaoId[]> = {
  pronto: ["em_producao", "pausado"],
  pausado: ["pronto", "em_producao"],
  em_producao: ["em_aprovacao", "pausado"],
  em_aprovacao: ["aprovado", "correcao"],
  correcao: ["em_producao", "em_aprovacao", "pausado"],
  aprovado: ["concluido", "correcao"],
  concluido: ["em_producao"]
};

// só o gerente de marketing (ou o diretor): aprovar, pedir correção e reabrir o que já foi concluído
const doGerente = (de: StatusProducaoId, para: StatusProducaoId) => para === "aprovado" || para === "correcao" || de === "concluido";

export const passosPossiveis = (atual: string, gerente: boolean) => {
  const de = statusDaProducao(atual);
  return PASSOS[de].filter((para) => gerente || !doGerente(de, para));
};

export function motivoBloqueio(atual: string, para: string, gerente: boolean): string | null {
  const de = statusDaProducao(atual);
  if (!PASSOS[de].includes(para as StatusProducaoId)) return `De “${labelProducao(de)}” não dá para ir direto para “${labelProducao(para)}”.`;
  if (!gerente && doGerente(de, para as StatusProducaoId)) return "Só o gerente de marketing (ou o diretor) pode fazer isso.";
  return null;
}

// O que cada passo pede antes de acontecer.
export function pedidoDoPasso(atual: string, para: string): { texto?: { rotulo: string; obrigatorio: boolean }; link?: string; titulo: string } {
  const de = statusDaProducao(atual);
  if (para === "pausado") return { titulo: "Pausar a produção", texto: { rotulo: "Motivo da pausa e o que falta para retomar", obrigatorio: true } };
  if (para === "em_aprovacao") return { titulo: "Enviar para aprovação", link: "Link do material para o gerente revisar", texto: { rotulo: "Observação (opcional)", obrigatorio: false } };
  if (para === "aprovado") return { titulo: "Aprovar o material", texto: { rotulo: "Comentário (opcional)", obrigatorio: false } };
  if (para === "correcao") return { titulo: "Pedir correção", texto: { rotulo: "O que precisa ajustar", obrigatorio: true } };
  if (para === "concluido") return { titulo: "Registrar a entrega", link: "Link da pasta ou arquivo no Drive que o corretor vai acessar", texto: { rotulo: "Observação (opcional)", obrigatorio: false } };
  if (de === "concluido") return { titulo: "Reabrir a produção", texto: { rotulo: "Motivo da reabertura", obrigatorio: true } };
  return { titulo: para === "em_producao" ? "Iniciar a produção" : "Voltar para pronto" };
}

export const linkValido = (v: string) => /^https?:\/\/\S+\.\S+/i.test(v.trim());

// Marcos de captação dentro de "Em produção" (o corretor acompanha sem precisar de mais colunas).
export const MARCOS = [
  { id: "captacao_confirmada", label: "Captação confirmada" },
  { id: "gravacao_realizada", label: "Gravação/fotos feitas" },
  { id: "edicao_iniciada", label: "Em edição" }
] as const;
export type MarcoId = (typeof MARCOS)[number]["id"];

export function resumoProducao(status: string, marcos: unknown): string {
  const s = statusDaProducao(status);
  const m = (marcos ?? {}) as Record<string, string>;
  if (s !== "em_producao") return labelProducao(s);
  const ultimo = [...MARCOS].reverse().find((x) => m[x.id]);
  return ultimo ? `Em produção · ${ultimo.label.toLowerCase()}` : "Em produção";
}
