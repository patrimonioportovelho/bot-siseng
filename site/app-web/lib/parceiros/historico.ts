import { prisma } from "@/lib/prisma";
import { formatDataCalendario, formatMoeda, formatPercentual } from "@/lib/format";
import type { ItemHistorico } from "@/lib/transacoes/historico";

// Aba "Histórico" do parceiro: quem alterou o quê e quando, a partir do que o sistema já registra (logs_alteracao).
type Tipo = "texto" | "moeda" | "percentual" | "data" | "loja" | "troca";
const CAMPOS: [string, string, Tipo][] = [
  ["nome", "Nome", "texto"],
  ["funcao", "Função", "texto"],
  ["status_funcao", "Status", "texto"],
  ["loja_id", "Loja", "loja"],
  ["cpf", "CPF", "texto"],
  ["creci", "CRECI", "texto"],
  ["identidade", "Identidade", "texto"],
  ["expedicao_estado", "Estado de expedição", "texto"],
  ["estado_civil", "Estado civil", "texto"],
  ["uniao_estavel", "União estável", "texto"],
  ["data_nascimento", "Data de nascimento", "data"],
  ["data_entrada", "Data de entrada", "data"],
  ["data_saida", "Data de saída", "data"],
  ["telefone", "Telefone", "texto"],
  ["email", "E-mail", "texto"],
  ["empresa", "Empresa", "texto"],
  ["endereco", "Endereço", "texto"],
  ["link_drive", "Pasta do Drive", "troca"],
  ["fee", "Fee", "moeda"],
  ["porc_proprietario", "% proprietário", "percentual"],
  ["porc_interessado", "% interessado", "percentual"],
  ["dia_fee", "Dia do fee", "texto"],
  ["banco_id", "Banco", "troca"],
  ["agencia", "Agência", "troca"],
  ["conta", "Conta", "troca"],
  ["tipo_conta", "Tipo de conta", "troca"],
  ["tipo_pix", "Tipo de PIX", "troca"],
  ["pix", "Chave PIX", "troca"],
  ["foto_url", "Foto", "troca"],
  ["obs_funcao", "Observações", "texto"],
  ["contrato_associacao", "Contrato de associação", "texto"]
];

const ACOES: Record<string, string> = { criar: "Cadastrou", editar: "Editou o cadastro", excluir: "Apagou o cadastro" };
const vazio = (v: unknown) => v === null || v === undefined || v === "";
const chave = (v: unknown) => (vazio(v) ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

export async function historicoDoParceiro(parceiroId: string): Promise<ItemHistorico[]> {
  const logs = await prisma.logs_alteracao.findMany({
    where: { entidade_tipo: "parceiros", entidade_id: parceiroId },
    orderBy: { criado_em: "desc" },
    take: 100,
    select: { id: true, criado_em: true, parceiro_id: true, acao: true, dados_antes: true, dados_depois: true }
  });
  if (!logs.length) return [];
  const ids = [...new Set(logs.map((l) => l.parceiro_id).filter((x): x is string => !!x))];
  const [pessoas, lojas] = await Promise.all([prisma.parceiros.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } }), prisma.lojas.findMany({ select: { id: true, nome: true } })]);
  const nomes = new Map(pessoas.map((p) => [p.id, p.nome]));
  const nomeLoja = new Map(lojas.map((l) => [l.id, l.nome]));

  const mostrar = (v: unknown, tipo: Tipo): string => {
    if (vazio(v)) return "(vazio)";
    if (tipo === "moeda") return formatMoeda(Number(v));
    if (tipo === "percentual") return `${formatPercentual(Number(v))}%`;
    if (tipo === "data") return formatDataCalendario(new Date(String(v)));
    if (tipo === "loja") return nomeLoja.get(String(v)) ?? "(outra loja)";
    const t = String(v);
    return t.length > 120 ? `${t.slice(0, 120)}…` : t;
  };
  const diferencas = (antes: unknown, depois: unknown): string[] => {
    if (!antes || !depois || typeof antes !== "object" || typeof depois !== "object") return [];
    const a = antes as Record<string, unknown>;
    const d = depois as Record<string, unknown>;
    return CAMPOS.filter(([k]) => k in a && k in d && chave(a[k]) !== chave(d[k])).map(([k, rotulo, tipo]) => (tipo === "troca" ? `${rotulo}: alterado` : `${rotulo}: ${mostrar(a[k], tipo)} → ${mostrar(d[k], tipo)}`));
  };

  return logs.map((l) => ({
    id: l.id,
    quando: l.criado_em.toISOString(),
    quem: l.parceiro_id ? (nomes.get(l.parceiro_id) ?? null) : null,
    acao: ACOES[l.acao] ?? l.acao.replace(/_/g, " "),
    detalhes: diferencas(l.dados_antes, l.dados_depois)
  }));
}
