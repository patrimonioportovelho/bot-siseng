import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { enviarEmail } from "@/lib/email";

// PIN de 4 dígitos de cada pessoa do administrativo. Autoriza os passos sensíveis do contrato (gerar, enviar, fechar).
// É uma segunda confirmação de identidade DEPOIS do login, não substitui a senha. Como 4 dígitos têm só 10 mil
// combinações, ele nunca é guardado puro: vai com sal aleatório e um segredo do servidor (assim, quem copiasse só o
// banco não conseguiria testar as 10 mil combinações), e erra 3 vezes = bloqueio de 15 minutos (gravado no banco).
export const TENTATIVAS_ANTES_DO_BLOQUEIO = 3;
export const MINUTOS_DE_BLOQUEIO = 15;
const ITERACOES = 210_000;
const VALIDADE_REDEFINICAO_MIN = 30;

function segredo() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET não configurado no .env");
  return s;
}

export function pinValido(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return "O PIN tem exatamente 4 números.";
  if (/^(\d)\1{3}$/.test(pin) || ["0123", "1234", "2345", "3456", "4567", "5678", "6789", "3210", "4321", "5432", "6543", "7654", "8765", "9876"].includes(pin)) {
    return "Escolha um PIN menos óbvio (sem números repetidos ou em sequência).";
  }
  return null;
}

async function derivar(pin: string, sal: Uint8Array): Promise<Buffer> {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin + segredo()), "PBKDF2", false, ["deriveBits"]);
  return Buffer.from(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: sal as BufferSource, iterations: ITERACOES, hash: "SHA-256" }, chave, 256));
}

async function gerarHash(pin: string): Promise<string> {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return `pin1:${ITERACOES}:${Buffer.from(sal).toString("hex")}:${(await derivar(pin, sal)).toString("hex")}`;
}

async function confere(pin: string, guardado: string): Promise<boolean> {
  const [versao, iter, salHex, hashHex] = guardado.split(":");
  if (versao !== "pin1" || Number(iter) !== ITERACOES || !salHex || !hashHex) return false;
  const calculado = await derivar(pin, Buffer.from(salHex, "hex"));
  const esperado = Buffer.from(hashHex, "hex");
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

export async function temPin(parceiroId: string): Promise<boolean> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, select: { pin_hash: true } });
  return !!p?.pin_hash;
}

export type ResultadoPin = { ok: true } | { ok: false; erro: string; bloqueado?: boolean; semPin?: boolean };

// Confere o PIN de quem está agindo. Chamar no começo de toda ação que o exige.
export async function verificarPin(parceiroId: string, pin: string): Promise<ResultadoPin> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, select: { pin_hash: true, pin_falhas: true, pin_bloqueado_ate: true } });
  if (!p?.pin_hash) return { ok: false, semPin: true, erro: "Você ainda não criou o seu PIN. Crie em “Meu PIN”." };
  const agora = new Date();
  if (p.pin_bloqueado_ate && p.pin_bloqueado_ate > agora) {
    const min = Math.ceil((p.pin_bloqueado_ate.getTime() - agora.getTime()) / 60_000);
    return { ok: false, bloqueado: true, erro: `PIN bloqueado por tentativas erradas. Tente de novo em ${min} minuto(s) ou redefina por e-mail.` };
  }
  if (!/^\d{4}$/.test(pin) || !(await confere(pin, p.pin_hash))) {
    const falhas = p.pin_falhas + 1;
    if (falhas >= TENTATIVAS_ANTES_DO_BLOQUEIO) {
      await prisma.parceiros.update({ where: { id: parceiroId }, data: { pin_falhas: 0, pin_bloqueado_ate: new Date(agora.getTime() + MINUTOS_DE_BLOQUEIO * 60_000) } });
      return { ok: false, bloqueado: true, erro: `PIN incorreto. Bloqueado por ${MINUTOS_DE_BLOQUEIO} minutos; você pode redefinir por e-mail.` };
    }
    await prisma.parceiros.update({ where: { id: parceiroId }, data: { pin_falhas: falhas } });
    return { ok: false, erro: `PIN incorreto. Restam ${TENTATIVAS_ANTES_DO_BLOQUEIO - falhas} tentativa(s).` };
  }
  if (p.pin_falhas > 0 || p.pin_bloqueado_ate) await prisma.parceiros.update({ where: { id: parceiroId }, data: { pin_falhas: 0, pin_bloqueado_ate: null } });
  return { ok: true };
}

export async function gravarPin(parceiroId: string, pin: string): Promise<void> {
  await prisma.parceiros.update({ where: { id: parceiroId }, data: { pin_hash: await gerarHash(pin), pin_definido_em: new Date(), pin_falhas: 0, pin_bloqueado_ate: null } });
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

// Manda o link de redefinição para o e-mail cadastrado na ficha de parceiro. O link só vale para a própria pessoa, logada.
export async function pedirRedefinicaoPin(parceiroId: string): Promise<{ ok: true; email: string } | { ok: false; erro: string }> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, select: { nome: true, email: true } });
  if (!p?.email) return { ok: false, erro: "Sua ficha de parceiro não tem e-mail cadastrado. Peça a um administrador para cadastrar." };
  const token = randomBytes(32).toString("hex");
  const expira = new Date(Date.now() + VALIDADE_REDEFINICAO_MIN * 60_000);
  await prisma.pin_redefinicoes.updateMany({ where: { parceiro_id: parceiroId, usado_em: null }, data: { usado_em: new Date() } });
  await prisma.pin_redefinicoes.create({ data: { parceiro_id: parceiroId, token_hash: sha(token), expira_em: expira } });

  const host = (await headers()).get("host");
  const base = `${host?.includes("localhost") ? "http" : "https"}://${host}`;
  const link = `${base}/meu-pin?token=${token}`;
  const r = await enviarEmail({
    to: p.email,
    subject: "SisEng — redefinir o seu PIN",
    html: `
      <div style="font-family: sans-serif; font-size: 14px; color: #1f2937; max-width: 520px;">
        <p>Olá, ${p.nome.split(" ")[0]}!</p>
        <p>Recebemos um pedido para <strong>redefinir o seu PIN de 4 dígitos</strong> no SisEng.</p>
        <p><a href="${link}" style="display:inline-block;background:#1d1d6b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Criar um novo PIN</a></p>
        <p style="color:#6b7280;font-size:12px;">O link vale por ${VALIDADE_REDEFINICAO_MIN} minutos, só funciona para você com o sistema aberto e pode ser usado uma vez. Se não foi você, ignore este e-mail: o seu PIN atual continua valendo.</p>
      </div>`
  });
  if (!r.ok) return { ok: false, erro: "Não consegui enviar o e-mail agora. Tente de novo em instantes." };
  const [usuario, dominio] = p.email.split("@");
  return { ok: true, email: `${usuario.slice(0, 2)}***@${dominio}` };
}

export async function redefinirPinComToken(parceiroId: string, token: string, pin: string): Promise<ResultadoPin> {
  const t = await prisma.pin_redefinicoes.findFirst({ where: { token_hash: sha(token), parceiro_id: parceiroId, usado_em: null, expira_em: { gt: new Date() } }, select: { id: true } });
  if (!t) return { ok: false, erro: "Este link expirou, já foi usado ou não é seu. Peça um novo em “Meu PIN”." };
  const invalido = pinValido(pin);
  if (invalido) return { ok: false, erro: invalido };
  // uso único: só quem marcar o link como usado grava o PIN
  const marcado = await prisma.pin_redefinicoes.updateMany({ where: { id: t.id, usado_em: null }, data: { usado_em: new Date() } });
  if (marcado.count !== 1) return { ok: false, erro: "Este link já foi usado." };
  await gravarPin(parceiroId, pin);
  return { ok: true };
}
