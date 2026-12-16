// Link curto, no nosso domínio, para o cliente ou corretor ler o PDF do contrato sem ver o endereço do armazenamento.
// O link deixa de abrir quando vence, quando sai uma versão nova ou quando o contrato é cancelado.
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { baixarDocumentoGerado } from "@/lib/supabase-admin";

const SITE = (process.env.SITE_URL || "").trim().replace(/\/+$/, "") || "https://sisengimob.com.br";
// sem 0/O e 1/I/L, para dar para digitar se precisar
const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const TAMANHO = 10;

export async function criarLinkContrato(d: { contratoId: string; versao: number; caminho: string; criadoPor: string; segundos: number }): Promise<string> {
  const codigo = Array.from({ length: TAMANHO }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
  await prisma.contratos_cv_links.create({
    data: {
      codigo,
      contrato_id: d.contratoId,
      versao_numero: d.versao,
      caminho: d.caminho,
      criado_por: d.criadoPor,
      expira_em: new Date(Date.now() + d.segundos * 1000)
    }
  });
  return `${SITE}/c/${codigo}`;
}

export type RecusaLink = "inexistente" | "vencido" | "substituido" | "cancelado" | "falha";

export async function abrirLinkContrato(codigo: string): Promise<{ ok: true; pdf: Buffer } | { ok: false; motivo: RecusaLink }> {
  const limpo = codigo.toUpperCase();
  const link = new RegExp(`^[${ALFABETO}]{${TAMANHO}}$`).test(limpo) ? await prisma.contratos_cv_links.findUnique({ where: { codigo: limpo } }) : null;
  if (!link) return { ok: false, motivo: "inexistente" };
  if (link.expira_em.getTime() <= Date.now()) return { ok: false, motivo: "vencido" };
  const contrato = await prisma.contratos_cv.findUnique({ where: { id: link.contrato_id }, select: { status: true, versao_atual: true } });
  if (!contrato) return { ok: false, motivo: "inexistente" };
  if (contrato.status === "cancelado") return { ok: false, motivo: "cancelado" };
  if (contrato.versao_atual !== link.versao_numero) return { ok: false, motivo: "substituido" };
  const pdf = await baixarDocumentoGerado(link.caminho);
  return pdf ? { ok: true, pdf } : { ok: false, motivo: "falha" };
}
