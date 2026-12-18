// O que acontece quando a última pessoa assina o contrato de associação do corretor ou do estagiário: o documento
// fica assinado e a assinatura entra no histórico do parceiro.
import { prisma } from "@/lib/prisma";
import { novoEvento, type Ator } from "@/lib/contratos/cadeia";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function concluirAssociacao(tx: Tx, d: { contratoId: string; parceiroId: string; data: string; obs: string; ator: Ator | null; tipo: string; detalhe: Record<string, unknown> }) {
  const assinadoEm = new Date(`${d.data}T00:00:00.000Z`);
  await tx.contratos_cv.update({ where: { id: d.contratoId }, data: { status: "assinado", assinado_em: assinadoEm, assinado_por: d.ator?.parceiroId ?? null, assinado_obs: d.obs, updated_at: new Date() } });
  await novoEvento(tx, d.contratoId, d.ator, d.tipo, { ...d.detalhe, data: d.data });
  await tx.logs_alteracao.create({
    data: {
      parceiro_id: d.ator?.parceiroId ?? null,
      entidade_tipo: "parceiros",
      entidade_id: d.parceiroId,
      acao: "editar",
      dados_antes: { contrato_associacao: "não assinado" },
      dados_depois: { contrato_associacao: `assinado em ${d.data}` }
    }
  });
}
