// O que acontece quando a última pessoa assina a ficha ou o contrato de gestão: o documento fica assinado, o prazo
// passa a contar desse dia, o vencimento vai para a agenda e o card sai da captação para "Gestão Ativa do Imóvel".
// Dali para a Comercialização, só o administrativo move.
import { prisma } from "@/lib/prisma";
import { novoEvento, type Ator } from "@/lib/contratos/cadeia";
import { concluirAssociacao, concluirDistrato } from "@/lib/parceiros/conclusao";
import { concluirAdministracao } from "@/lib/administracoes/conclusao";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
const AINDA_EM_CAPTACAO = ["captacao_ficha", "captacao_exclusiva"];

export const hojePortoVelho = (quando = new Date()) => new Date(quando.getTime() - 4 * 3600 * 1000).toISOString().slice(0, 10);
// data da assinatura: já vem como dia (baixa manual) ou como instante (Clicksign)
export const diaDe = (v: string) => (v.length === 10 ? v : hojePortoVelho(new Date(v)));
export const vencimentoDe = (data: string, dias: number) => new Date(new Date(`${data}T00:00:00.000Z`).getTime() + dias * 24 * 60 * 60 * 1000);

export async function concluirAssinatura(
  tx: Tx,
  d: { contratoId: string; gestaoId: string; data: string; obs: string; ator: Ator | null; tipo: string; detalhe: Record<string, unknown> }
) {
  const g = await tx.gestoes.findUnique({ where: { id: d.gestaoId }, select: { coluna: true, tipo: true, prazo_gestao_dias: true, data_assinatura: true } });
  if (!g) return;
  const assinadoEm = new Date(`${d.data}T00:00:00.000Z`);
  await tx.contratos_cv.update({ where: { id: d.contratoId }, data: { status: "assinado", assinado_em: assinadoEm, assinado_por: d.ator?.parceiroId ?? null, assinado_obs: d.obs, updated_at: new Date() } });
  const move = AINDA_EM_CAPTACAO.includes(g.coluna);
  await tx.gestoes.update({ where: { id: d.gestaoId }, data: { data_assinatura: assinadoEm, updated_at: new Date(), ...(move ? { coluna: "gestao_ativa" } : {}) } });

  await tx.gestao_atividades.deleteMany({ where: { gestao_id: d.gestaoId, tipo: "vencimento_contrato", feito: false } });
  const vence = g.prazo_gestao_dias ? vencimentoDe(d.data, g.prazo_gestao_dias) : null;
  if (vence) {
    await tx.gestao_atividades.create({
      data: {
        gestao_id: d.gestaoId,
        tipo: "vencimento_contrato",
        titulo: g.tipo === "captacao" ? "Vencimento da autorização de comercialização (ficha de captação)" : "Vencimento do contrato de gestão",
        data: vence,
        feito: false
      }
    });
  }
  await novoEvento(tx, d.contratoId, d.ator, d.tipo, { ...d.detalhe, data: d.data, ...(vence ? { vence: vence.toISOString().slice(0, 10) } : {}), ...(move ? { moveu_para: "gestao_ativa" } : {}) });
  await tx.logs_alteracao.create({
    data: {
      parceiro_id: d.ator?.parceiroId ?? null,
      entidade_tipo: "gestoes",
      entidade_id: d.gestaoId,
      acao: "editar",
      dados_antes: { coluna: g.coluna, data_assinatura: g.data_assinatura },
      dados_depois: { coluna: move ? "gestao_ativa" : g.coluna, data_assinatura: assinadoEm }
    }
  });
}

// Conclui o documento onde quer que ele esteja: na gestão (ficha e contrato de gestão), no parceiro (contrato de
// associação) ou na administração.
export async function concluirDoDocumento(tx: Tx, d: { contratoId: string; data: string; obs: string; ator: Ator | null; tipo: string; detalhe: Record<string, unknown> }) {
  const c = await tx.contratos_cv.findUnique({ where: { id: d.contratoId }, select: { gestao_id: true, parceiro_id: true, adm_imovel_id: true, modelo: true } });
  if (c?.gestao_id) return concluirAssinatura(tx, { ...d, gestaoId: c.gestao_id });
  if (c?.adm_imovel_id) return concluirAdministracao(tx, { ...d, admImovelId: c.adm_imovel_id });
  if (c?.parceiro_id && c.modelo.startsWith("distrato_associacao")) return concluirDistrato(tx, { ...d, parceiroId: c.parceiro_id });
  if (c?.parceiro_id) return concluirAssociacao(tx, { ...d, parceiroId: c.parceiro_id });
}
