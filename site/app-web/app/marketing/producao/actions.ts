"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { logAlteracao, requireEdicao } from "@/lib/auth";
import { acessosDaSessao } from "@/lib/acessos";
import { ehGerenteMarketing } from "@/lib/marketing/gerente";
import { colunaDaOrdem } from "@/lib/marketing/opcoes";
import { MARCOS, linkValido, motivoBloqueio, pedidoDoPasso, statusDaProducao, type MarcoId } from "@/lib/marketing/producao";

// Ações do quadro de Produção. Devolvem { ok, erro } (em produção o Next esconde a mensagem de erro lançado).
type R = { ok: true } | { ok: false; erro: string };

async function sessao() {
  const s = await requireEdicao("marketing");
  return { id: s.parceiroId, nome: s.nome, gerente: ehGerenteMarketing(acessosDaSessao(s)) };
}

function recarregar(ordemId: string) {
  revalidatePath("/marketing/producao");
  revalidatePath("/marketing");
  revalidatePath(`/marketing/${ordemId}`);
  revalidatePath("/portal/agenda");
}

export async function mudarStatusProducaoAction(id: string, para: string, dados: { comentario?: string; link?: string } = {}): Promise<R> {
  const quem = await sessao();
  const p = await prisma.marketing_producoes.findUnique({
    where: { id },
    include: { marketing_ordens: { select: { id: true, coluna: true, briefing_completo: true, link_arquivos: true, excluido: true } } }
  });
  if (!p || p.excluido || p.marketing_ordens.excluido) return { ok: false, erro: "Produção não encontrada." };
  const de = statusDaProducao(p.status);
  if (de === para) return { ok: true };
  const bloqueio = motivoBloqueio(p.status, para, quem.gerente);
  if (bloqueio) return { ok: false, erro: bloqueio };

  const comentario = dados.comentario?.replace(/\s+/g, " ").trim().slice(0, 1000) || null;
  const link = dados.link?.trim() || null;
  const pede = pedidoDoPasso(p.status, para);
  if (pede.texto?.obrigatorio && (comentario?.length ?? 0) < 5) return { ok: false, erro: `Preencha: ${pede.texto.rotulo.toLowerCase()}.` };
  if (pede.link && !(link && linkValido(link))) return { ok: false, erro: "Informe um link válido (começando com http)." };
  // "o briefing autoriza a produção"
  if (para === "em_producao" && de !== "concluido" && de !== "correcao") {
    if (!p.responsavel_parceiro_id) return { ok: false, erro: "Defina o responsável desta produção antes de começar." };
    if (!p.marketing_ordens.briefing_completo) return { ok: false, erro: "O briefing da demanda está incompleto. Preencha na ficha da demanda antes de começar a produção." };
  }

  const agora = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.marketing_producoes.update({
      where: { id },
      data: {
        status: para,
        status_atualizado_em: agora,
        updated_at: agora,
        pendencia: para === "pausado" || para === "correcao" ? comentario : null,
        ...(para === "em_aprovacao" ? { versao_aprovacao_url: link } : {}),
        ...(para === "concluido" ? { arquivo_final_url: link } : {}),
        ...(para === "correcao" ? { revisoes: { increment: 1 } } : {})
      }
    });
    await tx.marketing_producao_eventos.create({ data: { producao_id: id, tipo: "etapa", de, para, comentario, link, autor_id: quem.id, autor_nome: quem.nome } });
  });

  // a demanda acompanha: produção começou, sai de "Nova solicitação"/"Stand by"
  if (para === "em_producao" && ["recebido", "stand_by"].includes(colunaDaOrdem(p.marketing_ordens.coluna))) {
    await prisma.marketing_ordens.update({ where: { id: p.marketing_ordem_id }, data: { coluna: "em_andamento", bloqueio: null, coluna_atualizada_em: agora, updated_at: agora } });
  }
  // entrega registrada: o link aparece para o corretor e acende o aviso no portal
  if (para === "concluido" && link) {
    if (!p.marketing_ordens.link_arquivos) await prisma.marketing_ordens.update({ where: { id: p.marketing_ordem_id }, data: { link_arquivos: link, updated_at: agora } });
    await prisma.solicitacoes_agenda.updateMany({ where: { marketing_ordem_id: p.marketing_ordem_id, excluido: false }, data: { visto_pelo_corretor: false } });
  }
  await logAlteracao({ entidadeTipo: "marketing_producoes", entidadeId: id, acao: "mudar_status", dadosAntes: { status: de }, dadosDepois: { status: para } }).catch(() => undefined);
  recarregar(p.marketing_ordem_id);
  return { ok: true };
}

export async function marcarMarcoAction(id: string, marco: MarcoId): Promise<R> {
  const quem = await sessao();
  if (!MARCOS.some((m) => m.id === marco)) return { ok: false, erro: "Marco inválido." };
  const p = await prisma.marketing_producoes.findUnique({ where: { id }, select: { marcos: true, marketing_ordem_id: true } });
  if (!p) return { ok: false, erro: "Produção não encontrada." };
  const marcos = { ...((p.marcos ?? {}) as Record<string, string>) };
  const ligado = !marcos[marco];
  if (ligado) marcos[marco] = new Date().toISOString();
  else delete marcos[marco];
  await prisma.marketing_producoes.update({ where: { id }, data: { marcos, updated_at: new Date() } });
  await prisma.marketing_producao_eventos.create({
    data: { producao_id: id, tipo: "marco", comentario: `${ligado ? "Marcou" : "Desmarcou"}: ${MARCOS.find((m) => m.id === marco)!.label}`, autor_id: quem.id, autor_nome: quem.nome }
  });
  recarregar(p.marketing_ordem_id);
  return { ok: true };
}

export async function salvarProducaoAction(id: string, dados: { responsavelId: string; prazo: string }): Promise<R> {
  await sessao();
  const p = await prisma.marketing_producoes.findUnique({ where: { id }, select: { marketing_ordem_id: true, responsavel_parceiro_id: true, prazo_entrega: true } });
  if (!p) return { ok: false, erro: "Produção não encontrada." };
  const depois = { responsavel_parceiro_id: dados.responsavelId || null, prazo_entrega: /^\d{4}-\d{2}-\d{2}$/.test(dados.prazo) ? new Date(`${dados.prazo}T00:00:00.000Z`) : null };
  await prisma.marketing_producoes.update({ where: { id }, data: { ...depois, updated_at: new Date() } });
  await logAlteracao({ entidadeTipo: "marketing_producoes", entidadeId: id, acao: "editar", dadosAntes: p, dadosDepois: depois }).catch(() => undefined);
  recarregar(p.marketing_ordem_id);
  return { ok: true };
}

export async function novaProducaoAction(dados: { ordemId: string; peca: string; responsavelId: string; prazo: string }): Promise<R> {
  const quem = await sessao();
  const peca = dados.peca.trim().slice(0, 120);
  if (!dados.ordemId || !peca) return { ok: false, erro: "Escolha a demanda e informe o que será produzido." };
  const ordem = await prisma.marketing_ordens.findUnique({ where: { id: dados.ordemId }, select: { excluido: true } });
  if (!ordem || ordem.excluido) return { ok: false, erro: "Demanda não encontrada." };
  const criada = await prisma.marketing_producoes.create({
    data: {
      marketing_ordem_id: dados.ordemId,
      peca,
      status: "pronto",
      status_atualizado_em: new Date(),
      responsavel_parceiro_id: dados.responsavelId || null,
      prazo_entrega: /^\d{4}-\d{2}-\d{2}$/.test(dados.prazo) ? new Date(`${dados.prazo}T00:00:00.000Z`) : null
    }
  });
  await prisma.marketing_producao_eventos.create({ data: { producao_id: criada.id, tipo: "criada", para: "pronto", autor_id: quem.id, autor_nome: quem.nome } });
  recarregar(dados.ordemId);
  return { ok: true };
}
