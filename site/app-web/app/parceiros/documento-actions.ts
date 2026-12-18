"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession, requireEdicao } from "@/lib/auth";
import { criarUploadAssinadoDocumento } from "@/lib/supabase-admin";
import { lerTexto, type ItemEditado } from "@/lib/contratos/servico";
import { sincronizar } from "@/lib/contratos/assinatura";
import type { Ator } from "@/lib/contratos/cadeia";
import * as doc from "@/lib/parceiros/contrato";
import * as ass from "@/lib/gestoes/assinar";
import type { Baixa, SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";

// Ações do contrato de associação do corretor e do estagiário, na ficha do parceiro. Só o administrativo: quem tem
// edição em Parceiros mexe; quem só vê, só lê. Quem é a pessoa sai sempre da sessão, nunca da tela.
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const redirecionou = (e: unknown) => !!e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

async function rodar<T extends object>(parceiroId: string, fn: (a: Ator) => Promise<R<T>>, opcoes: { somenteLer?: boolean; semAtualizar?: boolean } = {}): Promise<R<T>> {
  try {
    const s = opcoes.somenteLer ? await requireAdminSession() : await requireEdicao("parceiros");
    const r = await fn({ parceiroId: s.parceiroId, nome: s.nome });
    if (!opcoes.semAtualizar) {
      revalidatePath(`/parceiros/${parceiroId}`);
      // o distrato assinado muda a função e o status do cadastro
      revalidatePath("/parceiros");
    }
    return r;
  } catch (e) {
    if (redirecionou(e)) throw e;
    console.error("contrato de associação:", e instanceof Error ? e.message : e);
    return { ok: false, erro: "Não foi possível concluir agora. Tente de novo." };
  }
}

// o id do documento (e não o do parceiro) é o que a assinatura usa
async function comDocumento<T extends object>(parceiroId: string, fn: (contratoId: string) => Promise<R<T>>, qual: doc.Qual = "associacao"): Promise<R<T>> {
  const c = await doc.documentoDoParceiro(parceiroId, qual);
  return c ? fn(c.id) : { ok: false, erro: "Documento não encontrado." };
}

export async function prepararAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.gerarDoCadastro(a, parceiroId));
}
export async function lerTextoAssociacaoAction(parceiroId: string, versaoId: string) {
  return rodar(parceiroId, () => comDocumento(parceiroId, (id) => lerTexto(id, versaoId)), { somenteLer: true, semAtualizar: true });
}
export async function salvarEdicaoAssociacaoAction(parceiroId: string, baseNumero: number, itens: ItemEditado[]) {
  return rodar(parceiroId, (a) => doc.salvarEdicao(a, parceiroId, baseNumero, itens));
}
export async function gerarDefinitivoAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.gerarDefinitivo(a, parceiroId));
}
export async function reabrirAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.reabrir(a, parceiroId));
}
export async function abrirVersaoAssociacaoAction(parceiroId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(parceiroId, (a) => doc.abrirVersao(a, parceiroId, versaoId, formato), { somenteLer: true, semAtualizar: true });
}
export async function linkAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.linkDoAssociado(a, parceiroId));
}
export async function enviarAssociacaoAction(parceiroId: string, lista: SignatarioGestaoForm[]) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.enviarGestaoParaAssinatura(a, id, lista)));
}
export async function atualizarAssinaturaAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, () => comDocumento(parceiroId, (id) => sincronizar(id)));
}
export async function reenviarConvitesAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.reenviarConvitesGestao(a, id)));
}
export async function cancelarEnvioAssociacaoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.cancelarEnvioGestao(a, id)));
}
export async function prepararAnexoAssinadoAssociacaoAction(parceiroId: string, nomeArquivo: string) {
  return rodar(
    parceiroId,
    async () => {
      if (!/\.(pdf|jpe?g|png)$/i.test(nomeArquivo)) return { ok: false as const, erro: "Anexe o documento assinado em PDF, JPG ou PNG." };
      return { ok: true as const, ...(await criarUploadAssinadoDocumento(nomeArquivo)) };
    },
    { semAtualizar: true }
  );
}
export async function baixaTotalAssociacaoAction(parceiroId: string, baixa: Baixa) {
  return rodar(parceiroId, async (a) => {
    const c = await doc.abrirDocumento(a, parceiroId);
    return c ? ass.baixaTotal(a, c.id, baixa) : { ok: false as const, erro: "Este cadastro não usa contrato de associação." };
  });
}
export async function baixaPessoaAssociacaoAction(parceiroId: string, indice: number, baixa: Baixa) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.baixaDaPessoa(a, id, indice, baixa)));
}
export async function abrirAssinadoAssociacaoAction(parceiroId: string, indice: number | null) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.abrirAssinadoGestao(a, id, indice)), { somenteLer: true, semAtualizar: true });
}

// ---- Distrato do contrato de associação do corretor (mesmo fluxo, outro documento do parceiro) ----
const D = "distrato" as const;
export async function prepararDistratoAction(parceiroId: string, entrada: doc.EntradaDistrato) {
  return rodar(parceiroId, (a) => doc.gerarDoCadastro(a, parceiroId, D, entrada));
}
export async function lerTextoDistratoAction(parceiroId: string, versaoId: string) {
  return rodar(parceiroId, () => comDocumento(parceiroId, (id) => lerTexto(id, versaoId), D), { somenteLer: true, semAtualizar: true });
}
export async function salvarEdicaoDistratoAction(parceiroId: string, baseNumero: number, itens: ItemEditado[]) {
  return rodar(parceiroId, (a) => doc.salvarEdicao(a, parceiroId, baseNumero, itens, D));
}
export async function gerarDefinitivoDistratoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.gerarDefinitivo(a, parceiroId, D));
}
export async function reabrirDistratoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.reabrir(a, parceiroId, D));
}
export async function abrirVersaoDistratoAction(parceiroId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(parceiroId, (a) => doc.abrirVersao(a, parceiroId, versaoId, formato, D), { somenteLer: true, semAtualizar: true });
}
export async function linkDistratoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => doc.linkDoAssociado(a, parceiroId, D));
}
export async function enviarDistratoAction(parceiroId: string, lista: SignatarioGestaoForm[]) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.enviarGestaoParaAssinatura(a, id, lista), D));
}
export async function atualizarAssinaturaDistratoAction(parceiroId: string) {
  return rodar(parceiroId, () => comDocumento(parceiroId, (id) => sincronizar(id), D));
}
export async function reenviarConvitesDistratoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.reenviarConvitesGestao(a, id), D));
}
export async function cancelarEnvioDistratoAction(parceiroId: string) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.cancelarEnvioGestao(a, id), D));
}
export async function baixaTotalDistratoAction(parceiroId: string, baixa: Baixa) {
  return rodar(parceiroId, async (a) => {
    const c = await doc.abrirDocumento(a, parceiroId, D);
    return c ? ass.baixaTotal(a, c.id, baixa) : { ok: false as const, erro: "O distrato de associação está disponível só para Corretor." };
  });
}
export async function baixaPessoaDistratoAction(parceiroId: string, indice: number, baixa: Baixa) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.baixaDaPessoa(a, id, indice, baixa), D));
}
export async function abrirAssinadoDistratoAction(parceiroId: string, indice: number | null) {
  return rodar(parceiroId, (a) => comDocumento(parceiroId, (id) => ass.abrirAssinadoGestao(a, id, indice), D), { somenteLer: true, semAtualizar: true });
}
