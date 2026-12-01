"use server";

import { revalidatePath } from "next/cache";
import { logAlteracao, requireAdminSession, verificarSenha } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { gravarPin, pedirRedefinicaoPin, pinValido, redefinirPinComToken, verificarPin } from "@/lib/pin";
import { checarBloqueioLogin, limparTentativas, registrarTentativaFalha } from "@/lib/rate-limit";

type Resp = { ok: true; aviso?: string } | { ok: false; erro: string };

// Criar ou trocar o PIN. Pede a senha de login (a mesma do acesso) ou, na troca, o PIN atual: sem isso, quem pegasse uma
// sessão aberta poderia criar o próprio PIN e assinar por outra pessoa.
export async function definirPinAction(d: { pin: string; confirma: string; senha?: string; pinAtual?: string }): Promise<Resp> {
  const sessao = await requireAdminSession();
  if (d.pin !== d.confirma) return { ok: false, erro: "A confirmação não é igual ao PIN." };
  const invalido = pinValido(d.pin);
  if (invalido) return { ok: false, erro: invalido };

  const p = await prisma.parceiros.findUnique({ where: { id: sessao.parceiroId }, select: { senha_hash: true, pin_hash: true } });
  if (!p) return { ok: false, erro: "Cadastro não encontrado." };

  if (p.pin_hash && d.pinAtual) {
    const r = await verificarPin(sessao.parceiroId, d.pinAtual);
    if (!r.ok) return { ok: false, erro: r.erro };
  } else {
    const chave = `pin-senha:${sessao.parceiroId}`;
    const bloqueio = checarBloqueioLogin(chave);
    if (bloqueio.bloqueado) return { ok: false, erro: `Muitas tentativas. Tente de novo em ${bloqueio.minutosRestantes} minuto(s).` };
    if (!d.senha || !(await verificarSenha(d.senha, p.senha_hash))) {
      registrarTentativaFalha(chave);
      return { ok: false, erro: "Senha de login incorreta." };
    }
    limparTentativas(chave);
  }

  await gravarPin(sessao.parceiroId, d.pin);
  await logAlteracao({ entidadeTipo: "parceiros", entidadeId: sessao.parceiroId, acao: p.pin_hash ? "trocar_pin" : "criar_pin" });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function pedirRedefinicaoPinAction(): Promise<Resp> {
  const sessao = await requireAdminSession();
  const r = await pedirRedefinicaoPin(sessao.parceiroId);
  if (!r.ok) return r;
  await logAlteracao({ entidadeTipo: "parceiros", entidadeId: sessao.parceiroId, acao: "pedir_redefinicao_pin" });
  return { ok: true, aviso: `Enviamos o link para ${r.email}. Ele vale por 30 minutos.` };
}

export async function redefinirPinAction(d: { token: string; pin: string; confirma: string }): Promise<Resp> {
  const sessao = await requireAdminSession();
  if (d.pin !== d.confirma) return { ok: false, erro: "A confirmação não é igual ao PIN." };
  const r = await redefinirPinComToken(sessao.parceiroId, d.token, d.pin);
  if (!r.ok) return r;
  await logAlteracao({ entidadeTipo: "parceiros", entidadeId: sessao.parceiroId, acao: "redefinir_pin_por_email" });
  revalidatePath("/", "layout");
  return { ok: true };
}
