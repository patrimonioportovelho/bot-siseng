"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { logAlteracao, requireEdicao } from "@/lib/auth";
import { verificarPin } from "@/lib/pin";
import { hojeInputDate } from "@/lib/format";
import { compromissosNoBloqueio, criarAtividadeDaAgenda, validarBloqueio, type EntradaAtividade, type EntradaBloqueio } from "@/lib/agenda/servico";
import { bloqueiosAtivos } from "@/lib/agenda/bloqueios";
import { enviarConvites, type ResultadoConvite } from "@/lib/agenda/convite";

type Falha = { ok: false; erro: string };

function atualizarTelas() {
  revalidatePath("/manutencao/calendario");
  revalidatePath("/portal/agenda");
  revalidatePath("/marketing/agenda");
}

// Bloquear e liberar dias é do marketing e precisa do PIN de quem assina.
export async function criarBloqueioAction(entrada: EntradaBloqueio, pin: string): Promise<{ ok: true; jaMarcados: number } | Falha> {
  const sessao = await requireEdicao("marketing");
  const v = validarBloqueio(entrada, hojeInputDate());
  if (!v.ok) return v;
  const conferido = await verificarPin(sessao.parceiroId, pin);
  if (!conferido.ok) return { ok: false, erro: conferido.erro };

  const criado = await prisma.agenda_bloqueios.create({ data: { ...v.dados, criado_por: sessao.parceiroId } });
  await logAlteracao({ entidadeTipo: "agenda_bloqueios", entidadeId: criado.id, acao: "criar", dadosDepois: criado });
  const b = (await bloqueiosAtivos()).find((x) => x.id === criado.id);
  atualizarTelas();
  return { ok: true, jaMarcados: b ? await compromissosNoBloqueio(b, hojeInputDate()) : 0 };
}

export async function removerBloqueioAction(id: string, pin: string): Promise<{ ok: true } | Falha> {
  const sessao = await requireEdicao("marketing");
  const conferido = await verificarPin(sessao.parceiroId, pin);
  if (!conferido.ok) return { ok: false, erro: conferido.erro };
  const r = await prisma.agenda_bloqueios.updateMany({ where: { id, removido_em: null }, data: { removido_por: sessao.parceiroId, removido_em: new Date() } });
  if (r.count !== 1) return { ok: false, erro: "Esse bloqueio já foi removido." };
  await logAlteracao({ entidadeTipo: "agenda_bloqueios", entidadeId: id, acao: "editar", dadosDepois: { removido: true } });
  atualizarTelas();
  return { ok: true };
}

export async function criarAtividadeAgendaAction(entrada: EntradaAtividade, mandarEmail: boolean): Promise<{ ok: true; participantes: number; convite: ResultadoConvite | null } | Falha> {
  const sessao = await requireEdicao("atividades");
  const r = await criarAtividadeDaAgenda(sessao.parceiroId, entrada);
  if (!r.ok) return r;
  await logAlteracao({ entidadeTipo: "agenda_atividades", entidadeId: r.id, acao: "criar", dadosDepois: { ...entrada, participantes: r.participantes } });
  const convite = mandarEmail ? await enviarConvites(r.id) : null;
  atualizarTelas();
  return { ok: true, participantes: r.participantes, convite };
}

export async function enviarConvitesAgendaAction(id: string): Promise<{ ok: true; convite: ResultadoConvite } | Falha> {
  await requireEdicao("atividades");
  const convite = await enviarConvites(id);
  revalidatePath(`/manutencao/calendario/${id}`);
  return { ok: true, convite };
}

// só quem criou (ou o Diretor) apaga
export async function excluirAtividadeAgendaAction(id: string): Promise<{ ok: true } | Falha> {
  const sessao = await requireEdicao("atividades");
  const a = await prisma.agenda_atividades.findUnique({ where: { id }, select: { criado_por: true, excluido: true } });
  if (!a || a.excluido) return { ok: false, erro: "Atividade não encontrada." };
  if (a.criado_por !== sessao.parceiroId && !sessao.isAdm) return { ok: false, erro: "Só quem criou ou o Diretor pode apagar." };
  await prisma.agenda_atividades.update({ where: { id }, data: { excluido: true } });
  await logAlteracao({ entidadeTipo: "agenda_atividades", entidadeId: id, acao: "excluir" });
  atualizarTelas();
  return { ok: true };
}
