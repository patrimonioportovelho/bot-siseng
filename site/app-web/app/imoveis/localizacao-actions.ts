"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireEdicao, logAlteracao } from "@/lib/auth";
import { ORIGEM_MANUAL, atualizarLocalizacao, localizarPendentes } from "@/lib/imoveis/localizacao";
import { enderecoMaisProximo } from "@/lib/imoveis/ibge";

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
  const r = await atualizarLocalizacao(imovelId, 10_000, true);
  revalidar(imovelId);
  if (r === "localizado") return { ok: true, mensagem: "Achei o lote pela inscrição." };
  if (r === "pelo_endereco") return { ok: true, mensagem: "Achei pela rua e número (IBGE)." };
  if (r === "aproximado") return { ok: true, mensagem: "Ponto aproximado, por um número vizinho (IBGE). Confira no mapa." };
  if (r === "mantido") return { ok: false, mensagem: "Mantive o ponto marcado à mão: a inscrição não achou lote na Prefeitura." };
  if (r === "sem_lote") return { ok: false, mensagem: "Não achei pela inscrição nem pelo endereço. Confira o cadastro ou marque o ponto no mapa." };
  if (r === "falhou") return { ok: false, mensagem: "A busca não respondeu. Tente de novo mais tarde." };
  return { ok: false, mensagem: "A busca precisa da inscrição municipal completa ou de rua e número em Porto Velho ou Jaru." };
}

// Sugestão para quem marca o pino: o endereço do IBGE mais perto do ponto. Não grava nada.
export async function enderecoProximoAction(latitude: number, longitude: number): Promise<string | null> {
  await requireEdicao("imoveis");
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const e = await enderecoMaisProximo(latitude, longitude);
  return e ? `${[`${e.logradouro}, ${e.numero}`, e.bairro, e.cep && `CEP ${e.cep}`].filter(Boolean).join(" - ")} (a ${e.metros} m)` : null;
}

export async function localizarPendentesAction(): Promise<Resposta> {
  await requireEdicao("imoveis");
  const r = await localizarPendentes();
  revalidatePath("/imoveis/mapa");
  const noMapa = r.localizado + r.pelo_endereco + r.aproximado;
  const partes = [`${noMapa} imóveis colocados no mapa`, `${r.sem_lote} não encontrados`];
  if (r.falhou) partes.push(`${r.falhou} sem resposta do serviço`);
  if (r.restantes) partes.push(`faltam ${r.restantes}, clique de novo`);
  return { ok: true, mensagem: partes.join(" · ") + "." };
}
