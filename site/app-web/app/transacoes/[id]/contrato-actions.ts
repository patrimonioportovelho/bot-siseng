"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession, requireEdicao, logAlteracao } from "@/lib/auth";
import * as svc from "@/lib/contratos/servico";

// Ações do bloco "Contrato" da transação de Compra e Venda. Cada uma exige edição em Compra e Venda e o PIN de quem
// age (conferido dentro do serviço). Em produção o Next mascara erros lançados, então tudo volta como { ok, erro }.
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

async function ator() {
  const s = await requireEdicao("compra_venda");
  return { parceiroId: s.parceiroId, nome: s.nome };
}

async function rodar<T extends object>(transacaoId: string, acao: string, fn: (a: svc.Ator) => Promise<R<T>>): Promise<R<T>> {
  try {
    const a = await ator();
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
  return rodar(transacaoId, "minuta", (a) => svc.gerarMinutaDoCadastro(a, contratoId, pin));
}
export async function salvarEdicaoAction(transacaoId: string, contratoId: string, baseNumero: number, itens: svc.ItemEditado[], pin: string) {
  return rodar(transacaoId, "editar_texto", (a) => svc.salvarEdicao(a, contratoId, baseNumero, itens, pin));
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
  return rodar(transacaoId, "definitivo", (a) => svc.gerarDefinitivo(a, contratoId, pin));
}
export async function abrirVersaoAction(transacaoId: string, contratoId: string, versaoId: string, formato: "docx" | "pdf") {
  return rodar(transacaoId, "ver", (a) => svc.abrirVersao(a, contratoId, versaoId, formato));
}
export async function enviarVersaoAction(
  transacaoId: string,
  contratoId: string,
  d: { versaoId: string; tipo: "cliente" | "corretor"; id: string; canal: "whatsapp" | "email" },
  pin: string
) {
  return rodar(transacaoId, "enviar", (a) => svc.enviarVersao(a, contratoId, d, pin));
}
export async function reabrirContratoAction(transacaoId: string, contratoId: string, motivo: string, pin: string) {
  return rodar(transacaoId, "reabrir", (a) => svc.reabrir(a, contratoId, motivo, pin));
}
export async function cancelarContratoAction(transacaoId: string, contratoId: string, motivo: string, pin: string) {
  return rodar(transacaoId, "cancelar", (a) => svc.cancelar(a, contratoId, motivo, pin));
}
export async function marcarAssinadoAction(transacaoId: string, contratoId: string, data: string, obs: string, pin: string) {
  return rodar(transacaoId, "assinado", (a) => svc.marcarAssinado(a, contratoId, data, obs, pin));
}
