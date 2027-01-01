"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireEdicao, logAlteracao } from "@/lib/auth";
import { ORIGEM_MANUAL, atualizarLocalizacao, localizarPendentes } from "@/lib/imoveis/localizacao";

type Resposta = { ok: boolean; mensagem: string };

function revalidar(imovelId: string) {
  revalidatePath(`/imoveis/${imovelId}`);
  revalidatePath("/imoveis/mapa");
}

export async function salvarPontoAction(imovelId: string, latitude: number, longitude: number): Promise<Resposta> {
  await requireEdicao("imoveis");
  // dentro do Brasil
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -34 || latitude > 6 || longitude < -74 || longitude > -32) {
    return { ok: false, mensagem: "Ponto inválido." };
  }
  await prisma.imoveis.update({ where: { id: imovelId }, data: { latitude, longitude, localizacao_origem: ORIGEM_MANUAL } });
  await logAlteracao({ entidadeTipo: "imoveis", entidadeId: imovelId, acao: "marcar_no_mapa", dadosDepois: { latitude, longitude } });
  revalidar(imovelId);
  return { ok: true, mensagem: "Ponto salvo." };
}

export async function removerPontoAction(imovelId: string): Promise<Resposta> {
  await requireEdicao("imoveis");
  // fica como "manual" sem ponto: a busca automática não põe de volta um ponto que a pessoa tirou
  await prisma.imoveis.update({ where: { id: imovelId }, data: { latitude: null, longitude: null, localizacao_origem: ORIGEM_MANUAL } });
  await logAlteracao({ entidadeTipo: "imoveis", entidadeId: imovelId, acao: "tirar_do_mapa" });
  revalidar(imovelId);
  return { ok: true, mensagem: "Ponto removido." };
}

export async function buscarPontoPelaInscricaoAction(imovelId: string): Promise<Resposta> {
  await requireEdicao("imoveis");
  // pedido explícito: vale mesmo que o ponto atual tenha sido marcado à mão
  await prisma.imoveis.update({ where: { id: imovelId }, data: { localizacao_origem: null } });
  const r = await atualizarLocalizacao(imovelId, 10_000);
  revalidar(imovelId);
  if (r === "localizado") return { ok: true, mensagem: "Achei o lote pela inscrição." };
  if (r === "sem_lote") return { ok: false, mensagem: "A Prefeitura não tem lote com essa inscrição. Confira o número ou marque o ponto no mapa." };
  if (r === "falhou") return { ok: false, mensagem: "O serviço da Prefeitura não respondeu. Tente de novo mais tarde." };
  return { ok: false, mensagem: "A busca precisa da inscrição municipal completa (14 dígitos) de um imóvel de Porto Velho." };
}

export async function localizarPendentesAction(): Promise<Resposta> {
  await requireEdicao("imoveis");
  const r = await localizarPendentes();
  revalidatePath("/imoveis/mapa");
  const partes = [`${r.localizado} imóveis colocados no mapa`, `${r.sem_lote} sem lote na Prefeitura`];
  if (r.falhou) partes.push(`${r.falhou} sem resposta do serviço`);
  if (r.restantes) partes.push(`faltam ${r.restantes}, clique de novo`);
  return { ok: true, mensagem: partes.join(" · ") + "." };
}
