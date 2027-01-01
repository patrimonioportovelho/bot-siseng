"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession, requireEdicao, logAlteracao } from "@/lib/auth";
import * as svc from "@/lib/contratos/servico";
import * as ass from "@/lib/contratos/assinatura";
import type { SignatarioForm } from "@/lib/contratos/signatarios";
import { prisma } from "@/lib/prisma";
import { MODELOS_CONTRATO, modeloDaTransacao } from "@/lib/contratos/modelos";

// Ações do bloco "Contrato" da transação (compra e venda ou locação, com ou sem administração). Cada uma exige edição no módulo do
// contrato (Compra e Venda ou Locação) e o PIN de quem
// age (conferido dentro do serviço). Em produção o Next mascara erros lançados, então tudo volta como { ok, erro }.
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

// O módulo sai do próprio contrato (ou da transação, ao iniciar) — nunca de algo informado pela tela.
async function ator(alvo: { transacaoId: string; contratoId?: string }) {
  const c = alvo.contratoId ? await prisma.contratos_cv.findUnique({ where: { id: alvo.contratoId }, select: { transacao_id: true } }) : null;
  const t = await prisma.transacoes.findUnique({ where: { id: c?.transacao_id ?? alvo.transacaoId }, select: { tipo: true, eh_administracao: true, status: true, adm_imovel_id: true } });
  const modelo = t ? modeloDaTransacao(t) : null;
  const s = await requireEdicao(MODELOS_CONTRATO[modelo ?? "compra_venda"].modulo);
  return { parceiroId: s.parceiroId, nome: s.nome };
}

async function rodar<T extends object>(transacaoId: string, acao: string, fn: (a: svc.Ator) => Promise<R<T>>, contratoId?: string): Promise<R<T>> {
  try {
    const a = await ator({ transacaoId, contratoId });
    const r = await fn(a);
    if (r.ok) {
      revalidatePath(`/transacoes/${transacaoId}`);
      await logAlteracao({ entidadeTipo: "transacoes", entidadeId: transacaoId, acao: `contrato_cv_${acao}` }).catch(() => undefined);
    }
    return r;
  } catch (e) {
    // redirect() do requireEdicao precisa passar adiante
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false, erro: "Não foi possível concluir agora. Tente de novo." };
  }
}

export async function abrirContratoAction(transacaoId: string, pin: string) {
  return rodar(transacaoId, "abrir", (a) => svc.abrirContrato(a, transacaoId, pin));
}
export async function gerarMinutaAction(transacaoId: string, contratoId: string, pin: string) {
  return rodar(transacaoId, "minuta", (a) => svc.gerarMinutaDoCadastro(a, contratoId, pin), contratoId);
}
export async function salvarEdicaoAction(transacaoId: string, contratoId: string, baseNumero: number, itens: svc.ItemEditado[], pin: string) {
  return rodar(transacaoId, "editar_texto", (a) => svc.salvarEdicao(a, contratoId, baseNumero, itens, pin), contratoId);
}
// Só leitura do texto de uma versão (para o editor); quem pode ver a transação pode ler.
export async function lerTextoAction(contratoId: string, versaoId: string) {
  try {
    await requireAdminSession();
    return await svc.lerTexto(contratoId, versaoId);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false as const, erro: "Não foi possível abrir o texto agora." };
  }
}
export async function gerarDefinitivoAction(transacaoId: string, contratoId: string, pin: string) {
  return rodar(transacaoId, "definitivo", (a) => svc.gerarDefinitivo(a, contratoId, pin), contratoId);
}
export async function abrirVersaoAction(transacaoId: string, contratoId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(transacaoId, "ver", (a) => svc.abrirVersao(a, contratoId, versaoId, formato), contratoId);
}
export async function enviarVersaoAction(
  transacaoId: string,
  contratoId: string,
  d: { versaoId: string; tipo: "cliente" | "corretor"; id: string; canal: "whatsapp" | "email" },
  pin: string
) {
  return rodar(transacaoId, "enviar", (a) => svc.enviarVersao(a, contratoId, d, pin), contratoId);
}
export async function reabrirContratoAction(transacaoId: string, contratoId: string, motivo: string, pin: string) {
  return rodar(transacaoId, "reabrir", (a) => svc.reabrir(a, contratoId, motivo, pin), contratoId);
}
export async function cancelarContratoAction(transacaoId: string, contratoId: string, motivo: string, pin: string) {
  return rodar(transacaoId, "cancelar", (a) => svc.cancelar(a, contratoId, motivo, pin), contratoId);
}
export async function marcarAssinadoAction(transacaoId: string, contratoId: string, data: string, obs: string, pin: string) {
  return rodar(transacaoId, "assinado", (a) => svc.marcarAssinado(a, contratoId, data, obs, pin), contratoId);
}

// --- Assinatura pela Clicksign ---
export async function enviarAssinaturaAction(transacaoId: string, contratoId: string, lista: SignatarioForm[], pin: string) {
  return rodar(transacaoId, "assinatura_enviar", (a) => ass.enviarParaAssinatura(a, contratoId, lista, pin), contratoId);
}
export async function reenviarConvitesAction(transacaoId: string, contratoId: string, pin: string) {
  return rodar(transacaoId, "assinatura_reenviar", (a) => ass.reenviarConvites(a, contratoId, pin), contratoId);
}
export async function cancelarEnvioAssinaturaAction(transacaoId: string, contratoId: string, motivo: string, pin: string) {
  return rodar(transacaoId, "assinatura_cancelar", (a) => ass.cancelarEnvio(a, contratoId, motivo, pin), contratoId);
}
export async function atualizarAssinaturaAction(transacaoId: string, contratoId: string) {
  return rodar(transacaoId, "assinatura_consultar", () => ass.sincronizar(contratoId), contratoId);
}
export async function abrirAssinadoAction(transacaoId: string, contratoId: string) {
  return rodar(transacaoId, "assinatura_ver", (a) => ass.abrirAssinado(a, contratoId), contratoId);
}
export async function testarClicksignAction(transacaoId: string, contratoId: string) {
  return rodar(transacaoId, "assinatura_testar", () => ass.testarConexao(), contratoId);
}
