// O que acontece quando a última pessoa assina o contrato de administração: o documento fica assinado, a data de
// assinatura é gravada na administração e o que ainda estava em Captação passa para Ativo.
import { prisma } from "@/lib/prisma";
import { novoEvento, type Ator } from "@/lib/contratos/cadeia";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function concluirAdministracao(tx: Tx, d: { contratoId: string; admImovelId: string; data: string; obs: string; ator: Ator | null; tipo: string; detalhe: Record<string, unknown> }) {
  const assinadoEm = new Date(`${d.data}T00:00:00.000Z`);
  await tx.contratos_cv.update({ where: { id: d.contratoId }, data: { status: "assinado", assinado_em: assinadoEm, assinado_por: d.ator?.parceiroId ?? null, assinado_obs: d.obs, updated_at: new Date() } });
  const a = await tx.adm_imoveis.findUnique({ where: { id: d.admImovelId }, select: { status: true, data_assinatura: true } });
  const ativa = a?.status === "Captação";
  await novoEvento(tx, d.contratoId, d.ator, d.tipo, { ...d.detalhe, data: d.data, ...(ativa ? { status_novo: "Ativo" } : {}) });
  if (!a) return;
  const status = ativa ? "Ativo" : a.status;
  await tx.adm_imoveis.update({ where: { id: d.admImovelId }, data: { data_assinatura: assinadoEm, status, updated_at: new Date() } });
  await tx.logs_alteracao.create({
    data: {
      parceiro_id: d.ator?.parceiroId ?? null,
      entidade_tipo: "adm_imoveis",
      entidade_id: d.admImovelId,
      acao: "editar",
      dados_antes: { status: a.status, data_assinatura: a.data_assinatura },
      dados_depois: { status, data_assinatura: assinadoEm }
    }
  });
}
