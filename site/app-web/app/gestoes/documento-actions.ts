"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession, requireEdicao } from "@/lib/auth";
import { requirePortalSession } from "@/lib/portal-auth";
import { criarUploadAssinadoDocumento } from "@/lib/supabase-admin";
import { lerTexto, type ItemEditado } from "@/lib/contratos/servico";
import { sincronizar } from "@/lib/contratos/assinatura";
import type { Ator } from "@/lib/contratos/cadeia";
import * as doc from "@/lib/gestoes/documento";
import * as ass from "@/lib/gestoes/assinar";
import type { Baixa, SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";

// Ações do documento da gestão, usadas no portal (corretor, só o que é dele, sem PIN) e no administrativo (quem tem
// edição em Atividades). Quem é a pessoa sai sempre da sessão, nunca da tela.
type Area = "portal" | "admin";
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const redirecionou = (e: unknown) => !!e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

async function ator(area: Area, gestaoId: string, somenteLer: boolean): Promise<Ator | null> {
  if (area === "admin") {
    const s = somenteLer ? await requireAdminSession() : await requireEdicao("atividades");
    return { parceiroId: s.parceiroId, nome: s.nome };
  }
  const s = await requirePortalSession();
  const g = await prisma.gestoes.findFirst({ where: { id: gestaoId, parceiro_id: s.parceiroId, excluido: false }, select: { id: true } });
  return g ? { parceiroId: s.parceiroId, nome: s.nome } : null;
}

async function rodar<T extends object>(area: Area, gestaoId: string, fn: (a: Ator) => Promise<R<T>>, opcoes: { somenteLer?: boolean; semAtualizar?: boolean } = {}): Promise<R<T>> {
  try {
    const a = await ator(area, gestaoId, !!opcoes.somenteLer);
    if (!a) return { ok: false, erro: "Este imóvel não é do seu cadastro." };
    const r = await fn(a);
    if (!opcoes.semAtualizar) for (const p of [`/portal/gestao/${gestaoId}`, "/portal/gestao", `/gestoes/${gestaoId}`, "/gestoes"]) revalidatePath(p);
    return r;
  } catch (e) {
    if (redirecionou(e)) throw e;
    console.error("documento da gestão:", e instanceof Error ? e.message : e);
    return { ok: false, erro: "Não foi possível concluir agora. Tente de novo." };
  }
}

export async function prepararDocumentoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => doc.gerarDoCadastro(a, gestaoId));
}
export async function lerTextoGestaoAction(area: Area, gestaoId: string, versaoId: string) {
  return rodar(
    area,
    gestaoId,
    async () => {
      const c = await doc.documentoDaGestao(gestaoId);
      return c ? lerTexto(c.id, versaoId) : { ok: false as const, erro: "Documento não encontrado." };
    },
    { somenteLer: true, semAtualizar: true }
  );
}
export async function salvarEdicaoGestaoAction(area: Area, gestaoId: string, baseNumero: number, itens: ItemEditado[]) {
  return rodar(area, gestaoId, (a) => doc.salvarEdicaoGestao(a, gestaoId, baseNumero, itens));
}
export async function gerarDefinitivoGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => doc.gerarDefinitivoGestao(a, gestaoId));
}
export async function reabrirGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => doc.reabrirGestao(a, gestaoId));
}
export async function abrirVersaoGestaoAction(area: Area, gestaoId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(area, gestaoId, (a) => doc.abrirVersaoGestao(a, gestaoId, versaoId, formato), { somenteLer: true, semAtualizar: true });
}
export async function linkClienteGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => doc.linkDoCliente(a, gestaoId));
}
export async function enviarGestaoAction(area: Area, gestaoId: string, lista: SignatarioGestaoForm[]) {
  return rodar(area, gestaoId, (a) => ass.enviarGestaoParaAssinatura(a, gestaoId, lista));
}
export async function atualizarAssinaturaGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, async () => {
    const c = await doc.documentoDaGestao(gestaoId);
    return c ? sincronizar(c.id) : { ok: false as const, erro: "Documento não encontrado." };
  });
}
export async function reenviarConvitesGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => ass.reenviarConvitesGestao(a, gestaoId));
}
export async function cancelarEnvioGestaoAction(area: Area, gestaoId: string) {
  return rodar(area, gestaoId, (a) => ass.cancelarEnvioGestao(a, gestaoId));
}
export async function prepararAnexoAssinadoAction(area: Area, gestaoId: string, nomeArquivo: string) {
  return rodar(
    area,
    gestaoId,
    async () => {
      if (!/\.(pdf|jpe?g|png)$/i.test(nomeArquivo)) return { ok: false as const, erro: "Anexe o documento assinado em PDF, JPG ou PNG." };
      return { ok: true as const, ...(await criarUploadAssinadoDocumento(nomeArquivo)) };
    },
    { semAtualizar: true }
  );
}
export async function baixaTotalGestaoAction(area: Area, gestaoId: string, baixa: Baixa) {
  return rodar(area, gestaoId, async (a) => {
    const c = await doc.abrirDocumento(a, gestaoId);
    return c ? ass.baixaTotal(a, c.id, baixa) : { ok: false as const, erro: "Imóvel não encontrado." };
  });
}
export async function baixaPessoaGestaoAction(area: Area, gestaoId: string, indice: number, baixa: Baixa) {
  return rodar(area, gestaoId, (a) => ass.baixaDaPessoa(a, gestaoId, indice, baixa));
}
export async function abrirAssinadoGestaoAction(area: Area, gestaoId: string, indice: number | null) {
  return rodar(area, gestaoId, (a) => ass.abrirAssinadoGestao(a, gestaoId, indice), { somenteLer: true, semAtualizar: true });
}
