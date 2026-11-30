import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { signSession, verifySession, sessaoExpiradaPeloResetDiario } from "@/lib/session";
import { hashSenha, verificarSenha, precisaRehash, idsAcessoCompletoFixo } from "@/lib/auth";
import { checarBloqueioLogin, registrarTentativaFalha, limparTentativas } from "@/lib/rate-limit";

// Portal de Serviços Imobiliários: terceiro acesso do sistema, com sessão própria. Entra quem está Ativo e tem o acesso
// "Serviços Imobiliários" (marcado em Configurações), é Diretor ou tem acesso completo. A senha é a mesma da pessoa nos
// outros acessos (parceiros.senha_hash) e, como no administrativo, a primeira é definida por um administrador.
export const SERVICOS_COOKIE = "sis_servicos_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 horas

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET não configurado no .env");
  return secret;
}

const quemEntra = () => [{ acessos: { has: "servicos" } }, { acessos: { has: "diretor" } }, { acesso_completo: true }, { id: { in: idsAcessoCompletoFixo() } }];

export type ServicosSession = { tipo: "servicos"; parceiroId: string; nome: string; iat: number; exp: number };

export async function getServicosSession(): Promise<ServicosSession | null> {
  const token = (await cookies()).get(SERVICOS_COOKIE)?.value;
  if (!token) return null;
  const session = await verifySession<ServicosSession>(token, sessionSecret());
  if (!session || session.tipo !== "servicos") return null;
  if (sessaoExpiradaPeloResetDiario(session.iat)) return null;
  return session;
}

// Usar no começo de toda página e ação do portal. Confere no banco: quem perdeu o acesso ou foi desativado sai na hora.
export async function requireServicosSession(): Promise<ServicosSession> {
  const session = await getServicosSession();
  if (!session) redirect("/servicos/login");
  const ativo = await prisma.parceiros.findFirst({ where: { id: session.parceiroId, status_funcao: "Ativo", OR: quemEntra() }, select: { id: true } });
  if (!ativo) redirect("/servicos/login?erro=" + encodeURIComponent("Seu acesso aos Serviços foi retirado. Fale com o Diretor."));
  return session;
}

export async function loginServicos(email: string, senha: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const emailNorm = email.trim().toLowerCase();
  if (!emailNorm || !senha) return { ok: false, error: "Informe email e senha." };

  const chave = `servicos:${emailNorm}`;
  const bloqueio = checarBloqueioLogin(chave);
  if (bloqueio.bloqueado) return { ok: false, error: `Muitas tentativas erradas. Tente de novo em ${bloqueio.minutosRestantes} minuto(s).` };

  const parceiro = await prisma.parceiros.findFirst({
    where: { status_funcao: "Ativo", email: { equals: emailNorm, mode: "insensitive" }, OR: quemEntra() },
    select: { id: true, nome: true, senha_hash: true }
  });
  if (!parceiro) {
    registrarTentativaFalha(chave);
    return { ok: false, error: "Este email não tem acesso aos Serviços Imobiliários. Peça ao Diretor para liberar em Configurações." };
  }
  if (!parceiro.senha_hash) return { ok: false, error: "Você ainda não tem senha definida. Peça para um administrador definir sua senha inicial em Configurações." };
  if (!(await verificarSenha(senha, parceiro.senha_hash))) {
    registrarTentativaFalha(chave);
    return { ok: false, error: "Senha incorreta." };
  }
  limparTentativas(chave);
  if (precisaRehash(parceiro.senha_hash)) {
    const novo = await hashSenha(senha);
    await prisma.parceiros.update({ where: { id: parceiro.id }, data: { senha_hash: novo } }).catch(() => undefined);
  }

  const agora = Date.now();
  const payload: ServicosSession = { tipo: "servicos", parceiroId: parceiro.id, nome: parceiro.nome, iat: agora, exp: agora + SESSION_TTL_MS };
  (await cookies()).set(SERVICOS_COOKIE, await signSession(payload, sessionSecret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000
  });
  await prisma.logs_acesso.create({ data: { parceiro_id: parceiro.id, tipo_portal: "servicos", acao: "login" } });
  return { ok: true };
}

export async function logoutServicos() {
  const session = await getServicosSession();
  (await cookies()).delete(SERVICOS_COOKIE);
  if (session) await prisma.logs_acesso.create({ data: { parceiro_id: session.parceiroId, tipo_portal: "servicos", acao: "logout" } });
}
