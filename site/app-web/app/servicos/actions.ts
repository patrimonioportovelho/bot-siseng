"use server";

import { redirect } from "next/navigation";
import { loginServicos, logoutServicos, requireServicosSession } from "@/lib/servicos-auth";
import { trocarSenhaPortal } from "@/lib/portal-auth";

async function entrar(formData: FormData, voltaComErro: (erro: string, email: string) => string) {
  const email = String(formData.get("email") ?? "");
  const r = await loginServicos(email, String(formData.get("senha") ?? ""));
  if (!r.ok) redirect(voltaComErro(encodeURIComponent(r.error), encodeURIComponent(email)));
  redirect("/servicos");
}

// pela página própria (/servicos/login)
export async function loginServicosAction(formData: FormData) {
  await entrar(formData, (erro, email) => `/servicos/login?erro=${erro}&email=${email}`);
}

// pelo painel que abre sobre o site público
export async function loginServicosViaSiteAction(formData: FormData) {
  await entrar(formData, (erro, email) => `/login?erro_servicos=${erro}&email_servicos=${email}`);
}

export async function logoutServicosAction() {
  await logoutServicos();
  redirect("/login");
}

export async function trocarSenhaServicosAction(formData: FormData) {
  const session = await requireServicosSession();
  const nova = String(formData.get("senhaNova") ?? "");
  if (nova !== String(formData.get("senhaNovaConfirma") ?? "")) redirect(`/servicos/senha?erro=${encodeURIComponent("A confirmação não bate com a nova senha.")}`);
  // a senha é uma só por pessoa: mesma regra de troca do portal do corretor
  const r = await trocarSenhaPortal(session.parceiroId, String(formData.get("senhaAtual") ?? ""), nova);
  if (!r.ok) redirect(`/servicos/senha?erro=${encodeURIComponent(r.error)}`);
  redirect("/servicos/senha?salvo=1");
}
