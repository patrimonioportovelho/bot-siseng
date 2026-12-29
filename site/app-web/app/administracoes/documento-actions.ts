"use server";

import { revalidatePath } from "next/cache";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { requireAdminSession, requireEdicao } from "@/lib/auth";
import { criarUploadAssinadoDocumento } from "@/lib/supabase-admin";
import { lerTexto, type ItemEditado } from "@/lib/contratos/servico";
import { sincronizar } from "@/lib/contratos/assinatura";
import type { Ator } from "@/lib/contratos/cadeia";
import * as doc from "@/lib/administracoes/contrato";
import * as ass from "@/lib/gestoes/assinar";
import type { Baixa, SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";

// Ações do contrato de administração, dentro da administração. Só o administrativo: quem tem edição em Administrações
// mexe; quem só vê, só lê. Quem é a pessoa sai sempre da sessão, nunca da tela.
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const redirecionou = (e: unknown) => !!e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

async function rodar<T extends object>(admId: string, fn: (a: Ator) => Promise<R<T>>, opcoes: { somenteLer?: boolean; semAtualizar?: boolean } = {}): Promise<R<T>> {
  try {
    const s = opcoes.somenteLer ? await requireAdminSession() : await requireEdicao("administracoes");
    if (opcoes.somenteLer && !nivelEmModulos(acessosDaSessao(s), ["administracoes"])) return { ok: false, erro: "Sem acesso a Administrações." };
    const r = await fn({ parceiroId: s.parceiroId, nome: s.nome });
    if (!opcoes.semAtualizar) {
      revalidatePath(`/administracoes/${admId}`);
      // o contrato assinado tira a administração da Captação
      revalidatePath("/administracoes");
    }
    return r;
  } catch (e) {
    if (redirecionou(e)) throw e;
    console.error("contrato de administração:", e instanceof Error ? e.message : e);
    return { ok: false, erro: "Não foi possível concluir agora. Tente de novo." };
  }
}

// o id do documento (e não o da administração) é o que a assinatura usa
async function comDocumento<T extends object>(admId: string, fn: (contratoId: string) => Promise<R<T>>): Promise<R<T>> {
  const c = await doc.documentoDaAdministracao(admId);
  return c ? fn(c.id) : { ok: false, erro: "Documento não encontrado." };
}

export async function prepararContratoAdmAction(admId: string) {
  return rodar(admId, (a) => doc.gerarDoCadastro(a, admId));
}
export async function lerTextoContratoAdmAction(admId: string, versaoId: string) {
  return rodar(admId, () => comDocumento(admId, (id) => lerTexto(id, versaoId)), { somenteLer: true, semAtualizar: true });
}
export async function salvarEdicaoContratoAdmAction(admId: string, baseNumero: number, itens: ItemEditado[]) {
  return rodar(admId, (a) => doc.salvarEdicao(a, admId, baseNumero, itens));
}
export async function gerarDefinitivoContratoAdmAction(admId: string) {
  return rodar(admId, (a) => doc.gerarDefinitivo(a, admId));
}
export async function reabrirContratoAdmAction(admId: string) {
  return rodar(admId, (a) => doc.reabrir(a, admId));
}
export async function abrirVersaoContratoAdmAction(admId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(admId, (a) => doc.abrirVersao(a, admId, versaoId, formato), { somenteLer: true, semAtualizar: true });
}
export async function linkContratoAdmAction(admId: string) {
  return rodar(admId, (a) => doc.linkDoProprietario(a, admId));
}
export async function enviarContratoAdmAction(admId: string, lista: SignatarioGestaoForm[]) {
  return rodar(admId, (a) => comDocumento(admId, (id) => ass.enviarGestaoParaAssinatura(a, id, lista)));
}
export async function atualizarAssinaturaContratoAdmAction(admId: string) {
  return rodar(admId, () => comDocumento(admId, (id) => sincronizar(id)));
}
export async function reenviarConvitesContratoAdmAction(admId: string) {
  return rodar(admId, (a) => comDocumento(admId, (id) => ass.reenviarConvitesGestao(a, id)));
}
export async function cancelarEnvioContratoAdmAction(admId: string) {
  return rodar(admId, (a) => comDocumento(admId, (id) => ass.cancelarEnvioGestao(a, id)));
}
export async function prepararAnexoAssinadoContratoAdmAction(admId: string, nomeArquivo: string) {
  return rodar(
    admId,
    async () => {
      if (!/\.(pdf|jpe?g|png)$/i.test(nomeArquivo)) return { ok: false as const, erro: "Anexe o documento assinado em PDF, JPG ou PNG." };
      return { ok: true as const, ...(await criarUploadAssinadoDocumento(nomeArquivo)) };
    },
    { semAtualizar: true }
  );
}
export async function baixaTotalContratoAdmAction(admId: string, baixa: Baixa) {
  return rodar(admId, async (a) => {
    // contrato já assinado fora do sistema: não precisa ter preparado o texto antes
    const c = await doc.abrirDocumento(a, admId);
    return c ? ass.baixaTotal(a, c.id, baixa) : { ok: false as const, erro: "Administração não encontrada." };
  });
}
export async function baixaPessoaContratoAdmAction(admId: string, indice: number, baixa: Baixa) {
  return rodar(admId, (a) => comDocumento(admId, (id) => ass.baixaDaPessoa(a, id, indice, baixa)));
}
export async function abrirAssinadoContratoAdmAction(admId: string, indice: number | null) {
  return rodar(admId, (a) => comDocumento(admId, (id) => ass.abrirAssinadoGestao(a, id, indice)), { somenteLer: true, semAtualizar: true });
}
