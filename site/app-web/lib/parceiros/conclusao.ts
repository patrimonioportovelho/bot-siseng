// O que acontece quando a última pessoa assina o contrato de associação do corretor ou do estagiário: o documento
// fica assinado e a assinatura entra no histórico do parceiro.
import { prisma } from "@/lib/prisma";
import { novoEvento, type Ator } from "@/lib/contratos/cadeia";
import { FUNCOES_EQUIPE } from "@/lib/parceiros/opcoes";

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

// Distrato assinado por todos: o documento fica assinado e o cadastro do corretor passa para Inativo. Segue a mesma
// regra de quando o administrativo marca Inativo na ficha (ver app/parceiros/actions.ts): com CRECI continua como Corretor
// Externo, sem CRECI vira Desligado. A data de saída é a do distrato.
export async function concluirDistrato(tx: Tx, d: { contratoId: string; parceiroId: string; data: string; obs: string; ator: Ator | null; tipo: string; detalhe: Record<string, unknown> }) {
  const assinadoEm = new Date(`${d.data}T00:00:00.000Z`);
  await tx.contratos_cv.update({ where: { id: d.contratoId }, data: { status: "assinado", assinado_em: assinadoEm, assinado_por: d.ator?.parceiroId ?? null, assinado_obs: d.obs, updated_at: new Date() } });
  const versao = await tx.contratos_cv_versoes.findFirst({ where: { contrato_id: d.contratoId }, orderBy: { numero: "desc" }, select: { dados: true } });
  const params = (versao?.dados as { Params?: { dataSaida?: string } } | null)?.Params;
  const saida = params?.dataSaida && /^\d{4}-\d{2}-\d{2}$/.test(params.dataSaida) ? params.dataSaida : d.data;
  const p = await tx.parceiros.findUnique({ where: { id: d.parceiroId }, select: { funcao: true, status_funcao: true, creci: true, data_saida: true } });
  const saidaData = new Date(`${saida}T00:00:00.000Z`);
  const depois = {
    status_funcao: "Inativo",
    funcao: p && FUNCOES_EQUIPE.includes(p.funcao) ? (p.creci ? "Corretor Externo" : "Desligado") : p?.funcao,
    data_saida: saidaData,
    contrato_associacao: `distratado em ${saida.split("-").reverse().join("/")}`
  };
  await novoEvento(tx, d.contratoId, d.ator, d.tipo, { ...d.detalhe, data: d.data, data_saida: saida, cadastro: "inativado" });
  if (!p) return;
  await tx.parceiros.update({ where: { id: d.parceiroId }, data: { status_funcao: depois.status_funcao, funcao: depois.funcao, data_saida: saidaData, updated_at: new Date() } });
  await tx.logs_alteracao.create({
    data: {
      parceiro_id: d.ator?.parceiroId ?? null,
      entidade_tipo: "parceiros",
      entidade_id: d.parceiroId,
      acao: "editar",
      dados_antes: { status_funcao: p.status_funcao, funcao: p.funcao, data_saida: p.data_saida, contrato_associacao: "assinado" },
      dados_depois: depois
    }
  });
}
